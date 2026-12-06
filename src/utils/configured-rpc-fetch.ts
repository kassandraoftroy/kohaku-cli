import { isLoopbackRpcUrl, kohakuLoopbackFetch, kohakuPrivateFetch } from "./tor.js";

/** Local exceptions apply only to this explicitly configured RPC, never gateways. */
export function configuredRpcFetch(rpcUrl: string, privateFetch: typeof fetch = kohakuPrivateFetch): typeof fetch {
  if (!isLoopbackRpcUrl(rpcUrl)) return privateFetch;
  const configured = new URL(rpcUrl).href;
  return (input, init) => {
    const requested = input instanceof Request ? input.url : String(input);
    if (new URL(requested).href !== configured) {
      throw new Error("The local RPC transport cannot send to another URL.");
    }
    return kohakuLoopbackFetch(input, init);
  };
}
