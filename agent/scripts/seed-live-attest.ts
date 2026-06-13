/**
 * Live Mantle Sepolia attestation seeder.
 *
 * Proves the previously-broken TS->Solidity live path end to end against the REAL
 * deployed AuditAttestation on Mantle Sepolia (chainId 5003), not anvil:
 *   - sign the full audit struct with the production signer (src/eip712.ts)
 *   - submit attestDirect() with the real agent hot wallet
 *   - wait for the receipt through the RPC-lag retry wrapper
 *   - read the stored record back and verify the keccak256 PoC Merkle proof on chain
 *
 * Seeds >= 3 cycles so the Explorer reads non-empty live data. Uses the deployed
 * registry agentId (1) whose wallet == the deployer/agent hot wallet, so the
 * contract's caller-auth (msg.sender == getAgentWallet) and signature recovery pass.
 *
 * IPFS is pinned for real (the contract binds findingsURI into the signature, and the
 * pipeline refuses to attest a fabricated URI). Run with PINATA_JWT set.
 *
 * Run:
 *   node --import tsx scripts/seed-live-attest.ts
 */
import * as dotenv from 'dotenv';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { keccak256, toBytes, type Hex } from 'viem';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Load agent/.env (addresses, key) then the repo-root .env (OpenRouter + Pinata keys).
dotenv.config({ path: path.resolve(__dirname, '../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

// The repo-root .env names the Pinata token IPFS_PINNING_JWT; the agent reads PINATA_JWT.
if (!process.env.PINATA_JWT && process.env.IPFS_PINNING_JWT) {
  process.env.PINATA_JWT = process.env.IPFS_PINNING_JWT;
}
// Tests/seeds must use the free model per TESTING.md.
if (process.env.OPENROUTER_TEST_MODEL) {
  process.env.OPENROUTER_MODEL = process.env.OPENROUTER_TEST_MODEL;
} else if (!process.env.OPENROUTER_MODEL || process.env.OPENROUTER_MODEL.includes('claude')) {
  process.env.OPENROUTER_MODEL = 'meta-llama/llama-3.3-70b-instruct:free';
}

const { signAuditDigest } = await import('../src/eip712.js');
const { buildMerkleRoot } = await import('../src/poc.js');
const { pinToIPFS } = await import('../src/ipfs.js');
const { submitAttestationDirect, getAuditRecord } = await import('../src/attestation.js');
const { getAgentAccount, getPublicClient } = await import('../src/chain.js');
const AuditAttestationABI = (await import('../../contracts/abis/AuditAttestation.json', { with: { type: 'json' } })).default;

const SAMPLES: { name: string; source: string }[] = [
  {
    name: 'ReentrantVault',
    source:
      'pragma solidity ^0.8.0; contract ReentrantVault { mapping(address=>uint256) bal; function withdraw() external { uint256 a=bal[msg.sender]; (bool ok,)=msg.sender.call{value:a}(""); require(ok); bal[msg.sender]=0; } }',
  },
  {
    name: 'UnboundedLoop',
    source:
      'pragma solidity ^0.8.0; contract UnboundedLoop { address[] users; function pay() external { for (uint256 i=0;i<users.length;i++){ payable(users[i]).transfer(1 ether); } } }',
  },
  {
    name: 'TxOriginAuth',
    source:
      'pragma solidity ^0.8.0; contract TxOriginAuth { address owner; function setOwner(address n) external { require(tx.origin==owner); owner=n; } }',
  },
];

async function seedOne(sample: { name: string; source: string }, idx: number) {
  const account = getAgentAccount();
  const agentId = BigInt(process.env.AGENT_ID ?? '1');

  const targetHash = keccak256(toBytes(sample.source));
  // Deterministic single-leaf PoC tree so we can verify the proof on chain afterwards.
  const pocLeaf = Buffer.from(keccak256(toBytes(`poc:${sample.name}`)).slice(2), 'hex');
  const pocRoot = buildMerkleRoot([pocLeaf]);
  const gasAttestationId = ('0x' + '00'.repeat(32)) as Hex;
  const riskScore = 60 + idx * 10;
  const stakedRep = 10n;
  // Unique per (agentId) so usedAuditNonce never collides across runs.
  const nonce = BigInt(Date.now()) + BigInt(idx);

  console.log(`\n[seed] (${idx + 1}/${SAMPLES.length}) ${sample.name} target=${targetHash}`);

  // Pin a real report to IPFS (contract binds findingsURI into the signature).
  const report = {
    version: '1',
    contractName: sample.name,
    targetHash,
    riskScore,
    pocRoot,
    findings: [
      {
        id: `${sample.name}-1`,
        title: `${sample.name} sample finding`,
        severity: 'HIGH',
        rationale: `Seed attestation for ${sample.name}`,
      },
    ],
    seededAt: new Date().toISOString(),
  };
  const pin = await pinToIPFS(report as unknown as Record<string, unknown>, `mantleshield-seed-${sample.name}`);
  const findingsURI = pin.uri;
  console.log(`[seed] pinned report: ${findingsURI}`);

  const signature = await signAuditDigest(
    targetHash, findingsURI, pocRoot, gasAttestationId,
    riskScore, agentId, stakedRep, nonce, account.address,
  );

  const { auditId, txHash } = await submitAttestationDirect(
    targetHash, findingsURI, pocRoot, gasAttestationId,
    riskScore, agentId, stakedRep, nonce, signature,
  );
  console.log(`[seed] attested audit #${auditId} tx=https://sepolia.mantlescan.xyz/tx/${txHash}`);

  // Read back the exact audit we just created (auditId from the Attested event) and
  // verify the keccak256 PoC proof on chain (single leaf -> empty proof).
  // Mantle's read RPC can briefly serve stale state right after a write, so retry the
  // readback until the freshly-mined record is visible.
  let record = (await getAuditRecord(auditId)) as { riskScore: number; pocRoot: string };
  for (let i = 0; i < 8 && Number(record.riskScore) !== riskScore; i++) {
    await new Promise((r) => setTimeout(r, 1500));
    record = (await getAuditRecord(auditId)) as { riskScore: number; pocRoot: string };
  }
  if (Number(record.riskScore) !== riskScore) {
    throw new Error(`risk mismatch ${record.riskScore} != ${riskScore} for audit #${auditId}`);
  }

  const valid = (await getPublicClient().readContract({
    address: process.env.ATTESTATION_ADDR as Hex,
    abi: AuditAttestationABI,
    functionName: 'verifyPoC',
    args: [auditId, ('0x' + pocLeaf.toString('hex')) as Hex, []],
  })) as boolean;
  if (!valid) throw new Error('verifyPoC returned false for the seeded leaf');
  console.log(`[seed] verifyPoC on chain: ${valid}`);

  return { name: sample.name, auditId: auditId.toString(), txHash };
}

async function main() {
  if (!process.env.ATTESTATION_ADDR) throw new Error('ATTESTATION_ADDR not set (deploy first)');
  if (!process.env.PINATA_JWT) throw new Error('PINATA_JWT / IPFS_PINNING_JWT required for real IPFS pin');

  const results = [];
  for (let i = 0; i < SAMPLES.length; i++) {
    results.push(await seedOne(SAMPLES[i], i));
  }

  console.log('\n=== Seed complete ===');
  for (const r of results) {
    console.log(`  ${r.name}: audit #${r.auditId}  tx ${r.txHash}`);
  }
  const count = await getPublicClient().readContract({
    address: process.env.ATTESTATION_ADDR as Hex,
    abi: AuditAttestationABI,
    functionName: 'auditCount',
  });
  console.log(`  on-chain auditCount = ${count}`);
}

main().catch((e) => {
  console.error('[seed] FAILED:', e);
  process.exit(1);
});
