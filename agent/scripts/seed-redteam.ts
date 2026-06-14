/**
 * Live red-team swarm seeder (Mantle Sepolia 5003).
 *
 * Proves the adversarial red-team swarm end to end against the REAL deployed contracts:
 *   1. An honest red-team sub-agent stakes MNT + a signed exploit claim, the runner forks
 *      Mantle, drains the LIVE VulnerableVault on the fork, measures the exploit gas, and
 *      mints a confirmed exploit attestation (stake returned, ERC-8004 rep rewarded).
 *   2. A lying sub-agent stakes a claim the runner CANNOT reproduce (it points the PoC at
 *      the non-vulnerable SafeVault), so the runner slashes its stake + ERC-8004 rep.
 *
 * The agent wallet (deployer) is both the registered agent #1 hot wallet AND the arena
 * verifier, so it can stake (as the sub-agent) and report the verdict (as the fork runner)
 * in the same demo. In production these are distinct staked sub-agents and a separate
 * runner; the on-chain authorization model already supports that split.
 *
 * Run:
 *   node --import tsx scripts/seed-redteam.ts
 */
import * as dotenv from 'dotenv';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promises as fs } from 'node:fs';
import { keccak256, toBytes, parseEther, type Hex, type Address } from 'viem';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Load agent/.env then repo-root .env (key + addresses).
dotenv.config({ path: path.resolve(__dirname, '../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

// chain.ts reads AGENT_PRIVATE_KEY; the funded key lives under AGENT_PRIVATE_KEY in the
// root .env. Mirror PRIVATE_KEY -> AGENT_PRIVATE_KEY if only the latter naming is present.
if (!process.env.AGENT_PRIVATE_KEY && process.env.PRIVATE_KEY) {
  process.env.AGENT_PRIVATE_KEY = process.env.PRIVATE_KEY;
}

async function main() {
  // Read the deployed red-team addresses from the deployment artifact.
  const artifactPath = path.resolve(__dirname, '../../contracts/deployments/redteam-5003.json');
  const artifact = JSON.parse(await fs.readFile(artifactPath, 'utf8')) as {
    RedTeamArena: Address;
    VulnerableVault: Address;
    SafeVault: Address;
  };

  process.env.RED_TEAM_ARENA_ADDR = artifact.RedTeamArena;

  const { runRedTeamCycle, pocLeafFromContent } = await import('../src/redteam.js');
  const { getPublicClient, getAgentAccount } = await import('../src/chain.js');

  const publicClient = getPublicClient();
  const account = getAgentAccount();

  console.log('=== MantleShield red-team swarm — live seed ===');
  console.log('Arena:           ', artifact.RedTeamArena);
  console.log('VulnerableVault: ', artifact.VulnerableVault);
  console.log('SafeVault:       ', artifact.SafeVault);
  console.log('Agent wallet:    ', account.address);

  const agentId = BigInt(process.env.AGENT_ID ?? '1');
  const auditId = BigInt(process.env.REDTEAM_AUDIT_ID ?? '1');

  // The PoC leaf is the keccak256 of the PoC test content (the leaf anchored in the audit
  // pocRoot). Read the real PoC file content so the leaf is reproducible.
  const pocContent = await fs.readFile(
    path.resolve(__dirname, '../../contracts/test/fork/ReentrancyExploit.fork.sol'),
    'utf8',
  );
  const pocLeaf = pocLeafFromContent(pocContent);
  const targetHash = keccak256(toBytes(artifact.VulnerableVault.toLowerCase()));

  const stakeWei = parseEther('0.01'); // == minStake
  const baseNonce = BigInt(Math.floor(Date.now() / 1000));

  // ---- Cycle 1: honest exploit -> confirmed ----
  console.log('\n--- Cycle 1: honest red-teamer (real reentrancy on live vault) ---');
  const honest = await runRedTeamCycle({
    auditId,
    agentId,
    targetVault: artifact.VulnerableVault,
    targetHash,
    pocLeaf,
    claimedGas: 130_000n,
    nonce: baseNonce,
    stakeWei,
    pocPath: 'test/fork/ReentrancyExploit.fork.sol',
  });
  console.log('Cycle 1 outcome:', honest.outcome);
  console.log('  stake tx:   https://sepolia.mantlescan.xyz/tx/' + honest.stakeTxHash);
  console.log('  verdict tx: https://sepolia.mantlescan.xyz/tx/' + honest.verdictTxHash);
  console.log('  measured exploit gas:', honest.verdict.gasUsedExploit.toString());
  console.log('  stolen wei (fork):   ', honest.verdict.stolenWei.toString());

  if (honest.outcome !== 'confirmed') {
    throw new Error('Honest cycle did NOT confirm — the live exploit failed to reproduce');
  }

  // ---- Cycle 2: false positive -> slashed ----
  // Point the same PoC at the SafeVault. The exploit cannot drain it, so the runner reports
  // a false positive and the sub-agent's stake + ERC-8004 reputation are slashed.
  console.log('\n--- Cycle 2: lying red-teamer (PoC pointed at the non-vulnerable SafeVault) ---');
  const liar = await runRedTeamCycle({
    auditId,
    agentId,
    targetVault: artifact.SafeVault, // not drainable -> exploit PoC fails -> slash
    targetHash: keccak256(toBytes(artifact.SafeVault.toLowerCase())),
    pocLeaf: keccak256(toBytes(pocContent + ':false-positive')),
    claimedGas: 95_000n,
    nonce: baseNonce + 1n,
    stakeWei,
    pocPath: 'test/fork/ReentrancyExploit.fork.sol',
  });
  console.log('Cycle 2 outcome:', liar.outcome);
  console.log('  stake tx:   https://sepolia.mantlescan.xyz/tx/' + liar.stakeTxHash);
  console.log('  verdict tx: https://sepolia.mantlescan.xyz/tx/' + liar.verdictTxHash);

  if (liar.outcome !== 'false-positive') {
    throw new Error('Lying cycle was NOT slashed — the SafeVault exploit unexpectedly reproduced');
  }

  // Read final on-chain state.
  const RedTeamArenaABI = (
    await import('../../contracts/abis/RedTeamArena.json', { with: { type: 'json' } })
  ).default;
  const bountyCount = (await publicClient.readContract({
    address: artifact.RedTeamArena,
    abi: RedTeamArenaABI,
    functionName: 'bountyCount',
  })) as bigint;
  const slashedPool = (await publicClient.readContract({
    address: artifact.RedTeamArena,
    abi: RedTeamArenaABI,
    functionName: 'slashedPool',
  })) as bigint;
  const auditExploits = (await publicClient.readContract({
    address: artifact.RedTeamArena,
    abi: RedTeamArenaABI,
    functionName: 'getAuditExploits',
    args: [auditId],
  })) as bigint[];

  console.log('\n=== Final arena state ===');
  console.log('bountyCount:           ', bountyCount.toString());
  console.log('slashedPool (wei):     ', slashedPool.toString());
  console.log('confirmed exploits for audit', auditId.toString() + ':', auditExploits.map(String).join(', '));
  console.log('\nDone. The red-team swarm minted a fork-verified exploit attestation and slashed a false positive on chain.');
}

main().catch((err) => {
  console.error('[seed-redteam] FAILED:', err);
  process.exit(1);
});
