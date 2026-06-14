// Contract addresses — pulled from environment. Never hardcode deployed addresses here.
// Set in .env.local before running.

const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000' as const;

export const AUDIT_ATTESTATION_ADDRESS =
  (process.env.NEXT_PUBLIC_AUDIT_ATTESTATION_ADDR as `0x${string}` | undefined) ??
  ZERO_ADDRESS;

export const GAS_ATTESTATION_ADDRESS =
  (process.env.NEXT_PUBLIC_GAS_ATTESTATION_ADDR as `0x${string}` | undefined) ??
  ZERO_ADDRESS;

// Returns true only when the contract address is a real deployed address.
// Use this guard before chain reads that would revert against the zero address.
export const isAuditContractDeployed =
  AUDIT_ATTESTATION_ADDRESS !== ZERO_ADDRESS;

export const isGasContractDeployed =
  GAS_ATTESTATION_ADDRESS !== ZERO_ADDRESS;

// RedTeamArena — the adversarial red-team swarm. Sub-agents stake MNT + a signed exploit
// claim; an attestation is minted only when the fork-exploit runner reproduces the exploit
// on a live Mantle fork and measures the gas on the same block. False positives are slashed.
export const RED_TEAM_ARENA_ADDRESS =
  (process.env.NEXT_PUBLIC_RED_TEAM_ARENA_ADDR as `0x${string}` | undefined) ??
  ZERO_ADDRESS;

export const isRedTeamArenaDeployed =
  RED_TEAM_ARENA_ADDRESS !== ZERO_ADDRESS;

// The live VulnerableVault the red-team swarm attacks on a fork of Mantle Sepolia, plus
// its non-vulnerable SafeVault reference used to prove false positives.
export const VULNERABLE_VAULT_ADDRESS =
  (process.env.NEXT_PUBLIC_VULNERABLE_VAULT_ADDR as `0x${string}` | undefined) ??
  ZERO_ADDRESS;

export const SAFE_VAULT_ADDRESS =
  (process.env.NEXT_PUBLIC_SAFE_VAULT_ADDR as `0x${string}` | undefined) ??
  ZERO_ADDRESS;

// ERC-8004 registries on Mantle Sepolia 5003.
// The canonical 0x8004… registries do NOT exist on Sepolia (cast code -> 0x), so
// MantleShield deploys its OWN conforming registries and points env at THOSE addresses.
// Fall back to the zero address (never a fabricated canonical address) when unset.
export const IDENTITY_REGISTRY_ADDRESS =
  (process.env.NEXT_PUBLIC_IDENTITY_REGISTRY_ADDR as `0x${string}` | undefined) ??
  ZERO_ADDRESS;

export const REPUTATION_REGISTRY_ADDRESS =
  (process.env.NEXT_PUBLIC_REPUTATION_REGISTRY_ADDR as `0x${string}` | undefined) ??
  ZERO_ADDRESS;

export const isIdentityRegistryDeployed =
  IDENTITY_REGISTRY_ADDRESS !== ZERO_ADDRESS;

export const isReputationRegistryDeployed =
  REPUTATION_REGISTRY_ADDRESS !== ZERO_ADDRESS;

// Agent ERC-8004 identity for MantleShield
export const AGENT_ID = BigInt(
  process.env.NEXT_PUBLIC_AGENT_ID ?? '1',
);

// MantleScan Sepolia explorer base
export const EXPLORER_TX_URL = (hash: string) =>
  `https://sepolia.mantlescan.xyz/tx/${hash}`;

export const EXPLORER_ADDR_URL = (addr: string) =>
  `https://sepolia.mantlescan.xyz/address/${addr}`;
