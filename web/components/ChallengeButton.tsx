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
      <span className="text-xs text-orange-600 bg-orange-50 px-2 py-1 rounded border border-orange-200 font-medium">
        Challenged
      </span>
    );
  }

  if (!inWindow) {
    return (
      <span className="text-xs text-gray-400 px-2 py-1 rounded border border-gray-200">
        Challenge window closed
      </span>
    );
  }

  if (!isConnected) {
    return (
      <span className="text-xs text-gray-400 px-2 py-1 rounded border border-gray-200">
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
        className="text-xs text-green-700 underline"
      >
        Challenge submitted — view tx
      </a>
    );
  }

  return (
    <div>
      {!showForm ? (
        <button
          type="button"
          onClick={() => setShowForm(true)}
          className="text-xs text-red-600 border border-red-200 rounded px-2 py-1 hover:bg-red-50 transition-colors font-medium"
        >
          Challenge finding
        </button>
      ) : (
        <div className="mt-2 space-y-2">
          <textarea
            value={evidenceText}
            onChange={(e) => setEvidenceText(e.target.value)}
            placeholder="Describe your evidence that this finding is a false positive…"
            className="w-full text-xs border border-gray-200 rounded p-2 resize-none h-20 focus:outline-none focus:ring-1 focus:ring-red-400"
          />
          <div className="flex gap-2">
            <button
              type="button"
              onClick={submit}
              disabled={isPending || isConfirming || !evidenceText.trim()}
              className="text-xs bg-red-600 text-white rounded px-3 py-1.5 hover:bg-red-700 transition-colors disabled:opacity-50 font-medium"
            >
              {isPending || isConfirming ? 'Submitting…' : 'Submit challenge'}
            </button>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="text-xs text-gray-500 hover:text-gray-800 px-2 py-1.5"
            >
              Cancel
            </button>
          </div>
          {error && (
            <p className="text-xs text-red-600">{error.message}</p>
          )}
        </div>
      )}
    </div>
  );
}
