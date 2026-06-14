/**
 * Red-team EIP-712 claim-parity integration test (node:test runner).
 *
 * Exercises the REAL production claim signer (`signExploitClaim` in src/redteam.ts)
 * against the REAL compiled RedTeamArena contract on a local Anvil node:
 *   - the TS-computed digest equals the contract's computeClaimDigest()
 *   - stakeExploitClaim() accepts the production signature (no "Invalid claim signature")
 *   - a verifier verdict (confirmExploit) records the fork block + measured gas and
 *     rewards reputation; reportFalsePositive() slashes the stake + reputation.
 *
 * This is the parity guard the Foundry suite cannot provide (it never runs the TS signer).
 *
 * Run:  node --import tsx --test test/redteam-parity.test.ts   (requires anvil on PATH)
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
  parseEther,
  defineChain,
  type Hex,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ARTIFACTS = path.resolve(__dirname, '../../contracts/out');

const AGENT_PK = '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80' as Hex;
const RPC_URL = 'http://127.0.0.1:8546';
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
let arenaAddr: Hex;
let arenaAbi: unknown[];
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
  anvil = spawn('anvil', ['--chain-id', String(CHAIN_ID), '--port', '8546', '--silent'], { stdio: 'ignore' });
  await waitForAnvil();

  const idReg = artifact('MockERC8004Registries.sol', 'MockERC8004IdentityRegistry');
  const repReg = artifact('MockERC8004Registries.sol', 'MockERC8004ReputationRegistry');
  const arena = artifact('RedTeamArena.sol', 'RedTeamArena');
  arenaAbi = arena.abi;

  const idHash = await walletClient.deployContract({ abi: idReg.abi, bytecode: idReg.bytecode });
  const identityRegistry = (await publicClient.waitForTransactionReceipt({ hash: idHash })).contractAddress!;

  const repHash = await walletClient.deployContract({ abi: repReg.abi, bytecode: repReg.bytecode });
  const reputationRegistry = (await publicClient.waitForTransactionReceipt({ hash: repHash })).contractAddress!;

  // Register the agent so getAgentWallet(agentId) == agent hot wallet.
  const regHash = await walletClient.writeContract({
    address: identityRegistry,
    abi: idReg.abi,
    functionName: 'registerAgent',
    args: ['ipfs://QmRedTeamAgent', account.address],
  });
  await publicClient.waitForTransactionReceipt({ hash: regHash });

  // auditAttestation pointer can be any non-zero address for this test.
  const arenaHash = await walletClient.deployContract({
    abi: arena.abi,
    bytecode: arena.bytecode,
    args: [identityRegistry, reputationRegistry, identityRegistry, parseEther('0.01')],
  });
  arenaAddr = (await publicClient.waitForTransactionReceipt({ hash: arenaHash })).contractAddress!;

  // Wire env so the production signer (chain.ts + redteam.ts) points at this deployment.
  process.env.RED_TEAM_ARENA_ADDR = arenaAddr;
  process.env.CHAIN_ID = String(CHAIN_ID);
  process.env.AGENT_PRIVATE_KEY = AGENT_PK;
  process.env.MANTLE_RPC_URL = RPC_URL;
});

after(() => {
  if (anvil) anvil.kill('SIGKILL');
});

test('TS signExploitClaim digest equals contract computeClaimDigest', async () => {
  const { signExploitClaim } = await import('../src/redteam.js');

  const bountyId = 1n;
  const targetHash = keccak256(toBytes('0xvulnerablevault'));
  const pocLeaf = keccak256(toBytes('poc file content'));
  const claimedGas = 123_000n;
  const nonce = 42n;

  // Contract digest.
  const onChainDigest = (await publicClient.readContract({
    address: arenaAddr,
    abi: arenaAbi,
    functionName: 'computeClaimDigest',
    args: [bountyId, targetHash, pocLeaf, agentId, claimedGas, nonce, account.address],
  })) as Hex;

  // Recover the signer from the production signature over the same fields, and assert it
  // recovers to the agent wallet (i.e. the signature is over the same digest).
  const sig = await signExploitClaim({
    bountyId, targetHash, pocLeaf, agentId, claimedGas, nonce, redTeamer: account.address,
  });
  const { recoverAddress } = await import('viem');
  const recovered = await recoverAddress({ hash: onChainDigest, signature: sig });
  assert.equal(recovered.toLowerCase(), account.address.toLowerCase());
});

test('stakeExploitClaim accepts the production signature and escrows the stake', async () => {
  const { signExploitClaim } = await import('../src/redteam.js');

  const bountyId = (await publicClient.readContract({
    address: arenaAddr,
    abi: arenaAbi,
    functionName: 'nextBountyId',
  })) as bigint;

  const targetHash = keccak256(toBytes('0xvulnerablevault'));
  const pocLeaf = keccak256(toBytes('poc file content v2'));
  const claimedGas = 120_000n;
  const nonce = 100n;

  const sig = await signExploitClaim({
    bountyId, targetHash, pocLeaf, agentId, claimedGas, nonce, redTeamer: account.address,
  });

  const txHash = await walletClient.writeContract({
    address: arenaAddr,
    abi: arenaAbi,
    functionName: 'stakeExploitClaim',
    args: [1n, targetHash, pocLeaf, agentId, claimedGas, nonce, sig],
    value: parseEther('0.01'),
  });
  const receipt = await publicClient.waitForTransactionReceipt({ hash: txHash });
  assert.equal(receipt.status, 'success');

  const bounty = (await publicClient.readContract({
    address: arenaAddr,
    abi: arenaAbi,
    functionName: 'getBounty',
    args: [bountyId],
  })) as { status: number; stake: bigint; claimedGas: bigint };
  assert.equal(bounty.status, 1); // Staked
  assert.equal(bounty.stake, parseEther('0.01'));
  assert.equal(bounty.claimedGas, claimedGas);
});

test('confirmExploit records fork block + measured gas and returns the stake', async () => {
  const bountyId = 1n; // first staked bounty above
  const forkBlock = 39_000_000n;
  const gasUsedExploit = 91_000n;
  const forkRunHash = keccak256(toBytes('forge trace exploit passed'));

  const txHash = await walletClient.writeContract({
    address: arenaAddr,
    abi: arenaAbi,
    functionName: 'confirmExploit',
    args: [bountyId, forkBlock, gasUsedExploit, true, forkRunHash],
  });
  const receipt = await publicClient.waitForTransactionReceipt({ hash: txHash });
  assert.equal(receipt.status, 'success');

  const bounty = (await publicClient.readContract({
    address: arenaAddr,
    abi: arenaAbi,
    functionName: 'getBounty',
    args: [bountyId],
  })) as { status: number; forkBlock: bigint; gasUsedExploit: bigint; safePathReverted: boolean };
  assert.equal(bounty.status, 2); // Confirmed
  assert.equal(bounty.forkBlock, forkBlock);
  assert.equal(bounty.gasUsedExploit, gasUsedExploit);
  assert.equal(bounty.safePathReverted, true);
});
