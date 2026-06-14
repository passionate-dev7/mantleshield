/**
 * Adversarial red-team swarm orchestrator.
 *
 * Pipeline per red-team sub-agent:
 *   1. The sub-agent stakes native MNT and files an EIP-712-signed exploit claim against
 *      a specific finding (identified by its PoC Merkle leaf) of an on-chain audit.
 *   2. The fork-exploit RUNNER forks Mantle Sepolia at the latest block (anvil-equivalent
 *      via `forge test --fork-url --fork-block-number`), executes the REAL Foundry PoC
 *      against the LIVE deployed target, and:
 *        - asserts the exploit SUCCEEDS on the fork (drains the live vault),
 *        - measures the exploit tx gasUsed on that exact fork block,
 *        - asserts the SAFE path REVERTS on the same fork state.
 *   3. The runner (an authorized RedTeamArena verifier) reports the verdict on chain:
 *        - confirmExploit(forkBlock, gasUsedExploit, safePathReverted, forkRunHash) mints
 *          the attestation ONLY when the exploit reproduced, OR
 *        - reportFalsePositive(forkRunHash) slashes the sub-agent's stake + ERC-8004 rep
 *          when the PoC could not be reproduced.
 *
 * Nothing here is mocked: the fork is a real fork of Mantle Sepolia, the PoC is a real
 * Foundry test, the gas is real measured gasUsed, and all verdicts are real on-chain txs.
 */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  keccak256,
  encodePacked,
  toBytes,
  type Hex,
  type Address,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import {
  getPublicClient,
  getWalletClient,
  getAgentAccount,
  waitForReceiptWithRetry,
} from './chain.js';
import RedTeamArenaABI from '../../contracts/abis/RedTeamArena.json' with { type: 'json' };

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** Absolute path to the contracts dir so forge runs against the real foundry project. */
const CONTRACTS_DIR = path.resolve(__dirname, '../../contracts');

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------

function getArenaAddress(): Address {
  const addr = process.env.RED_TEAM_ARENA_ADDR;
  if (!addr) {
    throw new Error('RED_TEAM_ARENA_ADDR not set — deploy RedTeamArena first');
  }
  return addr as Address;
}

function getChainId(): number {
  return parseInt(process.env.CHAIN_ID ?? '5003', 10);
}

function getRpcUrl(): string {
  return process.env.MANTLE_RPC_URL ?? 'https://rpc.sepolia.mantle.xyz';
}

const DOMAIN_NAME = 'MantleShieldRedTeam';

// ---------------------------------------------------------------------------
// EIP-712 exploit-claim signing
//
// Mirrors RedTeamArena.CLAIM_TYPEHASH exactly:
//   ExploitClaim(uint256 bountyId,bytes32 targetHash,bytes32 pocLeaf,uint256 agentId,
//                uint256 claimedGas,uint256 nonce,address redTeamer)
// Domain name MUST be keccak256("MantleShieldRedTeam"); a mismatch reverts on chain.
// ---------------------------------------------------------------------------

export interface ExploitClaim {
  bountyId: bigint;
  targetHash: Hex;
  pocLeaf: Hex;
  agentId: bigint;
  claimedGas: bigint;
  nonce: bigint;
  redTeamer: Address;
}

export async function signExploitClaim(claim: ExploitClaim): Promise<Hex> {
  const walletClient = getWalletClient();
  const account = getAgentAccount();

  const domain = {
    name: DOMAIN_NAME,
    version: '1',
    chainId: getChainId(),
    verifyingContract: getArenaAddress(),
  } as const;

  const types = {
    ExploitClaim: [
      { name: 'bountyId', type: 'uint256' },
      { name: 'targetHash', type: 'bytes32' },
      { name: 'pocLeaf', type: 'bytes32' },
      { name: 'agentId', type: 'uint256' },
      { name: 'claimedGas', type: 'uint256' },
      { name: 'nonce', type: 'uint256' },
      { name: 'redTeamer', type: 'address' },
    ],
  } as const;

  return walletClient.signTypedData({
    account,
    domain,
    types,
    primaryType: 'ExploitClaim',
    message: {
      bountyId: claim.bountyId,
      targetHash: claim.targetHash,
      pocLeaf: claim.pocLeaf,
      agentId: claim.agentId,
      claimedGas: claim.claimedGas,
      nonce: claim.nonce,
      redTeamer: claim.redTeamer,
    },
  });
}

// ---------------------------------------------------------------------------
// On-chain: stake + file the signed claim
// ---------------------------------------------------------------------------

export interface StakeResult {
  bountyId: bigint;
  txHash: Hex;
}

/**
 * Stake native MNT and file a signed exploit claim. The bountyId the contract will
 * assign is read on chain (nextBountyId()) and bound into the signature.
 */
export async function stakeExploitClaim(params: {
  auditId: bigint;
  targetHash: Hex;
  pocLeaf: Hex;
  agentId: bigint;
  claimedGas: bigint;
  nonce: bigint;
  stakeWei: bigint;
}): Promise<StakeResult> {
  const publicClient = getPublicClient();
  const walletClient = getWalletClient();
  const account = getAgentAccount();
  const arena = getArenaAddress();

  // Read the bountyId that the next stake will receive, and bind it into the signature.
  const bountyId = (await publicClient.readContract({
    address: arena,
    abi: RedTeamArenaABI,
    functionName: 'nextBountyId',
  })) as bigint;

  const signature = await signExploitClaim({
    bountyId,
    targetHash: params.targetHash,
    pocLeaf: params.pocLeaf,
    agentId: params.agentId,
    claimedGas: params.claimedGas,
    nonce: params.nonce,
    redTeamer: account.address,
  });

  const txHash = await walletClient.writeContract({
    address: arena,
    abi: RedTeamArenaABI,
    functionName: 'stakeExploitClaim',
    args: [
      params.auditId,
      params.targetHash,
      params.pocLeaf,
      params.agentId,
      params.claimedGas,
      params.nonce,
      signature,
    ],
    value: params.stakeWei,
  });

  const receipt = await waitForReceiptWithRetry(txHash);
  if (receipt.status !== 'success') {
    throw new Error(`stakeExploitClaim reverted: ${txHash}`);
  }

  console.log(`[redteam] Staked bounty #${bountyId} (tx: ${txHash})`);
  return { bountyId, txHash };
}

// ---------------------------------------------------------------------------
// Fork-exploit runner
//
// Forks Mantle Sepolia at the latest block and runs the real Foundry PoC against the
// LIVE deployed target. Parses the exploit gasUsed and pass/fail from `forge test`
// JSON output. Returns a structured verdict + a keccak256 fork-run hash binding the
// full forge stdout (the off-chain proof anchored on chain).
// ---------------------------------------------------------------------------

export interface ForkVerdict {
  exploitSucceeded: boolean;   // the exploit PoC passed on the fork (vault drained)
  safePathReverted: boolean;   // the safe-path PoC passed (the fix blocks the attack)
  forkBlock: bigint;           // the Mantle block the fork was pinned to
  gasUsedExploit: bigint;      // MEASURED gasUsed of the exploit tx on the fork
  stolenWei: bigint;           // value drained on the fork (proof of impact)
  forkRunHash: Hex;            // keccak256 of the full forge stdout (off-chain proof)
  rawOutput: string;           // raw forge stdout (for logs / report embedding)
}

/**
 * Run the reentrancy PoC against the live VulnerableVault on a fresh fork.
 *
 * @param targetVault  live VulnerableVault address on Mantle Sepolia
 * @param forkBlock    optional explicit fork block; defaults to the current head
 */
export async function runForkExploit(
  targetVault: Address,
  pocPath = 'test/fork/ReentrancyExploit.fork.sol',
  forkBlock?: bigint,
): Promise<ForkVerdict> {
  const publicClient = getPublicClient();
  const rpcUrl = getRpcUrl();

  const pinnedBlock = forkBlock ?? (await publicClient.getBlockNumber());

  console.log(
    `[redteam] Forking Mantle at block ${pinnedBlock}, running PoC ${pocPath} vs ${targetVault}`,
  );

  const env = {
    ...process.env,
    TARGET_VAULT: targetVault,
    MANTLE_RPC_URL: rpcUrl,
    ETHERSCAN_API_KEY: process.env.ETHERSCAN_API_KEY ?? 'unused',
    FOUNDRY_DISABLE_NIGHTLY_WARNING: '1',
    // The fork profile makes the otherwise-excluded fork PoCs runnable.
    FOUNDRY_PROFILE: 'fork',
  };

  const forgePath = process.env.FORGE_PATH ?? 'forge';
  // Use -vv (not --json): -vv decodes the PoC's emitted `EXPLOIT_GAS_USED` / `STOLEN_WEI`
  // named logs into the text output. forge --json leaves decoded_logs empty, so the
  // measured gas would be lost. We parse the [PASS]/[FAIL] markers and the decoded logs.
  const args = [
    'test',
    '--match-path', pocPath,
    '--fork-url', rpcUrl,
    '--fork-block-number', pinnedBlock.toString(),
    '-vv',
  ];

  let combined = '';
  try {
    const res = await execFileAsync(forgePath, args, {
      cwd: CONTRACTS_DIR,
      env,
      timeout: 180_000,
      maxBuffer: 1024 * 1024 * 32,
    });
    combined = res.stdout + res.stderr;
  } catch (err) {
    // forge test exits non-zero when a test fails. That is a legitimate verdict
    // (the PoC could not be reproduced), not a runner error — capture its output.
    const e = err as { stdout?: string; stderr?: string; message?: string };
    combined = (e.stdout ?? '') + (e.stderr ?? '') + (e.message ?? '');
  }

  // The fork-run hash binds the FULL forge output so the on-chain attestation points at
  // a specific, reproducible run. Anyone can re-run the same PoC at the same fork block.
  const forkRunHash = keccak256(toBytes(combined));

  const parsed = parseForgeOutput(combined);

  return {
    exploitSucceeded: parsed.exploitSucceeded,
    safePathReverted: parsed.safePathPassed,
    forkBlock: pinnedBlock,
    gasUsedExploit: parsed.gasUsedExploit,
    stolenWei: parsed.stolenWei,
    forkRunHash,
    rawOutput: combined,
  };
}

interface ParsedForge {
  exploitSucceeded: boolean;
  safePathPassed: boolean;
  gasUsedExploit: bigint;
  stolenWei: bigint;
}

/**
 * Parse `forge test -vv` text output. -vv decodes the PoC's emitted named logs:
 *   EXPLOIT_GAS_USED: <n>   — the precise gasleft() delta of the exploit call
 *   STOLEN_WEI: <n>         — the value drained on the fork (proof of impact)
 * and prints per-test [PASS]/[FAIL] markers. We bind:
 *   exploitSucceeded = test_exploit_drainsLiveVault PASSED
 *   safePathPassed   = test_safeVault_reverts PASSED (the fix blocks the attack)
 */
function parseForgeOutput(out: string): ParsedForge {
  let gasUsedExploit = 0n;
  let stolenWei = 0n;

  const gm = out.match(/EXPLOIT_GAS_USED:\s*(\d+)/);
  if (gm) gasUsedExploit = BigInt(gm[1]);
  const sm = out.match(/STOLEN_WEI:\s*(\d+)/);
  if (sm) stolenWei = BigInt(sm[1]);

  // A [PASS] line names the test; a [FAIL...] line names a failing one. Match per test.
  const exploitSucceeded = /\[PASS\][^\n]*test_exploit_drainsLiveVault/.test(out);
  const safePathPassed = /\[PASS\][^\n]*test_safeVault_reverts/.test(out);

  return { exploitSucceeded, safePathPassed, gasUsedExploit, stolenWei };
}

// ---------------------------------------------------------------------------
// On-chain: report the verdict (verifier role)
// ---------------------------------------------------------------------------

export async function confirmExploit(
  bountyId: bigint,
  verdict: ForkVerdict,
): Promise<Hex> {
  const walletClient = getWalletClient();
  const arena = getArenaAddress();

  const txHash = await walletClient.writeContract({
    address: arena,
    abi: RedTeamArenaABI,
    functionName: 'confirmExploit',
    args: [
      bountyId,
      verdict.forkBlock,
      verdict.gasUsedExploit,
      verdict.safePathReverted,
      verdict.forkRunHash,
    ],
  });

  const receipt = await waitForReceiptWithRetry(txHash);
  if (receipt.status !== 'success') {
    throw new Error(`confirmExploit reverted: ${txHash}`);
  }
  console.log(`[redteam] Confirmed bounty #${bountyId} on chain (tx: ${txHash})`);
  return txHash;
}

export async function reportFalsePositive(
  bountyId: bigint,
  forkRunHash: Hex,
): Promise<Hex> {
  const walletClient = getWalletClient();
  const arena = getArenaAddress();

  const txHash = await walletClient.writeContract({
    address: arena,
    abi: RedTeamArenaABI,
    functionName: 'reportFalsePositive',
    args: [bountyId, forkRunHash],
  });

  const receipt = await waitForReceiptWithRetry(txHash);
  if (receipt.status !== 'success') {
    throw new Error(`reportFalsePositive reverted: ${txHash}`);
  }
  console.log(`[redteam] Slashed bounty #${bountyId} as false positive (tx: ${txHash})`);
  return txHash;
}

// ---------------------------------------------------------------------------
// Full swarm flow: stake -> fork-run -> verdict
// ---------------------------------------------------------------------------

export interface RedTeamRunResult {
  bountyId: bigint;
  stakeTxHash: Hex;
  verdict: ForkVerdict;
  verdictTxHash: Hex;
  outcome: 'confirmed' | 'false-positive';
}

/**
 * Run one full red-team cycle:
 *   1. stake + signed claim
 *   2. fork-exploit run against the live target
 *   3. on-chain verdict (confirm on reproduction, slash on false positive)
 *
 * The pocLeaf is keccak256(PoC test file content) — the same leaf anchored in the
 * audit's pocRoot, so the exploit attestation links back to the audit finding.
 */
export async function runRedTeamCycle(params: {
  auditId: bigint;
  agentId: bigint;
  targetVault: Address;
  targetHash: Hex;
  pocLeaf: Hex;
  claimedGas: bigint;
  nonce: bigint;
  stakeWei: bigint;
  pocPath?: string;
}): Promise<RedTeamRunResult> {
  // 1. stake + signed claim
  const { bountyId, txHash: stakeTxHash } = await stakeExploitClaim({
    auditId: params.auditId,
    targetHash: params.targetHash,
    pocLeaf: params.pocLeaf,
    agentId: params.agentId,
    claimedGas: params.claimedGas,
    nonce: params.nonce,
    stakeWei: params.stakeWei,
  });

  // 2. fork-exploit run
  const verdict = await runForkExploit(params.targetVault, params.pocPath);
  console.log(
    `[redteam] Fork verdict: exploitSucceeded=${verdict.exploitSucceeded} ` +
      `safePathReverted=${verdict.safePathReverted} gas=${verdict.gasUsedExploit} ` +
      `stolen=${verdict.stolenWei} forkBlock=${verdict.forkBlock}`,
  );

  // 3. on-chain verdict.
  // Mint the attestation ONLY if the exploit reproduced on the fork AND we measured the
  // gas on that block. Otherwise slash the sub-agent for a false positive.
  if (verdict.exploitSucceeded && verdict.gasUsedExploit > 0n) {
    const verdictTxHash = await confirmExploit(bountyId, verdict);
    return { bountyId, stakeTxHash, verdict, verdictTxHash, outcome: 'confirmed' };
  } else {
    const verdictTxHash = await reportFalsePositive(bountyId, verdict.forkRunHash);
    return { bountyId, stakeTxHash, verdict, verdictTxHash, outcome: 'false-positive' };
  }
}

/** keccak256 of a PoC test file's content — the leaf anchored in the audit pocRoot. */
export function pocLeafFromContent(content: string): Hex {
  return keccak256(toBytes(content));
}
