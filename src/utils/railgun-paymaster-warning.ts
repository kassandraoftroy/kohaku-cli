import { log } from "@clack/prompts";

/** Remove once `kohaku-rg-js-wrapper` has the fix for ethereum/kohaku-rs#214. */
export const RAILGUN_PAYMASTER_WARNING =
  "Railgun paymaster fees expose your viewing public key on-chain, so anyone can link these payments to each other. See https://github.com/ethereum/kohaku-rs/issues/214";

/** Non-interactive output is JSON on stdout, so the warning goes to stderr there. */
export function warnRailgunPaymaster(quiet: boolean): void {
  if (quiet) console.error(RAILGUN_PAYMASTER_WARNING);
  else log.warn(RAILGUN_PAYMASTER_WARNING);
}
