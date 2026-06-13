'use client';

import { useState } from 'react';
import Link from 'next/link';

const PLACEHOLDER = `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.0;

contract Vault {
    mapping(address => uint256) public balances;

    function deposit() external payable {
        balances[msg.sender] += msg.value;
    }

    function withdraw(uint256 amount) external {
        require(balances[msg.sender] >= amount, "Insufficient balance");
        (bool ok, ) = msg.sender.call{value: amount}("");
        require(ok, "Transfer failed");
        balances[msg.sender] -= amount; // reentrancy: state updated after external call
    }
}`;

export default function AuditPage() {
  const [source, setSource] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submittedId, setSubmittedId] = useState<string | null>(null);
  const [apiError, setApiError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!source.trim()) return;
    setSubmitting(true);
    setApiError(null);
    try {
      const resp = await fetch('/api/audit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ source }),
      });
      if (!resp.ok) {
        const body = await resp.json().catch(() => ({})) as Record<string, unknown>;
        throw new Error((body.error as string | undefined) ?? `HTTP ${resp.status}`);
      }
      const data = await resp.json() as { auditId?: string; jobId?: string };
      if (data.auditId) {
        setSubmittedId(data.auditId);
      } else if (data.jobId) {
        // Long-running job — redirect to explorer with a notice
        setSubmittedId(data.jobId);
      }
    } catch (err) {
      setApiError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-8">
      {/* Hero */}
      <div className="rounded-xl bg-gradient-to-br from-mantle-700 to-mantle-900 text-white px-8 py-10">
        <h1 className="text-3xl font-bold tracking-tight mb-3">
          Smart Contract Auditor for Mantle
        </h1>
        <p className="text-mantle-200 max-w-2xl leading-relaxed">
          The only Mantle-aware auditor that generates runnable Foundry PoC exploits per finding,
          measures real EigenDA gas savings on-chain, and bonds every verdict to an ERC-8004 reputation stake.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          {[
            'Runnable PoC exploits',
            'Measured gas delta on Mantle',
            'ERC-8004 reputation staking',
            '20 Mantle-specific rules',
            'EIP-712 signed findings',
          ].map((f) => (
            <span
              key={f}
              className="text-xs font-medium px-2.5 py-1 bg-white/10 rounded-full border border-white/20"
            >
              {f}
            </span>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        {/* Audit form */}
        <div className="lg:col-span-3">
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="bg-white border border-gray-200 rounded-lg p-5">
              <label className="block text-sm font-semibold text-gray-800 mb-3">
                Paste your Solidity contract
              </label>
              <textarea
                value={source}
                onChange={(e) => setSource(e.target.value)}
                placeholder={PLACEHOLDER}
                rows={16}
                className="w-full font-mono text-xs border border-gray-200 rounded p-3 resize-none focus:outline-none focus:ring-2 focus:ring-mantle-400 bg-gray-50 leading-relaxed"
              />
              <div className="mt-3 flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setSource(PLACEHOLDER)}
                  className="text-xs text-gray-500 hover:text-gray-800 underline"
                >
                  Load example contract
                </button>
                <button
                  type="submit"
                  disabled={submitting || !source.trim()}
                  className="px-5 py-2 bg-mantle-600 text-white text-sm font-semibold rounded hover:bg-mantle-700 transition-colors disabled:opacity-50"
                >
                  {submitting ? (
                    <span className="flex items-center gap-2">
                      <span className="inline-block w-3 h-3 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      Auditing…
                    </span>
                  ) : (
                    'Run Audit'
                  )}
                </button>
              </div>
            </div>

            {apiError && (
              <div className="bg-red-50 border border-red-200 rounded-lg p-4">
                <p className="text-sm font-semibold text-red-700">Audit failed</p>
                <p className="text-xs text-red-600 mt-1">{apiError}</p>
              </div>
            )}

            {submittedId && (
              <div className="bg-green-50 border border-green-200 rounded-lg p-4">
                <p className="text-sm font-semibold text-green-800">Audit submitted</p>
                <p className="text-xs text-green-700 mt-1">
                  Audit ID:{' '}
                  <Link
                    href={`/audit/${submittedId}`}
                    className="font-mono underline hover:text-green-900"
                  >
                    {submittedId}
                  </Link>
                </p>
              </div>
            )}
          </form>
        </div>

        {/* How it works */}
        <div className="lg:col-span-2 space-y-4">
          <div className="bg-white border border-gray-200 rounded-lg p-5">
            <h2 className="text-sm font-semibold text-gray-800 mb-4">How it works</h2>
            <ol className="space-y-3">
              {[
                {
                  n: '1',
                  title: 'Static analysis',
                  detail: 'Slither + 20 Mantle-specific rules (15 gas + 5 EigenDA DA rules)',
                },
                {
                  n: '2',
                  title: 'LLM synthesis',
                  detail: 'OpenRouter multi-model. Never produces clean pass on tool failure.',
                },
                {
                  n: '3',
                  title: 'PoC generation',
                  detail: 'Foundry test per CRITICAL/HIGH finding. Merkle root anchored on-chain.',
                },
                {
                  n: '4',
                  title: 'Gas profiling',
                  detail: 'Benchmark pairs deployed to Mantle Sepolia. Savings measured, not estimated.',
                },
                {
                  n: '5',
                  title: 'On-chain attestation',
                  detail: 'IPFS report pinned. Verdict + EIP-712 signature recorded on Mantle.',
                },
                {
                  n: '6',
                  title: 'Reputation stake',
                  detail: 'Agent wagers ERC-8004 rep on each finding. Auto-slashed on false-positive.',
                },
              ].map(({ n, title, detail }) => (
                <li key={n} className="flex gap-3 text-sm">
                  <span className="flex-shrink-0 w-5 h-5 rounded-full bg-mantle-100 text-mantle-700 text-xs font-bold flex items-center justify-center">
                    {n}
                  </span>
                  <div>
                    <span className="font-medium text-gray-800">{title}:</span>{' '}
                    <span className="text-gray-500 text-xs">{detail}</span>
                  </div>
                </li>
              ))}
            </ol>
          </div>

          <div className="bg-white border border-gray-200 rounded-lg p-5">
            <h2 className="text-sm font-semibold text-gray-800 mb-3">Quick links</h2>
            <div className="space-y-2 text-sm">
              <Link
                href="/explorer"
                className="flex items-center justify-between text-gray-600 hover:text-mantle-700 py-1.5 border-b border-gray-50"
              >
                <span>Browse public audits</span>
                <span className="text-gray-400">→</span>
              </Link>
              <Link
                href="/agent"
                className="flex items-center justify-between text-gray-600 hover:text-mantle-700 py-1.5 border-b border-gray-50"
              >
                <span>Agent ERC-8004 identity</span>
                <span className="text-gray-400">→</span>
              </Link>
              <a
                href="https://sepolia.mantlescan.xyz"
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-between text-gray-600 hover:text-mantle-700 py-1.5"
              >
                <span>Mantle Sepolia explorer</span>
                <span className="text-gray-400">↗</span>
              </a>
            </div>
          </div>

          <div className="bg-amber-50 border border-amber-200 rounded-lg p-4 text-xs text-amber-800">
            <p className="font-semibold mb-1">EigenDA gas model</p>
            <p className="leading-relaxed">
              On Mantle, L1 data posting dominates (~90% of tx cost). Calldata bytes posted to EigenDA
              cost significantly more than L2 execution. MantleShield applies 20 rules calibrated to
              this model — competitors calibrate for Ethereum mainnet.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
