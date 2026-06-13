/**
 * Mantle/EigenDA-specific gas optimization rules.
 *
 * Rules G-01..G-15 adapted from github.com/idan57570idan-svg/mantle-audit-assistant (MIT)
 * Rules DA-01..DA-05 are original MantleShield rules for EigenDA batch-layer cost modeling.
 *
 * Key principle: On Mantle, L1 data posting (calldata bytes + storage writes) dominates
 * total transaction cost at ~90%. Ethereum-native optimization heuristics are inverted.
 */
import type { MantleGasRule, MantleRuleMatch } from './types.js';

// ---------------------------------------------------------------------------
// Helper: scan source for line-level matches
// ---------------------------------------------------------------------------

function findLines(
  source: string,
  pattern: RegExp,
): Array<{ line: number; match: string }> {
  const lines = source.split('\n');
  const results: Array<{ line: number; match: string }> = [];
  for (let i = 0; i < lines.length; i++) {
    if (pattern.test(lines[i])) {
      results.push({ line: i + 1, match: lines[i].trim() });
    }
  }
  return results;
}

function findLineRange(
  source: string,
  startPattern: RegExp,
  endPattern: RegExp,
): Array<{ line: number; endLine: number; snippet: string }> {
  const lines = source.split('\n');
  const results: Array<{ line: number; endLine: number; snippet: string }> = [];
  let inside = false;
  let startLine = 0;
  for (let i = 0; i < lines.length; i++) {
    if (!inside && startPattern.test(lines[i])) {
      inside = true;
      startLine = i + 1;
    }
    if (inside && endPattern.test(lines[i])) {
      results.push({
        line: startLine,
        endLine: i + 1,
        snippet: lines.slice(startLine - 1, i + 1).join('\n').trim().slice(0, 200),
      });
      inside = false;
    }
  }
  return results;
}

// ---------------------------------------------------------------------------
// Rules definition
// ---------------------------------------------------------------------------

export const MANTLE_GAS_RULES: MantleGasRule[] = [
  // -------------------------------------------------------------------------
  // G-01: calldata vs memory (adapted from mantle-audit-assistant G-03)
  // On Mantle, external function calldata is posted to EigenDA — using memory
  // avoids the DA posting cost for large params.
  // -------------------------------------------------------------------------
  {
    id: 'G-01',
    title: 'calldata parameter increases EigenDA posting cost',
    description:
      'External function parameters declared as `calldata` are posted to EigenDA verbatim. ' +
      'For large arrays or strings, consider decoding off-chain and passing a hash + EigenDA blob ref.',
    impact: 'HIGH',
    daImpact: true,
    detect(source: string): MantleRuleMatch[] {
      const hits = findLines(
        source,
        /function\s+\w+\s*\([^)]*\bcalldata\b[^)]*\)\s*(external|public)/,
      );
      return hits.map((h) => ({
        ruleId: 'G-01',
        line: h.line,
        snippet: h.match,
        estimatedSavedBytes: 32,
        estimatedDaLayers: 1,
      }));
    },
  },

  // -------------------------------------------------------------------------
  // G-02: string public state variables (adapted from mantle-audit-assistant G-10)
  // Each character = 1 calldata byte on DA. Replace with bytes32 or IPFS hash.
  // -------------------------------------------------------------------------
  {
    id: 'G-02',
    title: 'string public state variable — high DA cost',
    description:
      'Public string state variables cost 1 byte per character in calldata when read/updated. ' +
      'Replace with bytes32 for short strings or an IPFS CID reference.',
    impact: 'HIGH',
    daImpact: true,
    detect(source: string): MantleRuleMatch[] {
      const hits = findLines(source, /\bstring\s+public\s+\w+/);
      return hits.map((h) => ({
        ruleId: 'G-02',
        line: h.line,
        snippet: h.match,
        estimatedSavedBytes: 28,
        estimatedDaLayers: 1,
      }));
    },
  },

  // -------------------------------------------------------------------------
  // G-03: Custom errors vs string reverts
  // revert("message") = 40+ bytes in calldata; revert CustomError() = 4 bytes.
  // -------------------------------------------------------------------------
  {
    id: 'G-03',
    title: 'String revert costs 40+ calldata bytes — use custom error',
    description:
      'revert("message") encodes the full string into calldata posted to EigenDA. ' +
      'A custom error selector is 4 bytes, saving ~36+ bytes per revert path.',
    impact: 'HIGH',
    daImpact: true,
    detect(source: string): MantleRuleMatch[] {
      const hits = findLines(source, /revert\s*\(\s*["'][^"']{3,}["']\s*\)/);
      return hits.map((h) => ({
        ruleId: 'G-03',
        line: h.line,
        snippet: h.match,
        estimatedSavedBytes: 36,
        estimatedDaLayers: 1,
      }));
    },
  },

  // -------------------------------------------------------------------------
  // G-04: require with string message
  // Same as G-03 but via require().
  // -------------------------------------------------------------------------
  {
    id: 'G-04',
    title: 'require() with string message — use custom error + if/revert',
    description:
      'require(cond, "message") incurs the full string cost in calldata. ' +
      'Use if (!cond) revert CustomError() instead.',
    impact: 'MEDIUM',
    daImpact: true,
    detect(source: string): MantleRuleMatch[] {
      const hits = findLines(source, /require\s*\([^,)]+,\s*["'][^"']{3,}["']\s*\)/);
      return hits.map((h) => ({
        ruleId: 'G-04',
        line: h.line,
        snippet: h.match,
        estimatedSavedBytes: 30,
        estimatedDaLayers: 1,
      }));
    },
  },

  // -------------------------------------------------------------------------
  // G-05: block.timestamp on L2 — sequencer can manipulate
  // -------------------------------------------------------------------------
  {
    id: 'G-05',
    title: 'block.timestamp used in logic — Mantle sequencer can adjust',
    description:
      'On Mantle (centralized sequencer), block.timestamp is adjustable within bounds. ' +
      'Do not use for time-sensitive logic like auction deadlines or unlock schedules without tolerance.',
    impact: 'HIGH',
    daImpact: false,
    detect(source: string): MantleRuleMatch[] {
      const hits = findLines(source, /block\.timestamp\s*(>|<|>=|<=|==|!=|\+|-)/);
      return hits.map((h) => ({
        ruleId: 'G-05',
        line: h.line,
        snippet: h.match,
      }));
    },
  },

  // -------------------------------------------------------------------------
  // G-06: L2 finality assumption — 7-day fraud proof window
  // -------------------------------------------------------------------------
  {
    id: 'G-06',
    title: 'Premature finality assumption — Mantle has 7-day challenge window',
    description:
      'Mantle is an optimistic rollup with a 7-day fraud proof window. ' +
      'Settlement logic that assumes L2 finality within minutes is vulnerable to state reversal.',
    impact: 'HIGH',
    daImpact: false,
    detect(source: string): MantleRuleMatch[] {
      // Detect patterns that suggest short finality windows (< 1 day in seconds)
      const hits = findLines(source, /\b(finalized|settled|confirmed)\b.*block\.number/i);
      return hits.map((h) => ({
        ruleId: 'G-06',
        line: h.line,
        snippet: h.match,
      }));
    },
  },

  // -------------------------------------------------------------------------
  // G-07: SLOAD in a loop — storage caching
  // On Mantle, SLOAD is cheap L2 execution but updating storage emits state diffs to DA.
  // -------------------------------------------------------------------------
  {
    id: 'G-07',
    title: 'Storage read (SLOAD) inside loop — cache to reduce DA state diff cost',
    description:
      'Reading a storage variable inside a loop triggers multiple SLOAD opcodes AND ' +
      'multiple state diff entries posted to EigenDA if written. Cache the value in a local variable.',
    impact: 'MEDIUM',
    daImpact: true,
    detect(source: string): MantleRuleMatch[] {
      const loopRanges = findLineRange(
        source,
        /^\s*(for|while)\s*\(/,
        /^\s*\}/,
      );
      const results: MantleRuleMatch[] = [];
      for (const range of loopRanges) {
        // Check if the loop body contains a storage variable pattern
        if (/\w+\[\w+\]/.test(range.snippet) || /\bstate\b/i.test(range.snippet)) {
          results.push({
            ruleId: 'G-07',
            line: range.line,
            endLine: range.endLine,
            snippet: range.snippet.slice(0, 120),
            estimatedDaLayers: 1,
          });
        }
      }
      return results;
    },
  },

  // -------------------------------------------------------------------------
  // G-08: Struct packing — reduce storage slots and calldata width
  // -------------------------------------------------------------------------
  {
    id: 'G-08',
    title: 'Struct with unoptimized field ordering — pack to save storage slots',
    description:
      'Structs with bool/uint8 fields interspersed with uint256 fields waste storage slots. ' +
      'Pack smaller types together to minimize slot count and reduce EigenDA state diff size.',
    impact: 'MEDIUM',
    daImpact: true,
    detect(source: string): MantleRuleMatch[] {
      const structRanges = findLineRange(
        source,
        /\bstruct\s+\w+\s*\{/,
        /^\s*\}/,
      );
      const results: MantleRuleMatch[] = [];
      for (const range of structRanges) {
        const hasUint256 = /\buint256\b/.test(range.snippet);
        const hasBoolOrSmall = /\b(bool|uint8|uint16|uint32)\b/.test(range.snippet);
        if (hasUint256 && hasBoolOrSmall) {
          results.push({
            ruleId: 'G-08',
            line: range.line,
            endLine: range.endLine,
            snippet: range.snippet.slice(0, 120),
            estimatedSavedBytes: 32,
            estimatedDaLayers: 1,
          });
        }
      }
      return results;
    },
  },

  // -------------------------------------------------------------------------
  // G-09: Event emission inside loops — aggregate to single batch event
  // -------------------------------------------------------------------------
  {
    id: 'G-09',
    title: 'Event emitted inside loop — aggregation reduces calldata cost',
    description:
      'Emitting events inside a loop multiplies calldata bytes posted to EigenDA. ' +
      'Aggregate loop data into arrays and emit a single batch event after the loop.',
    impact: 'MEDIUM',
    daImpact: true,
    detect(source: string): MantleRuleMatch[] {
      const loopRanges = findLineRange(
        source,
        /^\s*(for|while)\s*\(/,
        /^\s*\}/,
      );
      const results: MantleRuleMatch[] = [];
      for (const range of loopRanges) {
        if (/\bemit\s+\w+\s*\(/.test(range.snippet)) {
          results.push({
            ruleId: 'G-09',
            line: range.line,
            endLine: range.endLine,
            snippet: range.snippet.slice(0, 120),
            estimatedSavedBytes: 64,
            estimatedDaLayers: 2,
          });
        }
      }
      return results;
    },
  },

  // -------------------------------------------------------------------------
  // G-10: Reentrancy — checks-effects-interactions pattern
  // -------------------------------------------------------------------------
  {
    id: 'G-10',
    title: 'Potential reentrancy — external call before state update',
    description:
      'External calls (transfer, call, send) before state updates enable reentrancy. ' +
      'On Mantle, reentrancy can drain funds before the state diff is committed to EigenDA.',
    impact: 'HIGH',
    daImpact: false,
    detect(source: string): MantleRuleMatch[] {
      const lines = source.split('\n');
      const results: MantleRuleMatch[] = [];
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (/\.(transfer|send)\s*\(|\bcall\s*\{/.test(line)) {
          // Check if the next few lines update state (simple heuristic)
          const nextLines = lines.slice(i + 1, i + 5).join('\n');
          if (/\w+\s*[-+]?=/.test(nextLines)) {
            results.push({
              ruleId: 'G-10',
              line: i + 1,
              snippet: lines.slice(i, i + 3).join('\n').trim().slice(0, 150),
            });
          }
        }
      }
      return results;
    },
  },

  // -------------------------------------------------------------------------
  // G-11: tx.origin for auth — use msg.sender
  // -------------------------------------------------------------------------
  {
    id: 'G-11',
    title: 'tx.origin used for authorization — use msg.sender',
    description:
      'tx.origin checks can be bypassed via contract calls. On Mantle with cross-chain messages, ' +
      'the origin may not be what you expect. Always use msg.sender for auth.',
    impact: 'HIGH',
    daImpact: false,
    detect(source: string): MantleRuleMatch[] {
      const hits = findLines(source, /tx\.origin\s*(==|!=)/);
      return hits.map((h) => ({
        ruleId: 'G-11',
        line: h.line,
        snippet: h.match,
      }));
    },
  },

  // -------------------------------------------------------------------------
  // G-12: Unchecked return values from low-level calls
  // -------------------------------------------------------------------------
  {
    id: 'G-12',
    title: 'Unchecked low-level call return value',
    description:
      'Low-level .call() return value not checked. Failed calls silently continue execution. ' +
      'Always check (bool success, ) = addr.call(...) and revert on failure.',
    impact: 'HIGH',
    daImpact: false,
    detect(source: string): MantleRuleMatch[] {
      const lines = source.split('\n');
      const results: MantleRuleMatch[] = [];
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        // Low-level call without capturing return
        if (/\.\bcall\b\s*[\({]/.test(line) && !/\(bool\s/.test(line) && !/bool\s+\w+\s*,/.test(line)) {
          results.push({
            ruleId: 'G-12',
            line: i + 1,
            snippet: line.trim().slice(0, 150),
          });
        }
      }
      return results;
    },
  },

  // -------------------------------------------------------------------------
  // G-13: Integer overflow/underflow (Solidity < 0.8)
  // -------------------------------------------------------------------------
  {
    id: 'G-13',
    title: 'Pragma < 0.8.0 — no built-in overflow protection',
    description:
      'Solidity < 0.8.0 does not include built-in SafeMath. Use SafeMath library ' +
      'or upgrade to 0.8+ with checked arithmetic.',
    impact: 'CRITICAL',
    daImpact: false,
    detect(source: string): MantleRuleMatch[] {
      const hits = findLines(source, /pragma\s+solidity\s+[^;]*0\.[0-7]\./);
      return hits.map((h) => ({
        ruleId: 'G-13',
        line: h.line,
        snippet: h.match,
      }));
    },
  },

  // -------------------------------------------------------------------------
  // G-14: Missing access control on privileged functions
  // -------------------------------------------------------------------------
  {
    id: 'G-14',
    title: 'Privileged function missing onlyOwner / access modifier',
    description:
      'Functions that modify critical state (owner, fee, pause) should have access modifiers. ' +
      'Missing modifiers allow anyone to call privileged operations.',
    impact: 'CRITICAL',
    daImpact: false,
    detect(source: string): MantleRuleMatch[] {
      const hits = findLines(
        source,
        /function\s+(set|update|transfer|withdraw|pause|upgrade)\w*\s*\([^)]*\)\s*(external|public)\s*(?!.*\bonlyOwner\b)(?!.*\bonly\w+\b)(?!.*\bmodifier\b)/,
      );
      return hits.map((h) => ({
        ruleId: 'G-14',
        line: h.line,
        snippet: h.match,
      }));
    },
  },

  // -------------------------------------------------------------------------
  // G-15: EigenDA calldata compression hint (adapted from mantle-audit-assistant G-15)
  // -------------------------------------------------------------------------
  {
    id: 'G-15',
    title: 'Large bytes/string parameter — consider EigenDA direct post for blobs > 1KB',
    description:
      'Functions accepting large bytes or string parameters post all data to EigenDA. ' +
      'For blobs > 1KB, post directly to IEigenDAServiceManager and pass only the blob ref on-chain.',
    impact: 'HIGH',
    daImpact: true,
    detect(source: string): MantleRuleMatch[] {
      const hits = findLines(
        source,
        /function\s+\w+\s*\([^)]*\b(bytes|string)\b[^)]*\)\s*(external|public)/,
      );
      return hits.map((h) => ({
        ruleId: 'G-15',
        line: h.line,
        snippet: h.match,
        estimatedSavedBytes: 128,
        estimatedDaLayers: 2,
      }));
    },
  },

  // =========================================================================
  // EigenDA-specific rules DA-01..DA-05 (original MantleShield rules)
  // =========================================================================

  // -------------------------------------------------------------------------
  // DA-01: Large string/bytes in events
  // -------------------------------------------------------------------------
  {
    id: 'DA-01',
    title: 'Large string/bytes in event — post to EigenDA blob instead',
    description:
      'Events with large string or bytes fields post all data to EigenDA as calldata. ' +
      'For blobs > 1KB, use IEigenDAServiceManager.disperseBlob() and emit only the commitment hash.',
    impact: 'HIGH',
    daImpact: true,
    detect(source: string): MantleRuleMatch[] {
      const hits = findLines(
        source,
        /event\s+\w+\s*\([^)]*\b(bytes|string)\b[^)]*\)/,
      );
      return hits.map((h) => ({
        ruleId: 'DA-01',
        line: h.line,
        snippet: h.match,
        estimatedSavedBytes: 256,
        estimatedDaLayers: 2,
      }));
    },
  },

  // -------------------------------------------------------------------------
  // DA-02: Unbounded dynamic arrays in function params
  // -------------------------------------------------------------------------
  {
    id: 'DA-02',
    title: 'Unbounded dynamic array parameter — DA cost scales linearly',
    description:
      'Dynamic array parameters with no size bound cause DA cost to scale linearly with input size. ' +
      'Add a max-length check or use pagination patterns.',
    impact: 'MEDIUM',
    daImpact: true,
    detect(source: string): MantleRuleMatch[] {
      const hits = findLines(
        source,
        /function\s+\w+\s*\([^)]*\w+\[\]\s*(calldata|memory)/,
      );
      return hits.map((h) => ({
        ruleId: 'DA-02',
        line: h.line,
        snippet: h.match,
        estimatedDaLayers: 1,
      }));
    },
  },

  // -------------------------------------------------------------------------
  // DA-03: Identical event data emitted in loops
  // -------------------------------------------------------------------------
  {
    id: 'DA-03',
    title: 'Identical event emission in loop — aggregate to batch event',
    description:
      'Emitting the same event type inside a loop posts redundant data to EigenDA multiple times. ' +
      'Collect results in memory arrays and emit a single aggregated batch event.',
    impact: 'MEDIUM',
    daImpact: true,
    detect(source: string): MantleRuleMatch[] {
      const loopRanges = findLineRange(
        source,
        /^\s*(for|while)\s*\(/,
        /^\s*\}/,
      );
      const results: MantleRuleMatch[] = [];
      for (const range of loopRanges) {
        const emitMatches = range.snippet.match(/emit\s+(\w+)\s*\(/g);
        if (emitMatches && emitMatches.length >= 2) {
          results.push({
            ruleId: 'DA-03',
            line: range.line,
            endLine: range.endLine,
            snippet: range.snippet.slice(0, 120),
            estimatedSavedBytes: 32 * (emitMatches.length - 1),
            estimatedDaLayers: 1,
          });
        }
      }
      return results;
    },
  },

  // -------------------------------------------------------------------------
  // DA-04: ABI-encoded structs with many small fields in calldata
  // -------------------------------------------------------------------------
  {
    id: 'DA-04',
    title: 'ABI-encoded struct with many small fields — pack before posting',
    description:
      'Structs with multiple small fields (uint8, bool, address) are ABI-padded to 32 bytes each ' +
      'in calldata, wasting EigenDA DA bytes. Pack fields into a single uint256 or use tight encoding.',
    impact: 'MEDIUM',
    daImpact: true,
    detect(source: string): MantleRuleMatch[] {
      const structRanges = findLineRange(
        source,
        /\bstruct\s+\w+\s*\{/,
        /^\s*\}/,
      );
      const results: MantleRuleMatch[] = [];
      for (const range of structRanges) {
        const smallFields = (range.snippet.match(/\b(bool|uint8|uint16|uint32|address)\b/g) || []).length;
        if (smallFields >= 3) {
          results.push({
            ruleId: 'DA-04',
            line: range.line,
            endLine: range.endLine,
            snippet: range.snippet.slice(0, 120),
            estimatedSavedBytes: smallFields * 31,
            estimatedDaLayers: 1,
          });
        }
      }
      return results;
    },
  },

  // -------------------------------------------------------------------------
  // DA-05: Double DA cost — state write + event with same data
  // -------------------------------------------------------------------------
  {
    id: 'DA-05',
    title: 'Double DA cost — state written and then emitted in same path',
    description:
      'Writing a value to storage AND emitting it in an event in the same execution path ' +
      'posts the data twice to EigenDA (once as state diff, once as event log). ' +
      'Use event-only (off-chain) or storage-only, not both, for data that does not need dual access.',
    impact: 'MEDIUM',
    daImpact: true,
    detect(source: string): MantleRuleMatch[] {
      const lines = source.split('\n');
      const results: MantleRuleMatch[] = [];
      for (let i = 0; i < lines.length - 3; i++) {
        const block = lines.slice(i, i + 5).join('\n');
        // Storage assignment followed shortly by emit with same variable
        const assignMatch = block.match(/(\w+)\s*=\s*[^;]+;/);
        if (assignMatch && /emit\s+\w+/.test(block)) {
          const varName = assignMatch[1];
          if (new RegExp(`emit\\s+\\w+\\s*\\([^)]*\\b${varName}\\b`).test(block)) {
            results.push({
              ruleId: 'DA-05',
              line: i + 1,
              snippet: block.trim().slice(0, 150),
              estimatedSavedBytes: 32,
              estimatedDaLayers: 1,
            });
          }
        }
      }
      return results;
    },
  },
];

/**
 * Run all Mantle gas rules against a Solidity source file.
 */
export function runMantleRules(source: string): import('./types.js').Finding[] {
  const findings: import('./types.js').Finding[] = [];

  for (const rule of MANTLE_GAS_RULES) {
    const matches = rule.detect(source);
    for (const match of matches) {
      const id = `mantleshield-${rule.id}-L${match.line}`;
      findings.push({
        id,
        severity: rule.impact === 'CRITICAL' ? 'CRITICAL' : rule.impact === 'HIGH' ? 'HIGH' : rule.impact === 'MEDIUM' ? 'MEDIUM' : rule.impact === 'LOW' ? 'LOW' : 'INFO',
        category: rule.daImpact ? 'gas-da' : 'gas',
        line: match.line,
        endLine: match.endLine,
        snippet: match.snippet,
        rationale: rule.description,
        suggestion: `Apply ${rule.id} optimization. See rule description for details.`,
        mantleSpecific: true,
        ruleId: rule.id,
        estimatedSavedBytes: match.estimatedSavedBytes,
        estimatedDaLayers: match.estimatedDaLayers,
      });
    }
  }

  return findings;
}
