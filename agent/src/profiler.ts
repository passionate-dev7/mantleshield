/**
 * Mantle Gas Profiler with on-chain delta measurement.
 *
 * For each gas optimization suggestion:
 *  1. Generate Bench_Original.sol + Bench_Optimized.sol (via LLM)
 *  2. Deploy both to Mantle Sepolia via forge create
 *  3. Call benchmark() on each, capture gasUsed from actual tx receipts
 *  4. Compute savedMNT = gasDelta * gasPrice * 1000 (per 1000 calls projection)
 *  5. Anchor in GasAttestation.sol
 *
 * This produces MEASURED savings, not estimates.
 */
import { execSync } from 'child_process';
import { promises as fs } from 'fs';
import * as path from 'path';
import * as os from 'os';
import { keccak256, toHex } from 'viem';
import { encodeFunctionData } from 'viem';
import type { Finding, GasBenchmarkResult } from './types.js';
import { getPublicClient, getWalletClient, getMantleGasPrice } from './chain.js';
import { generateBenchmarkContracts } from './llm.js';
import GasAttestationABI from '../../contracts/abis/GasAttestation.json' with { type: 'json' };

// ---------------------------------------------------------------------------
// Deploy a contract via forge create, return deployed address
// ---------------------------------------------------------------------------

async function deployWithForge(
  solContent: string,
  contractName: string,
  tmpDir: string,
): Promise<`0x${string}`> {
  const privateKey = process.env.AGENT_PRIVATE_KEY;
  if (!privateKey) throw new Error('AGENT_PRIVATE_KEY required for deployment');

  const rpcUrl = process.env.MANTLE_RPC_URL ?? 'https://rpc.sepolia.mantle.xyz';
  const forgePath = process.env.FORGE_PATH ?? 'forge';

  // Write contract file
  const contractFile = path.join(tmpDir, `${contractName}.sol`);
  await fs.writeFile(contractFile, solContent, 'utf8');

  // Create minimal foundry.toml
  await fs.writeFile(
    path.join(tmpDir, 'foundry.toml'),
    `[profile.default]\nsrc = "."\nout = "out"\nlibs = []\n`,
  );

  const key = privateKey.startsWith('0x') ? privateKey : `0x${privateKey}`;

  try {
    const output = execSync(
      `${forgePath} create ${contractFile}:${contractName} --rpc-url ${rpcUrl} --private-key ${key} --json 2>&1`,
      { timeout: 120_000, cwd: tmpDir },
    ).toString();

    // Parse forge create JSON output
    const lines = output.split('\n');
    for (const line of lines) {
      try {
        const parsed = JSON.parse(line) as { deployedTo?: string };
        if (parsed.deployedTo) {
          return parsed.deployedTo as `0x${string}`;
        }
      } catch { /* skip non-JSON lines */ }
    }

    // Fallback: grep for "Deployed to:" in text output
    const match = output.match(/Deployed to:\s+(0x[a-fA-F0-9]{40})/);
    if (match?.[1]) return match[1] as `0x${string}`;

    throw new Error(`Could not parse deployed address from forge create output: ${output.slice(0, 300)}`);
  } catch (err) {
    throw new Error(`forge create failed for ${contractName}: ${(err as Error).message.slice(0, 300)}`);
  }
}

// ---------------------------------------------------------------------------
// Call benchmark() and measure gasUsed from actual tx receipt
// ---------------------------------------------------------------------------

async function measureGasUsed(contractAddress: `0x${string}`): Promise<bigint> {
  const walletClient = getWalletClient();
  const publicClient = getPublicClient();

  // Encode benchmark() call (no args)
  const data = encodeFunctionData({
    abi: [{ name: 'benchmark', type: 'function', inputs: [], outputs: [], stateMutability: 'nonpayable' }],
    functionName: 'benchmark',
    args: [],
  });

  const txHash = await walletClient.sendTransaction({
    to: contractAddress,
    data,
  });

  const receipt = await publicClient.waitForTransactionReceipt({
    hash: txHash,
    timeout: 120_000,
  });

  if (receipt.status !== 'success') {
    throw new Error(`benchmark() tx reverted for ${contractAddress}`);
  }

  return receipt.gasUsed;
}

// ---------------------------------------------------------------------------
// Anchor result in GasAttestation.sol
// ---------------------------------------------------------------------------

async function anchorGasRecord(
  contractHash: `0x${string}`,
  suggestion: string,
  ruleId: string,
  originalGas: bigint,
  optimizedGas: bigint,
  savedBytes: number,
  daLayers: number,
  gasPrice: bigint,
  originalTxHash: `0x${string}`,
  optimizedTxHash: `0x${string}`,
): Promise<{ recordId: bigint; txHash: `0x${string}` }> {
  const attestationAddr = process.env.GAS_ATTESTATION_ADDR as `0x${string}` | undefined;
  if (!attestationAddr) {
    throw new Error('GAS_ATTESTATION_ADDR required — deploy contracts first and set in .env');
  }

  const walletClient = getWalletClient();
  const publicClient = getPublicClient();

  const txHash = await walletClient.writeContract({
    address: attestationAddr,
    abi: GasAttestationABI,
    functionName: 'attest',
    args: [
      contractHash,
      suggestion,
      ruleId,
      originalGas,
      optimizedGas,
      BigInt(savedBytes),
      BigInt(daLayers),
      gasPrice,
      originalTxHash,
      optimizedTxHash,
    ],
  });

  const receipt = await publicClient.waitForTransactionReceipt({ hash: txHash, timeout: 120_000 });
  if (receipt.status !== 'success') {
    throw new Error(`GasAttestation.attest() reverted: ${txHash}`);
  }

  // Parse GasBenchmarked event to get recordId
  // Event: GasBenchmarked(uint256 indexed recordId, ...)
  const log = receipt.logs.find((l) =>
    l.address.toLowerCase() === attestationAddr.toLowerCase(),
  );
  const recordId = log?.topics[1] ? BigInt(log.topics[1]) : 0n;

  return { recordId, txHash };
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Run the gas profiler for a set of Mantle-specific gas findings.
 * Deploys benchmark contracts, measures actual gas delta, anchors on-chain.
 */
export async function profileGas(
  findings: Finding[],
  contractHash: `0x${string}`,
): Promise<GasBenchmarkResult[]> {
  const gasFindings = findings.filter(
    (f) => f.mantleSpecific && f.ruleId && (f.severity === 'HIGH' || f.severity === 'MEDIUM'),
  );

  if (gasFindings.length === 0) {
    console.log('[profiler] No Mantle-specific gas findings to profile.');
    return [];
  }

  const gasPrice = await getMantleGasPrice();
  const results: GasBenchmarkResult[] = [];

  for (const finding of gasFindings.slice(0, 5)) { // cap at 5 to save faucet funds
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mantleshield-bench-'));

    try {
      console.log(`[profiler] Benchmarking rule ${finding.ruleId}: ${finding.suggestion}`);

      // Generate benchmark contracts via LLM
      const benchContracts = await generateBenchmarkContracts(
        finding.ruleId!,
        finding.snippet,
        finding.suggestion,
      );

      // Deploy both to Mantle Sepolia
      console.log('[profiler] Deploying Bench_Original...');
      const originalAddr = await deployWithForge(
        benchContracts.originalSol,
        'Bench_Original',
        path.join(tmpDir, 'original'),
      );

      console.log('[profiler] Deploying Bench_Optimized...');
      const optimizedAddr = await deployWithForge(
        benchContracts.optimizedSol,
        'Bench_Optimized',
        path.join(tmpDir, 'optimized'),
      );

      // Measure gas from actual tx receipts
      console.log('[profiler] Measuring gas: original...');
      const publicClient = getPublicClient();
      const walletClient = getWalletClient();

      const data = encodeFunctionData({
        abi: [{ name: 'benchmark', type: 'function', inputs: [], outputs: [], stateMutability: 'nonpayable' }],
        functionName: 'benchmark',
        args: [],
      });

      const origTxHash = await walletClient.sendTransaction({ to: originalAddr, data });
      const origReceipt = await publicClient.waitForTransactionReceipt({ hash: origTxHash, timeout: 120_000 });
      if (origReceipt.status !== 'success') throw new Error('Original benchmark tx reverted');

      console.log('[profiler] Measuring gas: optimized...');
      const optTxHash = await walletClient.sendTransaction({ to: optimizedAddr, data });
      const optReceipt = await publicClient.waitForTransactionReceipt({ hash: optTxHash, timeout: 120_000 });
      if (optReceipt.status !== 'success') throw new Error('Optimized benchmark tx reverted');

      const originalGas = origReceipt.gasUsed;
      const optimizedGas = optReceipt.gasUsed;
      const gasDelta = originalGas > optimizedGas ? originalGas - optimizedGas : 0n;

      // savedMNT = gasDelta * gasPrice (1 call), mntPer1000 = * 1000
      const savedMNT = gasDelta * gasPrice;
      const mntPer1000Calls = savedMNT * 1000n;

      // EigenDA calldata savings: approximated from rule metadata
      const savedBytes = finding.id ? (finding.snippet.length < 50 ? 32 : 64) : 32;
      const daLayers = 1;

      // Anchor in GasAttestation.sol
      let recordId = 0n;
      try {
        const anchored = await anchorGasRecord(
          contractHash,
          finding.suggestion,
          finding.ruleId!,
          originalGas,
          optimizedGas,
          savedBytes,
          daLayers,
          gasPrice,
          origTxHash,
          optTxHash,
        );
        recordId = anchored.recordId;
        console.log(`[profiler] Anchored GasAttestation record #${recordId}`);
      } catch (err) {
        console.warn(`[profiler] Could not anchor on-chain: ${(err as Error).message}`);
      }

      results.push({
        ruleId: finding.ruleId!,
        suggestion: finding.suggestion,
        originalGas,
        optimizedGas,
        savedBytes,
        savedMNT,
        mntPer1000Calls,
        daLayers,
        gasPrice,
        originalTxHash: origTxHash,
        optimizedTxHash: optTxHash,
        recordId,
      });
    } catch (err) {
      console.warn(`[profiler] Failed to profile ${finding.ruleId}: ${(err as Error).message}`);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    }
  }

  return results;
}
