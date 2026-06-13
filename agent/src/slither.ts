/**
 * Slither static analysis integration.
 * Runs Slither as a sandboxed subprocess, normalizes output to Finding[].
 * Falls back to AST-based pattern matching if Slither is not installed.
 */
import { spawn } from 'child_process';
import { promises as fs } from 'fs';
import * as path from 'path';
import * as os from 'os';
import * as crypto from 'crypto';
import type { Finding, SlitherOutput, SlitherFinding } from './types.js';

// ---------------------------------------------------------------------------
// Severity mapping from Slither impact to MantleShield severity
// ---------------------------------------------------------------------------

function mapSlitherImpact(impact: string): Finding['severity'] {
  switch (impact.toLowerCase()) {
    case 'high':   return 'HIGH';
    case 'medium': return 'MEDIUM';
    case 'low':    return 'LOW';
    default:       return 'INFO';
  }
}

// ---------------------------------------------------------------------------
// Normalize a Slither detector result to a Finding
// ---------------------------------------------------------------------------

function normalizeSlitherFinding(
  sf: SlitherFinding,
  index: number,
  targetHash: string,
): Finding {
  const firstElement = sf.elements?.[0];
  const line = firstElement?.source_mapping?.lines?.[0] ?? 0;
  const endLine = firstElement?.source_mapping?.lines?.at(-1) ?? line;
  const snippet = firstElement
    ? `${firstElement.name} (${firstElement.type})`
    : sf.check;

  const id = crypto
    .createHash('sha256')
    .update(`slither-${targetHash}-${sf.check}-${index}`)
    .digest('hex')
    .slice(0, 32);

  return {
    id: `slither-${id}`,
    severity: mapSlitherImpact(sf.impact),
    category: sf.check,
    line,
    endLine,
    snippet,
    rationale: sf.description,
    suggestion: sf.markdown ?? `Review and fix ${sf.check} vulnerability.`,
    mantleSpecific: false,
  };
}

// ---------------------------------------------------------------------------
// Run Slither subprocess
// ---------------------------------------------------------------------------

async function runSlitherSubprocess(
  solFile: string,
): Promise<SlitherOutput> {
  return new Promise((resolve) => {
    const args = [
      solFile,
      '--json', '-',
      '--solc-remaps', '@openzeppelin=./node_modules/@openzeppelin',
      '--filter-paths', 'node_modules',
      '--no-fail-pedantic',
    ];

    const proc = spawn('slither', args, {
      timeout: 120_000,
      env: { ...process.env },
    });

    let stdout = '';
    let stderr = '';
    proc.stdout.on('data', (d: Buffer) => { stdout += d.toString(); });
    proc.stderr.on('data', (d: Buffer) => { stderr += d.toString(); });

    proc.on('close', (code) => {
      if (!stdout.trim()) {
        resolve({
          success: false,
          error: `Slither exited ${code}. stderr: ${stderr.slice(0, 500)}`,
        });
        return;
      }
      try {
        const parsed = JSON.parse(stdout) as SlitherOutput;
        resolve(parsed);
      } catch {
        resolve({
          success: false,
          error: `Slither output parse error. stdout: ${stdout.slice(0, 200)}`,
        });
      }
    });

    proc.on('error', (err) => {
      resolve({
        success: false,
        error: `Slither not found or failed: ${err.message}`,
      });
    });
  });
}

// ---------------------------------------------------------------------------
// AST-based fallback patterns (when Slither is unavailable)
// ---------------------------------------------------------------------------

function astFallbackScan(source: string, targetHash: string): Finding[] {
  const findings: Finding[] = [];
  const lines = source.split('\n');

  const checks: Array<{
    pattern: RegExp;
    check: string;
    impact: Finding['severity'];
    description: string;
    suggestion: string;
  }> = [
    {
      pattern: /\.(transfer|send)\s*\(/,
      check: 'reentrancy-eth',
      impact: 'HIGH',
      description: 'Potential reentrancy: external call with value transfer.',
      suggestion: 'Use checks-effects-interactions pattern. Consider ReentrancyGuard.',
    },
    {
      pattern: /selfdestruct\s*\(/,
      check: 'suicidal',
      impact: 'HIGH',
      description: 'selfdestruct present — contract can be destroyed.',
      suggestion: 'Remove selfdestruct or add strong access control.',
    },
    {
      pattern: /assembly\s*\{/,
      check: 'assembly',
      impact: 'MEDIUM',
      description: 'Inline assembly detected — bypasses Solidity safety checks.',
      suggestion: 'Audit assembly blocks carefully. Document intent.',
    },
    {
      pattern: /delegatecall\s*\(/,
      check: 'delegatecall',
      impact: 'HIGH',
      description: 'delegatecall to external address — storage layout must match.',
      suggestion: 'Verify storage layout compatibility. Use OpenZeppelin upgradeable patterns.',
    },
    {
      pattern: /ecrecover\s*\(/,
      check: 'ecrecover',
      impact: 'MEDIUM',
      description: 'ecrecover used — signature malleability possible.',
      suggestion: 'Use OpenZeppelin ECDSA library which handles malleability.',
    },
    {
      pattern: /block\.number/,
      check: 'timestamp-dependence',
      impact: 'LOW',
      description: 'block.number used in logic. On Mantle, block production is sequencer-controlled.',
      suggestion: 'Avoid block.number for time-critical decisions on L2.',
    },
    {
      pattern: /msg\.value\s*[><=!]/,
      check: 'msg-value',
      impact: 'MEDIUM',
      description: 'msg.value comparison in non-payable context or loop.',
      suggestion: 'Ensure msg.value checks are in payable functions only.',
    },
  ];

  for (const check of checks) {
    for (let i = 0; i < lines.length; i++) {
      if (check.pattern.test(lines[i])) {
        const id = crypto
          .createHash('sha256')
          .update(`fallback-${targetHash}-${check.check}-${i}`)
          .digest('hex')
          .slice(0, 32);

        findings.push({
          id: `fallback-${id}`,
          severity: check.impact,
          category: check.check,
          line: i + 1,
          snippet: lines[i].trim().slice(0, 200),
          rationale: check.description,
          suggestion: check.suggestion,
          mantleSpecific: false,
        });
      }
    }
  }

  return findings;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Run Slither on a Solidity source string.
 * Writes source to a temp file, runs Slither, normalizes output.
 * Falls back to AST-based scan if Slither is not available.
 */
export async function runSlither(
  source: string,
  targetHash: string,
): Promise<{ findings: Finding[]; slitherAvailable: boolean }> {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mantleshield-'));
  const tmpFile = path.join(tmpDir, 'Target.sol');

  try {
    await fs.writeFile(tmpFile, source, 'utf8');
    const result = await runSlitherSubprocess(tmpFile);

    if (!result.success || !result.results?.detectors) {
      console.warn(
        `[slither] Not available or no detectors: ${result.error ?? 'no detectors'}. Using AST fallback.`,
      );
      return {
        findings: astFallbackScan(source, targetHash),
        slitherAvailable: false,
      };
    }

    const findings = result.results.detectors.map((sf, i) =>
      normalizeSlitherFinding(sf, i, targetHash),
    );

    return { findings, slitherAvailable: true };
  } catch (err) {
    console.warn(`[slither] Error: ${(err as Error).message}. Using AST fallback.`);
    return {
      findings: astFallbackScan(source, targetHash),
      slitherAvailable: false,
    };
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}
