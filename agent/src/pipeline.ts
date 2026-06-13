/**
 * MantleShield audit pipeline orchestrator.
 *
 * Flow:
 *  1. Static analysis (Slither or AST fallback)
 *  2. Mantle-specific gas rules (20 rules)
 *  3. LLM synthesis via OpenRouter (dedup, triage, enrich)
 *  4. PoC generation for CRITICAL/HIGH findings
 *  5. Gas profiler (deploy benchmarks, measure actual gas delta)
 *  6. IPFS pin (full JSON report)
 *  7. EIP-712 sign all findings
 *  8. On-chain attestation (commit-reveal or attestDirect)
 *
 * Strict no-silent-failure: if any required service is unavailable,
 * throws an error rather than returning fabricated results.
 */
import * as crypto from 'crypto';
import { keccak256, toHex, toBytes } from 'viem';
import type { AuditReport, Finding, GasBenchmarkResult } from './types.js';
import { runSlither } from './slither.js';
import { runMantleRules } from './rules.js';
import { synthesizeFindings } from './llm.js';
import { generatePoCBundle } from './poc.js';
import { profileGas } from './profiler.js';
import { pinToIPFS } from './ipfs.js';
import { signAuditDigest, signAllFindings } from './eip712.js';
import {
  submitCommit,
  submitAttestation,
  submitAttestationDirect,
  recordFindingsOnChain,
  linkGasRecordsToAudit,
} from './attestation.js';
import { getAgentAccount } from './chain.js';

// ---------------------------------------------------------------------------
// Compute target hash
// ---------------------------------------------------------------------------

function computeTargetHash(target: string): `0x${string}` {
  const bytes = new TextEncoder().encode(target);
  return keccak256(bytes);
}

// ---------------------------------------------------------------------------
// Extract contract name from source
// ---------------------------------------------------------------------------

function extractContractName(source: string): string {
  const match = source.match(/\bcontract\s+(\w+)\s*[{(]/);
  return match?.[1] ?? 'Contract';
}

// ---------------------------------------------------------------------------
// Generate audit batch ID for gas attestation linking
// ---------------------------------------------------------------------------

function makeAuditBatchId(targetHash: `0x${string}`, timestamp: number): `0x${string}` {
  const encoded = new TextEncoder().encode(`${targetHash}-${timestamp}`);
  return keccak256(encoded);
}

// ---------------------------------------------------------------------------
// Pipeline options
// ---------------------------------------------------------------------------

export interface PipelineOptions {
  skipGasProfiler?: boolean;    // skip on-chain gas benchmarking (faster)
  skipIPFS?: boolean;           // skip IPFS pinning
  skipAttestation?: boolean;    // skip on-chain attestation
  useCommitReveal?: boolean;    // use commit-reveal (default: attestDirect)
  agentId?: bigint;             // ERC-8004 agent ID
  stakedRep?: bigint;           // reputation to stake (default: 10 per finding)
}

// ---------------------------------------------------------------------------
// Main pipeline
// ---------------------------------------------------------------------------

export async function runAuditPipeline(
  sourceCode: string,
  options: PipelineOptions = {},
): Promise<AuditReport> {
  const timestamp = Math.floor(Date.now() / 1000);
  const targetHash = computeTargetHash(sourceCode);
  const contractName = extractContractName(sourceCode);

  console.log(`[pipeline] Starting audit for ${contractName}`);
  console.log(`[pipeline] Target hash: ${targetHash}`);

  // -------------------------------------------------------------------------
  // Step 1: Static analysis
  // -------------------------------------------------------------------------
  console.log('[pipeline] Step 1/7: Running static analysis...');
  const { findings: slitherFindings, slitherAvailable } = await runSlither(
    sourceCode,
    targetHash,
  );
  console.log(`[pipeline] Slither ${slitherAvailable ? '' : '(AST fallback) '}found ${slitherFindings.length} findings`);

  // -------------------------------------------------------------------------
  // Step 2: Mantle gas rules
  // -------------------------------------------------------------------------
  console.log('[pipeline] Step 2/7: Running Mantle gas rules (20 rules)...');
  const gasRuleFindings = runMantleRules(sourceCode);
  console.log(`[pipeline] Gas rules found ${gasRuleFindings.length} findings`);

  // -------------------------------------------------------------------------
  // Step 3: LLM synthesis
  // -------------------------------------------------------------------------
  console.log('[pipeline] Step 3/7: Synthesizing findings via OpenRouter LLM...');
  const rawFindings = [...slitherFindings, ...gasRuleFindings];
  const synthesis = await synthesizeFindings(sourceCode, rawFindings);
  console.log(`[pipeline] LLM synthesized ${synthesis.findings.length} findings, riskScore=${synthesis.riskScore}`);

  const findings: Finding[] = synthesis.findings.map((f) => ({
    ...f,
    reasoningTrace: (f as { reasoningTrace?: string }).reasoningTrace,
  }));

  // -------------------------------------------------------------------------
  // Step 4: PoC generation
  // -------------------------------------------------------------------------
  console.log('[pipeline] Step 4/7: Generating PoC tests for CRITICAL/HIGH findings...');
  const pocBundle = await generatePoCBundle(sourceCode, findings, contractName);
  console.log(`[pipeline] Generated ${pocBundle.pocs.length} PoC tests, pocRoot=${pocBundle.pocRoot}`);

  // -------------------------------------------------------------------------
  // Step 5: Gas profiler (optional, requires funded wallet + deployed contracts)
  // -------------------------------------------------------------------------
  let gasResults: GasBenchmarkResult[] = [];
  if (!options.skipGasProfiler) {
    console.log('[pipeline] Step 5/7: Running Mantle gas profiler...');
    try {
      gasResults = await profileGas(findings, targetHash);
      console.log(`[pipeline] Gas profiler produced ${gasResults.length} benchmark records`);
    } catch (err) {
      console.warn(`[pipeline] Gas profiler failed (non-fatal): ${(err as Error).message}`);
    }
  } else {
    console.log('[pipeline] Step 5/7: Gas profiler skipped.');
  }

  // -------------------------------------------------------------------------
  // Step 6: IPFS pin
  // -------------------------------------------------------------------------
  let findingsURI = '';
  let reportSha256 = '';
  if (!options.skipIPFS) {
    console.log('[pipeline] Step 6/7: Pinning report to IPFS...');

    // Index generated PoC file content by findingId so the report can embed the
    // runnable test (base64) alongside the forge command. The frontend decodes
    // pocContent and runs pocForgeCommand to reproduce the exploit.
    const pocByFinding = new Map(pocBundle.pocs.map((p) => [p.findingId, p]));

    const reportJson = {
      version: '1',
      timestamp,
      targetHash,
      contractName,
      riskScore: synthesis.riskScore,
      summary: synthesis.summary,
      findings: findings.map((f) => {
        const poc = pocByFinding.get(f.id);
        return {
          id: f.id,
          title: f.category ? `${f.category}: ${f.suggestion}` : f.suggestion,
          severity: f.severity,
          category: f.category,
          line: f.line,
          endLine: f.endLine,
          snippet: f.snippet,
          rationale: f.rationale,
          suggestion: f.suggestion,
          mantleSpecific: f.mantleSpecific,
          ruleId: f.ruleId,
          estimatedSavedBytes: f.estimatedSavedBytes,
          estimatedDaLayers: f.estimatedDaLayers,
          pocGenerated: f.pocGenerated,
          pocFile: f.pocFile,
          pocHash: f.pocHash,
          // Embed the full PoC test content (base64) and the command to run it.
          pocContent: poc ? Buffer.from(poc.content, 'utf8').toString('base64') : undefined,
          pocForgeCommand: poc
            ? `forge test --match-path ${poc.filename} -vvv`
            : undefined,
          // Consumer (FindingCard) reads snake_case reasoning_trace.
          reasoning_trace: f.reasoningTrace,
        };
      }),
      gasResults: gasResults.map((g) => ({
        ruleId: g.ruleId,
        suggestion: g.suggestion,
        originalGas: g.originalGas.toString(),
        optimizedGas: g.optimizedGas.toString(),
        savedMNT: g.savedMNT.toString(),
        mntPer1000Calls: g.mntPer1000Calls.toString(),
        daLayers: g.daLayers,
        savedBytes: g.savedBytes,
        originalTxHash: g.originalTxHash,
        optimizedTxHash: g.optimizedTxHash,
        recordId: g.recordId?.toString(),
      })),
      pocRoot: pocBundle.pocRoot,
      agentId: (options.agentId ?? 0n).toString(),
    };

    try {
      const pinResult = await pinToIPFS(
        reportJson as unknown as Record<string, unknown>,
        `mantleshield-audit-${contractName}-${timestamp}`,
      );
      findingsURI = pinResult.uri;
      reportSha256 = pinResult.sha256;
      console.log(`[pipeline] Pinned to IPFS: ${findingsURI}`);
    } catch (err) {
      console.warn(`[pipeline] IPFS pin failed (non-fatal): ${(err as Error).message}`);
    }
  } else {
    console.log('[pipeline] Step 6/7: IPFS pinning skipped.');
  }

  // -------------------------------------------------------------------------
  // Step 7: EIP-712 sign findings + on-chain attestation
  // -------------------------------------------------------------------------
  let onChainAuditId: bigint | undefined;
  let attestationTxHash: `0x${string}` | undefined;
  const agentId = options.agentId ?? 0n;

  if (!options.skipAttestation) {
    console.log('[pipeline] Step 7/7: Signing findings and attesting on-chain...');
    try {
      const account = getAgentAccount();
      const nonce = BigInt(timestamp); // use timestamp as base nonce for uniqueness
      const stakedRep = options.stakedRep ?? BigInt(
        findings.filter((f) => f.severity === 'CRITICAL' || f.severity === 'HIGH').length * 10,
      );

      // M5: never anchor a fabricated findingsURI. The contract binds findingsURI into
      // the signature, so the URI we sign MUST equal the URI we submit. If the IPFS pin
      // failed (findingsURI empty), abort the attestation rather than anchoring a fake CID.
      if (!findingsURI) {
        throw new Error(
          'findingsURI is empty (IPFS pin failed or skipped) — refusing to attest without a real report URI',
        );
      }

      // Compute gas attestation batch ID
      const auditBatchId = makeAuditBatchId(targetHash, timestamp);
      const gasAttestationId = auditBatchId;

      // Sign the full audit struct, binding findingsURI / gasAttestationId / stakedRep
      // and the submitting auditor (the agent hot wallet) so the signature is non-replayable.
      const agentSignature = await signAuditDigest(
        targetHash,
        findingsURI,
        pocBundle.pocRoot,
        gasAttestationId,
        synthesis.riskScore,
        agentId,
        stakedRep,
        nonce,
        account.address,
      );

      // Sign all findings
      const signedFindings = await signAllFindings(targetHash, agentId, findings, nonce);

      // Attestation. findingsURI is guaranteed non-empty above, and must be the exact
      // value that was bound into the signature.
      //
      // Commit-reveal mode is the front-run-resistant path: commit the
      // keccak256(targetHash, pocRoot, nonce) hash first, wait for it to mine, then
      // reveal via attest() which verifies the commitment. attestDirect() is the
      // self-sequenced path that skips only the commitment check. Both enforce the
      // same signature / caller-auth / nonce-replay guarantees.
      let auditId: bigint;
      let txHash: `0x${string}`;
      if (options.useCommitReveal) {
        // submitCommit() waits for the commit tx receipt before returning, so the
        // reveal is correctly ordered after the commit is mined.
        await submitCommit(targetHash, pocBundle.pocRoot, nonce);
        console.log('[pipeline] Commitment mined. Revealing via attest().');
        ({ auditId, txHash } = await submitAttestation(
          targetHash,
          findingsURI,
          pocBundle.pocRoot,
          gasAttestationId,
          synthesis.riskScore,
          agentId,
          stakedRep,
          nonce,
          agentSignature,
        ));
      } else {
        ({ auditId, txHash } = await submitAttestationDirect(
          targetHash,
          findingsURI,
          pocBundle.pocRoot,
          gasAttestationId,
          synthesis.riskScore,
          agentId,
          stakedRep,
          nonce,
          agentSignature,
        ));
      }

      onChainAuditId = auditId;
      attestationTxHash = txHash;

      // Record signed findings on-chain
      if (signedFindings.length > 0) {
        await recordFindingsOnChain(auditId, signedFindings);
      }

      // Link gas records
      if (gasResults.length > 0) {
        const recordIds = gasResults
          .filter((g) => g.recordId !== undefined)
          .map((g) => g.recordId!);
        if (recordIds.length > 0) {
          await linkGasRecordsToAudit(gasAttestationId, recordIds);
        }
      }

      console.log(`[pipeline] On-chain audit #${onChainAuditId} (tx: ${attestationTxHash})`);
    } catch (err) {
      console.warn(`[pipeline] On-chain attestation failed: ${(err as Error).message}`);
    }
  } else {
    console.log('[pipeline] Step 7/7: On-chain attestation skipped.');
  }

  return {
    targetHash,
    target: sourceCode.slice(0, 100) + (sourceCode.length > 100 ? '...' : ''),
    findings,
    riskScore: synthesis.riskScore,
    timestamp,
    agentId,
    findingsURI: findingsURI || undefined,
    pocRoot: pocBundle.pocRoot,
    gasAttestationId: makeAuditBatchId(targetHash, timestamp),
    onChainAuditId,
    attestationTxHash,
    gasResults,
  };
}
