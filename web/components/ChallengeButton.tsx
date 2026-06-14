'use client';

import { useState } from 'react';
import { useWriteContract, useAccount, useWaitForTransactionReceipt } from 'wagmi';
import { keccak256, toBytes } from 'viem';
import { AUDIT_ATTESTATION_ABI } from '../lib/abis';
import { AUDIT_ATTESTATION_ADDRESS, EXPLORER_TX_URL } from '../lib/contracts';

interface ChallengeButtonProps {
  auditId: bigint;
  inWindow: boolean;
  alreadyChallenged: boolean;
}

export function ChallengeButton({ auditId, inWindow, alreadyChallenged }: ChallengeButtonProps) {
  const { isConnected } = useAccount();
  const [evidenceText, setEvidenceText] = useState('');
  const [showForm, setShowForm] = useState(false);

  const { writeContract, data: hash, isPending, error } = useWriteContract();
  const { isLoading: isConfirming, isSuccess } = useWaitForTransactionReceipt({ hash });

  function submit() {
    if (!evidenceText.trim()) return;
    const evidenceHash = keccak256(toBytes(evidenceText));
    writeContract({
      address: AUDIT_ATTESTATION_ADDRESS,
      abi: AUDIT_ATTESTATION_ABI,
      functionName: 'challengeFinding',
      args: [auditId, evidenceHash],
    });
  }

  if (alreadyChallenged) {
    return (
      <span className="text-xs font-mono text-amber-400 bg-amber-500/10 px-2 py-1 rounded border border-amber-500/20">
        Challenged
      </span>
    );
  }

  if (!inWindow) {
    return (
      <span className="text-xs font-mono text-white/30 px-2 py-1 rounded border border-white/[0.08]">
        Challenge window closed
      </span>
    );
  }

  if (!isConnected) {
    return (
      <span className="text-xs font-mono text-white/30 px-2 py-1 rounded border border-white/[0.08]">
        Connect wallet to challenge
      </span>
    );
  }

  if (isSuccess && hash) {
    return (
      <a
        href={EXPLORER_TX_URL(hash)}
        target="_blank"
        rel="noopener noreferrer"
        className="text-xs text-emerald-400 hover:text-emerald-300 underline transition-colors"
      >
        Challenge submitted - view tx
      </a>
    );
  }

  return (
    <div>
      {!showForm ? (
        <button
          type="button"
          onClick={() => setShowForm(true)}
          className="text-xs text-red-400 border border-red-500/20 rounded-md px-2 py-1 hover:bg-red-500/5 hover:border-red-500/30 transition-colors font-medium"
        >
          Challenge finding
        </button>
      ) : (
        <div className="mt-2 space-y-2">
          <textarea
            value={evidenceText}
            onChange={(e) => setEvidenceText(e.target.value)}
            placeholder="Describe your evidence that this finding is a false positive..."
            className="w-full text-xs border border-white/[0.08] rounded-lg p-2 resize-none h-20 focus:outline-none focus:ring-1 focus:ring-red-500/30 bg-black/40 text-white/60 placeholder-white/20"
          />
          <div className="flex gap-2">
            <button
              type="button"
              onClick={submit}
              disabled={isPending || isConfirming || !evidenceText.trim()}
              className="text-xs bg-red-600 hover:bg-red-700 text-white rounded-md px-3 py-1.5 transition-colors disabled:opacity-50 font-medium"
            >
              {isPending || isConfirming ? 'Submitting...' : 'Submit challenge'}
            </button>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="text-xs text-white/30 hover:text-white/60 px-2 py-1.5 transition-colors"
            >
              Cancel
            </button>
          </div>
          {error && (
            <p className="text-xs text-red-400">{error.message}</p>
          )}
        </div>
      )}
    </div>
  );
}
