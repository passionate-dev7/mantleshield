/**
 * LLM synthesis via OpenRouter.
 * Uses the openai package pointed at https://openrouter.ai/api/v1.
 * Requires OPENROUTER_API_KEY and OPENROUTER_MODEL env vars.
 *
 * Responsibilities:
 *  - Deduplicate and triage Slither + Mantle-rule findings
 *  - Add Mantle-specific rationale and fix suggestions
 *  - Generate PoC test templates for CRITICAL/HIGH findings
 *  - Produce a reasoning trace per finding
 */
import OpenAI from 'openai';
import * as dotenv from 'dotenv';
import type { Finding } from './types.js';

dotenv.config();

const OPENROUTER_BASE = 'https://openrouter.ai/api/v1';

function getOpenRouterClient(): OpenAI {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) {
    throw new Error('OPENROUTER_API_KEY is required — set it in .env');
  }
  return new OpenAI({
    apiKey,
    baseURL: OPENROUTER_BASE,
    defaultHeaders: {
      'HTTP-Referer': 'https://mantleshield.xyz',
      'X-Title': 'MantleShield',
    },
  });
}

function getModel(): string {
  return process.env.OPENROUTER_MODEL ?? 'meta-llama/llama-3.3-70b-instruct:free';
}

// ---------------------------------------------------------------------------
// System prompt: Mantle-aware security context
// ---------------------------------------------------------------------------

const SYSTEM_PROMPT = `You are MantleShield, an expert smart contract security auditor specialized in Mantle L2 and EigenDA.

Key facts about Mantle that differ from Ethereum mainnet:
- L1 data posting (calldata bytes + state diffs) dominates total tx cost at ~90%. L2 execution is near-free.
- calldata bytes posted to EigenDA: non-zero bytes cost 16 gas units, zero bytes cost 4 gas units.
- Optimization priority: minimize EigenDA bytes first, then L2 execution.
- block.timestamp is adjustable by the centralized sequencer within bounds.
- Mantle is an optimistic rollup with a 7-day fraud proof window — premature finality is a vulnerability.
- Sequencer MEV: sequencer sees all txns — sandwich attacks are a distinct threat class.
- Custom errors (4 bytes calldata) vs string reverts (40+ bytes) have HIGH impact on Mantle.
- String public state vars are HIGH priority to replace with bytes32 or IPFS hashes.
- calldata parameters for external functions are posted to EigenDA — use memory for large params.

When producing findings:
1. Cite exact line numbers.
2. Explain why each finding matters specifically on Mantle (not generic Ethereum advice).
3. Provide a concrete, actionable fix with code example.
4. Never produce riskScore = 0 if any tool returned an error.
5. Include a brief reasoning trace explaining your analysis.`;

// ---------------------------------------------------------------------------
// Finding synthesis
// ---------------------------------------------------------------------------

export interface SynthesizedFinding extends Finding {
  reasoningTrace: string;
}

export interface SynthesisResult {
  findings: SynthesizedFinding[];
  riskScore: number;
  summary: string;
}

/**
 * Synthesize raw tool findings through LLM for deduplication, triage, and enrichment.
 * Fails loudly if OPENROUTER_API_KEY is missing.
 */
export async function synthesizeFindings(
  sourceCode: string,
  rawFindings: Finding[],
): Promise<SynthesisResult> {
  const client = getOpenRouterClient();

  const findingsJson = JSON.stringify(
    rawFindings.map((f) => ({
      id: f.id,
      severity: f.severity,
      category: f.category,
      line: f.line,
      snippet: f.snippet,
      rationale: f.rationale,
      suggestion: f.suggestion,
      mantleSpecific: f.mantleSpecific,
      ruleId: f.ruleId,
    })),
    null,
    2,
  );

  const userPrompt = `Analyze this Solidity smart contract for security vulnerabilities and gas optimizations.

SOURCE CODE (first 6000 chars):
\`\`\`solidity
${sourceCode.slice(0, 6000)}
\`\`\`

RAW TOOL FINDINGS (${rawFindings.length} total):
\`\`\`json
${findingsJson.slice(0, 4000)}
\`\`\`

Instructions:
1. Deduplicate overlapping findings (keep the highest severity version).
2. Enrich each finding with Mantle-specific rationale.
3. Add any critical findings the tools missed.
4. Assign a risk score 0-100 (0 = clean, 100 = critical issues).
5. NEVER assign riskScore 0 if there are HIGH or CRITICAL findings.

Respond with valid JSON in this exact format:
{
  "riskScore": <0-100>,
  "summary": "<one paragraph executive summary>",
  "findings": [
    {
      "id": "<finding id>",
      "severity": "CRITICAL|HIGH|MEDIUM|LOW|INFO",
      "category": "<category>",
      "line": <line number>,
      "endLine": <end line or same as line>,
      "snippet": "<relevant code snippet>",
      "rationale": "<why this matters on Mantle>",
      "suggestion": "<concrete fix with code example>",
      "mantleSpecific": true|false,
      "ruleId": "<rule ID if applicable>",
      "reasoningTrace": "<brief reasoning chain>"
    }
  ]
}`;

  const response = await client.chat.completions.create({
    model: getModel(),
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: userPrompt },
    ],
    response_format: { type: 'json_object' },
    temperature: 0.1,
    max_tokens: 4096,
  });

  const content = response.choices[0]?.message?.content;
  if (!content) {
    throw new Error('[llm] Empty response from OpenRouter');
  }

  let parsed: { riskScore: number; summary: string; findings: SynthesizedFinding[] };
  try {
    parsed = JSON.parse(content);
  } catch (err) {
    throw new Error(`[llm] Failed to parse OpenRouter JSON response: ${(err as Error).message}`);
  }

  if (!Array.isArray(parsed.findings)) {
    throw new Error('[llm] Response missing findings array');
  }

  return parsed;
}

// ---------------------------------------------------------------------------
// PoC test generation
// ---------------------------------------------------------------------------

export interface PoCTest {
  findingId: string;
  filename: string;
  content: string;
}

/**
 * Generate a runnable Foundry PoC test for a CRITICAL/HIGH finding.
 * Fails loudly if OPENROUTER_API_KEY is missing.
 */
export async function generatePoC(
  sourceCode: string,
  finding: Finding,
  contractName: string,
): Promise<PoCTest> {
  const client = getOpenRouterClient();

  const pocPrompt = `Generate a minimal, runnable Foundry test that demonstrates the following smart contract vulnerability.

CONTRACT NAME: ${contractName}
FINDING ID: ${finding.id}
SEVERITY: ${finding.severity}
CATEGORY: ${finding.category}
LINE: ${finding.line}
SNIPPET: ${finding.snippet}
RATIONALE: ${finding.rationale}

SOURCE CODE (relevant section):
\`\`\`solidity
${sourceCode.slice(0, 4000)}
\`\`\`

Requirements:
1. The test MUST be a complete Foundry test file (pragma, import, contract PoC_${finding.category.replace(/[^a-zA-Z0-9]/g, '_')} is Test).
2. The test MUST trigger/demonstrate the vulnerability (test passes = exploit works).
3. Use fork mode: add comment "// Run: forge test --fork-url https://rpc.sepolia.mantle.xyz --match-contract PoC_..."
4. Keep it minimal — only the code needed to demonstrate the vulnerability.
5. Use vm.label, vm.prank, deal helpers as needed.
6. The test function MUST be named test_exploit() and MUST pass when the vulnerability exists.

Respond with ONLY the Solidity file content, no markdown code blocks, no explanation.`;

  const response = await client.chat.completions.create({
    model: getModel(),
    messages: [
      {
        role: 'system',
        content: 'You are an expert Solidity security researcher. Generate precise, minimal Foundry PoC tests.',
      },
      { role: 'user', content: pocPrompt },
    ],
    temperature: 0.15,
    max_tokens: 2048,
  });

  const content = response.choices[0]?.message?.content;
  if (!content) {
    throw new Error(`[llm] Empty PoC response for finding ${finding.id}`);
  }

  // Strip markdown code fences if present
  const cleaned = content
    .replace(/^```solidity\s*/m, '')
    .replace(/^```\s*/m, '')
    .replace(/```\s*$/m, '')
    .trim();

  const safeCategory = finding.category.replace(/[^a-zA-Z0-9_]/g, '_').slice(0, 30);
  const filename = `test_PoC_${safeCategory}_${finding.id.slice(-8)}.t.sol`;

  return {
    findingId: finding.id,
    filename,
    content: cleaned,
  };
}

// ---------------------------------------------------------------------------
// Benchmark contract generation (for gas profiler)
// ---------------------------------------------------------------------------

export interface BenchmarkContracts {
  originalSol: string;
  optimizedSol: string;
  benchmarkFunctionSig: string;
}

/**
 * Generate a pair of benchmark contracts (original + optimized) for a gas rule match.
 * Used by the gas profiler to measure actual on-chain gas savings.
 */
export async function generateBenchmarkContracts(
  ruleId: string,
  snippet: string,
  suggestion: string,
): Promise<BenchmarkContracts> {
  const client = getOpenRouterClient();

  const prompt = `Generate a pair of minimal Solidity benchmark contracts to measure gas savings for Mantle optimization rule ${ruleId}.

RULE: ${suggestion}
SNIPPET FROM CONTRACT:
${snippet}

Requirements:
1. Generate TWO contracts: Bench_Original and Bench_Optimized
2. Each contract MUST have a function named benchmark() that exercises the pattern
3. Keep contracts minimal (< 30 lines each)
4. The optimized version MUST actually save gas on Mantle L2
5. Include pragma solidity ^0.8.24;

Respond with valid JSON:
{
  "originalSol": "// SPDX-License-Identifier: MIT\\npragma solidity ^0.8.24;\\ncontract Bench_Original { ... }",
  "optimizedSol": "// SPDX-License-Identifier: MIT\\npragma solidity ^0.8.24;\\ncontract Bench_Optimized { ... }",
  "benchmarkFunctionSig": "benchmark()"
}`;

  const response = await client.chat.completions.create({
    model: getModel(),
    messages: [
      {
        role: 'system',
        content: 'You are an expert Solidity gas optimizer for Mantle L2. Generate precise benchmark contracts.',
      },
      { role: 'user', content: prompt },
    ],
    response_format: { type: 'json_object' },
    temperature: 0.1,
    max_tokens: 1500,
  });

  const content = response.choices[0]?.message?.content;
  if (!content) {
    throw new Error(`[llm] Empty benchmark response for rule ${ruleId}`);
  }

  const parsed = JSON.parse(content) as BenchmarkContracts;
  if (!parsed.originalSol || !parsed.optimizedSol) {
    throw new Error(`[llm] Invalid benchmark contract response for rule ${ruleId}`);
  }

  return parsed;
}
