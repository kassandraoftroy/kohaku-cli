import { privateTransferBalanceSummary } from "../lib/private-transfer-balance.js";
import { preflightTornadoUnshield } from "../utils/tornado-unshield-preflight.js";
import type { PaymasterGasEstimation } from "@kohaku-eth/tornado-cash";
import { tornadoPreparedFee, tornadoPreparedSender, tornadoPreparedRefundRecipient, assertTornadoPreparedExecutor, assertTornadoPreparedDirectWithdrawal, tornadoEstimationWarning } from "../utils/tornado-prepared-unshield.js";
import { tornadoUnavailableAmountMessage, tornadoNearestAmounts, tornadoAlternativeLabel } from "../utils/tornado-operation-limits.js";
import { setRailgunActivityParticipants, startActivityLog } from "../utils/activity-log.js";
import { confirm, input, select } from "@inquirer/prompts";
import { log, spinner } from "@clack/prompts";
import chalk from "chalk";
import type { AssetAmount } from "@kohaku-eth/plugins";
import type { Command } from "commander";
import type { RailgunAddress } from "kohaku-rg-js-wrapper";
import { formatUnits, getAddress, isAddress, parseUnits } from "viem";

import { makeHost } from "../host/makeHost";
import type { RailgunAdapter } from "../lib/railgun-adapter.js";
import {
  exactTransferTailCall,
  planNonTornadoPrivateTransfer,
  resolveTornadoPrivateTransferCover,
  tornadoPrivateTransferMaxAmount,
} from "../lib/private-transfer.js";
import {
  prepareProtocolUnshield,
  privacyPoolsPreparedFee,
  privacyPoolsPreparedSender,
} from "../lib/privacy-pools-unshield.js";
import {
  broadcastPreparedPrivateOp,
  extractUnshieldExplorerHash,
  maxUnshieldAmountHint,
  parseUnshieldAmount,
} from "../lib/unshield-flow.js";
import { cliOptions, passwordFileOption } from "../utils/cli-command-options";
import { cliError, cliErrorFromCaught } from "../utils/cli-errors";
import {
  buildFeePreview,
  feeConfirmLine,
  formatFeeAmount,
  printFeePreview,
  type FeePreview,
} from "../utils/fee-preview.js";
import { looksLikeName, resolveAddressOrName } from "../utils/resolve-name.js";
import {
  logCliJson,
  manageSpinner,
  quietNonInteractive,
  runQuietSpinner,
} from "../utils/cli-quiet";
import { readSeedKeystore } from "../utils/mnemonic";
import { isAddressUsed } from "../utils/address-used.js";
import {
  findPublicAccountByAddress,
  makePublicAccountsStorage,
  publicAccountDerivationPath,
  selectNextUnusedPublicAccount,
} from "../utils/public-accounts";
import { stealthDelegatorPath } from "../lib/stealth/constants.js";
import {
  formatStealthSelector,
  makeStealthAccountsStorage,
  parseStealthIndex,
} from "../lib/stealth/storage.js";
import {
  assertPrivacyPoolsUnshieldSupported,
  privacyPoolsApprovedNotes,
  privacyPoolsAssetAddress,
  privacyPoolsFeeWei,
  privacyPoolsRequiredGas,
  privacyPoolsSchemeCovers,
  quotePrivacyPoolsPaymasterFeeInToken,
} from "../utils/privacy-pools-paymaster.js";
import {
  assertTornadoPaymasterConfigured,
  countTornadoWithdrawals,
  listTornadoUnspentNotes,
  TornadoCoverError,
  assertRailgunExternalRecipientAllowed,
  configureRailgunForUnshield,
  createSchemedPlugins,
  pluginIdForProtocol,
  tornadoSchemeCanCover,
  privateUnshieldAsset,
  resolveProtocolOption,
  SUPPORTED_PROTOCOLS_HELP,
  type UnshieldTailCall,
  type TornadoErc20TailForward,
  type SupportedProtocol,
} from "../utils/plugins";
import {
  assertTornadoPaymasterTokenSupported,
  assertTornadoUnshieldAmountForToken,
} from "../utils/tornado-pools.js";
import {
  computeRailgunMaxUnshieldAmount,
  estimateRailgunBundlerFeeWei,
  railgunTreasuryFee,
  isRailgunFeeToken,
  railgunUnshieldFeeBps,
} from "../utils/railgun-unshield-max.js";
import { warnRailgunPaymaster } from "../utils/railgun-paymaster-warning.js";
import {
  railgunTailFundAsset,
  resolveRailgunTailCallsGasEstimate,
} from "../utils/railgun-tail-gas.js";
import { fetchPimlicoMaxFeePerGas } from "../utils/pimlico-gas.js";
import {
  estimateTornadoPaymasterFee,
  padTornadoTailForwardFee,
  resolveTornadoPrepareMaxFeePerGas,
  tornadoWithdrawalCallGasLimit,
} from "../utils/tornado-paymaster-gas.js";
import { quoteTornadoPaymasterFeeInToken } from "../utils/tornado-paymaster-quote.js";
import {
  DEFAULT_DATA_DIR,
  getRpcChainIdMatchingWallet,
  makePublicClient,
  disposePublicClient,
  railgunPimlicoBundlerUrl,
  resolveRpcUrl,
} from "../utils/rpc";
import { withTor } from "../utils/tor.js";
import {
  runWithSyncProgress,
  syncPluginWithProgress,
} from "../utils/sync-progress.js";
import { isFirstProtocolSync } from "../utils/first-sync.js";
import { resolveTokenMeta } from "../utils/tokens-util";
import { resolveTornadoTailCallsGasEstimate } from "../utils/tornado-tail-gas.js";
import {
  assertPrivacyPoolsTailCallsHaveHdDelegator,
  privacyPoolsUnshieldConfirmExtraLines,
} from "../utils/privacy-pools-unshield-delegation.js";
import {
  assertTornadoTailCallsHaveHdDelegator,
  tornadoDelegationConfig,
  reserveTornadoUnshieldExecutor,
  type TornadoExecutorAccount,
  tornadoUnshieldConfirmExtraLines,
} from "../utils/tornado-unshield-delegation.js";
import { parseTailCalls } from "../utils/unshield-tail-calls.js";
import {
  broadcastClassicTornadoRelayerUnshield,
  classicTornadoRelayerPools,
  prepareClassicTornadoRelayerUnshield,
  resolveTornadoExitMode,
} from "../utils/tornado-relayer.js";
import {
  chooseDerivationScheme,
  largerSchemeCap,
  LEGACY_SPEND_WARNING,
  unshieldSchemeFailure,
  type NoteDerivation,
} from "../utils/derivation-scheme.js";
import {
  resolveWalletDir,
  resolveWalletNameOrPrompt,
  resolveWalletPassword,
} from "../utils/wallets-util";

export type UnshieldOpts = {
  protocol?: string;
  wallet?: string;
  password?: string;
  passwordFile?: string;
  to?: string;
  next?: boolean;
  token?: string;
  amountWei?: string;
  amountFormatted?: string;
  amountMax?: boolean;
  excludeNewPools?: boolean;
  exitMode?: string;
  rpcUrl?: string;
  nonInteractive?: boolean;
  broadcast?: boolean;
  withoutTor?: boolean;
  tailCalls?: string;
  dataDir?: string;
  /**
   * Unshield to a fresh account and tail-call an exact transfer of the typed
   * amount to `to`. `to` is the final recipient, not the EIP-7702 delegator.
   */
  privateTransfer?: boolean;
};

function etherscanTxUrl(chainId: bigint, txHash: string): string {
  const host = chainId === 11155111n ? "sepolia.etherscan.io" : "etherscan.io";
  return `https://${host}/tx/${txHash}`;
}

function as0xPrivateKey(priv: string): `0x${string}` {
  return (priv.startsWith("0x") ? priv : `0x${priv}`) as `0x${string}`;
}

/** Next fresh public account without advancing storage (persist after successful broadcast). */
function takeNextFreshPublicAccount(
  storage: ReturnType<typeof makePublicAccountsStorage>
): { address: string; priv: string; index: number } {
  return storage.peekNextAccounts(1)[0]!;
}

/** 7702 UserOp signer: recipient key when we have it, else an unused HD key. */
function railgunSmartAccountPrivateKey(
  recipientPriv: `0x${string}` | undefined,
  storage: ReturnType<typeof makePublicAccountsStorage>
): `0x${string}` {
  if (recipientPriv) return recipientPriv;
  return as0xPrivateKey(takeNextFreshPublicAccount(storage).priv);
}

function looksLikeRailgunRecipient(value: string): boolean {
  // The wrapper's WASM parser validates the full Bech32m address before proving.
  return value.toLowerCase().startsWith("0zk");
}

async function runRailgunInternalTransfer(args: {
  opts: UnshieldOpts;
  recipient: RailgunAddress;
  rpcUrl: string;
  walletDir: string;
  password: string;
  mnemonic: string;
  chainId: bigint;
  tokenMeta: Awaited<ReturnType<typeof resolveTokenMeta>>;
}): Promise<void> {
  const { opts, recipient, rpcUrl, walletDir, password, mnemonic, chainId, tokenMeta } = args;
  const quiet = quietNonInteractive(opts.nonInteractive);
  const spin = manageSpinner(spinner(), quiet);
  const feeNote = "ERC-4337 paymaster gas is paid from private Railgun WETH; no unshield occurs.";
  let rpcForHost: Awaited<ReturnType<typeof makePublicClient>> | undefined;
  try {
    const client = await makePublicClient(rpcUrl);
    rpcForHost = client;
    await withTor(!opts.withoutTor, {
      rpcUrl, walletDir, onStatus: (message) => spin.start(message),
    }, async () => {
      if (spin.active) spin.stop("Tor ready.");
      const host = await makeHost({
        rpc: client, rpcUrl, walletDir, password, mnemonic,
        pluginId: pluginIdForProtocol("railgun"), chainId,
      });
      const plugins = await createSchemedPlugins("railgun", host, chainId);
      const plugin = plugins.signature as RailgunAdapter;
      const publicStorage = makePublicAccountsStorage(walletDir, mnemonic, password);
      const { account: executor, skipped } = await selectNextUnusedPublicAccount(
        publicStorage, (address) => isAddressUsed(address, client),
      );
      for (const used of skipped) {
        log.warn(`Public account [${used.index}] ${used.address} was already used. Saved it and advanced to the next index.`);
      }
      plugin.configureSpend(
        as0xPrivateKey(executor.priv),
        railgunPimlicoBundlerUrl(chainId),
      );
      warnRailgunPaymaster(quiet);
      const from = plugin.wallet.address;
      setRailgunActivityParticipants(from, recipient);
      await runWithSyncProgress({
        source: "railgun",
        firstRun: isFirstProtocolSync(walletDir, "railgun"),
        onUpdate: quiet ? undefined : (message) => spin.start(message),
      }, () => syncPluginWithProgress(plugin, "railgun"));
      if (spin.active) spin.stop("Private state synced.");

      const balances = privateTransferBalanceSummary(await plugin.balance(), tokenMeta, chainId, "railgun");
      let gasReserve: bigint | undefined;
      try { gasReserve = estimateRailgunBundlerFeeWei(await fetchPimlicoMaxFeePerGas(railgunPimlicoBundlerUrl(chainId))); }
      catch { /* Explicit amounts can still use the SDK's live fee estimation. */ }
      const max = gasReserve === undefined ? undefined : balances.feeToken < gasReserve ? 0n :
        isRailgunFeeToken(tokenMeta, chainId) ? (balances.spendable > gasReserve ? balances.spendable - gasReserve : 0n) : balances.spendable;
      const symbol = tokenMeta.isEth ? "WETH" : tokenMeta.symbol;
      if (!quiet) {
        console.log(`Private source: Railgun ${from}`);
        console.log(`  ${symbol} balance: ${formatUnits(balances.total, tokenMeta.decimals)}; POI-verified spendable: ${formatUnits(balances.spendable, tokenMeta.decimals)}`);
        console.log(`  WETH available for fees: ${formatUnits(balances.feeToken, 18)}${max !== undefined ? `; max recipient amount: ${formatUnits(max, tokenMeta.decimals)} ${symbol}` : "; fee estimate unavailable"}`);
        if (plugin.poiError) console.log("  [ERR: POI data missing]");
      }

      let amountWei: bigint;
      if (opts.amountMax) {
        if (max === undefined) throw new Error("Cannot calculate max while bundler fee estimates are unavailable.");
        amountWei = max;
      }
      else if (opts.amountWei !== undefined) amountWei = BigInt(opts.amountWei);
      else if (opts.amountFormatted !== undefined) amountWei = parseUnits(opts.amountFormatted, tokenMeta.decimals);
      else {
        const raw = await input({
          message: `Private amount to send (${symbol}, spendable ${formatUnits(balances.spendable, tokenMeta.decimals)}, or "max"):`,
          validate: (value) => {
            try {
              if (value.trim().toLowerCase() === "max") return max !== undefined && max > 0n || "No max amount available after fees.";
              const parsed = parseUnits(value.trim(), tokenMeta.decimals);
              if (parsed > balances.spendable) return "Amount exceeds the POI-verified spendable balance.";
              return parsed > 0n || "Amount must be greater than zero.";
            } catch (error) {
              return error instanceof Error ? error.message : String(error);
            }
          },
        });
        amountWei = raw.trim().toLowerCase() === "max" ? max! : parseUnits(raw.trim(), tokenMeta.decimals);
      }
      if (amountWei <= 0n) {
        cliError("Amount must be greater than zero.");
        return;
      }
      if (plugin.poiError) throw new Error(`Railgun POI data missing: ${plugin.poiError}`);
      if (amountWei > balances.spendable) throw new Error("Amount exceeds the POI-verified spendable balance.");
      const asset = privateUnshieldAsset("railgun", chainId, tokenMeta, amountWei);
      const privateOp = await runQuietSpinner(
        quiet, spin,
        { start: "Building Railgun internal transfer (proof + 4337 paymaster)", failure: "Prepare failed." },
        () => plugin.prepareTransfer(asset, recipient),
        () => "Railgun internal transfer prepared.",
      );
      const amountLabel = `${formatUnits(amountWei, tokenMeta.decimals)} ${symbol}`;
      const fields = {
        protocol: "railgun" as const,
        from,
        to: recipient,
        executor: executor.address,
        token: symbol,
        transferAmountWei: amountWei.toString(),
        transferAmountFormatted: formatUnits(amountWei, tokenMeta.decimals),
        feeNote,
      };
      if (!opts.broadcast) {
        if (opts.nonInteractive) logCliJson({ mode: "prepare", ...fields, privateOperation: privateOp });
        else {
          console.log(chalk.bold("Prepared Railgun internal transfer (not broadcast)"));
          console.log(`  From: ${from}\n  To: ${recipient}\n  4337 executor: ${executor.address}\n  Amount: ${amountLabel}`);
          console.log(chalk.dim(`  ${feeNote}`));
          console.log(chalk.bold("JSON (pipe or save for tooling):"));
          logCliJson({ ...fields, privateOperation: privateOp }, 2);
          console.log(chalk.green("✔ Private transfer dry run complete."));
        }
        return;
      }
      if (!opts.nonInteractive) {
        const ok = await confirm({
          message: `Broadcast this Railgun internal transfer via ERC-4337?\n` +
            `  From: ${from}\n  To: ${recipient}\n  4337 executor: ${executor.address}\n  Amount: ${amountLabel}\n` +
            `  ${feeNote}\nThis submits the operation to the network and may be irreversible.`,
          default: false,
        });
        if (!ok) {
          log.warn("Cancelled.");
          process.exitCode = 1;
          return;
        }
      }
      const relay = await runQuietSpinner(
        quiet, spin,
        { start: "Broadcasting Railgun internal transfer", failure: "Broadcast failed." },
        () => broadcastPreparedPrivateOp("railgun", host, plugin, privateOp, chainId),
        () => "Railgun internal transfer broadcast complete.",
      );
      publicStorage.addNextAccounts(1);
      const explorerHash = extractUnshieldExplorerHash(relay);
      if (opts.nonInteractive) {
        logCliJson({
          mode: "broadcast", ...fields, relay,
          explorerHash, explorerUrl: explorerHash ? etherscanTxUrl(chainId, explorerHash) : null,
        });
      } else {
        console.log(chalk.green("✔ Railgun internal transfer completed."));
        console.log(`  From: ${from}\n  To: ${recipient}`);
        if (explorerHash) console.log(chalk.cyan(`  ${etherscanTxUrl(chainId, explorerHash)}`));
      }
    });
  } catch (error) {
    if (spin.active) spin.stop("Failed.", 1);
    cliErrorFromCaught(error);
  } finally {
    if (rpcForHost) disposePublicClient(rpcForHost);
  }
}

/** Shared unshield flow. `private-transfer` calls this with `privateTransfer`. */
export async function runUnshield(opts: UnshieldOpts): Promise<void> {
      const resolvedProtocol = resolveProtocolOption(opts.protocol);
      if (!resolvedProtocol.ok) {
        cliError(
          resolvedProtocol.error === "invalid"
            ? `--protocol must be "${SUPPORTED_PROTOCOLS_HELP}".`
            : `--protocol is required (or set DEFAULT_PRIVACY_PROTOCOL to ${SUPPORTED_PROTOCOLS_HELP}).`
        );
        return;
      }
      const protocol = resolvedProtocol.protocol;
      let exitMode: ReturnType<typeof resolveTornadoExitMode>;
      try { exitMode = resolveTornadoExitMode({ ...opts, protocol }); }
      catch (error) { cliErrorFromCaught(error); return; }
      const classicRelayer = exitMode === "relayer";
      if (opts.excludeNewPools && protocol !== "tornado") {
        cliError("--exclude-new-pools is only supported with --protocol tornado.");
        return;
      }

      let tailCalls: UnshieldTailCall[] = [];
      if (opts.tailCalls !== undefined) {
        try {
          tailCalls = parseTailCalls(opts.tailCalls);
        } catch (e) {
          cliErrorFromCaught(e);
          return;
        }
      }

      const privateTransfer = !!opts.privateTransfer;
      const hasTo = !!opts.to?.trim();
      const hasNext = !!opts.next;
      if (!privateTransfer && hasTo && hasNext) {
        cliError("Provide only one of --to <address> or --next, not both.");
        return;
      }
      if (privateTransfer && hasNext) {
        cliError("private-transfer always uses a fresh account. Do not pass --next.");
        return;
      }
      if (privateTransfer && opts.tailCalls !== undefined) {
        cliError("private-transfer builds its own transfer and does not accept --tail-calls.");
        return;
      }

      const amountFlags = [
        opts.amountWei,
        opts.amountFormatted,
        opts.amountMax,
      ].filter(Boolean).length;
      if (amountFlags > 1) {
        cliError(
          "Provide only one of --amount-wei, --amount-formatted, or --amount-max."
        );
        return;
      }

      if (privateTransfer) {
        if (!hasTo && opts.nonInteractive) {
          cliError("Missing --to in non-interactive mode.");
          return;
        }
        if (!opts.amountWei && !opts.amountFormatted && !opts.amountMax && opts.nonInteractive) {
          cliError(
            "Missing amount in non-interactive mode. Provide --amount-wei, --amount-formatted, or --amount-max."
          );
          return;
        }
      } else if (!hasTo && !hasNext && opts.nonInteractive) {
        cliError("Missing --to or --next in non-interactive mode.");
        return;
      } else if (
        !opts.amountWei &&
        !opts.amountFormatted &&
        !opts.amountMax &&
        opts.nonInteractive
      ) {
        cliError(
          "Missing amount in non-interactive mode. Provide --amount-wei, --amount-formatted, or --amount-max."
        );
        return;
      }

      const rpcUrl = resolveRpcUrl(opts.rpcUrl);

      const dataDir = opts.dataDir ?? DEFAULT_DATA_DIR;
      const walletName = await resolveWalletNameOrPrompt({
        dataDir,
        wallet: opts.wallet,
        nonInteractive: opts.nonInteractive,
      });
      if (!walletName) return;

      let walletDir: string;
      try {
        walletDir = resolveWalletDir(dataDir, walletName);
      } catch (e) {
        cliErrorFromCaught(e);
        return;
      }

      const password = await resolveWalletPassword({
        flagPassword: opts.password,
        flagPasswordFile: opts.passwordFile,
        nonInteractive: opts.nonInteractive,
        validate: (candidate) => {
          readSeedKeystore(candidate, walletDir);
        },
      });
      if (!password) return;

      let mnemonic: string;
      try {
        mnemonic = readSeedKeystore(password, walletDir);
      } catch (e) {
        cliErrorFromCaught(e);
        return;
      }

      let chainId: bigint;
      try {
        chainId = await getRpcChainIdMatchingWallet(rpcUrl, walletDir);
        startActivityLog({ walletDir, password, chainId, operation: opts.privateTransfer ? "private-transfer" : "unshield", protocol });
      } catch (e) {
        cliErrorFromCaught(e);
        return;
      }

      let tokenMeta: Awaited<ReturnType<typeof resolveTokenMeta>>;
      try {
        tokenMeta = await resolveTokenMeta(opts.token, rpcUrl, chainId);
      } catch (e) {
        cliErrorFromCaught(e);
        return;
      }

      if (!tokenMeta.isEth && tailCalls.some((call) => call.value > 0n)) {
        cliError(
          "--tail-calls cannot include msg.value when unshielding an ERC-20."
        );
        return;
      }
      if (protocol === "privacy-pools") {
        try {
          await assertPrivacyPoolsUnshieldSupported(rpcUrl, chainId, tokenMeta);
        } catch (e) {
          cliErrorFromCaught(e);
          return;
        }
      }
      if (protocol === "tornado") {
        try {
          if (classicRelayer) classicTornadoRelayerPools(chainId, tokenMeta);
          else assertTornadoPaymasterTokenSupported(chainId, {
            isEth: tokenMeta.isEth,
            tokenAddress: tokenMeta.tokenAddress,
            symbol: tokenMeta.symbol,
            excludeNewPools: opts.excludeNewPools,
          });
        } catch (e) {
          cliErrorFromCaught(e);
          return;
        }
      }

      const publicStorage = makePublicAccountsStorage(walletDir, mnemonic, password);
      const stealthStorage = makeStealthAccountsStorage(walletDir, password);
      let persistFreshAccountAfterBroadcast = false;

      let completed = false;
      const rpcForHost = await makePublicClient(rpcUrl);
      const spin = manageSpinner(spinner(), quietNonInteractive(opts.nonInteractive));
      const quiet = quietNonInteractive(opts.nonInteractive);
      const useTor = !opts.withoutTor;
      try {
        await withTor(
          useTor,
          {
            rpcUrl,
            walletDir,
            onStatus: (message) => {
              spin.start(message);
            },
          },
          async () => {
        // Tor onStatus leaves the spinner running; stop before prompts / work.
        if (spin.active) spin.stop("Tor ready.");

      // Every recipient branch assigns this directly or through a selector;
      // failed selectors return before preparation.
      let recipient!: `0x${string}`;
      let recipientPriv: `0x${string}` | undefined;
      let recipientDerivationPath: string | undefined;
      let tornadoExecutor: TornadoExecutorAccount | undefined;
      let payee: `0x${string}` | undefined;
      let forwardLeftover = true;
      let transferAmountWei: bigint | undefined;
      let estimatedLeftoverWei = 0n;
      const assignNextFreshPublicAccount = async (): Promise<boolean> => {
        let freshnessClient: Awaited<ReturnType<typeof makePublicClient>> | undefined;
        try {
          const client = await makePublicClient(rpcUrl);
          freshnessClient = client;
          const { account, skipped } = await selectNextUnusedPublicAccount(
            publicStorage,
            (address) => isAddressUsed(address, client)
          );
          for (const used of skipped) {
            log.warn(
              `Public account [${used.index}] ${used.address} already has a nonce, balance, or code. Saved it and advanced to the next index.`
            );
          }
          recipient = getAddress(account.address) as `0x${string}`;
          recipientPriv = as0xPrivateKey(account.priv);
          recipientDerivationPath = publicAccountDerivationPath(account.index);
          persistFreshAccountAfterBroadcast = true;
          return true;
        } catch (e) {
          cliErrorFromCaught(e);
          return false;
        } finally {
          if (freshnessClient) disposePublicClient(freshnessClient);
        }
      };

      const applyPublicRecipient = (address: `0x${string}`) => {
        recipient = getAddress(address) as `0x${string}`;
        const publicAcct = findPublicAccountByAddress(publicStorage, recipient);
        if (publicAcct) {
          recipientPriv = as0xPrivateKey(publicAcct.priv);
          recipientDerivationPath = publicAccountDerivationPath(publicAcct.index);
          return;
        }
        const stealthAcct = stealthStorage.findByAddress(recipient);
        if (stealthAcct) {
          recipientPriv = as0xPrivateKey(stealthAcct.priv);
          recipientDerivationPath = stealthDelegatorPath(stealthAcct.stealthIndex);
          return;
        }
        recipientPriv = undefined;
        recipientDerivationPath = undefined;
      };

      const applyStealthRecipient = (stealthIndex: number) => {
        const stealthAcct = stealthStorage.getAccount(stealthIndex);
        if (!stealthAcct) {
          throw new Error(
            `Stealth account ${formatStealthSelector(stealthIndex)} not found in this wallet.`
          );
        }
        recipient = getAddress(stealthAcct.address) as `0x${string}`;
        recipientPriv = as0xPrivateKey(stealthAcct.priv);
        recipientDerivationPath = stealthDelegatorPath(stealthIndex);
      };

      const resolvePayee = async (raw: string): Promise<`0x${string}`> => {
        const stealthIdx = parseStealthIndex(raw);
        if (stealthIdx !== null) {
          const stealthAcct = stealthStorage.getAccount(stealthIdx);
          if (!stealthAcct) {
            throw new Error(
              `Stealth account ${formatStealthSelector(stealthIdx)} not found in this wallet.`
            );
          }
          return getAddress(stealthAcct.address) as `0x${string}`;
        }
        return (await resolveAddressOrName(raw, rpcUrl)) as `0x${string}`;
      };

      if (privateTransfer) {
        try {
          let rawPayee: string;
          if (hasTo) {
            rawPayee = opts.to!.trim();
          } else {
            const addr = await input({
              message:
                protocol === "railgun"
                  ? "Recipient (0x address, 0zk address, name, or stealth selector sN):"
                  : "Recipient (address, name .eth/.gwei/.wei, or stealth selector sN). Funds are forwarded here; this account is not the delegator:",
              validate: (value) => {
                const v = value.trim();
                if (!isAddress(v) && !looksLikeName(v) && parseStealthIndex(v) === null &&
                    !(protocol === "railgun" && looksLikeRailgunRecipient(v))) {
                  return protocol === "railgun"
                    ? "Enter a 0x or 0zk address, a name ending in .eth, .gwei, or .wei, or a stealth selector like s0."
                    : "Enter an Ethereum address, a name ending in .eth, .gwei, or .wei, or a stealth selector like s0.";
                }
                return true;
              },
            });
            rawPayee = addr.trim();
          }
          if (protocol === "railgun" && looksLikeRailgunRecipient(rawPayee)) {
            await runRailgunInternalTransfer({
              opts, recipient: rawPayee as RailgunAddress,
              rpcUrl, walletDir, password, mnemonic, chainId, tokenMeta,
            });
            return;
          }
          payee = await resolvePayee(rawPayee);
        } catch (e) {
          cliErrorFromCaught(e);
          return;
        }
        if (!(await assignNextFreshPublicAccount())) return;
      } else if (hasNext) {
        if (!(await assignNextFreshPublicAccount())) return;
      } else if (hasTo) {
        const raw = opts.to!.trim();
        try {
          const stealthIdx = parseStealthIndex(raw);
          if (stealthIdx !== null) {
            applyStealthRecipient(stealthIdx);
          } else {
            const resolved = (await resolveAddressOrName(
              raw,
              rpcUrl
            )) as `0x${string}`;
            applyPublicRecipient(resolved);
          }
        } catch (e) {
          cliErrorFromCaught(e);
          return;
        }
      } else {
        const existingAccounts = publicStorage.getAccounts();
        const stealthAccounts = stealthStorage.getAccounts();
        const NEXT_FRESH = "__next_fresh__";
        const CUSTOM_ADDR = "__custom__";

        const choices: Array<{ value: string; name: string }> = [];
        choices.push({
          value: NEXT_FRESH,
          name: "Generate next fresh public account (--next)",
        });
        choices.push({
          value: CUSTOM_ADDR,
          name: "Enter a custom receiving address",
        });
        for (const acct of existingAccounts) {
          choices.push({
            value: acct.address,
            name: `[${acct.index}] ${acct.address}`,
          });
        }
        for (const acct of stealthAccounts) {
          choices.push({
            value: `stealth:${acct.stealthIndex}`,
            name: `[${formatStealthSelector(acct.stealthIndex)}] ${acct.address}`,
          });
        }

        const chosen = await select<string>({
          message: `Recipient address (${tokenMeta.symbol} will be unshielded here)`,
          choices,
        });

        if (chosen === NEXT_FRESH) {
          if (!(await assignNextFreshPublicAccount())) return;
        } else if (chosen === CUSTOM_ADDR) {
          const addr = await input({
            message: "Enter recipient address or name (.eth/.gwei/.wei):",
            validate: (value) => {
              const v = value.trim();
              if (!isAddress(v) && !looksLikeName(v))
                return "Enter a valid Ethereum address or a name ending in .eth, .gwei, or .wei.";
              return true;
            },
          });
          try {
            const resolved = (await resolveAddressOrName(
              addr.trim(),
              rpcUrl
            )) as `0x${string}`;
            applyPublicRecipient(resolved);
          } catch (e) {
            cliErrorFromCaught(e);
            return;
          }
        } else if (chosen.startsWith("stealth:")) {
          try {
            applyStealthRecipient(Number(chosen.slice("stealth:".length)));
          } catch (e) {
            cliErrorFromCaught(e);
            return;
          }
        } else {
          applyPublicRecipient(getAddress(chosen) as `0x${string}`);
        }
      }

      if (protocol === "railgun" && !recipientPriv) {
        try {
          assertRailgunExternalRecipientAllowed({
            isEth: tokenMeta.isEth,
            hasTailCalls: tailCalls.length > 0,
          });
        } catch (e) {
          cliErrorFromCaught(e);
          return;
        }
      }

      if (protocol === "tornado") {
        try {
          assertTornadoTailCallsHaveHdDelegator(
            recipientDerivationPath,
            tailCalls.length
          );
        } catch (e) {
          cliErrorFromCaught(e);
          return;
        }
      }

      if (protocol === "privacy-pools") {
        try {
          assertPrivacyPoolsTailCallsHaveHdDelegator(
            recipientDerivationPath,
            tailCalls.length
          );
        } catch (e) {
          cliErrorFromCaught(e);
          return;
        }
      }

      let tornadoDelegationPath = recipientDerivationPath;

      if (!opts.nonInteractive) {
        console.log(
          chalk.yellow(
            privateTransfer
              ? "Private transfer unshields to a fresh account you control, then forwards the exact amount to the recipient. Leftover funds stay on the fresh account."
              : "Unshielding sends a private withdrawal through the protocol relayer/broadcaster. Review the amount and recipient carefully."
          )
        );
      }


        const host = await makeHost({
          rpc: rpcForHost,
          rpcUrl,
          walletDir,
          password,
          mnemonic,
          pluginId: pluginIdForProtocol(protocol),
          chainId,
        });
        let plugins = await createSchemedPlugins(protocol, host, chainId);
        let plugin = plugins.signature;

        if (protocol === "railgun") {
          configureRailgunForUnshield(
            plugin,
            host,
            chainId,
            railgunSmartAccountPrivateKey(recipientPriv, publicStorage),
            railgunPimlicoBundlerUrl(chainId)
          );
          warnRailgunPaymaster(quiet);
          setRailgunActivityParticipants(
            (plugin as RailgunAdapter).wallet.address,
            privateTransfer ? payee! : recipient,
          );
        }

        if (!quiet) spin.start("Syncing private state...");
        let {
          cap: maxAmountHint,
          estimatedGasFeeWei,
          railgunGasEstimateFailed,
          railgunBalance,
          legacyCap,
          signatureCap,
          legacyTornadoNotes,
          signatureTornadoNotes,
        } = await runWithSyncProgress(
          {
            source: protocol,
            firstRun: isFirstProtocolSync(walletDir, protocol),
            onUpdate: quiet ? undefined : (message) => spin.start(message),
          },
          async () => {
            await syncPluginWithProgress(plugins.legacy, protocol);
            if (plugins.signature !== plugins.legacy) {
              await syncPluginWithProgress(plugins.signature, protocol);
            }
            if (protocol === "tornado" && (opts.excludeNewPools || classicRelayer)) {
              plugins = await createSchemedPlugins(protocol, host, chainId, true);
              plugin = plugins.signature;
            }
            if (protocol === "railgun") {
              const hint = await maxUnshieldAmountHint(
                protocol,
                plugins.signature,
                tokenMeta,
                chainId,
                rpcUrl
              );
              return {
                ...hint,
                legacyCap: hint.cap,
                signatureCap: hint.cap,
                legacyTornadoNotes: [] as bigint[],
                signatureTornadoNotes: [] as bigint[],
              };
            }
            if (protocol === "tornado") {
              const probe = privateUnshieldAsset(protocol, chainId, tokenMeta, 1n);
              const legacyNotes = (
                await listTornadoUnspentNotes(plugins.legacy, probe.asset)
              ).map((note) => note.amount);
              const signatureNotes = (
                await listTornadoUnspentNotes(plugins.signature, probe.asset)
              ).map((note) => note.amount);
              const legacySum = classicRelayer ? legacyNotes.reduce((largest, note) => note > largest ? note : largest, 0n) : legacyNotes.reduce((sum, note) => sum + note, 0n);
              const signatureSum = classicRelayer ? signatureNotes.reduce((largest, note) => note > largest ? note : largest, 0n) : signatureNotes.reduce((sum, note) => sum + note, 0n);
              return {
                cap: largerSchemeCap(legacySum, signatureSum),
                legacyCap: legacySum,
                signatureCap: signatureSum,
                legacyTornadoNotes: legacyNotes,
                signatureTornadoNotes: signatureNotes,
              };
            }
            const legacyHint = await maxUnshieldAmountHint(
              protocol,
              plugins.legacy,
              tokenMeta,
              chainId,
              rpcUrl,
              privateTransfer ? 1 : tailCalls.length,
            );
            const signatureHint = await maxUnshieldAmountHint(
              protocol,
              plugins.signature,
              tokenMeta,
              chainId,
              rpcUrl,
              privateTransfer ? 1 : tailCalls.length,
            );
            const cap = largerSchemeCap(legacyHint.cap, signatureHint.cap);
            const winner = signatureHint.cap > legacyHint.cap ? signatureHint : legacyHint;
            return {
              cap,
              estimatedGasFeeWei: winner.estimatedGasFeeWei,
              railgunGasEstimateFailed:
                cap === 0n
                  ? legacyHint.railgunGasEstimateFailed &&
                    signatureHint.railgunGasEstimateFailed
                  : winner.railgunGasEstimateFailed,
              legacyCap: legacyHint.cap,
              signatureCap: signatureHint.cap,
              legacyTornadoNotes: [] as bigint[],
              signatureTornadoNotes: [] as bigint[],
            };
          }
        );
        if (spin.active) spin.stop("Private state synced.");
        if (privateTransfer && protocol === "tornado") {
          const price = await resolveTornadoPrepareMaxFeePerGas(chainId);
          const quoteFeeWei = tokenMeta.isEth ? undefined : (feeWei: bigint) => quoteTornadoPaymasterFeeInToken({
            rpcUrl, chainId, feeToken: tokenMeta.tokenAddress as `0x${string}`, feeWei,
          });
          legacyCap = await tornadoPrivateTransferMaxAmount({ noteAmounts: legacyTornadoNotes, isErc20: !tokenMeta.isEth, maxFeePerGas: price, quoteFeeWei });
          signatureCap = await tornadoPrivateTransferMaxAmount({ noteAmounts: signatureTornadoNotes, isErc20: !tokenMeta.isEth, maxFeePerGas: price, quoteFeeWei });
          maxAmountHint = largerSchemeCap(legacyCap, signatureCap);
        }
        const isRailgunEth = protocol === "railgun" && tokenMeta.isEth;
        const amountCap = maxAmountHint;
        const maxFormatted = formatUnits(amountCap, tokenMeta.decimals);
        const maxPromptLabel = protocol === "tornado" ? "max" : "max (after fees)";
        const maxCapLabel = isRailgunEth
          ? `WETH ${maxPromptLabel}`
          : maxPromptLabel;

        if (privateTransfer && !quiet) {
          console.log(`Private source: ${protocol}`);
          const schemes = protocol === "railgun" ? ["signature" as const] : ["legacy" as const, "signature" as const];
          for (const scheme of schemes) {
            const summary = privateTransferBalanceSummary(await plugins[scheme].balance(undefined), tokenMeta, chainId, protocol);
            console.log(`  ${protocol}${protocol === "railgun" ? "" : ` ${scheme}`} balance: ${formatUnits(summary.total, tokenMeta.decimals)} ${isRailgunEth ? "WETH" : tokenMeta.symbol}; spendable: ${formatUnits(summary.spendable, tokenMeta.decimals)}`);
            if (protocol === "railgun") {
              console.log(`  WETH available for fees: ${formatUnits(summary.feeToken, 18)}`);
              if ((plugins.signature as RailgunAdapter).poiError) console.log("  [ERR: POI data missing]");
            }
          }
          console.log(`  Max recipient amount: ${maxFormatted} ${tokenMeta.symbol}${railgunGasEstimateFailed ? " (fee estimate unavailable)" : " (after estimated fees)"}`);
          if (protocol !== "railgun") {
            console.log(`  Max by scheme: legacy ${formatUnits(legacyCap, tokenMeta.decimals)}, signature ${formatUnits(signatureCap, tokenMeta.decimals)} ${tokenMeta.symbol} (spent separately)`);
          }
        }

        // Custom Tornado recipients get a fresh wallet executor before prepare,
        // so every recipient can safely consolidate multiple notes.
        const tornadoAmountAllowed = (value: bigint) =>
          classicRelayer ? signatureTornadoNotes.includes(value) || legacyTornadoNotes.includes(value) :
            tornadoSchemeCanCover(signatureTornadoNotes, value) || tornadoSchemeCanCover(legacyTornadoNotes, value);
        let amount: bigint | null = null;
        if (opts.amountMax) {
          if (
            railgunGasEstimateFailed &&
            (protocol !== "railgun" || isRailgunFeeToken(tokenMeta, chainId))
          ) {
            cliError(
              "Could not fetch bundler gas price to compute --amount-max. Retry when Pimlico is reachable."
            );
            return;
          }
          if (maxAmountHint <= 0n) {
            cliError(
              "No spendable balance for --amount-max (or amount too small after estimated fees)."
            );
            return;
          }
          amount = maxAmountHint;
          if (!quiet && estimatedGasFeeWei != null && estimatedGasFeeWei > 0n) {
            log.info(
              `Reserving ~${formatUnits(estimatedGasFeeWei, 18)} ETH for estimated bundler gas.`
            );
          }
        } else if (opts.amountWei) {
          amount = BigInt(opts.amountWei);
        } else if (opts.amountFormatted) {
          amount = parseUnits(opts.amountFormatted, tokenMeta.decimals);
        }

        const exceedsMax = `Amount exceeds max unshield after estimated fees for this token (${maxFormatted} ${isRailgunEth ? "WETH" : tokenMeta.symbol}).`;
        if (amount !== null && amountCap > 0n && amount > amountCap) {
          cliError(
            protocol === "tornado" && !privateTransfer
              ? tornadoUnavailableAmountMessage({ signature: signatureTornadoNotes, legacy: legacyTornadoNotes }, amount, tokenMeta)
              : protocol === "tornado" || protocol === "privacy-pools"
              ? unshieldSchemeFailure({
                  legacyCap,
                  legacyLabel: `${formatUnits(legacyCap, tokenMeta.decimals)} ${tokenMeta.symbol}`,
                  signatureLabel: `${formatUnits(signatureCap, tokenMeta.decimals)} ${tokenMeta.symbol}`,
                  fallback: exceedsMax,
                })
              : exceedsMax
          );
          return;
        }

        if (amount === null) {
          if (privateTransfer) {
            const amountInput = await input({
              message: `Amount the recipient will receive (${tokenMeta.symbol}, available after fees ${maxFormatted}, or "max"):`,
              validate: (value) => {
                const trimmed = value.trim();
                if (!trimmed) return "Amount is required.";
                if (trimmed.toLowerCase() === "max") {
                  if (railgunGasEstimateFailed) return "Cannot calculate max while fee estimates are unavailable.";
                  return maxAmountHint > 0n || "No spendable balance after fees.";
                }
                try {
                  const parsed = parseUnits(trimmed, tokenMeta.decimals);
                  if (parsed <= 0n) return "Amount must be greater than zero.";
                  if (amountCap > 0n && parsed > amountCap) {
                    return `Amount exceeds spendable balance (${maxFormatted} ${tokenMeta.symbol}).`;
                  }
                } catch (e) {
                  return e instanceof Error ? e.message : String(e);
                }
                return true;
              },
            });
            try {
              if (amountInput.trim().toLowerCase() === "max") {
                opts.amountMax = true;
                if (railgunGasEstimateFailed) throw new Error("Cannot calculate max while fee estimates are unavailable.");
                amount = maxAmountHint;
              } else amount = parseUnits(amountInput.trim(), tokenMeta.decimals);
            } catch (e) {
              cliErrorFromCaught(e);
              return;
            }
          } else {
          while (true) {
            const amountInput = await input({
              message: classicRelayer ? `One original-pool note to unshield (${tokenMeta.symbol}, largest note ${maxFormatted}):` : `Amount to unshield (${tokenMeta.symbol}, ${maxCapLabel}: ${maxFormatted}, or "max"):`,
              validate: (value) => {
                if (!value.trim()) return "Amount is required.";
                if (classicRelayer && value.trim().toLowerCase() === "max") return "Enter one original pool denomination for a classic relayer exit.";
                try { parseUnshieldAmount(value, tokenMeta.decimals, protocol === "tornado" && value.trim().toLowerCase() !== "max" ? 0n : maxAmountHint); }
                catch (error) { return error instanceof Error ? error.message : String(error); }
                return true;
              },
            });
            if (amountInput.trim().toLowerCase() === "max" && railgunGasEstimateFailed &&
                (protocol !== "railgun" || isRailgunFeeToken(tokenMeta, chainId))) {
              cliError("Could not fetch bundler gas price to compute max. Enter an explicit amount or retry."); return;
            }
            if (amountInput.trim().toLowerCase() === "max") opts.amountMax = true;
            const parsed = parseUnshieldAmount(amountInput, tokenMeta.decimals,
              protocol === "tornado" && amountInput.trim().toLowerCase() !== "max" ? 0n : maxAmountHint);
            if (protocol === "tornado" && !tornadoAmountAllowed(parsed)) {
              const near = tornadoNearestAmounts({ signature: signatureTornadoNotes, legacy: legacyTornadoNotes }, parsed, classicRelayer);
              const alternatives = [near.lower, near.upper].filter((value) => value != null);
              const choice = await select<bigint | "other" | "cancel">({
                message: `Cannot withdraw ${formatUnits(parsed, tokenMeta.decimals)} ${tokenMeta.symbol} exactly. Choose an amount leaving the pools, before ${classicRelayer ? "relayer" : "paymaster"} fees:`,
                choices: [
                  ...alternatives.map((value) => ({ value: value.amount, name: `${value === near.lower ? "Nearest below" : "Nearest above"}: ${tornadoAlternativeLabel(value, tokenMeta)}` })),
                  { value: "other" as const, name: "Enter another amount" },
                  { value: "cancel" as const, name: "Cancel" },
                ],
              });
              if (choice === "cancel") return;
              if (choice === "other") continue;
              amount = choice;
            } else amount = parsed;
            break;
          }
          }
        }

        if (amount === null || amount <= 0n) {
          cliError("Amount must be greater than zero.");
          return;
        }
        // Separate binding so later --amount-max refine does not poison narrowing.
        let amountWei = amount;
        let tornadoFeeInAsset: bigint | undefined;
        if (privateTransfer) {
          if (!payee) {
            cliError("Missing private-transfer recipient.");
            return;
          }
          transferAmountWei = amountWei;
          try {
            tailCalls = [
              exactTransferTailCall(
                {
                  isEth: tokenMeta.isEth,
                  tokenAddress: tokenMeta.tokenAddress as `0x${string}`,
                },
                payee,
                transferAmountWei
              ),
            ];
            if (protocol !== "tornado") {
              const planned = planNonTornadoPrivateTransfer(transferAmountWei);
              amountWei = planned.unshieldAmountWei;
              estimatedLeftoverWei = planned.estimatedLeftoverWei;
            } else {
              forwardLeftover = false;
            }
            if (protocol === "tornado") {
              assertTornadoTailCallsHaveHdDelegator(
                recipientDerivationPath,
                tailCalls.length
              );
            } else if (protocol === "privacy-pools") {
              assertPrivacyPoolsTailCallsHaveHdDelegator(
                recipientDerivationPath,
                tailCalls.length
              );
            } else if (!recipientPriv) {
              assertRailgunExternalRecipientAllowed({
                isEth: tokenMeta.isEth,
                hasTailCalls: true,
              });
            }
          } catch (e) {
            cliErrorFromCaught(e);
            return;
          }
        }
        if (protocol === "tornado" && !privateTransfer) {
          try {
            if (!tornadoAmountAllowed(amountWei)) {
              throw new Error(tornadoUnavailableAmountMessage({ signature: signatureTornadoNotes, legacy: legacyTornadoNotes }, amountWei, tokenMeta));
            }
          } catch (e) {
            cliErrorFromCaught(e);
            return;
          }
        }

        const spendableLabel = (value: bigint) =>
          `${formatUnits(value, tokenMeta.decimals)} ${tokenMeta.symbol}`;
        const announceScheme = (scheme: NoteDerivation) => {
          if (scheme !== "legacy") return;
          if (quiet) console.error(LEGACY_SPEND_WARNING);
          else log.warn(LEGACY_SPEND_WARNING);
        };
        if (protocol === "privacy-pools" || (protocol === "tornado" && !privateTransfer)) {
          try {
            const legacyCanCover =
              opts.amountMax && protocol === "privacy-pools" ? legacyCap > 0n && legacyCap >= signatureCap :
              protocol === "tornado"
                ? classicRelayer ? legacyTornadoNotes.includes(amountWei) : tornadoSchemeCanCover(legacyTornadoNotes, amountWei)
                : await privacyPoolsPluginCovers(plugins.legacy);
            const signatureCanCover =
              opts.amountMax && protocol === "privacy-pools" ? signatureCap > 0n && signatureCap >= legacyCap :
              protocol === "tornado"
                ? classicRelayer ? signatureTornadoNotes.includes(amountWei) : tornadoSchemeCanCover(signatureTornadoNotes, amountWei)
                : await privacyPoolsPluginCovers(plugins.signature);
            const scheme = chooseDerivationScheme({
              legacyCanCover,
              signatureCanCover,
            });
            if (!scheme) {
              if (protocol === "tornado") {
                throw new Error(tornadoUnavailableAmountMessage(
                  { signature: signatureTornadoNotes, legacy: legacyTornadoNotes }, amountWei, tokenMeta
                ));
              }
              throw new Error(
                unshieldSchemeFailure({
                  legacyCap,
                  legacyLabel: spendableLabel(legacyCap),
                  signatureLabel: spendableLabel(signatureCap),
                  fallback: `Not enough spendable balance for this withdrawal (${spendableLabel(signatureCap)}).`,
                })
              );
            }
            plugin = plugins[scheme];
            announceScheme(scheme);
          } catch (e) {
            cliErrorFromCaught(e);
            return;
          }
        }

        async function privacyPoolsPluginCovers(candidate: typeof plugins.legacy): Promise<boolean> {
          const pool = privacyPoolsAssetAddress(
            tokenMeta.isEth,
            tokenMeta.tokenAddress
          );
          const listed = await (
            candidate as {
              notes?: (assets?: unknown, includeSpent?: boolean) => Promise<unknown[]>;
            }
          ).notes?.(undefined, false);
          const notes = privacyPoolsApprovedNotes(
            (listed ?? []).map((item) => {
              const note = item as {
                balance?: bigint | number | string;
                approved?: boolean;
                assetAddress?: bigint | string;
              };
              return {
                balance: note.balance == null ? 0n : BigInt(note.balance),
                approved: note.approved,
                assetAddress: note.assetAddress ?? 0n,
              };
            }),
            pool
          );
          let maxFeePerGas: bigint;
          try {
            maxFeePerGas = await fetchPimlicoMaxFeePerGas(
              railgunPimlicoBundlerUrl(chainId)
            );
          } catch {
            return false;
          }
          const hasTails = tailCalls.length > 0;
          return privacyPoolsSchemeCovers({
            notes,
            net: amountWei,
            feeFor: async (extraWithdrawals) => {
              const feeWei = privacyPoolsFeeWei(
                privacyPoolsRequiredGas({
                  isErc20: !tokenMeta.isEth,
                  extraWithdrawals,
                  hasUserTailCalls: hasTails,
                }),
                maxFeePerGas
              );
              if (tokenMeta.isEth) return feeWei;
              return quotePrivacyPoolsPaymasterFeeInToken({
                rpcUrl,
                chainId,
                feeToken: tokenMeta.tokenAddress as `0x${string}`,
                feeWei,
              });
            },
          });
        }

        let asset: AssetAmount;
        try {
          asset = privateUnshieldAsset(protocol, chainId, tokenMeta, amountWei);
        } catch (e) {
          cliErrorFromCaught(e);
          return;
        }
        if (classicRelayer) {
          const quote = await runQuietSpinner(quiet, spin, {
            start: "Discovering classic TORN relayers and preparing one withdrawal proof",
            failure: "Classic relayer preparation failed.",
          }, () => prepareClassicTornadoRelayerUnshield({
            plugin, chainId, asset, recipient, token: tokenMeta,
          }), () => "Classic relayer withdrawal prepared.");
          const fees = buildFeePreview({ kind: "tornado-relayer", amount: quote.fee,
            decimals: tokenMeta.decimals, asset: tokenMeta.symbol,
            note: "fixed relayer fee committed in the proof; deducted from the single note; no EIP-7702 account or paymaster",
          });
          const fields = {
            protocol, exitMode, recipient, token: tokenMeta.symbol,
            amountWei: amountWei.toString(), amountFormatted: formatUnits(amountWei, tokenMeta.decimals),
            expectedRecipientAmountWei: quote.net.toString(),
            expectedRecipientAmountFormatted: formatUnits(quote.net, tokenMeta.decimals),
            relayerUrl: quote.relayerUrl, poolAddress: quote.poolAddress, fees,
          };
          if (!opts.broadcast) {
            if (!opts.nonInteractive) {
              console.log(chalk.bold("Prepared classic TORN relayer withdrawal (not broadcast)"));
              console.log(`  Pool amount: ${fields.amountFormatted} ${tokenMeta.symbol}`);
              console.log(`  Recipient receives: ${fields.expectedRecipientAmountFormatted} ${tokenMeta.symbol}`);
              console.log(`  To: ${recipient}`);
              console.log(`  Relayer: ${quote.relayerUrl}`);
              printFeePreview(fees);
              console.log("Add --broadcast to submit this one-note withdrawal via the relayer.");
            }
            logCliJson({ mode: "prepare", ...fields, privateOperation: quote.operation });
            return;
          }
          if (!opts.nonInteractive && !await confirm({
            message: `Broadcast this one-note unshield via the classic TORN relayer?\n` +
              `  Pool amount: ${fields.amountFormatted} ${tokenMeta.symbol}\n` +
              `  Recipient receives: ${fields.expectedRecipientAmountFormatted} ${tokenMeta.symbol}\n` +
              `  To: ${recipient}\n  Relayer: ${quote.relayerUrl}\n  ${feeConfirmLine(fees)}\n` +
              "No EIP-7702 delegation or paymaster is used. Submission may be irreversible.",
            default: false,
          })) { log.warn("Cancelled."); process.exitCode = 1; return; }
          const relay = await runQuietSpinner(quiet, spin, {
            start: "Submitting to the classic relayer and waiting for the pool withdrawal",
            failure: "Classic relayer withdrawal is not confirmed.",
          }, () => broadcastClassicTornadoRelayerUnshield({ quote, host, client: rpcForHost }),
          () => "Classic relayer withdrawal confirmed.");
          if (persistFreshAccountAfterBroadcast) publicStorage.addNextAccounts(1);
          if (opts.nonInteractive) logCliJson({ mode: "broadcast", ...fields, relay,
            explorerHash: relay.txHash, explorerUrl: etherscanTxUrl(chainId, relay.txHash) });
          else {
            console.log(chalk.cyan(etherscanTxUrl(chainId, relay.txHash)));
            console.log(chalk.green("✔ Classic relayer unshield completed."));
          }
          return;
        }
        let tornadoWithdrawalCount: number | undefined;
        if (protocol === "tornado" && !privateTransfer) {
          tornadoWithdrawalCount = await countTornadoWithdrawals(
            plugin,
            asset,
            amountWei
          );
          if (!recipientDerivationPath && tornadoWithdrawalCount > 1) {
            const selected = await reserveTornadoUnshieldExecutor(publicStorage,
              (address) => isAddressUsed(address, rpcForHost));
            tornadoExecutor = selected.executor;
            tornadoDelegationPath = tornadoExecutor.delegationPath;
            for (const used of selected.skipped) {
              const message = `Public account [${used.index}] ${used.address} already has a nonce, balance, or code. Saved it and advanced to the next index.`;
              if (quiet) console.error(message); else log.warn(message);
            }
            if (!quiet) log.info(`Tornado executor: public account [${tornadoExecutor.index}] ${tornadoExecutor.address}. Saved in this wallet before preparation.`);
          }
          try {
            tornadoDelegationConfig({
              delegationPath: tornadoDelegationPath,
              tailCallsCount: tailCalls.length,
              withdrawalCount: tornadoWithdrawalCount,
            });
          } catch (e) {
            cliErrorFromCaught(e);
            return;
          }
        }

        const prepareLabel = privateTransfer
          ? protocol === "railgun"
            ? "Building Railgun private transfer (proof + broadcaster selection)"
            : protocol === "tornado"
              ? "Building Tornado Cash private transfer (proof + paymaster)"
              : "Building Privacy Pools private transfer (proof + paymaster)"
          : protocol === "railgun"
            ? "Building Railgun unshield (proof + broadcaster selection)"
            : protocol === "tornado"
              ? "Building Tornado Cash unshield (proof + paymaster)"
              : "Building Privacy Pools unshield (proof + paymaster)";

        if (protocol === "tornado") {
          assertTornadoPaymasterConfigured(chainId);
        }
        let tornadoMaxFeePerGas: bigint | undefined;
        let tornadoTailCallsGasEstimate: bigint | undefined;
        let tornadoErc20Tail: TornadoErc20TailForward | undefined;
        let railgunTailCallsGasEstimate: bigint | undefined;
        if (protocol === "tornado") {
          tornadoMaxFeePerGas = await resolveTornadoPrepareMaxFeePerGas(chainId);
          const tornadoIsErc20 = !tokenMeta.isEth;
          const bakeErc20Forward =
            tornadoIsErc20 && !recipientDerivationPath && forwardLeftover;
          const quoteTornadoFee = tornadoIsErc20
            ? (feeWei: bigint) =>
                quoteTornadoPaymasterFeeInToken({
                  rpcUrl,
                  chainId,
                  feeToken: tokenMeta.tokenAddress as `0x${string}`,
                  feeWei,
                })
            : undefined;
          if (privateTransfer) {
            try {
              const planned = await runQuietSpinner(
                quiet,
                spin,
                {
                  start: "Choosing Tornado notes that cover the transfer and paymaster fee",
                  failure: "Could not cover this transfer with Tornado notes.",
                },
                async () => {
                  const estimateTailGas = ({
                    unshieldAmount,
                    extraWithdrawals,
                  }: {
                    unshieldAmount: bigint;
                    extraWithdrawals: number;
                  }) =>
                    resolveTornadoTailCallsGasEstimate({
                      rpcUrl,
                      account: recipient,
                      amountWei: unshieldAmount,
                      maxFeePerGas: tornadoMaxFeePerGas!,
                      extraWithdrawals,
                      userTailCalls: tailCalls,
                      asset: tokenMeta.isEth
                        ? { kind: "native" }
                        : {
                            kind: "erc20",
                            token: tokenMeta.tokenAddress as `0x${string}`,
                          },
                      feeWeiToAsset: quoteTornadoFee,
                      bakeErc20Forward: false,
                      leftoverRecipient: recipient,
                      forwardLeftover: false,
                    });
                  const coverScheme = async (noteAmounts: readonly bigint[]) => {
                    let tailGas: bigint | undefined;
                    for (let attempt = 0; attempt < 4; attempt++) {
                      const target = opts.amountMax ? await tornadoPrivateTransferMaxAmount({
                        noteAmounts, isErc20: tornadoIsErc20, maxFeePerGas: tornadoMaxFeePerGas!,
                        quoteFeeWei: quoteTornadoFee, tailGas,
                      }) : transferAmountWei!;
                      if (target <= 0n) throw new TornadoCoverError(1n, 0n);
                      tailCalls = [exactTransferTailCall({ isEth: tokenMeta.isEth,
                        tokenAddress: tokenMeta.tokenAddress as `0x${string}` }, payee!, target)];
                      const before = tailGas;
                      try {
                        const cover = await resolveTornadoPrivateTransferCover({
                          noteAmounts, transferAmount: target, isErc20: tornadoIsErc20,
                          maxFeePerGas: tornadoMaxFeePerGas!, quoteFeeWei: quoteTornadoFee,
                          estimateTailGas: async (args) => { tailGas = await estimateTailGas(args); return tailGas; },
                        });
                        return { ...cover, transferAmount: target };
                      } catch (error) {
                        if (!opts.amountMax || !(error instanceof TornadoCoverError) || before === tailGas || attempt === 3) throw error;
                      }
                    }
                    throw new Error("Tornado max fee did not stabilize.");
                  };
                  if (opts.amountMax) {
                    const scheme = signatureCap > legacyCap ? "signature" as const : "legacy" as const;
                    return { scheme, cover: await coverScheme(scheme === "legacy" ? legacyTornadoNotes : signatureTornadoNotes) };
                  }
                  try {
                    return {
                      scheme: "legacy" as const,
                      cover: await coverScheme(legacyTornadoNotes),
                    };
                  } catch (err) {
                    if (!(err instanceof TornadoCoverError)) throw err;
                    try {
                      return {
                        scheme: "signature" as const,
                        cover: await coverScheme(signatureTornadoNotes),
                      };
                    } catch (next) {
                      if (!(next instanceof TornadoCoverError)) throw next;
                      if (legacyCap === 0n) throw next;
                      throw new Error(
                        unshieldSchemeFailure({
                          legacyCap,
                          legacyLabel: spendableLabel(legacyCap),
                          signatureLabel: spendableLabel(signatureCap),
                          fallback: next.message,
                        })
                      );
                    }
                  }
                },
                (chosen) =>
                  `Unshield ${formatUnits(chosen.cover.unshieldAmountWei, tokenMeta.decimals)} ${tokenMeta.symbol} to cover the transfer.`
              );
              plugin = plugins[planned.scheme];
              announceScheme(planned.scheme);
              const cover = planned.cover;
              transferAmountWei = cover.transferAmount;
              tailCalls = [exactTransferTailCall({ isEth: tokenMeta.isEth,
                tokenAddress: tokenMeta.tokenAddress as `0x${string}` }, payee!, transferAmountWei)];
              amountWei = cover.unshieldAmountWei;
              tornadoWithdrawalCount = cover.withdrawalCount;
              tornadoTailCallsGasEstimate = cover.tailGas;
              tornadoFeeInAsset = cover.estimatedFee;
              asset = privateUnshieldAsset(protocol, chainId, tokenMeta, amountWei);
              assertTornadoUnshieldAmountForToken(chainId, amountWei, {
                isEth: tokenMeta.isEth,
                tokenAddress: tokenMeta.tokenAddress,
                symbol: tokenMeta.symbol,
                decimals: tokenMeta.decimals,
                excludeNewPools: opts.excludeNewPools,
              });
              tornadoDelegationConfig({
                delegationPath: tornadoDelegationPath,
                tailCallsCount: tailCalls.length,
                withdrawalCount: tornadoWithdrawalCount,
              });
              if (tornadoIsErc20) {
                tornadoErc20Tail = {
                  token: tokenMeta.tokenAddress as `0x${string}`,
                  feeReserveToken: cover.paddedFee,
                  bakeForward: false,
                };
              }
            } catch (e) {
              cliErrorFromCaught(e);
              return;
            }
          } else if (tailCalls.length > 0) {
            tornadoTailCallsGasEstimate = await runQuietSpinner(
              quiet,
              spin,
              {
                start: "Estimating Tornado tail-call gas (state override)",
                failure: "Tail-call gas estimate failed.",
              },
              () =>
                resolveTornadoTailCallsGasEstimate({
                  rpcUrl,
                  account: recipient,
                  amountWei,
                  maxFeePerGas: tornadoMaxFeePerGas!,
                  extraWithdrawals: Math.max(0, (tornadoWithdrawalCount ?? 1) - 1),
                  userTailCalls: tailCalls,
                  asset: tokenMeta.isEth
                    ? { kind: "native" }
                    : {
                        kind: "erc20",
                        token: tokenMeta.tokenAddress as `0x${string}`,
                      },
                  feeWeiToAsset: tornadoIsErc20
                    ? (feeWei) =>
                        quoteTornadoPaymasterFeeInToken({
                          rpcUrl,
                          chainId,
                          feeToken: tokenMeta.tokenAddress as `0x${string}`,
                          feeWei,
                        })
                    : undefined,
                  bakeErc20Forward,
                  leftoverRecipient: recipient,
                  forwardLeftover,
                }),
              (gas) =>
                gas !== undefined
                  ? `Tail-call gas estimate: ${gas.toString()}`
                  : "No tail-call gas estimate needed."
            );
          }
          if (!privateTransfer && tornadoIsErc20 && tailCalls.length > 0) {
            try {
              const callGasLimit = tornadoWithdrawalCallGasLimit(
                Math.max(0, (tornadoWithdrawalCount ?? 1) - 1),
                tornadoTailCallsGasEstimate,
                true
              );
              const feeWei = estimateTornadoPaymasterFee(tornadoMaxFeePerGas!, {
                callGasLimit,
                isERC20: true,
              });
              const feeReserveToken = await quoteTornadoPaymasterFeeInToken({
                rpcUrl,
                chainId,
                feeToken: tokenMeta.tokenAddress as `0x${string}`,
                feeWei: padTornadoTailForwardFee(feeWei),
              });
              if (amountWei <= feeReserveToken) {
                cliError(
                  `Withdrawal amount is too small to cover the Tornado paymaster fee (need ~${formatUnits(feeReserveToken, tokenMeta.decimals)} ${tokenMeta.symbol} for gas).`
                );
                return;
              }
              tornadoErc20Tail = {
                token: tokenMeta.tokenAddress as `0x${string}`,
                feeReserveToken,
                bakeForward: bakeErc20Forward,
              };
            } catch (e) {
              cliErrorFromCaught(e);
              return;
            }
          }
        } else if (protocol === "railgun" && tailCalls.length > 0) {
          railgunTailCallsGasEstimate = await runQuietSpinner(
            quiet,
            spin,
            {
              start:
                "Estimating Railgun tail-call gas (state override with post-unshield funds)",
              failure: "Tail-call gas estimate failed.",
            },
            () =>
              resolveRailgunTailCallsGasEstimate({
                rpcUrl,
                account: recipient,
                amountWei,
                userTailCalls: tailCalls,
                asset: railgunTailFundAsset(tokenMeta),
              }),
            (gas) =>
              gas !== undefined
                ? `Tail-call gas estimate: ${gas.toString()}`
                : "No tail-call gas estimate needed."
          );

          // --amount-max used a static UserOp gas reserve; refine once we know
          // how expensive the user tails are (fee-token unshields only).
          if (
            opts.amountMax &&
            isRailgunFeeToken(tokenMeta, chainId) &&
            railgunBalance != null &&
            railgunBalance > 0n &&
            railgunTailCallsGasEstimate !== undefined
          ) {
            try {
              const refined = await computeRailgunMaxUnshieldAmount({
                chainId,
                balance: railgunBalance,
                tokenMeta,
                tailCallsGasEstimate: railgunTailCallsGasEstimate,
              });
              if (refined.amount < amountWei) {
                if (refined.amount <= 0n) {
                  cliError(
                    "No spendable balance for --amount-max after reserving estimated bundler gas for --tail-calls."
                  );
                  return;
                }
                if (!quiet) {
                  log.info(
                    `Refining --amount-max for tail-call gas: ${formatUnits(amountWei, tokenMeta.decimals)} → ${formatUnits(refined.amount, tokenMeta.decimals)} ${isRailgunEth ? "WETH" : tokenMeta.symbol}`
                  );
                }
                amountWei = refined.amount;
                if (privateTransfer) {
                  transferAmountWei = amountWei;
                  tailCalls = [exactTransferTailCall({ isEth: tokenMeta.isEth,
                    tokenAddress: tokenMeta.tokenAddress as `0x${string}` }, payee!, amountWei)];
                }
                asset = privateUnshieldAsset(
                  protocol,
                  chainId,
                  tokenMeta,
                  amountWei
                );
              }
            } catch (e) {
              cliErrorFromCaught(e);
              return;
            }
          }
        }
        let tornadoGasEstimation: PaymasterGasEstimation[] | undefined;
        const privateOp = await runQuietSpinner(
          quiet,
          spin,
          { start: prepareLabel, failure: "Prepare failed." },
          async () => {
            const prepared = await prepareProtocolUnshield({
              client: rpcForHost,
              protocol,
              plugin,
              chainId,
              rpcUrl,
              tokenMeta,
              amountWei,
              amountMax: !!opts.amountMax,
              recipient,
              tailCalls,
              recipientDerivationPath,
              tornadoDelegationPath,
              tornadoMaxFeePerGas,
              tornadoWithdrawalCount,
              tornadoTailCallsGasEstimate,
              tornadoErc20Tail,
              tornadoForwardLeftover: forwardLeftover,
            });
            if (protocol === "privacy-pools" && opts.amountMax && !privateTransfer && tailCalls.length === 0) {
              const exact = (prepared as { exact: { expectedNet: bigint } }).exact;
              amountWei = exact.expectedNet;
            }
            if (protocol === "tornado") {
              if (tornadoExecutor) assertTornadoPreparedExecutor(prepared, tornadoExecutor.address);
              else if (!tornadoDelegationPath) assertTornadoPreparedDirectWithdrawal(prepared, recipient);
              tornadoGasEstimation = await preflightTornadoUnshield(prepared, undefined, {
                allowFallback: tailCalls.length === 0,
              });
            }
            return prepared;
          },
          () =>
            privateTransfer
              ? "Private transfer prepared."
              : "Unshield operation prepared."
        );

        const amountLabel = `${formatUnits(amountWei, tokenMeta.decimals)} ${tokenMeta.symbol}`;
        const via =
          protocol === "railgun"
            ? "Railgun (ERC-4337 bundler)"
            : protocol === "tornado"
              ? "Tornado Cash (ERC-4337 paymaster)"
              : "Privacy Pools (ERC-4337 paymaster)";

        let fees: FeePreview;
        if (protocol === "privacy-pools") {
          const fee = privacyPoolsPreparedFee(privateOp) ?? 0n;
          fees = buildFeePreview({
            kind: "privacy-pools-paymaster",
            amount: fee,
            decimals: tokenMeta.decimals,
            asset: tokenMeta.symbol,
            note: privateTransfer
              ? "paymaster fee paid from private balance; the fresh account receives the transfer amount and any unused-gas refund (not the final recipient)"
              : "paymaster fee paid from private balance so the recipient receives the requested amount (unused gas may refund to the recipient)",
          });
        } else if (protocol === "tornado") {
          const fee = tornadoPreparedFee(privateOp);
          const warning = tornadoEstimationWarning(tornadoGasEstimation ?? [], privateOp);
          fees = buildFeePreview({
            kind: "tornado-paymaster",
            amount: fee,
            decimals: tokenMeta.decimals,
            asset: tokenMeta.symbol,
            note: "fee committed in the prepared withdrawal proof; unused gas may refund to " +
              (tornadoPreparedRefundRecipient(privateOp)?.toLowerCase() === recipient.toLowerCase() ? "the recipient" : "the EIP-7702 executor") +
              (warning ? "; conservative fallback gas (estimation unavailable)" : ""),
          });
          if (warning) {
            if (quiet) console.error(warning);
            else log.warn(warning);
          }
          if (privateTransfer) {
            tornadoFeeInAsset = fee;
            if (transferAmountWei !== undefined && fee + transferAmountWei > amountWei) {
              throw new Error("The prepared Tornado paymaster fee leaves too little for this private transfer. Retry with a smaller transfer amount or more notes. No operation was submitted.");
            }
          }
        } else {
          // railgun
          const bps = railgunUnshieldFeeBps(chainId);
          const treasuryFee = railgunTreasuryFee(amountWei, bps);
          const components: NonNullable<FeePreview["components"]> = [
            {
              label: `treasury (${bps} bps)`,
              amount: treasuryFee.toString(),
              amountFormatted: formatFeeAmount(
                treasuryFee,
                tokenMeta.decimals,
                tokenMeta.symbol
              ),
              asset: tokenMeta.symbol,
            },
          ];
          let bundlerFee = 0n;
          let maxFeePerGas: bigint | undefined;
          try {
            maxFeePerGas = await fetchPimlicoMaxFeePerGas(
              railgunPimlicoBundlerUrl(chainId)
            );
            bundlerFee = estimateRailgunBundlerFeeWei(maxFeePerGas, {
              nativeUnwrap: tokenMeta.isEth,
              tailCallsGasEstimate: railgunTailCallsGasEstimate,
            });
            components.unshift({
              label: isRailgunFeeToken(tokenMeta, chainId)
                ? "bundler (from this asset)"
                : "bundler (from WETH balance)",
              amount: bundlerFee.toString(),
              amountFormatted: formatFeeAmount(bundlerFee, 18, "ETH"),
              asset: "ETH",
            });
          } catch {
            // leave bundler fee as 0
          }
          const primaryAmount = isRailgunFeeToken(tokenMeta, chainId)
            ? bundlerFee + treasuryFee
            : treasuryFee;
          const primaryAsset = isRailgunFeeToken(tokenMeta, chainId)
            ? "ETH"
            : tokenMeta.symbol;
          const primaryDecimals = isRailgunFeeToken(tokenMeta, chainId)
            ? 18
            : tokenMeta.decimals;
          fees = buildFeePreview({
            kind: "railgun-paymaster",
            amount: primaryAmount,
            decimals: primaryDecimals,
            asset: primaryAsset,
            maxFeePerGasWei: maxFeePerGas,
            gasLimit: railgunTailCallsGasEstimate,
            components,
            note: isRailgunFeeToken(tokenMeta, chainId)
              ? railgunTailCallsGasEstimate !== undefined
                ? "bundler + treasury estimate (includes state-override tail gas); actual may differ"
                : "bundler + treasury estimate; actual may differ"
              : railgunTailCallsGasEstimate !== undefined
                ? "primary = treasury; bundler paid separately in WETH (tail gas in estimate)"
                : "primary = treasury; bundler paid separately in WETH",
          });
        }

        if (
          privateTransfer &&
          protocol === "tornado" &&
          transferAmountWei !== undefined &&
          tornadoFeeInAsset !== undefined
        ) {
          const leftover = amountWei - tornadoFeeInAsset - transferAmountWei;
          estimatedLeftoverWei = leftover > 0n ? leftover : 0n;
        }

        const transferLabel =
          privateTransfer && transferAmountWei !== undefined
            ? `${formatUnits(transferAmountWei, tokenMeta.decimals)} ${tokenMeta.symbol}`
            : undefined;
        const leftoverLabel = privateTransfer
          ? `${formatUnits(estimatedLeftoverWei, tokenMeta.decimals)} ${tokenMeta.symbol}`
          : undefined;
        const tornadoResultFields = tornadoGasEstimation ? {
          gasEstimation: tornadoGasEstimation, executor: tornadoPreparedSender(privateOp),
          refundRecipient: tornadoPreparedRefundRecipient(privateOp),
          ...(tornadoExecutor ? { executorAccountIndex: tornadoExecutor.index } : {}),
          ...(!privateTransfer && tailCalls.length === 0 ? {
            expectedRecipientAmountWei: (amountWei - tornadoPreparedFee(privateOp)).toString(),
            expectedRecipientAmountFormatted: formatUnits(amountWei - tornadoPreparedFee(privateOp), tokenMeta.decimals),
          } : {}),
        } : {};
        const privateTransferFields = () =>
          privateTransfer && transferAmountWei !== undefined && payee
            ? {
                to: payee,
                next: recipient,
                transferAmountWei: transferAmountWei.toString(),
                transferAmountFormatted: formatUnits(
                  transferAmountWei,
                  tokenMeta.decimals
                ),
                unshieldAmountWei: amountWei.toString(),
                unshieldAmountFormatted: formatUnits(amountWei, tokenMeta.decimals),
                estimatedLeftoverWei: estimatedLeftoverWei.toString(),
              }
            : {};

        if (!opts.broadcast) {
          const amountRaw = amountWei.toString();
          const amountFormatted = formatUnits(amountWei, tokenMeta.decimals);
          const payload = opts.nonInteractive
            ? privateTransfer
              ? {
                  mode: "prepare" as const,
                  protocol,
                  token: tokenMeta.symbol,
                  ...privateTransferFields(),
                  fees,
                  ...tornadoResultFields,
                  privateOperation: privateOp,
                }
              : {
                  mode: "prepare" as const,
                  protocol,
                  recipient,
                  token: tokenMeta.symbol,
                  amountWei: amountRaw,
                  amountFormatted,
                  fees,
                  ...tornadoResultFields,
                  privateOperation: privateOp,
                }
            : { privateOperation: privateOp, fees };
          if (opts.nonInteractive) {
            logCliJson(payload);
          } else {
            console.log();
            console.log(
              chalk.bold(
                privateTransfer
                  ? "Prepared private transfer (not broadcast)"
                  : "Prepared private operation (not broadcast)"
              )
            );
            if (privateTransfer && transferLabel && payee && leftoverLabel) {
              console.log(`  Transfer: ${transferLabel}`);
              console.log(`  To: ${payee}`);
              console.log(`  Unshield: ${amountLabel}`);
              console.log(`  Fresh account: ${recipient}`);
              console.log(`  Estimated leftover on fresh account: ${leftoverLabel}`);
            }
            console.log(
              chalk.dim(
                protocol === "railgun"
                  ? `This signed UserOperation is not an EIP-1559 transaction — submit it with kohaku-rg-js-wrapper's sendUserOperation(), the ${via}, or compatible tooling.`
                  : `This object is not a normal EIP-1559 transaction — submit it with the SDK ${chalk.bold("broadcast()")} method, the ${via}, or compatible tooling.`
              )
            );
            console.log(
              chalk.dim(
                "Add --broadcast to submit from this CLI (same confirmation as before)."
              )
            );
            console.log();
            printFeePreview(fees);
            console.log();
            console.log(chalk.bold("JSON (pipe or save for tooling):"));
            logCliJson(
              privateTransfer
                ? { ...privateTransferFields(), privateOperation: privateOp }
                : { privateOperation: privateOp },
              2
            );
            console.log(
              chalk.green(
                privateTransfer
                  ? "✔ Private transfer dry run complete."
                  : "✔ Unshield dry run complete."
              )
            );
          }
          return;
        }

        if (!opts.nonInteractive) {
          // Blank line so @inquirer confirm is not drawn over the clack stop line.
          console.log();
          const tornadoConfirmExtra =
            protocol === "tornado"
              ? tornadoUnshieldConfirmExtraLines({
                  recipient,
                  delegationPath: tornadoDelegationPath,
                  executorAccountIndex: tornadoExecutor?.index,
                  refundRecipient: tornadoPreparedRefundRecipient(privateOp),
                  hasTailCalls: tailCalls.length > 0,
                  withdrawalCount: tornadoWithdrawalCount ?? 1,
                  sender: tornadoPreparedSender(privateOp),
                })
              : [];
          const privacyPoolsConfirmExtra =
            protocol === "privacy-pools"
              ? privacyPoolsUnshieldConfirmExtraLines({
                  recipient,
                  delegationPath: recipientDerivationPath,
                  hasTailCalls: tailCalls.length > 0,
                  sender: privacyPoolsPreparedSender(privateOp),
                })
              : [];
          const confirmExtra = [...tornadoConfirmExtra, ...privacyPoolsConfirmExtra];
          const tornadoNetLine = protocol === "tornado" && !privateTransfer && tailCalls.length === 0
            ? `  Expected recipient amount: ${formatUnits(amountWei - tornadoPreparedFee(privateOp), tokenMeta.decimals)} ${tokenMeta.symbol} (after paymaster fee)\n`
            : "";
          const refundLine =
            privateTransfer && protocol === "privacy-pools"
              ? "  Unused-gas refund, if any, stays on the fresh account.\n"
              : "";
          const ok = await confirm({
            message: privateTransfer
              ? `Broadcast this private transfer via ${via}?\n` +
                `  Transfer: ${transferLabel}\n` +
                `  To: ${payee}\n` +
                `  Unshield: ${amountLabel}\n` +
                `  Fresh account: ${recipient}\n` +
                `  Estimated leftover on fresh account: ${leftoverLabel}\n` +
                refundLine +
                (confirmExtra.length > 0 ? `${confirmExtra.join("\n")}\n` : "") +
                `  ${feeConfirmLine(fees)}\n` +
                `This submits the operation to the network and may be irreversible.`
              : `Broadcast this unshield via ${via}?\n` +
                `  Amount: ${amountLabel}\n` +
                `  To: ${recipient}\n` +
                tornadoNetLine +
                (confirmExtra.length > 0 ? `${confirmExtra.join("\n")}\n` : "") +
                `  ${feeConfirmLine(fees)}\n` +
                `This submits the operation to the network and may be irreversible.`,
            default: false,
          });
          if (!ok) {
            log.warn("Cancelled.");
            process.exitCode = 1;
            return;
          }
        }

        const relayResult = await runQuietSpinner(
          quiet,
          spin,
          {
            start: privateTransfer ? "Broadcasting private transfer" : "Broadcasting unshield",
            failure: "Broadcast failed.",
          },
          () => broadcastPreparedPrivateOp(protocol, host, plugin, privateOp, chainId),
          () =>
            privateTransfer
              ? "Private transfer broadcast complete."
              : "Unshield broadcast complete."
        );

        if (persistFreshAccountAfterBroadcast) {
          publicStorage.addNextAccounts(1);
        }

        if (opts.nonInteractive) {
          const amountRaw = amountWei.toString();
          const amountFormatted = formatUnits(amountWei, tokenMeta.decimals);
          const explorerHash = extractUnshieldExplorerHash(relayResult);
          logCliJson(
            privateTransfer
              ? {
                  mode: "broadcast" as const,
                  protocol,
                  token: tokenMeta.symbol,
                  ...privateTransferFields(),
                  fees,
                  ...tornadoResultFields,
                  relay: relayResult ?? null,
                  explorerHash,
                  explorerUrl: explorerHash
                    ? etherscanTxUrl(chainId, explorerHash)
                    : null,
                }
              : {
                  mode: "broadcast" as const,
                  protocol,
                  recipient,
                  token: tokenMeta.symbol,
                  amountWei: amountRaw,
                  amountFormatted,
                  fees,
                  ...tornadoResultFields,
                  relay: relayResult ?? null,
                  explorerHash,
                  explorerUrl: explorerHash
                    ? etherscanTxUrl(chainId, explorerHash)
                    : null,
                }
          );
          return;
        }
        const explorerHash = extractUnshieldExplorerHash(relayResult);
        if (explorerHash) {
          console.log(chalk.bold("Etherscan link:"));
          console.log(chalk.cyan(`  ${etherscanTxUrl(chainId, explorerHash)}`));
        } else {
          const noHashMsg = "No mined transaction hash is available for an Etherscan link.";
          console.log(chalk.dim(noHashMsg));
        }
        completed = true;
          }
        );
      } catch (e) {
        if (spin.active) spin.stop("Failed.", 1);
        cliErrorFromCaught(e);
        return;
      } finally {
        disposePublicClient(rpcForHost);
      }

      if (!opts.nonInteractive && completed) {
        console.log(
          chalk.green(
            opts.privateTransfer
              ? "✔ Private transfer flow completed."
              : "✔ Unshield flow completed."
          )
        );
      }
}

export function registerUnshieldCommand(program: Command): void {
  program
    .command("unshield")
    .description("Unshield private balance to a public address (via protocol relayer/broadcaster)")
    .option(
      "--protocol <protocol>",
      `Protocol: ${SUPPORTED_PROTOCOLS_HELP} (or set DEFAULT_PRIVACY_PROTOCOL)`
    )
    .option("--wallet <name>", cliOptions.walletPickList)
    .option("--password <password>", cliOptions.password)
    .addOption(passwordFileOption())
    .option(
      "--to <address>",
      "Recipient: public address, HD index address, stealth selector (s0), or name (.eth/.gwei/.wei)"
    )
    .option(
      "--next",
      "Unshield to the next fresh public account (persisted only after a successful --broadcast). An index that already has a nonce, balance, or code is saved and skipped."
    )
    .option("--exclude-new-pools", "Tornado only: use classic pools; newer pools may have small anonymity sets")
    .option("--exit-mode <mode>", "Tornado only: paymaster (default) or classic TORN relayer (one original-pool note, no tails)")
    .option("--token <address|symbol|eth>", "Token address or symbol (default: eth)")
    .option("--amount-wei <amount>", "Raw token amount in wei/base units")
    .option("--amount-formatted <amount>", "Decimal amount (converted using token decimals)")
    .option(
      "--amount-max",
      "Unshield the larger single-scheme amount (Railgun: after estimated fees; Privacy Pools: one scheme after its own estimated fees; Tornado: one scheme's full note balance)"
    )
    .option("--rpc-url <url>", cliOptions.rpcUrl)
    .option("--non-interactive", cliOptions.nonInteractiveShieldLike)
    .option(
      "--broadcast",
      "Submit via protocol broadcaster (omit to print the prepared private operation only)"
    )
    .option(
      "--tail-calls <target:calldata[:value],...>",
      "Ordered calls appended to the UserOperation execution (optional value in hex or decimal wei; ERC-20 tails cannot include value). Tornado and Privacy Pools require --next, a stored public HD --to, or a stored stealth --to"
    )
    .option("--without-tor", cliOptions.withoutTor)
    .option("--dataDir <path>", cliOptions.dataDir)
    .action((opts: UnshieldOpts) => runUnshield(opts));
}
