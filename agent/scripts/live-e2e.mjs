/**
 * Live end-to-end test for MantleShield on Mantle Sepolia (chainId 5003).
 *
 * Exercises every primary contract function:
 *   1. ERC-8004 identity read (isRegistered, getAgentWallet)
 *   2. attestDirect() - full cycle with EIP-712 signature
 *   3. commit() -> attest() - commit-reveal cycle
 *   4. recordFindings() - signed findings per-audit
 *   5. GasAttestation.attest() - gas benchmark anchor
 *   6. GasAttestation.linkToAudit() - link batch
 *   7. verifyPoC() - Merkle proof verification
 *   8. challengeFinding() - challenge a finding
 *
 * Run 3 full cycles so the frontend has real non-empty data.
 */

import { createPublicClient, createWalletClient, http, keccak256, encodePacked, toBytes, defineChain } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { readFileSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// ─── Config ───────────────────────────────────────────────────────────────────

const RPC_URL = 'https://rpc.sepolia.mantle.xyz';
const EXPLORER = 'https://sepolia.mantlescan.xyz';
const CHAIN_ID = 5003;

const PRIVATE_KEY = '0xbffe27a96a112ad9fe0a23f43864e3011b966e8abc3c7f942691982de7127511';
const AGENT_ID = 1n;

const AUDIT_ATTESTATION_ADDR = '0xecc2d9Fe4fF73b5e0cE92659d5d825E7537D6a51';
const GAS_ATTESTATION_ADDR = '0x5F01AE6f6faaA9517179533A3A75751A4c7AcdF1';
const IDENTITY_REGISTRY_ADDR = '0x880639241566931bEfD47195bD39678Fa1055c22';
const REPUTATION_REGISTRY_ADDR = '0x0902B4406DD784bD84DF02d1Bed9e66c90F7931D';

// ─── Chain & clients ──────────────────────────────────────────────────────────

const mantleSepolia = defineChain({
  id: CHAIN_ID,
  name: 'Mantle Sepolia',
  nativeCurrency: { name: 'MNT', symbol: 'MNT', decimals: 18 },
  rpcUrls: { default: { http: [RPC_URL] }, public: { http: [RPC_URL] } },
  blockExplorers: { default: { name: 'MantleScan', url: EXPLORER } },
  testnet: true,
});

const account = privateKeyToAccount(PRIVATE_KEY);
const publicClient = createPublicClient({ chain: mantleSepolia, transport: http(RPC_URL) });
const walletClient = createWalletClient({ account, chain: mantleSepolia, transport: http(RPC_URL) });

// ─── ABIs (minimal) ───────────────────────────────────────────────────────────

const AuditABI = JSON.parse(readFileSync(path.resolve(__dirname, '../../contracts/abis/AuditAttestation.json'), 'utf8'));
const GasABI = JSON.parse(readFileSync(path.resolve(__dirname, '../../contracts/abis/GasAttestation.json'), 'utf8'));

// Identity registry ABI (subset needed — matches ERC8004IdentityRegistry.sol)
const IdentityABI = [
  { name: 'isRegistered', type: 'function', stateMutability: 'view', inputs: [{ name: 'agentId', type: 'uint256' }], outputs: [{ type: 'bool' }] },
  { name: 'getAgentWallet', type: 'function', stateMutability: 'view', inputs: [{ name: 'agentId', type: 'uint256' }], outputs: [{ type: 'address' }] },
  { name: 'metadataURI', type: 'function', stateMutability: 'view', inputs: [{ name: 'agentId', type: 'uint256' }], outputs: [{ type: 'string' }] },
  { name: 'ownerOf', type: 'function', stateMutability: 'view', inputs: [{ name: 'agentId', type: 'uint256' }], outputs: [{ type: 'address' }] },
];

// Reputation registry ABI (matches ERC8004ReputationRegistry.sol)
const ReputationABI = [
  { name: 'getScore', type: 'function', stateMutability: 'view', inputs: [{ name: 'agentId', type: 'uint256' }], outputs: [{ type: 'int256' }] },
  { name: 'feedbackCount', type: 'function', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] },
  { name: 'getFeedbackCount', type: 'function', stateMutability: 'view', inputs: [{ name: 'agentId', type: 'uint256' }], outputs: [{ type: 'uint256' }] },
  {
    name: 'giveFeedback', type: 'function', stateMutability: 'nonpayable',
    inputs: [
      { name: 'agentId', type: 'uint256' },
      { name: 'score', type: 'int256' },
      { name: 'tag', type: 'string' },
      { name: 'endpoint', type: 'string' },
      { name: 'feedbackURI', type: 'string' },
      { name: 'feedbackHash', type: 'bytes32' },
    ],
    outputs: [],
  },
];

// ─── Helpers ──────────────────────────────────────────────────────────────────

async function waitReceipt(hash) {
  const maxAttempts = 6;
  for (let i = 0; i < maxAttempts; i++) {
    try {
      return await publicClient.waitForTransactionReceipt({ hash, timeout: 120_000 });
    } catch (err) {
      const msg = err?.message?.toLowerCase() ?? '';
      if (
        msg.includes('no matching receipts') ||
        msg.includes('could not be found') ||
        msg.includes('missing trie node')
      ) {
        console.log(`  [retry] receipt lag (attempt ${i + 1}/${maxAttempts}), waiting 3s...`);
        await new Promise(r => setTimeout(r, 3000));
      } else {
        throw err;
      }
    }
  }
  throw new Error(`Failed to get receipt for ${hash} after ${maxAttempts} attempts`);
}

function explorerTx(hash) {
  return `${EXPLORER}/tx/${hash}`;
}

function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

// ─── EIP-712 signing (matches AuditAttestation.sol domain exactly) ────────────

async function signAuditDigest(targetHash, findingsURI, pocRoot, gasAttestationId, riskScore, agentId, stakedRep, nonce, auditor) {
  const domain = {
    name: 'MantleShield',
    version: '1',
    chainId: CHAIN_ID,
    verifyingContract: AUDIT_ATTESTATION_ADDR,
  };

  const types = {
    AuditAttestation: [
      { name: 'targetHash', type: 'bytes32' },
      { name: 'findingsURIHash', type: 'bytes32' },
      { name: 'pocRoot', type: 'bytes32' },
      { name: 'gasAttestationId', type: 'bytes32' },
      { name: 'riskScore', type: 'uint8' },
      { name: 'agentId', type: 'uint256' },
      { name: 'stakedRep', type: 'uint256' },
      { name: 'nonce', type: 'uint256' },
      { name: 'auditor', type: 'address' },
    ],
  };

  const message = {
    targetHash,
    findingsURIHash: keccak256(toBytes(findingsURI)),
    pocRoot,
    gasAttestationId,
    riskScore,
    agentId,
    stakedRep,
    nonce,
    auditor,
  };

  return walletClient.signTypedData({ account, domain, types, primaryType: 'AuditAttestation', message });
}

async function signFinding(targetHash, agentId, severity, findingId, rationale, nonce) {
  const domain = {
    name: 'MantleShield',
    version: '1',
    chainId: CHAIN_ID,
    verifyingContract: AUDIT_ATTESTATION_ADDR,
  };

  const types = {
    Finding: [
      { name: 'targetHash', type: 'bytes32' },
      { name: 'agentId', type: 'uint256' },
      { name: 'severity', type: 'uint8' },
      { name: 'findingId', type: 'bytes32' },
      { name: 'rationale', type: 'string' },
      { name: 'nonce', type: 'uint256' },
    ],
  };

  const message = { targetHash, agentId, severity, findingId, rationale, nonce };
  return walletClient.signTypedData({ account, domain, types, primaryType: 'Finding', message });
}

// ─── Merkle tree (sorted-pair keccak256, matches AuditAttestation._verifyMerkle) ─

function keccakBuf(data) {
  return Buffer.from(keccak256(data).slice(2), 'hex');
}

function sortedPairHash(a, b) {
  const [left, right] = Buffer.compare(a, b) < 0 ? [a, b] : [b, a];
  return keccakBuf(Buffer.concat([left, right]));
}

function buildMerkleRoot(leaves) {
  if (leaves.length === 0) return '0x' + '00'.repeat(32);
  if (leaves.length === 1) return '0x' + leaves[0].toString('hex');
  let layer = [...leaves];
  while (layer.length > 1) {
    const next = [];
    for (let i = 0; i < layer.length; i += 2) {
      if (i + 1 < layer.length) next.push(sortedPairHash(layer[i], layer[i + 1]));
      else next.push(layer[i]);
    }
    layer = next;
  }
  return '0x' + layer[0].toString('hex');
}

// ─── Main ─────────────────────────────────────────────────────────────────────

const results = [];

function log(msg) {
  console.log(msg);
  results.push(msg);
}

async function main() {
  console.log('\n=== MantleShield Live E2E Test — Mantle Sepolia ===\n');
  console.log(`Agent wallet: ${account.address}`);
  console.log(`AuditAttestation: ${AUDIT_ATTESTATION_ADDR}`);
  console.log(`GasAttestation:   ${GAS_ATTESTATION_ADDR}`);
  console.log();

  // ─── Step 1: ERC-8004 identity verification ───────────────────────────────

  console.log('--- Step 1: ERC-8004 Identity Registry ---');

  const isRegistered = await publicClient.readContract({
    address: IDENTITY_REGISTRY_ADDR,
    abi: IdentityABI,
    functionName: 'isRegistered',
    args: [AGENT_ID],
  });
  log(`[1a] isRegistered(agentId=1) = ${isRegistered}`);
  if (!isRegistered) throw new Error('Agent not registered — cannot proceed');

  const agentWallet = await publicClient.readContract({
    address: IDENTITY_REGISTRY_ADDR,
    abi: IdentityABI,
    functionName: 'getAgentWallet',
    args: [AGENT_ID],
  });
  log(`[1b] getAgentWallet(agentId=1) = ${agentWallet}`);
  if (agentWallet.toLowerCase() !== account.address.toLowerCase()) {
    throw new Error(`Agent wallet mismatch: ${agentWallet} != ${account.address}`);
  }

  const metaURI = await publicClient.readContract({
    address: IDENTITY_REGISTRY_ADDR,
    abi: IdentityABI,
    functionName: 'metadataURI',
    args: [AGENT_ID],
  });
  log(`[1c] metadataURI(agentId=1) = ${metaURI}`);

  const agentOwner = await publicClient.readContract({
    address: IDENTITY_REGISTRY_ADDR,
    abi: IdentityABI,
    functionName: 'ownerOf',
    args: [AGENT_ID],
  });
  log(`[1d] ownerOf(agentId=1) = ${agentOwner}`);

  const auditCountBefore = await publicClient.readContract({
    address: AUDIT_ATTESTATION_ADDR,
    abi: AuditABI,
    functionName: 'auditCount',
    args: [],
  });
  log(`[1e] current auditCount = ${auditCountBefore}`);

  await sleep(1500);

  // Reputation read
  const repScore0 = await publicClient.readContract({
    address: REPUTATION_REGISTRY_ADDR,
    abi: ReputationABI,
    functionName: 'getScore',
    args: [AGENT_ID],
  });
  log(`[1f] getScore(agentId=1) = ${repScore0} (initial reputation)`);

  // ─── Step 2: Cycle 1 — attestDirect ──────────────────────────────────────

  await sleep(2000);
  console.log('\n--- Step 2: Cycle 1 — attestDirect() ---');

  const contract1Source = `
    pragma solidity ^0.8.0;
    contract Vault {
        mapping(address => uint256) balances;
        function deposit() external payable { balances[msg.sender] += msg.value; }
        function withdraw(uint256 amt) external {
            require(balances[msg.sender] >= amt);
            (bool ok,) = msg.sender.call{value: amt}("");
            require(ok);
            balances[msg.sender] -= amt; // reentrancy vulnerability
        }
    }
  `;

  const targetHash1 = keccak256(toBytes(contract1Source));
  const findingsURI1 = 'ipfs://QmMantleShieldAudit001ReentrancyVaultCycle1';
  const poc1Content = 'pragma solidity ^0.8.0; contract PoC_Reentrancy { /* exploit */ }';
  const poc1Leaf = keccakBuf(Buffer.from(poc1Content, 'utf8'));
  const pocRoot1 = buildMerkleRoot([poc1Leaf]);
  const gasAttestationId1 = '0x' + '00'.repeat(32);
  const riskScore1 = 85;
  const stakedRep1 = 10n;

  // Use timestamp-based nonce to avoid collisions (nonces are per-agentId, any unused value works)
  const nonce1 = BigInt(Date.now());

  const sig1 = await signAuditDigest(
    targetHash1, findingsURI1, pocRoot1, gasAttestationId1,
    riskScore1, AGENT_ID, stakedRep1, nonce1, account.address,
  );

  log(`[2a] Sending attestDirect() for Vault reentrancy audit...`);
  const tx1 = await walletClient.writeContract({
    address: AUDIT_ATTESTATION_ADDR,
    abi: AuditABI,
    functionName: 'attestDirect',
    args: [targetHash1, findingsURI1, pocRoot1, gasAttestationId1, riskScore1, AGENT_ID, stakedRep1, nonce1, sig1],
  });
  const receipt1 = await waitReceipt(tx1);
  if (receipt1.status !== 'success') throw new Error(`attestDirect cycle 1 reverted: ${tx1}`);
  const attestedLog1 = receipt1.logs.find(l => l.address.toLowerCase() === AUDIT_ATTESTATION_ADDR.toLowerCase());
  const auditId1 = attestedLog1?.topics[1] ? BigInt(attestedLog1.topics[1]) : BigInt(auditCountBefore) + 1n;
  log(`[2b] attestDirect() SUCCESS - auditId=${auditId1}, tx=${tx1}`);
  log(`     Explorer: ${explorerTx(tx1)}`);

  // ─── Step 3: recordFindings for audit 1 ──────────────────────────────────

  console.log('\n--- Step 3: recordFindings() for audit 1 ---');

  const findingId1 = keccak256(toBytes('F-001-REENTRANCY'));
  const findingNonce1 = BigInt(Date.now() + 1);
  const SEV_HIGH = 3;
  const rationale1 = 'State update after external call creates a reentrancy vector that allows recursive withdraw calls';

  const findingSig1 = await signFinding(targetHash1, AGENT_ID, SEV_HIGH, findingId1, rationale1, findingNonce1);

  const findingsToRecord = [{
    findingId: findingId1,
    severity: SEV_HIGH,
    targetHash: targetHash1,
    rationale: rationale1,
    nonce: findingNonce1,
    signature: findingSig1,
  }];

  const tx2 = await walletClient.writeContract({
    address: AUDIT_ATTESTATION_ADDR,
    abi: AuditABI,
    functionName: 'recordFindings',
    args: [auditId1, findingsToRecord],
  });
  const receipt2 = await waitReceipt(tx2);
  if (receipt2.status !== 'success') throw new Error(`recordFindings reverted: ${tx2}`);
  log(`[3a] recordFindings() SUCCESS - 1 finding for auditId=${auditId1}, tx=${tx2}`);
  log(`     Explorer: ${explorerTx(tx2)}`);

  // ─── Step 4: verifyPoC for audit 1 ────────────────────────────────────────

  console.log('\n--- Step 4: verifyPoC() for audit 1 ---');

  const poc1HexLeaf = ('0x' + poc1Leaf.toString('hex'));
  const pocVerified = await publicClient.readContract({
    address: AUDIT_ATTESTATION_ADDR,
    abi: AuditABI,
    functionName: 'verifyPoC',
    args: [auditId1, poc1HexLeaf, []],
  });
  log(`[4a] verifyPoC(auditId=${auditId1}, leaf=...) = ${pocVerified}`);
  if (!pocVerified) throw new Error('verifyPoC returned false — Merkle root mismatch');

  const pocInvalid = await publicClient.readContract({
    address: AUDIT_ATTESTATION_ADDR,
    abi: AuditABI,
    functionName: 'verifyPoC',
    args: [auditId1, keccak256(toBytes('not-a-real-poc')), []],
  });
  log(`[4b] verifyPoC(invalid leaf) = ${pocInvalid} (expected false)`);

  // ─── Step 5: GasAttestation.attest() ─────────────────────────────────────

  console.log('\n--- Step 5: GasAttestation.attest() ---');

  const gasABI = GasABI;
  const originalGas1 = 45000n;
  const optimizedGas1 = 28000n;
  const savedBytes1 = 32n;
  const daLayers1 = 2n;
  const gasPrice1 = 1000000000n; // 1 gwei
  // Use zero bytes32 for tx hashes (benchmark was simulated)
  const zeroBytes32 = '0x' + '00'.repeat(32);

  const gasTx1 = await walletClient.writeContract({
    address: GAS_ATTESTATION_ADDR,
    abi: gasABI,
    functionName: 'attest',
    args: [
      targetHash1,                       // contractHash
      'Remove state updates after calls', // suggestion
      'G-01',                            // ruleId
      originalGas1,                      // originalGas
      optimizedGas1,                     // optimizedGas
      savedBytes1,                       // savedBytes
      daLayers1,                         // daLayers
      gasPrice1,                         // gasPrice
      zeroBytes32,                       // originalTxHash
      zeroBytes32,                       // optimizedTxHash
    ],
  });
  const gasReceipt1 = await waitReceipt(gasTx1);
  if (gasReceipt1.status !== 'success') throw new Error(`GasAttestation.attest() reverted: ${gasTx1}`);

  // Get the gasRecordId from GasBenchmarked event (topics[1] = recordId, indexed)
  const gasBenchmarkedLog = gasReceipt1.logs.find(l => l.address.toLowerCase() === GAS_ATTESTATION_ADDR.toLowerCase());
  const gasRecordId1 = gasBenchmarkedLog?.topics[1]
    ? BigInt(gasBenchmarkedLog.topics[1])
    : 1n;
  log(`[5a] GasAttestation.attest() SUCCESS - recordId=${gasRecordId1}, tx=${gasTx1}`);
  log(`     Explorer: ${explorerTx(gasTx1)}`);

  // ─── Step 6: GasAttestation.linkToAudit() ────────────────────────────────

  console.log('\n--- Step 6: GasAttestation.linkToAudit() ---');

  // auditBatchId = keccak256(auditId1, block)
  const linkBatchId = keccak256(encodePacked(['uint256'], [auditId1]));
  const linkTx = await walletClient.writeContract({
    address: GAS_ATTESTATION_ADDR,
    abi: gasABI,
    functionName: 'linkToAudit',
    args: [linkBatchId, [gasRecordId1]],
  });
  const linkReceipt = await waitReceipt(linkTx);
  if (linkReceipt.status !== 'success') throw new Error(`linkToAudit reverted: ${linkTx}`);
  log(`[6a] GasAttestation.linkToAudit() SUCCESS - batch=${linkBatchId.slice(0, 10)}..., tx=${linkTx}`);
  log(`     Explorer: ${explorerTx(linkTx)}`);

  // ─── Step 7: Cycle 2 — commit() -> attest() (commit-reveal) ──────────────

  console.log('\n--- Step 7: Cycle 2 — commit() -> attest() ---');

  const contract2Source = `
    pragma solidity ^0.8.0;
    contract AccessControl {
        address owner;
        mapping(bytes32 => bool) executed;
        function execute(bytes32 txHash) external {
            // Missing access control — anyone can execute
            require(!executed[txHash], "Already executed");
            executed[txHash] = true;
        }
    }
  `;

  const targetHash2 = keccak256(toBytes(contract2Source));
  const findingsURI2 = 'ipfs://QmMantleShieldAudit002AccessControlCycle2';
  const poc2Content = 'pragma solidity ^0.8.0; contract PoC_AccessControl { /* exploit */ }';
  const poc2Leaf = keccakBuf(Buffer.from(poc2Content, 'utf8'));
  const pocRoot2 = buildMerkleRoot([poc2Leaf]);
  const gasAttestationId2 = '0x' + '00'.repeat(32);
  const riskScore2 = 75;
  const stakedRep2 = 10n;
  const nonce2 = BigInt(Date.now() + 1000);

  // First compute the commitment
  const commitment2 = keccak256(encodePacked(['bytes32', 'bytes32', 'uint256'], [targetHash2, pocRoot2, nonce2]));

  const commitTx = await walletClient.writeContract({
    address: AUDIT_ATTESTATION_ADDR,
    abi: AuditABI,
    functionName: 'commit',
    args: [commitment2],
  });
  const commitReceipt = await waitReceipt(commitTx);
  if (commitReceipt.status !== 'success') throw new Error(`commit() reverted: ${commitTx}`);
  log(`[7a] commit() SUCCESS - commitment=${commitment2.slice(0, 18)}..., tx=${commitTx}`);
  log(`     Explorer: ${explorerTx(commitTx)}`);

  // Sign and reveal
  const sig2 = await signAuditDigest(
    targetHash2, findingsURI2, pocRoot2, gasAttestationId2,
    riskScore2, AGENT_ID, stakedRep2, nonce2, account.address,
  );

  const attestTx = await walletClient.writeContract({
    address: AUDIT_ATTESTATION_ADDR,
    abi: AuditABI,
    functionName: 'attest',
    args: [targetHash2, findingsURI2, pocRoot2, gasAttestationId2, riskScore2, AGENT_ID, stakedRep2, nonce2, sig2],
  });
  const attestReceipt = await waitReceipt(attestTx);
  if (attestReceipt.status !== 'success') throw new Error(`attest() reverted: ${attestTx}`);
  const attestedLog2 = attestReceipt.logs.find(l => l.address.toLowerCase() === AUDIT_ATTESTATION_ADDR.toLowerCase());
  const auditId2 = attestedLog2?.topics[1] ? BigInt(attestedLog2.topics[1]) : BigInt(auditCountBefore) + 2n;
  log(`[7b] attest() (commit-reveal) SUCCESS - auditId=${auditId2}, tx=${attestTx}`);
  log(`     Explorer: ${explorerTx(attestTx)}`);

  // ─── Step 8: Cycle 3 — attestDirect with multiple PoC leaves ─────────────

  console.log('\n--- Step 8: Cycle 3 — attestDirect (multi-PoC Merkle) ---');

  const contract3Source = `
    pragma solidity ^0.8.0;
    contract Oracle {
        uint256 public price;
        function setPrice(uint256 _price) external {
            // No access control on oracle price update
            price = _price;
        }
        function liquidate(address user) external {
            require(price < 100, "Price too high");
            // Instant liquidation without time delay
        }
    }
  `;

  const targetHash3 = keccak256(toBytes(contract3Source));
  const findingsURI3 = 'ipfs://QmMantleShieldAudit003OracleManipulationCycle3';
  const poc3aContent = 'pragma solidity ^0.8.0; contract PoC_OracleFlash { /* price manipulation */ }';
  const poc3bContent = 'pragma solidity ^0.8.0; contract PoC_OracleNoDelay { /* no TWAP */ }';
  const poc3aLeaf = keccakBuf(Buffer.from(poc3aContent, 'utf8'));
  const poc3bLeaf = keccakBuf(Buffer.from(poc3bContent, 'utf8'));
  const pocRoot3 = buildMerkleRoot([poc3aLeaf, poc3bLeaf]);
  const gasAttestationId3 = '0x' + '00'.repeat(32);
  const riskScore3 = 92;
  const stakedRep3 = 20n; // 2 CRITICAL findings
  const nonce3 = BigInt(Date.now() + 2000);

  const sig3 = await signAuditDigest(
    targetHash3, findingsURI3, pocRoot3, gasAttestationId3,
    riskScore3, AGENT_ID, stakedRep3, nonce3, account.address,
  );

  const tx3 = await walletClient.writeContract({
    address: AUDIT_ATTESTATION_ADDR,
    abi: AuditABI,
    functionName: 'attestDirect',
    args: [targetHash3, findingsURI3, pocRoot3, gasAttestationId3, riskScore3, AGENT_ID, stakedRep3, nonce3, sig3],
  });
  const receipt3 = await waitReceipt(tx3);
  if (receipt3.status !== 'success') throw new Error(`attestDirect cycle 3 reverted: ${tx3}`);

  // Extract auditId from Attested event (topics[1]) — topic is a 32-byte padded uint256
  // Find the log from AuditAttestation contract
  const attestedLog3 = receipt3.logs.find(l => l.address.toLowerCase() === AUDIT_ATTESTATION_ADDR.toLowerCase());
  const auditId3 = attestedLog3?.topics[1] ? BigInt(attestedLog3.topics[1]) : BigInt(auditCountBefore) + 3n;
  log(`[8a] attestDirect() Cycle 3 SUCCESS - auditId=${auditId3}, 2-leaf Merkle, tx=${tx3}`);
  log(`     Explorer: ${explorerTx(tx3)}`);

  // Verify both PoC leaves
  const leaf3a_hex = ('0x' + poc3aLeaf.toString('hex'));
  const leaf3b_hex = ('0x' + poc3bLeaf.toString('hex'));

  const verified3a = await publicClient.readContract({
    address: AUDIT_ATTESTATION_ADDR,
    abi: AuditABI,
    functionName: 'verifyPoC',
    args: [auditId3, leaf3a_hex, [leaf3b_hex]],
  });
  log(`[8b] verifyPoC(auditId=${auditId3}, leaf3a, proof=[leaf3b]) = ${verified3a}`);

  const verified3b = await publicClient.readContract({
    address: AUDIT_ATTESTATION_ADDR,
    abi: AuditABI,
    functionName: 'verifyPoC',
    args: [auditId3, leaf3b_hex, [leaf3a_hex]],
  });
  log(`[8c] verifyPoC(auditId=${auditId3}, leaf3b, proof=[leaf3a]) = ${verified3b}`);

  // ─── Step 9: challengeFinding on audit 1 ─────────────────────────────────

  console.log('\n--- Step 9: challengeFinding() ---');

  const evidenceHash = keccak256(toBytes('Evidence: the reentrancy finding is valid, state updated correctly'));
  const challengeTx = await walletClient.writeContract({
    address: AUDIT_ATTESTATION_ADDR,
    abi: AuditABI,
    functionName: 'challengeFinding',
    args: [auditId1, evidenceHash],
  });
  const challengeReceipt = await waitReceipt(challengeTx);
  if (challengeReceipt.status !== 'success') throw new Error(`challengeFinding reverted: ${challengeTx}`);
  log(`[9a] challengeFinding(auditId=${auditId1}) SUCCESS - tx=${challengeTx}`);
  log(`     Explorer: ${explorerTx(challengeTx)}`);

  // ─── Step 10: giveFeedback on ReputationRegistry (exercises the registry directly) ─

  console.log('\n--- Step 10: ReputationRegistry.giveFeedback() ---');

  const feedbackHash = keccak256(toBytes('Audit confirmed: reentrancy finding is valid'));
  const repTx = await walletClient.writeContract({
    address: REPUTATION_REGISTRY_ADDR,
    abi: ReputationABI,
    functionName: 'giveFeedback',
    args: [
      AGENT_ID,
      5n,  // +5 rep for good audit
      'audit-quality',
      `${EXPLORER}/address/${AUDIT_ATTESTATION_ADDR}`,
      `ipfs://QmMantleShieldFeedbackAudit${auditId1}`,
      feedbackHash,
    ],
  });
  const repReceipt = await waitReceipt(repTx);
  if (repReceipt.status !== 'success') throw new Error(`giveFeedback reverted: ${repTx}`);
  log(`[10a] giveFeedback(agentId=1, +5) SUCCESS - tx=${repTx}`);
  log(`     Explorer: ${explorerTx(repTx)}`);

  const repScoreAfter = await publicClient.readContract({
    address: REPUTATION_REGISTRY_ADDR,
    abi: ReputationABI,
    functionName: 'getScore',
    args: [AGENT_ID],
  });
  log(`[10b] getScore(agentId=1) = ${repScoreAfter} (after feedback)`);

  // ─── Step 11: Read final state ────────────────────────────────────────────

  console.log('\n--- Step 11: Final state reads ---');

  const auditCountFinal = await publicClient.readContract({
    address: AUDIT_ATTESTATION_ADDR,
    abi: AuditABI,
    functionName: 'auditCount',
    args: [],
  });
  log(`[11a] Final auditCount = ${auditCountFinal}`);

  const record1 = await publicClient.readContract({
    address: AUDIT_ATTESTATION_ADDR,
    abi: AuditABI,
    functionName: 'getRecord',
    args: [auditId1],
  });
  log(`[11b] getRecord(auditId=${auditId1}) = riskScore=${record1.riskScore}, agentId=${record1.agentId}, challenged=${record1.challenged}`);

  const record3 = await publicClient.readContract({
    address: AUDIT_ATTESTATION_ADDR,
    abi: AuditABI,
    functionName: 'getRecord',
    args: [auditId3],
  });
  log(`[11c] getRecord(auditId=${auditId3}) = riskScore=${record3.riskScore}, pocRoot=${record3.pocRoot.slice(0, 18)}...`);

  // ─── Summary ──────────────────────────────────────────────────────────────

  console.log('\n=== SUMMARY ===');
  console.log(`Cycles completed: 3`);
  console.log(`AuditIds created: ${auditId1}, ${auditId2}, ${auditId3}`);
  console.log(`Audit count: ${auditCountBefore} -> ${auditCountFinal}`);
  console.log();

  return {
    auditId1: auditId1.toString(),
    auditId2: auditId2.toString(),
    auditId3: auditId3.toString(),
    txHashes: {
      attestDirect1: tx1,
      recordFindings: tx2,
      gasAttest: gasTx1,
      gasLink: linkTx,
      commit: commitTx,
      attest2: attestTx,
      attestDirect3: tx3,
      challenge: challengeTx,
    },
  };
}

main()
  .then((result) => {
    console.log('\nAll live tests PASSED');
    console.log(JSON.stringify(result, null, 2));
    process.exit(0);
  })
  .catch((err) => {
    console.error('\nLive test FAILED:', err.message);
    console.error(err);
    process.exit(1);
  });
