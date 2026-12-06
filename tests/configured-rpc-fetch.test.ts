import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import type { Host } from "@kohaku-eth/plugins";
import { TornadoCashConfigs } from "@kohaku-eth/tornado-cash";
import { encodeAbiParameters, encodeErrorResult, keccak256, offchainLookupAbiItem, toHex, type Hex } from "viem";
import { mainnet } from "viem/chains";
import { registerPrivateEnsRpc } from "../src/host/private-ens-rpc.js";
import { configuredRpcFetch } from "../src/utils/configured-rpc-fetch.js";
import { createClassicRelayerPolicy } from "../src/utils/tornado-classic-relayer-policy.js";
import { readNetworkTrafficLog, runWithTrafficLogWallet } from "../src/utils/network-traffic-log.js";
import { makePrivatePublicClient } from "../src/utils/rpc.js";
import { resolveAddressOrName } from "../src/utils/resolve-name.js";
import { isLoopbackRpcUrl, withTor } from "../src/utils/tor.js";
import { submitSignedTransaction, TransactionSubmissionError } from "../src/utils/transaction-submission.js";
import { withFakeTor } from "./helpers/fake-tor.js";

type Rpc = { id: number; method: string; params: any[] };
const raw = "0x02deadbeef" as Hex;
const hash = keccak256(raw);
const resolver = mainnet.contracts.ensUniversalResolver.address;
const recipient = "0x1111111111111111111111111111111111111111";

it("recognizes only literal loopback RPC endpoints", () => {
  for (const url of ["http://localhost:8545", "https://localhost.:8545", "http://127.1:8545",
    "http://127.12.34.56:8545", "http://[::1]:8545"]) assert.equal(isLoopbackRpcUrl(url), true, url);
  for (const url of ["https://localhost.evil.invalid", "https://127.0.0.1.evil.invalid", "http://192.168.1.1",
    "https://rpc.invalid", "ftp://localhost", "invalid"]) assert.equal(isLoopbackRpcUrl(url), false, url);
});

it("keeps configured local ENS/submit RPC local without granting CCIP gateways a direct route", async () => {
  const walletDir = mkdtempSync(join(tmpdir(), "kohaku-loopback-rpc-"));
  const previousSubmit = process.env.KOHAKU_SUBMIT_RPC_URL;
  const previousWithoutTor = process.env.KOHAKU_WITHOUT_TOR;
  delete process.env.KOHAKU_WITHOUT_TOR;
  const requests: Rpc[] = [];
  let url = "";
  let mode: "normal" | "failed-send" | "failed-read" | "ccip" = "normal";
  const server = createServer(async (request, response) => {
    if (request.url === "/redirect") {
      response.writeHead(302, { location: "https://remote.invalid/redirected" });
      response.end();
      return;
    }
    assert.equal(request.url, "/rpc", "offchain gateways must never be reached directly");
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(Buffer.from(chunk));
    const decoded = JSON.parse(Buffer.concat(chunks).toString()) as Rpc | Rpc[];
    const batch = Array.isArray(decoded) ? decoded : [decoded];
    requests.push(...batch);
    if (batch.some(body => (mode === "failed-send" && body.method === "eth_sendRawTransaction") ||
        (mode === "failed-read" && body.method === "eth_call"))) {
      response.writeHead(503); response.end("fixture unavailable"); return;
    }
    const replies = batch.map(body => {
      let result: unknown = body.method === "eth_chainId" ? "0x1" : body.method === "eth_sendRawTransaction" ? hash : "0xbeef";
      if (mode === "ccip" && body.method === "eth_call") {
        const call = body.params[0];
        assert.equal(call.to.toLowerCase(), resolver.toLowerCase());
        if (call.data.startsWith("0x12345678")) {
          result = encodeAbiParameters([{ type: "bytes" }, { type: "address" }], [
            encodeAbiParameters([{ type: "address" }], [recipient]), resolver,
          ]);
        } else {
          return { jsonrpc: "2.0", id: body.id, error: {
            code: 3, message: "execution reverted",
            data: encodeErrorResult({ abi: [offchainLookupAbiItem], errorName: "OffchainLookup",
              args: [call.to, [url + "/gateway/{data}"], "0x0102", "0x12345678", "0x"] }),
          } };
        }
      }
      return { jsonrpc: "2.0", id: body.id, result };
    });
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify(Array.isArray(decoded) ? replies : replies[0]));
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  url = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
  const rpcUrl = url + "/rpc";
  const host = { provider: { request: async () => { throw new Error("Ordinary provider must not receive ENS reads"); } } } as unknown as Host;
  registerPrivateEnsRpc(host.provider, rpcUrl);
  const policy = createClassicRelayerPolicy(host, 1n);
  const asset = { asset: { __type: "erc20", contract: "0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee" }, amount: 10n ** 17n } as never;
  const aggregatorRead = { method: "eth_call", params: [{ to: toHex(TornadoCashConfigs[1].aggregator.address, { size: 20 }), data: "0x4d47d775" }, "latest"] };
  const prepare = () => policy.prepare(asset, { mode: "relayer" }, () => policy.host.provider.request(aggregatorRead));
  const torUrls: string[] = [];
  const attempts: string[] = [];
  try {
    // Both configured endpoints work even if Tor cannot bootstrap.
    await withFakeTor(async () => { assert.fail("Local RPC must not pass through Tor"); }, async () => {
      await runWithTrafficLogWallet(walletDir, async () => {
        assert.equal(await prepare(), "0xbeef");
        const client = await makePrivatePublicClient(rpcUrl);
        assert.equal(await client.getChainId(), 1);
        process.env.KOHAKU_SUBMIT_RPC_URL = rpcUrl;
        assert.equal(await submitSignedTransaction(raw, 1n, value => attempts.push(value)), hash);
        assert.deepEqual(attempts, [hash]);
        mode = "failed-send";
        await assert.rejects(submitSignedTransaction(raw, 1n, value => attempts.push(value)), TransactionSubmissionError);
        assert.deepEqual(attempts, [hash, hash]);
        assert.equal(requests.filter(request => request.method === "eth_sendRawTransaction").length, 2,
          "each explicit send attempt is made once, without fallback");
        mode = "failed-read";
        await assert.rejects(prepare(), /503/);
        mode = "normal";
        process.env.KOHAKU_SUBMIT_RPC_URL = url + "/redirect";
        const beforeRedirect = attempts.length;
        await assert.rejects(submitSignedTransaction(raw, 1n, value => attempts.push(value)), /Could not verify/);
        assert.equal(attempts.length, beforeRedirect, "redirects cannot reveal signed bytes");
      });
    }, async () => { assert.fail("Local endpoints must not require Tor bootstrap"); });
    const traffic = readNetworkTrafficLog(walletDir);
    assert.ok(traffic.length > 0);
    assert.ok(traffic.every(entry => entry.via === "clearnet" && entry.clearnetReason === "loopback"));
    assert.ok(!JSON.stringify(traffic).includes(raw), "signed bytes must never be logged");
    assert.throws(() => configuredRpcFetch(rpcUrl)(url + "/another"), /cannot send to another URL/);

    await withFakeTor(async (target, init) => {
      torUrls.push(target);
      if (target === url + "/gateway/0x0102") return Response.json({ data: "0x1234" });
      assert.equal(target, "https://remote-rpc.invalid/rpc");
      const request = JSON.parse(String(init?.body)) as Rpc;
      return Response.json({ jsonrpc: "2.0", id: request.id, result: "0x1234" });
    }, async () => {
      // The local read remains direct inside an active Tor session too.
      assert.equal(await withTor(true, { rpcUrl }, prepare), "0xbeef");
      assert.deepEqual(torUrls, []);
      mode = "ccip";
      assert.equal(await resolveAddressOrName("alice.eth", rpcUrl), recipient);
      assert.deepEqual(torUrls, [url + "/gateway/0x0102"],
        "only the explicitly configured RPC bypasses Tor; its advertised local gateway does not");
      const remote = { provider: host.provider } as unknown as Host;
      registerPrivateEnsRpc(remote.provider, "https://remote-rpc.invalid/rpc");
      assert.equal(await prepare(), "0x1234");
      assert.equal(torUrls.at(-1), "https://remote-rpc.invalid/rpc");
    });
  } finally {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    if (previousSubmit === undefined) delete process.env.KOHAKU_SUBMIT_RPC_URL;
    else process.env.KOHAKU_SUBMIT_RPC_URL = previousSubmit;
    if (previousWithoutTor === undefined) delete process.env.KOHAKU_WITHOUT_TOR;
    else process.env.KOHAKU_WITHOUT_TOR = previousWithoutTor;
    rmSync(walletDir, { recursive: true, force: true });
  }
});
