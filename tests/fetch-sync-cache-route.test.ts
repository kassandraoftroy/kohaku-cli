import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Command } from "commander";
import { registerFetchSyncCacheCommand } from "../src/commands/fetch-sync-cache.js";
import { getPublicSyncCacheDataDir, setPublicSyncCacheDataDir } from "../src/utils/public-sync-cache.js";
import { localSyncCacheV2Manifest } from "../src/utils/sync-cache-v2.js";
import { withTor } from "../src/utils/tor.js";
import { withFakeTor } from "./helpers/fake-tor.js";

test("fetch-sync-cache reports the selected route for environment, flag and inherited opt-outs", async () => {
  const root = mkdtempSync(join(tmpdir(), "kohaku-cache-route-"));
  const baseUrl = "https://cache-route.invalid/snapshot";
  const bytes = Buffer.from("{}");
  const manifest = {
    version: 2,
    createdAt: "2026-12-07T00:00:00.000Z",
    release: "route-test",
    files: ["saga", "railgun", "ppoi"].map(protocol => ({
      path: protocol + "/index.json", bytes: bytes.length,
      sha256: createHash("sha256").update(bytes).digest("hex"),
    })),
    sources: { sagaMainnet: "saga", railgunMainnet: "railgun", ppoiMainnet: "ppoi" },
  };
  const originalFetch = globalThis.fetch;
  const originalLog = console.log;
  const originalError = console.error;
  const originalWithoutTor = process.env.KOHAKU_WITHOUT_TOR;
  const originalBaseUrl = process.env.KOHAKU_SYNC_CACHE_BASE_URL;
  const originalExit = process.exitCode;
  const originalDataDir = getPublicSyncCacheDataDir();
  const output: string[] = [];
  const errors: string[] = [];
  const requests: string[] = [];
  let bootstraps = 0;
  process.env.KOHAKU_SYNC_CACHE_BASE_URL = baseUrl;
  console.log = (...args) => { output.push(args.map(String).join(" ")); };
  console.error = (...args) => { errors.push(args.map(String).join(" ")); };
  const respond = (url: string, via: string) => {
    requests.push(via);
    if (url === baseUrl + "/manifest.json") return Response.json(manifest);
    assert.ok(manifest.files.some(file => url === baseUrl + "/" + file.path), "unexpected fixture URL " + url);
    return new Response(bytes);
  };
  globalThis.fetch = async input => respond(String(input), "clearnet");
  const cases = [
    { env: undefined, expected: "tor", human: false },
    { env: "1", expected: "clearnet", human: false },
    { env: " TRUE ", expected: "clearnet", human: false },
    { env: "yes", expected: "clearnet", human: false },
    { env: "0", expected: "tor", human: false },
    { env: undefined, flag: true, expected: "clearnet", human: false },
    { env: undefined, inherited: true, expected: "clearnet", human: false },
    { env: "1", expected: "clearnet", human: true },
    { env: undefined, expected: "tor", human: true },
  ];
  try {
    await withFakeTor(async url => respond(url, "tor"), async () => {
      for (const [index, fixture] of cases.entries()) {
        if (fixture.env === undefined) delete process.env.KOHAKU_WITHOUT_TOR;
        else process.env.KOHAKU_WITHOUT_TOR = fixture.env;
        const dataDir = join(root, String(index));
        output.length = 0;
        errors.length = 0;
        requests.length = 0;
        const previousBootstraps = bootstraps;
        const program = new Command();
        registerFetchSyncCacheCommand(program);
        const args = ["fetch-sync-cache", "--dataDir", dataDir];
        if (!fixture.human) args.push("--non-interactive");
        if (fixture.flag) args.push("--without-tor");
        const run = () => program.parseAsync(args, { from: "user" }).then(() => {});
        if (fixture.inherited) await withTor(false, {}, run);
        else await run();
        assert.equal(process.exitCode, originalExit, errors.join("\n"));
        assert.equal(localSyncCacheV2Manifest(dataDir)?.release, manifest.release, "downloads must still verify and install");
        assert.ok(requests.length >= 2, "fixture should perform manifest and chunk downloads");
        assert.ok(requests.every(route => route === fixture.expected), "actual network route must match the reported route");
        assert.equal(bootstraps > previousBootstraps, fixture.expected === "tor");
        if (fixture.human) {
          assert.ok(errors.some(line => line.includes("Route: " + (fixture.expected === "tor" ? "Tor" : "clearnet"))));
        } else {
          assert.equal(JSON.parse(output[0]!).via, fixture.expected);
        }
      }
    }, async () => { bootstraps++; });
  } finally {
    console.log = originalLog;
    console.error = originalError;
    globalThis.fetch = originalFetch;
    process.exitCode = originalExit;
    setPublicSyncCacheDataDir(originalDataDir);
    if (originalWithoutTor === undefined) delete process.env.KOHAKU_WITHOUT_TOR;
    else process.env.KOHAKU_WITHOUT_TOR = originalWithoutTor;
    if (originalBaseUrl === undefined) delete process.env.KOHAKU_SYNC_CACHE_BASE_URL;
    else process.env.KOHAKU_SYNC_CACHE_BASE_URL = originalBaseUrl;
    rmSync(root, { recursive: true, force: true });
  }
});
