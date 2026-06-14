'use client';

import { useState, useEffect } from 'react';
import {
  fetchAuditRecord,
  fetchSignedFindings,
  fetchIsChallenged,
  fetchIsInChallengeWindow,
  fetchGasRecordIds,
  fetchGasRecord,
  fetchTotalSavedMNT,
} from '../lib/chain-reads';
import type { AuditRecord, SignedFinding, GasRecord, IpfsReport, IpfsFinding } from '../lib/types';
import { SEVERITY_LABELS, SEVERITY_ORDER } from '../lib/types';
import { FindingCard } from './FindingCard';
import { GasDeltaTable } from './GasDeltaTable';
import { RiskScoreRing } from './RiskScoreRing';
import { ChallengeButton } from './ChallengeButton';
import { FeedbackButton } from './FeedbackButton';
import { truncateHash, truncateAddress, formatTimestamp, formatMNT, ipfsToHttp } from '../lib/utils';
import { EXPLORER_TX_URL, EXPLORER_ADDR_URL } from '../lib/contracts';

interface AuditDetailProps {
  auditId: bigint;
}

type Tab = 'findings' | 'gas' | 'attestation';

export function AuditDetail({ auditId }: AuditDetailProps) {
  const [record, setRecord] = useState<AuditRecord | null>(null);
  const [findings, setFindings] = useState<SignedFinding[]>([]);
  const [gasRecords, setGasRecords] = useState<{ record: GasRecord; recordId: bigint }[]>([]);
  const [totalSavedMNT, setTotalSavedMNT] = useState<bigint>(0n);
  const [isChallenged, setIsChallenged] = useState(false);
  const [inWindow, setInWindow] = useState(false);
  const [ipfsReport, setIpfsReport] = useState<IpfsReport | null>(null);
  const [tab, setTab] = useState<Tab>('findings');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const [rec, sfindings, challenged, window] = await Promise.all([
          fetchAuditRecord(auditId),
          fetchSignedFindings(auditId),
          fetchIsChallenged(auditId),
          fetchIsInChallengeWindow(auditId),
        ]);
        if (cancelled) return;
        setRecord(rec);
        setFindings(sfindings);
        setIsChallenged(challenged);
        setInWindow(window);

        // Fetch gas records if gasAttestationId is set
        if (rec.gasAttestationId !== '0x0000000000000000000000000000000000000000000000000000000000000000') {
          const [ids, totalMNT] = await Promise.all([
            fetchGasRecordIds(rec.gasAttestationId),
            fetchTotalSavedMNT(rec.gasAttestationId),
          ]);
          if (!cancelled) {
            const gasRecData = await Promise.all(
              ids.map(async (id) => ({ record: await fetchGasRecord(id), recordId: id })),
            );
            if (!cancelled) {
              setGasRecords(gasRecData);
              setTotalSavedMNT(totalMNT);
            }
          }
        }

        // Fetch IPFS report if findingsURI is set
        if (rec.findingsURI && rec.findingsURI !== '') {
          try {
            const httpUri = ipfsToHttp(rec.findingsURI);
            const resp = await fetch(httpUri);
            if (resp.ok) {
              const report = await resp.json() as IpfsReport;
              if (!cancelled) setIpfsReport(report);
            }
          } catch (err) {
            console.error('[AuditDetail] failed to fetch IPFS report:', err);
          }
        }
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => { cancelled = true; };
  }, [auditId]);

  if (loading) {
    return (
      <div className="space-y-4 animate-pulse">
        <div className="h-32 bg-white/[0.02] rounded-xl" />
        <div className="h-48 bg-white/[0.02] rounded-xl" />
        <div className="h-48 bg-white/[0.02] rounded-xl" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="border border-red-500/20 rounded-xl p-6 bg-red-500/5">
        <p className="text-sm text-red-400 font-medium">Failed to load audit</p>
        <p className="text-xs text-red-400/60 mt-1">{error}</p>
      </div>
    );
  }

  if (!record) return null;

  // Group findings by severity
  const sortedFindings = [...findings].sort((a, b) => {
    const sa = SEVERITY_ORDER[SEVERITY_LABELS[a.severity] ?? 'INFO'];
    const sb = SEVERITY_ORDER[SEVERITY_LABELS[b.severity] ?? 'INFO'];
    return sa - sb;
  });

  const criticalCount = findings.filter((f) => f.severity === 4).length;
  const highCount = findings.filter((f) => f.severity === 3).length;
  const medCount = findings.filter((f) => f.severity === 2).length;
  const lowCount = findings.filter((f) => f.severity === 1).length;

  // Match IPFS findings to on-chain by ID prefix
  function matchIpfsFinding(finding: SignedFinding): IpfsFinding | undefined {
    if (!ipfsReport?.findings) return undefined;
    const hexId = finding.findingId.toLowerCase();
    return ipfsReport.findings.find(
      (f) => hexId.includes(f.id.toLowerCase()) || f.id.toLowerCase().includes(hexId.slice(2, 10)),
    );
  }

  const tabs: { id: Tab; label: string; count?: number }[] = [
    { id: 'findings', label: 'Findings', count: findings.length },
    { id: 'gas', label: 'Gas Benchmarks', count: gasRecords.length },
    { id: 'attestation', label: 'Attestation' },
  ];

  return (
    <div className="space-y-6">
      {/* Summary header */}
      <div className="bg-white/[0.02] border border-white/[0.06] rounded-xl p-6">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div className="flex items-start gap-5">
            <RiskScoreRing score={record.riskScore} />
            <div className="space-y-2">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-lg font-semibold text-white">Audit #{auditId.toString()}</h2>
                {isChallenged && (
                  <span className="text-xs px-2 py-0.5 bg-amber-500/10 text-amber-400 border border-amber-500/20 rounded font-mono">
                    Challenged
                  </span>
                )}
                {record.resolved && (
                  <span className="text-xs px-2 py-0.5 bg-blue-500/10 text-blue-400 border border-blue-500/20 rounded font-mono">
                    Resolved
                  </span>
                )}
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-white/30">
                <span>
                  Target:{' '}
                  <span className="font-mono text-white/50">{truncateHash(record.targetHash)}</span>
                </span>
                <span>
                  Auditor:{' '}
                  <a
                    href={EXPLORER_ADDR_URL(record.auditor)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-mono text-red-400 hover:text-red-300 hover:underline transition-colors"
                  >
                    {truncateAddress(record.auditor)}
                  </a>
                </span>
                <span>Agent ID: {record.agentId.toString()}</span>
                <span>Staked rep: {record.stakedRep.toString()} pts</span>
                <span>{formatTimestamp(record.timestamp)}</span>
              </div>
              {/* Severity breakdown */}
              <div className="flex flex-wrap gap-2 mt-1">
                {criticalCount > 0 && (
                  <span className="text-xs font-mono text-red-400 bg-red-500/10 border border-red-500/20 px-2 py-0.5 rounded">
                    {criticalCount} Critical
                  </span>
                )}
                {highCount > 0 && (
                  <span className="text-xs font-mono text-orange-400 bg-orange-500/10 border border-orange-500/20 px-2 py-0.5 rounded">
                    {highCount} High
                  </span>
                )}
                {medCount > 0 && (
                  <span className="text-xs font-mono text-amber-400 bg-amber-500/10 border border-amber-500/20 px-2 py-0.5 rounded">
                    {medCount} Medium
                  </span>
                )}
                {lowCount > 0 && (
                  <span className="text-xs font-mono text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 px-2 py-0.5 rounded">
                    {lowCount} Low
                  </span>
                )}
                {gasRecords.length > 0 && totalSavedMNT > 0n && (
                  <span className="text-xs font-mono text-blue-400 bg-blue-500/10 border border-blue-500/20 px-2 py-0.5 rounded">
                    {formatMNT(totalSavedMNT)} gas savings
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Actions */}
          <div className="flex flex-col gap-2 items-end">
            {record.findingsURI && (
              <a
                href={ipfsToHttp(record.findingsURI)}
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs text-red-400 hover:text-red-300 hover:underline transition-colors"
              >
                Full report (IPFS)
              </a>
            )}
            <ChallengeButton
              auditId={auditId}
              inWindow={inWindow}
              alreadyChallenged={isChallenged}
            />
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="border-b border-white/[0.06]">
        <nav className="flex gap-0 -mb-px">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
                tab === t.id
                  ? 'border-red-500 text-white'
                  : 'border-transparent text-white/30 hover:text-white/60 hover:border-white/[0.1]'
              }`}
            >
              {t.label}
              {t.count != null && t.count > 0 && (
                <span className="ml-1.5 text-xs bg-white/[0.04] text-white/40 border border-white/[0.08] px-1.5 py-0.5 rounded-full font-mono">
                  {t.count}
                </span>
              )}
            </button>
          ))}
        </nav>
      </div>

      {/* Tab content */}
      {tab === 'findings' && (
        <div className="space-y-3">
          {sortedFindings.length === 0 ? (
            <div className="text-center py-12 text-white/20 text-sm">
              No findings recorded on-chain for this audit.
            </div>
          ) : (
            sortedFindings.map((f, idx) => (
              <FindingCard
                key={f.findingId + idx}
                onChainFinding={f}
                ipfsFinding={matchIpfsFinding(f)}
                auditId={auditId}
                pocRoot={record.pocRoot}
              />
            ))
          )}
          <div className="pt-2">
            <FeedbackButton agentId={record.agentId} />
          </div>
        </div>
      )}

      {tab === 'gas' && (
        <GasDeltaTable
          records={gasRecords}
          totalSavedMNT={totalSavedMNT}
        />
      )}

      {tab === 'attestation' && (
        <div className="bg-white/[0.02] border border-white/[0.06] rounded-xl p-6 space-y-4">
          <h3 className="text-sm font-medium text-white/70">On-chain attestation record</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
            <Field label="Audit ID" value={auditId.toString()} />
            <Field label="Risk Score" value={record.riskScore.toString()} />
            <Field label="Target Hash" value={truncateHash(record.targetHash, 12)} mono />
            <Field label="PoC Merkle Root" value={truncateHash(record.pocRoot, 12)} mono />
            <Field
              label="Gas Attestation ID"
              value={
                record.gasAttestationId === '0x0000000000000000000000000000000000000000000000000000000000000000'
                  ? 'none'
                  : truncateHash(record.gasAttestationId, 12)
              }
              mono
            />
            <Field label="Agent ID (ERC-8004)" value={record.agentId.toString()} />
            <Field label="Staked Rep" value={`${record.stakedRep.toString()} pts`} />
            <Field label="Timestamp" value={formatTimestamp(record.timestamp)} />
            <Field label="Challenged" value={record.challenged ? 'Yes' : 'No'} />
            <Field label="Resolved" value={record.resolved ? 'Yes' : 'No'} />
            <div className="col-span-2">
              <p className="text-xs text-white/30 mb-1">Auditor wallet</p>
              <a
                href={EXPLORER_ADDR_URL(record.auditor)}
                target="_blank"
                rel="noopener noreferrer"
                className="font-mono text-xs text-red-400 hover:text-red-300 hover:underline transition-colors"
              >
                {record.auditor}
              </a>
            </div>
            {record.findingsURI && (
              <div className="col-span-2">
                <p className="text-xs text-white/30 mb-1">Findings URI (IPFS)</p>
                <a
                  href={ipfsToHttp(record.findingsURI)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs text-red-400 hover:text-red-300 hover:underline break-all transition-colors"
                >
                  {record.findingsURI}
                </a>
              </div>
            )}
            {record.agentSignature && record.agentSignature !== '0x' && (
              <div className="col-span-2">
                <p className="text-xs text-white/30 mb-1">EIP-712 agent signature</p>
                <p className="font-mono text-xs text-white/50 break-all">
                  {truncateHash(record.agentSignature, 20)}
                </p>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function Field({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div>
      <p className="text-xs text-white/30 mb-0.5">{label}</p>
      <p className={`text-sm text-white/60 ${mono ? 'font-mono' : 'font-medium'}`}>{value}</p>
    </div>
  );
}
