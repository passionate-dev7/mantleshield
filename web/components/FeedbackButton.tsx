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
    // Pass an empty string when there is no pinned feedback URI. A fabricated
    // timestamp URI (ipfs://feedback/1718305200000) is not a real CID and
    // undermines the tamper-evident claim when inspected on-chain.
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
      <span className="text-xs text-gray-400">Connect wallet to give feedback</span>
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
        Feedback submitted — view tx
      </a>
    );
  }

  return (
    <div>
      {!showForm ? (
        <button
          type="button"
          onClick={() => setShowForm(true)}
          className="text-sm font-medium px-3 py-1.5 rounded border border-mantle-300 text-mantle-700 hover:bg-mantle-50 transition-colors"
        >
          Give feedback on-chain
        </button>
      ) : (
        <div className="border border-gray-200 rounded-lg p-4 space-y-3 bg-white">
          <p className="text-xs font-semibold text-gray-700">Rate this audit (ERC-8004 reputation)</p>

          <div className="space-y-1">
            <label className="text-xs text-gray-500">Score (-10 to +10)</label>
            <div className="flex items-center gap-2">
              <input
                type="range"
                min={-10}
                max={10}
                value={score}
                onChange={(e) => setScore(Number(e.target.value))}
                className="flex-1"
              />
              <span className="text-sm font-semibold w-6 text-center">{score}</span>
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-xs text-gray-500">Tag</label>
            <div className="flex flex-wrap gap-1.5">
              {TAGS.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTag(t)}
                  className={`text-xs px-2 py-0.5 rounded border transition-colors ${
                    tag === t
                      ? 'bg-mantle-600 text-white border-mantle-600'
                      : 'text-gray-600 border-gray-200 hover:border-mantle-300'
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-xs text-gray-500">Notes (optional)</label>
            <textarea
              value={feedbackText}
              onChange={(e) => setFeedbackText(e.target.value)}
              placeholder="Any specific observations about this audit…"
              className="w-full text-xs border border-gray-200 rounded p-2 resize-none h-16 focus:outline-none focus:ring-1 focus:ring-mantle-400"
            />
          </div>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={submit}
              disabled={isPending || isConfirming}
              className="text-xs bg-mantle-600 text-white rounded px-3 py-1.5 hover:bg-mantle-700 transition-colors disabled:opacity-50 font-medium"
            >
              {isPending || isConfirming ? 'Submitting…' : 'Submit feedback'}
            </button>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="text-xs text-gray-500 hover:text-gray-800"
            >
              Cancel
            </button>
          </div>
          {error && <p className="text-xs text-red-600">{error.message}</p>}
        </div>
      )}
    </div>
  );
}
