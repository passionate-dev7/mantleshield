'use client';

import { useState } from 'react';
import { useWriteContract, useAccount, useWaitForTransactionReceipt } from 'wagmi';
import { keccak256, toBytes } from 'viem';
import { REPUTATION_REGISTRY_ABI } from '../lib/abis';
import { REPUTATION_REGISTRY_ADDRESS, EXPLORER_TX_URL } from '../lib/contracts';

interface FeedbackButtonProps {
  agentId: bigint;
}

const TAGS = ['accurate', 'thorough', 'false-positive', 'missed-finding', 'helpful'];

export function FeedbackButton({ agentId }: FeedbackButtonProps) {
  const { isConnected } = useAccount();
  const [showForm, setShowForm] = useState(false);
  const [score, setScore] = useState(5);
  const [tag, setTag] = useState('accurate');
  const [feedbackText, setFeedbackText] = useState('');

  const { writeContract, data: hash, isPending, error } = useWriteContract();
  const { isLoading: isConfirming, isSuccess } = useWaitForTransactionReceipt({ hash });

  function submit() {
    const feedbackHash = keccak256(toBytes(feedbackText || tag));
    // Pass an empty string when there is no pinned feedback URI.
    writeContract({
      address: REPUTATION_REGISTRY_ADDRESS,
      abi: REPUTATION_REGISTRY_ABI,
      functionName: 'giveFeedback',
      args: [
        agentId,
        BigInt(score),
        tag,
        '',
        '',
        feedbackHash,
      ],
    });
  }

  if (!isConnected) {
    return (
      <span className="text-xs text-white/30 font-mono">Connect wallet to give feedback</span>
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
        Feedback submitted - view tx
      </a>
    );
  }

  return (
    <div>
      {!showForm ? (
        <button
          type="button"
          onClick={() => setShowForm(true)}
          className="text-sm font-medium px-3 py-1.5 rounded-md bg-transparent border border-white/10 hover:border-white/20 text-white/70 hover:text-white transition-colors"
        >
          Give feedback on-chain
        </button>
      ) : (
        <div className="bg-white/[0.02] border border-white/[0.06] rounded-xl p-4 space-y-3">
          <p className="text-xs font-medium text-white/60">Rate this audit (ERC-8004 reputation)</p>

          <div className="space-y-1">
            <label className="text-xs text-white/30">Score (-10 to +10)</label>
            <div className="flex items-center gap-2">
              <input
                type="range"
                min={-10}
                max={10}
                value={score}
                onChange={(e) => setScore(Number(e.target.value))}
                className="flex-1 accent-red-500"
              />
              <span className="text-sm font-mono tabular-nums text-white/70 w-6 text-center">{score}</span>
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-xs text-white/30">Tag</label>
            <div className="flex flex-wrap gap-1.5">
              {TAGS.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTag(t)}
                  className={`text-xs px-2 py-0.5 rounded border transition-colors font-mono ${
                    tag === t
                      ? 'bg-red-600 text-white border-red-600'
                      : 'text-white/40 border-white/[0.08] hover:border-white/[0.2] hover:text-white/70'
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-xs text-white/30">Notes (optional)</label>
            <textarea
              value={feedbackText}
              onChange={(e) => setFeedbackText(e.target.value)}
              placeholder="Any specific observations about this audit..."
              className="w-full text-xs border border-white/[0.08] rounded-lg p-2 resize-none h-16 focus:outline-none focus:ring-1 focus:ring-red-500/30 bg-black/40 text-white/60 placeholder-white/20"
            />
          </div>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={submit}
              disabled={isPending || isConfirming}
              className="text-xs bg-red-600 hover:bg-red-700 text-white rounded-md px-3 py-1.5 transition-colors disabled:opacity-50 font-medium"
            >
              {isPending || isConfirming ? 'Submitting...' : 'Submit feedback'}
            </button>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="text-xs text-white/30 hover:text-white/60 px-2 py-1.5 transition-colors"
            >
              Cancel
            </button>
          </div>
          {error && <p className="text-xs text-red-400">{error.message}</p>}
        </div>
      )}
    </div>
  );
}
