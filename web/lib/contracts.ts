// Contract addresses — pulled from environment. Never hardcode deployed addresses here.
// Set in .env.local before running.

export const AUDIT_ATTESTATION_ADDRESS =
  (process.env.NEXT_PUBLIC_AUDIT_ATTESTATION_ADDR as `0x${string}` | undefined) ??
  '0x0000000000000000000000000000000000000000';

export const GAS_ATTESTATION_ADDRESS =
  (process.env.NEXT_PUBLIC_GAS_ATTESTATION_ADDR as `0x${string}` | undefined) ??
  '0x0000000000000000000000000000000000000000';

// ERC-8004 registry addresses on Mantle Sepolia 5003
// Primary deployed at mainnet vanity; same bytecode self-deployed to Sepolia via CREATE2
export const IDENTITY_REGISTRY_ADDRESS =
  (process.env.NEXT_PUBLIC_IDENTITY_REGISTRY_ADDR as `0x${string}` | undefined) ??
  '0x8004A169FB4a3325136EB29fA0ceB6D2e539a432';

export const REPUTATION_REGISTRY_ADDRESS =
  (process.env.NEXT_PUBLIC_REPUTATION_REGISTRY_ADDR as `0x${string}` | undefined) ??
  '0x8004BAa17C55a88189AE136b182e5fdA19dE9b63';

// Agent ERC-8004 identity for MantleShield
export const AGENT_ID = BigInt(
  process.env.NEXT_PUBLIC_AGENT_ID ?? '1',
);

// MantleScan Sepolia explorer base
export const EXPLORER_TX_URL = (hash: string) =>
  `https://sepolia.mantlescan.xyz/tx/${hash}`;

export const EXPLORER_ADDR_URL = (addr: string) =>
  `https://sepolia.mantlescan.xyz/address/${addr}`;
