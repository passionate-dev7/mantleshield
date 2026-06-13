import { clsx, type ClassValue } from 'clsx';
import { formatUnits } from 'viem';
import type { SeverityLevel } from './types';

export function cn(...inputs: ClassValue[]) {
  return clsx(inputs);
}

export function truncateHash(hash: string, chars = 8): string {
  if (!hash || hash === '0x') return '—';
  if (hash === '0x0000000000000000000000000000000000000000000000000000000000000000') return 'none';
  return `${hash.slice(0, chars + 2)}…${hash.slice(-chars)}`;
}

export function truncateAddress(addr: string, chars = 6): string {
  if (!addr || addr === '0x0000000000000000000000000000000000000000') return '—';
  return `${addr.slice(0, chars + 2)}…${addr.slice(-chars)}`;
}

export function formatMNT(wei: bigint, precision = 4): string {
  const units = formatUnits(wei, 18);
  const num = parseFloat(units);
  if (num === 0) return '0 MNT';
  if (num < 0.0001) return '< 0.0001 MNT';
  return `${num.toFixed(precision)} MNT`;
}

export function formatTimestamp(ts: bigint): string {
  if (ts === 0n) return '—';
  return new Date(Number(ts) * 1000).toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

export function riskScoreLabel(score: number): { label: string; color: string } {
  if (score >= 80) return { label: 'Critical Risk', color: 'text-red-600' };
  if (score >= 60) return { label: 'High Risk', color: 'text-orange-600' };
  if (score >= 40) return { label: 'Medium Risk', color: 'text-yellow-700' };
  if (score >= 20) return { label: 'Low Risk', color: 'text-green-700' };
  return { label: 'Minimal Risk', color: 'text-blue-600' };
}

export function riskScoreBar(score: number): string {
  if (score >= 80) return 'bg-red-500';
  if (score >= 60) return 'bg-orange-500';
  if (score >= 40) return 'bg-yellow-500';
  if (score >= 20) return 'bg-green-500';
  return 'bg-blue-500';
}

export function gasSavingPercent(original: bigint, optimized: bigint): string {
  if (original === 0n) return '0%';
  const pct = (Number(original - optimized) / Number(original)) * 100;
  return `${pct.toFixed(1)}%`;
}

export function ipfsToHttp(uri: string): string {
  if (!uri) return '';
  if (uri.startsWith('ipfs://')) {
    return `https://ipfs.io/ipfs/${uri.slice(7)}`;
  }
  return uri;
}

export function daLayerLabel(layers: bigint): string {
  const n = Number(layers);
  if (n <= 0) return '—';
  if (n === 1) return 'Layer 1';
  return `Layers 1–${n}`;
}
