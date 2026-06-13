/**
 * EIP-712 + Merkle parity integration test (node:test runner).
 *
 * This is the test the Foundry suite cannot provide: it exercises the REAL
 * production TypeScript signer (`signAuditDigest` in src/eip712.ts) and the REAL
 * Merkle builder (`buildMerkleRoot` in src/poc.ts) against the REAL compiled
 * AuditAttestation contract running on a local Anvil node.
 *
 * It would have caught both shipped-green-but-dead bugs:
 *   - domain name / primaryType / struct-key mismatch (every attest() reverted)
 *   - SHA-256 vs keccak256 Merkle leaves (verifyPoC() always returned false)
 *
 * Run:  npm run test:parity     (requires `anvil` from Foundry on PATH)
 *
 * Flow:
 *   1. spawn anvil
 *   2. deploy MockERC8004 registries + AuditAttestation (real forge bytecode)
 *   3. register the agent so getAgentWallet(agentId) == agent hot wallet
 *   4. sign with the production signer and submit attestDirect() -> assert success
 *   5. build a Merkle tree in TS, anchor its root, call verifyPoC() -> assert true
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createPublicClient,
  createWalletClient,
  http,
  keccak256,
  toBytes,
  defineChain,
  type Hex,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ARTIFACTS = path.resolve(__dirname, '../../contracts/out');

// Anvil default funded account #0.
const AGENT_PK = '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80' as Hex;
const RPC_URL = 'http://127.0.0.1:8545';
const CHAIN_ID = 5003;

const anvilChain = defineChain({
  id: CHAIN_ID,
  name: 'Anvil',
  nativeCurrency: { name: 'MNT', symbol: 'MNT', decimals: 18 },
  rpcUrls: { default: { http: [RPC_URL] }, public: { http: [RPC_URL] } },
});

function artifact(file: string, name: string): { abi: unknown[]; bytecode: Hex } {
  const json = JSON.parse(readFileSync(path.join(ARTIFACTS, file, `${name}.json`), 'utf8'));
  return { abi: json.abi, bytecode: json.bytecode.object as Hex };
}

const account = privateKeyToAccount(AGENT_PK);
const publicClient = createPublicClient({ chain: anvilChain, transport: http(RPC_URL) });
const walletClient = createWalletClient({ account, chain: anvilChain, transport: http(RPC_URL) });

let anvil: ChildProcess;
let attestationAddr: Hex;
const agentId = 1n;

async function waitForAnvil(): Promise<void> {
  for (let i = 0; i < 60; i++) {
    try {
      await publicClient.getBlockNumber();
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 200));
    }
  }
  throw new Error('anvil did not start in time');
}

before(async () => {
  anvil = spawn('anvil', ['--chain-id', String(CHAIN_ID), '--silent'], { stdio: 'ignore' });
  await waitForAnvil();

  const idReg = artifact('MockERC8004Registries.sol', 'MockERC8004IdentityRegistry');
  const repReg = artifact('MockERC8004Registries.sol', 'MockERC8004ReputationRegistry');
  const audit = artifact('AuditAttestation.sol', 'AuditAttestation');

  const idHash = await walletClient.deployContract({ abi: idReg.abi, bytecode: idReg.bytecode });
  const identityRegistry = (await publicClient.waitForTransactionReceipt({ hash: idHash })).contractAddress!;

  const repHash = await walletClient.deployContract({ abi: repReg.abi, bytecode: repReg.bytecode });
  const reputationRegistry = (await publicClient.waitForTransactionReceipt({ hash: repHash })).contractAddress!;

  const auditHash = await walletClient.deployContract({
    abi: audit.abi,
    bytecode: audit.bytecode,
    args: [identityRegistry, reputationRegistry],
  });
  attestationAddr = (await publicClient.waitForTransactionReceipt({ hash: auditHash })).contractAddress!;

  // Register the agent so the recovered signer must equal the agent hot wallet.
  const regHash = await walletClient.writeContract({
    address: identityRegistry,
    abi: idReg.abi,
    functionName: 'registerAgent',
    args: ['ipfs://QmAgentMeta', account.address],
  });
  await publicClient.waitForTransactionReceipt({ hash: regHash });

  // Wire env so the production signer points at this deployment (chain.ts reads env).
  process.env.ATTESTATION_ADDR = attestationAddr;
  process.env.CHAIN_ID = String(CHAIN_ID);
  process.env.AGENT_PRIVATE_KEY = AGENT_PK;
  process.env.MANTLE_RPC_URL = RPC_URL;
});

after(() => {
  if (anvil) anvil.kill('SIGKILL');
});

test('production signer produces a signature attestDirect() accepts', async () => {
  const { signAuditDigest } = await import('../src/eip712.js');
  const audit = artifact('AuditAttestation.sol', 'AuditAttestation');

  const targetHash = keccak256(toBytes('contract Source { uint256 x; }'));
  const findingsURI = 'ipfs://QmRealReport';
  const pocRoot = keccak256(toBytes('poc-root'));
  const gasAttestationId = ('0x' + '00'.repeat(32)) as Hex;
  const riskScore = 75;
  const stakedRep = 10n;
  const nonce = 1n;

  const signature = await signAuditDigest(
    targetHash, findingsURI, pocRoot, gasAttestationId,
    riskScore, agentId, stakedRep, nonce, account.address,
  );

  const txHash = await walletClient.writeContract({
    address: attestationAddr,
    abi: audit.abi,
    functionName: 'attestDirect',
    args: [targetHash, findingsURI, pocRoot, gasAttestationId, riskScore, agentId, stakedRep, nonce, signature],
  });
  const receipt = await publicClient.waitForTransactionReceipt({ hash: txHash });
  assert.equal(receipt.status, 'success');

  const stored = (await publicClient.readContract({
    address: attestationAddr,
    abi: audit.abi,
    functionName: 'getRecord',
    args: [1n],
  })) as { targetHash: string; riskScore: number };
  assert.equal(stored.targetHash.toLowerCase(), targetHash.toLowerCase());
  assert.equal(stored.riskScore, riskScore);
});

test('keccak256 Merkle root built in TS verifies on chain via verifyPoC()', async () => {
  const { signAuditDigest } = await import('../src/eip712.js');
  const { buildMerkleRoot } = await import('../src/poc.js');
  const audit = artifact('AuditAttestation.sol', 'AuditAttestation');

  const leaf0 = Buffer.from(keccak256(toBytes('poc file 0 content')).slice(2), 'hex');
  const leaf1 = Buffer.from(keccak256(toBytes('poc file 1 content')).slice(2), 'hex');
  const pocRoot = buildMerkleRoot([leaf0, leaf1]);

  const targetHash = keccak256(toBytes('contract Other {}'));
  const findingsURI = 'ipfs://QmRealReport2';
  const gasAttestationId = ('0x' + '00'.repeat(32)) as Hex;
  const riskScore = 90;
  const stakedRep = 20n;
  const nonce = 2n;

  const signature = await signAuditDigest(
    targetHash, findingsURI, pocRoot, gasAttestationId,
    riskScore, agentId, stakedRep, nonce, account.address,
  );

  const txHash = await walletClient.writeContract({
    address: attestationAddr,
    abi: audit.abi,
    functionName: 'attestDirect',
    args: [targetHash, findingsURI, pocRoot, gasAttestationId, riskScore, agentId, stakedRep, nonce, signature],
  });
  const receipt = await publicClient.waitForTransactionReceipt({ hash: txHash });
  assert.equal(receipt.status, 'success');

  const auditId = (await publicClient.readContract({
    address: attestationAddr,
    abi: audit.abi,
    functionName: 'auditCount',
    args: [],
  })) as bigint;

  const leaf0Hex = ('0x' + leaf0.toString('hex')) as Hex;
  const leaf1Hex = ('0x' + leaf1.toString('hex')) as Hex;
  const valid = (await publicClient.readContract({
    address: attestationAddr,
    abi: audit.abi,
    functionName: 'verifyPoC',
    args: [auditId, leaf0Hex, [leaf1Hex]],
  })) as boolean;
  assert.equal(valid, true);

  const invalid = (await publicClient.readContract({
    address: attestationAddr,
    abi: audit.abi,
    functionName: 'verifyPoC',
    args: [auditId, keccak256(toBytes('not a real poc')), []],
  })) as boolean;
  assert.equal(invalid, false);
});
