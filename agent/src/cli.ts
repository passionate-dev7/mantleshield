#!/usr/bin/env node
/**
 * MantleShield CLI
 *
 * Usage:
 *   mantleshield audit <file>            - Full security audit
 *   mantleshield audit <file> --no-gas   - Audit without gas profiler
 *   mantleshield audit <file> --no-ipfs  - Audit without IPFS pinning
 *   mantleshield audit <file> --no-chain - Audit without on-chain attestation
 *   mantleshield gas-profile <file>      - Gas profiling only
 *   mantleshield show <auditId>          - Fetch on-chain audit record
 *   mantleshield challenge <auditId> <evidenceHash> - File on-chain challenge
 *   mantleshield rules                   - List all 20 Mantle gas rules
 *   mantleshield serve [--port <n>]      - Start REST API server
 */
import { Command } from 'commander';
import { promises as fs } from 'fs';
import * as path from 'path';
import * as dotenv from 'dotenv';

dotenv.config();

const program = new Command();

program
  .name('mantleshield')
  .description('Mantle-native smart contract auditor with PoC generation and gas delta measurement')
  .version('1.0.0');

// ---------------------------------------------------------------------------
// audit command
// ---------------------------------------------------------------------------

program
  .command('audit <file>')
  .description('Run full security audit on a Solidity file')
  .option('--no-gas', 'Skip on-chain gas profiler (faster)')
  .option('--no-ipfs', 'Skip IPFS report pinning')
  .option('--no-chain', 'Skip on-chain attestation')
  .option('--commit-reveal', 'Use commit-reveal flow (default: attestDirect)')
  .option('--agent-id <id>', 'ERC-8004 agent ID')
  .option('--json', 'Output raw JSON')
  .action(async (file: string, opts: {
    gas: boolean;
    ipfs: boolean;
    chain: boolean;
    commitReveal: boolean;
    agentId?: string;
    json: boolean;
  }) => {
    const { runAuditPipeline } = await import('./pipeline.js');

    let source: string;
    try {
      source = await fs.readFile(path.resolve(file), 'utf8');
    } catch (err) {
      console.error(`Error reading file: ${(err as Error).message}`);
      process.exit(1);
    }

    console.log(`Auditing ${path.basename(file)} (${source.length} chars)...`);

    try {
      const report = await runAuditPipeline(source, {
        skipGasProfiler: !opts.gas,
        skipIPFS: !opts.ipfs,
        skipAttestation: !opts.chain,
        useCommitReveal: opts.commitReveal,
        agentId: opts.agentId ? BigInt(opts.agentId) : undefined,
      });

      if (opts.json) {
        console.log(
          JSON.stringify(report, (_k, v) => (typeof v === 'bigint' ? v.toString() : v), 2),
        );
        return;
      }

      // Human-readable output
      printReport(report);
    } catch (err) {
      console.error(`Audit failed: ${(err as Error).message}`);
      process.exit(1);
    }
  });

// ---------------------------------------------------------------------------
// gas-profile command
// ---------------------------------------------------------------------------

program
  .command('gas-profile <file>')
  .description('Run Mantle gas profiler on a Solidity file')
  .option('--json', 'Output raw JSON')
  .action(async (file: string, opts: { json: boolean }) => {
    const { runMantleRules } = await import('./rules.js');
    const { profileGas } = await import('./profiler.js');
    const { keccak256 } = await import('viem');

    let source: string;
    try {
      source = await fs.readFile(path.resolve(file), 'utf8');
    } catch (err) {
      console.error(`Error reading file: ${(err as Error).message}`);
      process.exit(1);
    }

    console.log(`Gas profiling ${path.basename(file)}...`);

    try {
      const findings = runMantleRules(source);
      const targetHash = keccak256(new TextEncoder().encode(source));
      const gasResults = await profileGas(findings, targetHash);

      if (opts.json) {
        console.log(
          JSON.stringify(gasResults, (_k, v) => (typeof v === 'bigint' ? v.toString() : v), 2),
        );
        return;
      }

      console.log(`\nGas Profile Results (${gasResults.length} benchmarks):`);
      for (const g of gasResults) {
        console.log(`\n  Rule: ${g.ruleId}`);
        console.log(`  ${g.suggestion}`);
        console.log(`  Original gas: ${g.originalGas.toLocaleString()}`);
        console.log(`  Optimized gas: ${g.optimizedGas.toLocaleString()}`);
        console.log(`  Gas saved: ${(g.originalGas - g.optimizedGas).toLocaleString()}`);
        console.log(`  MNT/1000 calls: ${formatMNT(g.mntPer1000Calls)}`);
        console.log(`  DA layers: ${g.daLayers}`);
        console.log(`  Original tx: ${g.originalTxHash}`);
        console.log(`  Optimized tx: ${g.optimizedTxHash}`);
      }
    } catch (err) {
      console.error(`Gas profile failed: ${(err as Error).message}`);
      process.exit(1);
    }
  });

// ---------------------------------------------------------------------------
// show command
// ---------------------------------------------------------------------------

program
  .command('show <auditId>')
  .description('Fetch on-chain audit record from AuditAttestation.sol')
  .option('--json', 'Output raw JSON')
  .action(async (auditIdStr: string, opts: { json: boolean }) => {
    const { getAuditRecord } = await import('./attestation.js');

    try {
      const record = await getAuditRecord(BigInt(auditIdStr));
      if (opts.json) {
        console.log(
          JSON.stringify(record, (_k, v) => (typeof v === 'bigint' ? v.toString() : v), 2),
        );
        return;
      }
      console.log('\nAudit Record:', JSON.stringify(
        record,
        (_k, v) => (typeof v === 'bigint' ? v.toString() : v),
        2,
      ));
    } catch (err) {
      console.error(`Failed to fetch audit record: ${(err as Error).message}`);
      process.exit(1);
    }
  });

// ---------------------------------------------------------------------------
// challenge command
// ---------------------------------------------------------------------------

program
  .command('challenge <auditId> <evidenceHash>')
  .description('File an on-chain challenge against an audit finding')
  .action(async (auditIdStr: string, evidenceHash: string) => {
    const { challengeFinding } = await import('./attestation.js');

    if (!/^0x[a-fA-F0-9]{64}$/.test(evidenceHash)) {
      console.error('evidenceHash must be a 0x-prefixed 32-byte hex string');
      process.exit(1);
    }

    try {
      const txHash = await challengeFinding(BigInt(auditIdStr), evidenceHash as `0x${string}`);
      console.log(`Challenge filed. Transaction: ${txHash}`);
      console.log(`Explorer: https://sepolia.mantlescan.xyz/tx/${txHash}`);
    } catch (err) {
      console.error(`Challenge failed: ${(err as Error).message}`);
      process.exit(1);
    }
  });

// ---------------------------------------------------------------------------
// rules command
// ---------------------------------------------------------------------------

program
  .command('rules')
  .description('List all 20 Mantle gas optimization rules')
  .action(async () => {
    const { MANTLE_GAS_RULES } = await import('./rules.js');

    console.log('\nMantleShield — 20 Mantle/EigenDA Gas Rules\n');
    console.log('Rules G-01..G-15: adapted from mantle-audit-assistant (MIT)');
    console.log('Rules DA-01..DA-05: original MantleShield EigenDA rules\n');

    for (const rule of MANTLE_GAS_RULES) {
      const daFlag = rule.daImpact ? ' [DA]' : '';
      console.log(`  ${rule.id.padEnd(6)} [${rule.impact}]${daFlag} ${rule.title}`);
    }
  });

// ---------------------------------------------------------------------------
// serve command
// ---------------------------------------------------------------------------

program
  .command('serve')
  .description('Start MantleShield REST API server')
  .option('--port <n>', 'Port to listen on', '3001')
  .action(async (opts: { port: string }) => {
    const { startServer } = await import('./server.js');
    const port = parseInt(opts.port, 10);
    startServer(port);
  });

// ---------------------------------------------------------------------------
// Formatting helpers
// ---------------------------------------------------------------------------

function formatMNT(wei: bigint): string {
  const mnt = Number(wei) / 1e18;
  return `${mnt.toFixed(6)} MNT`;
}

function printReport(report: Awaited<ReturnType<typeof import('./pipeline.js').runAuditPipeline>>): void {
  const SEVERITY_COLORS: Record<string, string> = {
    CRITICAL: '\x1b[31m',
    HIGH: '\x1b[33m',
    MEDIUM: '\x1b[34m',
    LOW: '\x1b[36m',
    INFO: '\x1b[37m',
  };
  const RESET = '\x1b[0m';

  console.log('\n╔══════════════════════════════════════════╗');
  console.log('║       MantleShield Audit Report          ║');
  console.log('╚══════════════════════════════════════════╝\n');

  console.log(`Risk Score: ${report.riskScore}/100`);
  console.log(`Target Hash: ${report.targetHash}`);
  console.log(`Timestamp: ${new Date(report.timestamp * 1000).toISOString()}`);
  if (report.findingsURI) console.log(`IPFS: ${report.findingsURI}`);
  if (report.onChainAuditId !== undefined) {
    console.log(`On-chain Audit #${report.onChainAuditId}`);
    console.log(`  Attestation tx: https://sepolia.mantlescan.xyz/tx/${report.attestationTxHash}`);
  }
  console.log(`PoC Root: ${report.pocRoot}`);

  console.log(`\nFindings (${report.findings.length} total):\n`);

  const bySeverity = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'INFO'];
  for (const sev of bySeverity) {
    const sevFindings = report.findings.filter((f) => f.severity === sev);
    if (sevFindings.length === 0) continue;

    const color = SEVERITY_COLORS[sev] ?? '';
    console.log(`${color}${sev} (${sevFindings.length})${RESET}`);

    for (const f of sevFindings) {
      console.log(`  [${f.ruleId ?? f.category}] Line ${f.line}: ${f.rationale.slice(0, 100)}`);
      if (f.pocGenerated) {
        console.log(`    PoC: ${f.pocFile}`);
        console.log(`    Run: forge test --fork-url https://rpc.sepolia.mantle.xyz --match-contract PoC_`);
      }
    }
    console.log('');
  }

  if (report.gasResults && report.gasResults.length > 0) {
    console.log('Gas Optimization Results:\n');
    console.log('  Rule     Original Gas   Optimized Gas  Saved MNT/1000 DA');
    console.log('  -------- -------------- -------------- -------------- --');
    for (const g of report.gasResults) {
      const ruleId = g.ruleId.padEnd(8);
      const orig = g.originalGas.toLocaleString().padStart(14);
      const opt = g.optimizedGas.toLocaleString().padStart(14);
      const mnt = formatMNT(g.mntPer1000Calls).padStart(14);
      console.log(`  ${ruleId} ${orig} ${opt} ${mnt} ${g.daLayers}`);
    }
  }
}

// ---------------------------------------------------------------------------
// Parse args
// ---------------------------------------------------------------------------

program.parse(process.argv);

if (process.argv.length <= 2) {
  program.help();
}
