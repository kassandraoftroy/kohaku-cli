# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Added

- Warn before Railgun unshields and private transfers that the paymaster fee exposes the payer's viewing public key, which makes those payments linkable ([kohaku-rs#214](https://github.com/ethereum/kohaku-rs/issues/214)).

## [0.1.12] - 2026-12-07

### Changed

- Bump the CLI to `0.1.12`; SDK and dependency versions are unchanged.

### Fixed

- Send ENS reads and signed transaction submissions directly to explicitly configured loopback RPC endpoints, including local nodes used for classic relayer discovery. Remote RPC endpoints and offchain ENS gateways retain their Tor routing, with no automatic fallback between local and remote endpoints.
- Report the effective `fetch-sync-cache` route in both human and JSON output when Tor is disabled through `KOHAKU_WITHOUT_TOR`, `--without-tor`, or an inherited opt-out.

## [0.1.11] - 2026-11-26

### Added

- `unshield --protocol tornado --exit-mode relayer` offers an explicit traditional TORN relayer exit for one original-pool note. It displays the proof-bound fee and recipient net, submits over Tor, and confirms the exact pool withdrawal against a successful receipt before reporting completion. It rejects extended denominations, multi-note exits, tail calls, private transfers, and `--amount-max`. Paymaster remains the default; uncertain submissions never automatically switch routes.
- Separate plain-transaction submission endpoints: PublicNode for Ethereum mainnet and Sepolia, overridden by `KOHAKU_SUBMIT_RPC_URL`. Signed transactions are sent once over Tor after checking the endpoint's chain. An uncertain response retains the deterministic transaction hash for reconciliation.

### Fixed

- Apply classic relayer selection locally in the CLI: use the mainnet 0.33–0.53% quadratic fee weights (0.01–0.30% on other chains), draw randomly by stake and fee instead of choosing the cheapest quote, and require a freshly checked minimum stake of 500 TORN. Cheaper-than-minimum fees retain full stake weight. Quote the network fee using `(base fee + max(priority fee, 3 gwei)) × 550,000`. Native SDK proof preparation, token-price validation, and the total-fee cap remain in place; upstream packages are unchanged.
- Route all name lookups through Tor, including resolver RPC calls, ENS offchain gateways, name-management queries, uncached profiles, stealth resolution, standalone `export-private-key` name resolution, and Tornado relayer ENS discovery inside the SDK worker. These routes bypass the configured read RPC's clearnet hostname exemption and fail closed on Tor errors. Preserve `--without-tor` / `KOHAKU_WITHOUT_TOR=1` opt-outs across worker callbacks; ordinary chain reads remain on the existing route.
- Plain EOA transactions no longer send signed bytes to the configured read RPC. Nonce/gas queries, simulations, and receipt reads retain the configured read RPC; the separate submit route bypasses its clearnet hostname exemption. CLI version is `0.1.11`; private-protocol dependencies remain pinned to their existing versions.

## [0.1.10] - 2026-11-24

### Changed

- Bump the CLI to `0.1.10`. Update Tornado Cash to `0.1.0-alpha.40` and Privacy Pools v1 to `0.1.0-alpha.41`, plus their shared plugin API to `0.0.1-alpha.20` and the Saga client to `0.4.0`. Railgun remains on `kohaku-rg-js-wrapper@0.0.3`.
- Tornado and Privacy Pools syncs track finalized blocks and rescan the unfinalized tail. Existing state rewinds 7,200 blocks once; Tornado verifies pool roots and leaf counts at the scanned head and reports incomplete pool syncs as errors. RPC endpoints must support the `finalized` block tag and historical contract reads. Existing keys, note derivation, and imported Tornado notes remain compatible.
- Paymaster broadcasts use the SDK's hardened signed-operation, lookup, receipt, and stale-nonce checks through the Tor-aware host network, retaining activity records and the acceptance/confirmation split. Withdrawal gas estimation uses the SDK's non-executable simulation payloads and requires a bundler supporting state overrides; execution-phase withdrawals require successful estimation.

### Fixed

- Tornado SDK alpha.40 natively preserves leading zeros in pool addresses during verifier lookups for gas estimation, fixing RPC `Invalid params` errors for affected withdrawals, including Sepolia 0.1 + 0.01 ETH batches.
- Preserve SDK allowance resets when aggregating ERC-20 shield approvals, so leftover USDT allowances do not block deposits.
- Match Tornado's exact note-combination selection across amount validation, executor sizing, pool preflight, private transfers, and nearby-amount suggestions. For example, four 0.03 ETH notes can fund a 0.12 ETH withdrawal even when a 0.1 ETH note is also available.
- Filter Privacy Pools Saga events by the requested contract before counting leaves, keeping mixed-contract streams from shifting Merkle leaf indexes.
- Keep Privacy Pools withdrawals to custom recipients single-note when exact-output fee repricing changes note selection; only a wallet-controlled executor can expand into a batch.
- Preserve Tornado's durable signature nonce reservations across the CLI's pool and batch allocation. Pending and partially submitted plans do not reuse commitments, and discovery checks reserved nonces beyond its usual gap. Shield preparation and balances use the same signature-state namespace.

## [0.1.9] - 2026-11-14

### Added

- `npm run diagnose:tornado` reports runtime, CPU, memory, Linux pressure/quota information, and cold/warm MiMC tree timings using the installed Tornado SDK's Node backend. It checks parallel/single-threaded roots against each other using synthetic leaves, without wallets, RPC, or network access. Each benchmark has a timeout.
- `transfer --from <public-sender> --to railgun|privacy-pools|tornado` runs the existing shield flow, including wallet/stealth selectors, names, external sender keys via hidden interactive prompt or `--sender-priv`, max amounts, and Tornado pool and batching options. Railgun and Privacy Pools accept arbitrary amounts within token precision and protocol limits. Tornado ETH amounts must pack exactly into 0.01 ETH multiples by default (0.1 with classic pools); ERC-20 amounts follow pool denominations. Protocol-to-protocol transfers and shield-incompatible flags fail before preparation.

### Fixed

- Restore missing platform-specific optional Rollup and esbuild packages in the lockfile, including Linux x64 GNU, while retaining every existing dependency version. Ubuntu installs no longer need to delete the lockfile to resolve these native build helpers. `npm run check:platform-lock` detects missing variants before they reach another machine.

### Changed

- Bump the CLI to `0.1.9`. CI checks native-package lockfile coverage and runs installation, build, launcher, and Tornado Merkle-worker smoke checks on Ubuntu and macOS, alongside the existing typecheck and test suite.
- Update Privacy Pools v1 to `0.1.0-alpha.40` and Tornado Cash to `0.1.0-alpha.37`.
- Privacy Pools v1 rebuilds its protocol cache once after upgrading, using the new SDK state format. Legacy and signature notes share public chain state while keeping separate secrets. Mainnet reuses Saga history (including installed public sync snapshots); Sepolia resyncs from RPC instead of the retired bundled state. Existing wallet keys and notes remain recoverable; the first sync can take longer.
- Paymaster SDK `broadcast()` now means the bundler accepted the UserOperation; `.wait()` confirms that it mined successfully. The CLI waits before reporting success or saving a fresh recipient, retains submitted hashes when confirmation is uncertain, and fails on reverted operations.

## [0.1.8] - 2026-11-07

### Changed

- Single-note Tornado withdrawals to custom recipients use the SDK's default recoverable note-derived executor, shown as temporary without tracking or reserving a public account, and pay the recipient and gas refund directly. Wallet-owned recipients still act as their own executor; custom multi-note withdrawals retain a reserved recoverable executor.
- Update the Tornado Cash SDK to `0.1.0-alpha.36` and Privacy Pools SDK to `0.1.0-alpha.38`.

### Fixed

- Reject prepared Tornado withdrawals using a temporary executor unless they contain exactly one direct payout to the requested recipient with no execution calls or execution gas. Fallback gas warnings and fee previews reflect the prepared payout and refund destination.

## [0.1.7] - 2026-11-06

### Fixed

- Tornado unshields to custom addresses use the next unused public HD account as the EIP-7702 executor instead of the SDK's note-derived account. The executor is saved before preparation, so gas refunds and funds left after execution failures appear in normal `balances`. Dry runs, cancelled preparations, and failed attempts also reserve that account index.

### Changed

- Custom-address Tornado unshields can combine multiple notes in one paymaster UserOp using the reserved wallet executor. User tail calls still require a stored wallet recipient.
- Tornado confirmations and JSON output identify the executor and refund recipient; custom-address withdrawals also show the executor's public account index.

## [0.1.6] - 2026-11-06

### Fixed

- Fix Railgun sync failures when an indexer response exceeds the live cache's 8 MiB limit by keeping the wallet's response stream readable after caching stops.

## [0.1.5] - 2026-11-04

### Fixed

- Tornado shield packings allocate distinct signature nonces across the complete plan, including different pools and transaction batches. Pool-local SDK preparations previously reused the same starting nonce.
- Tornado and Privacy Pools shields refresh complete protocol history and check each proposed note index against deposits and spent nullifiers across pools, including other assets, excluded Tornado denominations, and notes submitted outside the CLI. Spent notes still consume their index. Tornado nonces and Privacy Pools deposit indexes have separate sequences per protocol and chain; existing note derivation and recovery remain unchanged.
- Shield preparation stops when freshness cannot be verified through the chain head sampled before the refresh, including when one Tornado pool's sync failed. Existing Tornado notes sharing a nonce across pools remain discoverable and independently spendable; the uniqueness rule applies only to new shield plans.

## [0.1.4] - 2026-11-04

### Added

- `private-transfer` and `transfer --from <protocol>` support `--amount-max` and interactive `max` for Railgun, Privacy Pools, and Tornado. Maximum recipient amounts reserve the relevant protocol and gas fees, including forwarding costs for public recipients and private WETH gas payment for Railgun `0zk` transfers. Legacy and signature-derived notes remain separate.

### Changed

- Replace `--from-priv` with `--sender-priv <key>` on `shield`, `transfer`, `transact-raw`, and `ragequit`. The new option accepts an external sender's private key, validates that it matches the selected address, and does not save it. When no stored key exists, interactive broadcasts prompt with hidden input and non-interactive broadcasts require the option. Unsaved HD indexes are derived from the wallet seed automatically.
- Interactive shields and public transfers identify the selected sender and its balance before asking for an amount. External senders can also use max amounts. Private transfers show token balances, spendable amounts, and estimated maximum recipient amounts across all protocols and both Railgun recipient types; Railgun also shows private WETH available for gas.

### Fixed

- Single-transaction public ETH max transfers use the same gas limit and EIP-1559 fee caps for amount sizing, confirmation, and signing, preventing a later fee estimate from exceeding the reserved balance. Preparation refreshes the sender balance and estimates recipient execution gas with headroom.
- Privacy Pools max unshields without custom tail calls spend the approved gross balance and let the SDK deduct its final paymaster fee, avoiding insufficient-note failures caused by sizing a net amount from an earlier fee quote.
- Railgun balances remain visible when history sync succeeds but POI/TXID refresh fails. Human output shows `[ERR: POI data missing]`, JSON and cached views retain the error, and affected funds remain unavailable for spending until POI refresh succeeds. History-sync failures still surface as errors.

## [0.1.3] - 2026-11-03

### Changed

- Railgun uses `kohaku-rg-js-wrapper` `0.0.3`, pinned to kohaku-rs `be8862740832a7bac9325270c5b8f8066e32e1d5`. Wallet hashing, tree restoration and proving run in a worker; network requests and encrypted persistence remain controlled by the CLI. Checkpoints retain computed Merkle nodes, with a one-time rebuild for older checkpoints.
- Railgun catches up history in bounded windows and refreshes PPOI/TXIDs once afterward. Larger history windows, asynchronous checkpoint compression and skipping unchanged writes reduce repeated checkpoint work. PPOI validation, historical missing-proof recovery and save-before-return behavior are retained.
- Balances sync independent private protocols concurrently while keeping each protocol's legacy and signature writes ordered. Privacy Pools verbose note reads reuse the balance sync.
- `balances` can reuse successful encrypted private balance checks for up to one minute, displays their age, and includes `private_balance_freshness` in JSON. `--refresh` forces a new check. Wallet identity, protocol storage and operation activity changes invalidate cached views; spending flows do not use them. When every requested private view is recent, the command skips private wallet initialization and Tor bootstrap.
- Public snapshot indexes and file integrity checks are reused only while their files remain unchanged. Railgun snapshot pagination avoids repeated full sorting. Complete PPOI leaf pages and confirmed historical indexer responses fetched live are shared across wallets in `sync-cache-v2/live`, capped at 256 MiB. Heads, the recent indexer tip, incomplete PPOI pages, root validation, status and submissions remain live.
- Sync progress shows stable phases and cached PPOI leaf progress, with fewer redraws and shorter remaining-time estimates. Estimates count down between updates and report when work takes longer than expected. Completed history bars are hidden during later phases.
- Tornado shield confirmations omit the pool contract address listing.

## [0.1.2] - 2026-11-02

### Fixed

- Successful Tornado shields using the packing and batch flow now finish with Etherscan links for every transaction and `✔ Shield flow completed.`, including single-transaction plans. Sepolia shields link to Sepolia Etherscan.

## [0.1.1] - 2026-11-02

### Changed

- Tornado Cash SDK to `0.1.0-alpha.34` and Privacy Pools SDK to `0.1.0-alpha.37`.

### Fixed

- Tornado balances, shields, and ERC-4337 paymaster withdrawals no longer query traditional TORN-staked relayers, avoiding failures caused by unrelated ENS records. Traditional relayer withdrawals discover relayers on demand and isolate broken ENS URL lookups so one invalid entry cannot block the other relayers. Failed relayer reads retain their sync cursor for retry.

## [0.1.0] - 2026-11-01

First minor version release; no functional changes from 0.0.18.

## [0.0.18] - 2026-11-01

### Added

- `fetch-sync-cache` installs a mainnet v2 snapshot for Railgun history, historical PPOI list leaves, and Tornado and Privacy Pools Saga data under `<dataDir>/sync-cache-v2`. Downloads verify file sizes and SHA-256 hashes, resume after interruption, and activate only after every file verifies. PPOI Merkle-root validation, TXID status, proof submission, and the growing list tip remain live. A first sync still works without the snapshot by fetching history live; Sepolia continues to use its existing sync path.
- Railgun private transfers to a `0zk` recipient stay inside Railgun, without an unshield or tail call. Both `private-transfer --protocol railgun` and `transfer --from railgun` use the ERC-4337 paymaster path; `eth` selects private WETH and the requested amount is delivered to the recipient.
- `balances --include railgun` shows the full wallet `0zk` address beneath the Railgun heading and includes `railgun_address` in non-interactive JSON output.

### Changed

- The v2 cache replaces v1 downloads for this CLI version. Existing `<dataDir>/public-sync-cache` data is left on disk but is no longer read. `clear-tor-cache --public-sync` removes both cache directories.
- Railgun activity entries record the sending `0zk` address and final `0x` or `0zk` recipient. Human output identifies the mined transaction as the bundle transaction and also shows the UserOp hash when available.

## [0.0.17] - 2026-10-31

### Added

- `transfer --from railgun`, `--from tornado`, and `--from privacy-pools` run the corresponding `private-transfer --protocol` flow. Public addresses, HD indexes, and stealth selectors retain the public transfer flow. Tornado's `--exclude-new-pools` option is available through the alias.

## [0.0.16] - 2026-10-31

### Changed

- Railgun uses `kohaku-rg-js-wrapper@0.0.2` and the Rust/WASM Railgun wallet in place of `@kohaku-eth/railgun`. Shields, unshields, tail calls, balance and note reads, and ERC-4337 paymaster submissions use the new adapter.
- Existing Railgun wallets rebuild their history into a separate encrypted checkpoint. The previous `rg-storage.json` is preserved, completed sync windows are saved for resumption, and first-sync progress shows the current Railgun work. Progress output for protocol syncs gives clearer early-stage status and task-level ETA estimates after enough samples.
- Railgun sync attempts to submit recoverable PPOI for past private transactions whose proofs are missing, reports pending and failed submissions, and refreshes status on later syncs. Notes still require valid PPOI before spending. The `KOHAKU_RAILGUN_FORCE_VALID_POI` status override was removed.

### Fixed

- Railgun unshield treasury-fee previews and maximum-withdrawable calculations use the protocol's inclusive rounding, avoiding a one-wei discrepancy for exact amounts.

## [0.0.15] - 2026-10-29

### Added

- Interactive Tornado shields put the fewest-note packing first, followed by explicit denomination exclusions prioritizing individual 3-style sizes, then combinations, before other denominations. Choices show note count, denominations used, and transaction count. Confirmation separates the count-by-denomination breakdown, pool addresses, and fee estimates with line breaks; JSON retains exact values. Repeatable `--exclude-denomination <amount>` excludes specific pool sizes in token units; `--exclude-new-pools` remains available. Non-interactive shields choose the fewest-note exact packing allowed by the exclusions.
- Tornado shields split into transactions of at most five deposit notes, with batching enabled by default. `--disallow-multiple-userops` rejects plans that need multiple transactions before preparing commitments. Approvals do not count as notes; every batch still requires estimation. Single native-note shields retain the EOA path.
- Multi-UserOp shields estimate the full plan before confirmation, then submit sequentially, waiting for each successful UserOp receipt and one on-chain confirmation before starting the next. Partial failures report confirmed/unconfirmed amounts and hashes with a failing exit status. Prepared calls and progress are encrypted under the wallet's `shield-runs` directory. Ambiguous submissions stop the sequence without automatically retrying.
- Invalid interactive Tornado unshield amounts offer the nearest valid lower/higher amounts from available notes, before fees, or another amount. Explicit amounts are never silently rounded. Suggestions respect derivation/pool restrictions and no longer inherit the shield note limit. Confirmation shows the amount forwarded after the prepared paymaster fee for standard unshields.

## [0.0.14] - 2026-10-28

### Changed

- Privacy Pools SDK to `0.1.0-alpha.35` and Tornado Cash SDK to `0.1.0-alpha.32`.
- Tornado preparation allows buffered estimates up to 250,000 gas for account verification and 2,000,000 for paymaster verification. Alpha.32's baseline-derived ceilings of 100,000 and 900,000 rejected a basic single-note EIP-7702 unshield at 204,422 and 1,535,324 respectively. These are ceilings, not fixed budgets; the SDK still estimates and rebuilds the fee, proof and signature. Other SDK gas bounds remain in force.
- Tornado unshields honor the SDK's final gas-estimation status instead of requiring a second estimate. Standard unshields may use the SDK's explicit conservative fallback after eligible estimation availability failures, with a warning before broadcast and `gasEstimation` in JSON. User tail calls, including private transfers, still require successful SDK estimation. Older payloads without metadata retain the CLI gas preflight.
- Tornado fee previews and private-transfer leftover calculations use the fee committed in the prepared proof, including token fees and fallback budgets. Confirmation identifies the actual EIP-7702 executor even for single-note withdrawals, and explains where unused-gas refunds remain. A prepared fee that leaves too little for a private transfer stops before broadcast.
- Privacy Pools historical sync accepts Saga 0.3's record API and rejects derived entity records where raw pool logs are required.

## [0.0.13] - 2026-10-28

### Changed

- Tornado shields reject packings of six or more deposit notes before preparing commitments, with smaller-amount suggestions. The five-note limit respects `--exclude-new-pools` and excludes approval calls.
- Tornado unshields show usable whole-note amount examples per derivation scheme and preflight final signed gas budgets before confirmation. Bundler estimation failures and insufficient gas stop before broadcast instead of submitting SDK fallback limits.
- Tornado shields check every call from the plugin against the installed SDK's static `TornadoInstances` catalog intersected with its paymaster support before anything is signed or estimated. Each deposit must be `deposit(bytes32)` to a catalog pool for the asset, with the pool's value. Each approve must be on the asset's token, to a pool the shield deposits into, for exactly those deposits. The deposits must add up to the requested amount. The confirm prompt now lists the destination pools. Pools without SDK paymaster support, including cDAI, are excluded from both shields and unshields. New denominations are included by default; `--exclude-new-pools` also restricts this call validation.

## [0.0.12] - 2026-10-25

### Added

- Extended Tornado ETH denominations enabled by default. `--exclude-new-pools` on shield, unshield, and private-transfer restricts packing and spending to classic pools while keeping complete pool sync and balances.
- Encrypted per-wallet CLI transaction history through `activity --wallet`, including submission status, transaction hashes, and UserOp hashes. Dry runs do not log activity.
- Privacy Pools `ragequit --label` for a full unapproved note exit signed by its original depositor.
- Tornado unshields and private transfers check every selected pool for SDK support, a deployed paymaster, and on-chain pool allowlisting before generating proofs. Unsupported pools produce a clear error.

### Changed

- Privacy Pools SDK to `0.1.0-alpha.33` and Tornado Cash SDK to `0.1.0-alpha.31`. Tornado uses the new direct-paymaster contracts on mainnet and Sepolia for all classic and extended pools; fee estimates match the new SDK gas budgets.
- EOA and UserOp broadcasts detect reverted receipts and retain their activity records.

## [0.0.11] - 2026-10-22

### Changed

- Sepolia Privacy Pools bundled state snapshot now includes chain history through block 11,954,218 (previously 10,460,265). First syncs on Sepolia start from that later tip.
- Sync progress is one bar per step when that step's size is known: saga chunks, RPC windows, and stealth blocks (`scanned/total`). A quiet stretch says still working while the elapsed clock keeps moving.

## [0.0.10] - 2026-10-21

### Changed

- `@kohaku-eth/tornado-cash` and `@kohaku-eth/privacy-pools` `0.1.0-alpha.27`. New Tornado and Privacy Pools shields use signature-derived secrets. Existing BIP-32 notes and imported Tornado note strings stay in their current storage and remain spendable. Balances show the combined total and, when it is non-zero, how much of that total is legacy. Notes and JSON omit derivation labels when the wallet has no legacy notes. An unshield or private transfer spends legacy notes when that scheme covers the amount, otherwise signature notes, and warns only when legacy notes are spent. It errors when neither covers it. One withdrawal never mixes the two. `--amount-max` is the larger single-scheme amount.
- Privacy Pools paymaster unshields pass a wallet delegation path (`--next`, a stored public HD account, or a stored stealth account), the same way Tornado does. The stealth sentinel path stays in the keystore for both protocols.
- Railgun, Tornado, and Privacy Pools proving circuits install with the CLI via the `kohaku-artifacts` package. Prove and unshield read that package and do not download circuits. `fetch-artifacts` is removed.
- `--next` and private-transfer skip a public HD index that already has a nonce, balance, or code. That index is saved in the wallet and the cursor advances. The unused account is still persisted only after a successful broadcast. `balances` checks the next two unstored indexes the same way and includes any it saves.

## [0.0.9] - 2026-10-19

### Added

- `KOHAKU_RAILGUN_FORCE_VALID_POI=1` rewrites PPOI `Missing` statuses to `Valid` in the fetch layer so a Railgun note whose POI submit never landed can still be spent. Off by default. The contract does not consult PPOI; this only lifts the client-side filter.

### Changed

- `@kohaku-eth/privacy-pools` `0.1.0-alpha.26` (faster proving). The plugin keeps the legacy BIP-32 `SecretManager`. The SDK's signature-derived secrets are not used, so existing notes stay spendable.

## [0.0.8] — 2026-10-15

### Added

- `private-transfer` unshields through a fresh public account and tail-calls an exact ETH or token transfer to `--to` on Tornado, Railgun, and Privacy Pools. Tornado unshields the smallest set of notes that covers the transfer plus the paymaster fee (a 0.1 ETH transfer from 0.1 notes unshields 0.2) and leaves the remainder on the fresh account. Railgun and Privacy Pools unshield the exact transfer amount, with fees taken from the private balance. Privacy Pools uses the fresh account as the EIP-7702 delegate and refund recipient, so unused-gas change does not go to `--to`.
- Privacy Pools circuit downloads (`raw.githubusercontent.com/.../packages/circuits/...`) are rewritten to `<KOHAKU_ARTIFACTS_BASE_URL>/privacy-pools/` and cached under `proving-artifacts`, same as Railgun and Tornado. Pre-warm with `fetch-artifacts --privacy-pools`.

## [0.0.7] — 2026-10-14

### Changed

- Privacy Pools unshield is an ERC-4337 paymaster user operation. The typed amount is the net the recipient receives; the paymaster fee is paid from the private balance. Approved notes are spent largest first, and further notes run as execution-phase withdrawals. `--tail-calls` and multi-note withdrawals use `--to` as the EIP-7702 account (`--next`, a stored public HD account, or a stored stealth account). That account runs the tail calls and keeps any change. A custom `--to` is only allowed for a single-note unshield with no `--tail-calls`. Sepolia unshield fails until a paymaster adapter is configured; shield and `balances` still work there. Withdrawals are no longer sent through fastrelay.
- Privacy Pools shield accepts any asset the entrypoint has a pool for, rejects deposits below that pool's minimum, and shows the vetting fee in the shield preview.
- `@kohaku-eth/privacy-pools` `0.0.2-alpha.24`, `@kohaku-eth/tornado-cash` `0.0.2-alpha.25`, `@kohaku-eth/plugins` `0.0.1-alpha.17`.
- Privacy Pools mainnet sync reads history from the saga CDN and uses `eth_getLogs` only for the tip past that coverage. The bundled mainnet state snapshot is no longer seeded. Sepolia has no Privacy Pools saga stream, so it keeps the bundled snapshot and syncs the tip from logs.

## [0.0.6] — 2026-10-06

### Added

- add `list-wallets --format json-v1`, an opt-in versioned discovery schema with network, numeric chain ID, and CAIP-2 chain ID. The existing `--non-interactive` JSON shape remains unchanged.
- add explicit `--password-file` support to every command that unlocks a wallet, and `--mnemonic-file` to `create-wallet --import`. These POSIX inputs are mutually exclusive with their literal counterparts and require owner-only, regular, non-symlink files; they fail closed on Windows where ACLs are not validated.

### Changed

- Public Ethereum RPC client (`makePublicClient`) uses viem HTTP JSON-RPC batching by default, so concurrent reads share HTTP round-trips against any compliant node.
- Public Ethereum RPC HTTP timeout raised from viem's default 10s to 180s so large batched POSTs (e.g. `balances` against slow PIR RPC) do not abort mid-batch.
- `balances` loads public ETH + ERC-20 balances (and unknown token meta) concurrently so independent state reads pack into batched JSON-RPC POSTs.

### Fixed

- `transact-raw --from` now accepts stealth selectors (`s0` / `stealth:0`) like `shield` and `transfer` do. It previously sent them to ENS/GNS/WNS resolution and failed with `"s0" is not a valid Ethereum address`, even though the sender resolver behind it already supported them.

## [0.0.5] — 2026-08-29

### Added

- add `--skip-sim` flag on `shield` dry-runs so counterfactual (unfunded) senders still print call payloads. Cannot be combined with `--broadcast` (we always do simulation on broadcast).
- add `--amount-max` flag on `shield`: spend the account's maximum (ETH minus estimated gas; ERC-20 full balance).
- Default Sepolia token list includes DAI (`0xFF34B3d4Aee8ddCd6F9AFFFB6Fe49bD371b8a357`).

### Changed

- Privacy-protocol sync progress logs: omit confusing request counts (timer + phase only). Stealth scan now shows `scanned/total` blocks on the progress log.

### Fixed

- fix `balances --verbose` to no longer sync privacy protocols twice unnecessarily.
- `shield` and `unshield` keep a live progress timer during protocol sync (including Railgun WASM), matching `balances`.
- the `--from` flag on `shield` correctly supports `<stealth address>` or `sN` (stealth address by index)

## [0.0.4] — 2026-08-25

### Added

- `fetch-sync-cache` command to prefetch the public sync snapshot (Railgun Subsquid and Tornado saga HTTP pages) so later `balances` / `shield` / `unshield` syncs can start from disk instead of the network.
- `--tail-calls` on ERC-20 (non-ETH) unshields for Tornado and Railgun.
- `--tail-calls` when unshielding to a stored stealth address (`sN`).

### Changed

- Protocol syncs are substantially faster, using the public-sync cache and tighter log-range work.
- Sync progress is much easier to follow: live spinner updates and clearer logs during first-time and catch-up syncs.

### Fixed

- Unshielding to a custom / ephemeral recipient (`--to` an address that is not a stored HD account) no longer fails or mis-routes funds.
