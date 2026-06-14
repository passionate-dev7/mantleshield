// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "forge-std/Test.sol";
import "../src/RedTeamArena.sol";
import "../src/AuditAttestation.sol";
import "../src/test/MockERC8004Registries.sol";

/**
 * @title RedTeamArenaTest
 * @notice Foundry tests for the adversarial red-team swarm.
 *
 * Coverage:
 *   - stakeExploitClaim(): EIP-712 claim sig verification, stake escrow, replay protection,
 *     caller-authentication (msg.sender == agent hot wallet), minStake enforcement.
 *   - confirmExploit(): verifier-gated mint, fork-block + measured gas recorded,
 *     reputation reward, stake returned.
 *   - reportFalsePositive(): verifier-gated slash, stake forfeited to pool, reputation slash.
 *   - access control: only the agent's wallet can stake; only verifiers can give a verdict.
 */
contract RedTeamArenaTest is Test {
    RedTeamArena public arena;
    AuditAttestation public audit;
    MockERC8004IdentityRegistry public identityReg;
    MockERC8004ReputationRegistry public reputationReg;

    uint256 internal constant REDTEAM_PK = 0xBEEF;
    address internal redTeamer;

    uint256 internal constant VERIFIER_PK = 0xF00D;
    address internal verifier;

    uint256 internal agentId;
    uint256 internal constant MIN_STAKE = 0.01 ether;

    bytes32 internal targetHash = keccak256("vulnerable_pool_source");
    bytes32 internal pocLeaf    = keccak256("reentrancy_poc_file_content");

    function setUp() public {
        redTeamer = vm.addr(REDTEAM_PK);
        verifier  = vm.addr(VERIFIER_PK);

        identityReg   = new MockERC8004IdentityRegistry();
        reputationReg = new MockERC8004ReputationRegistry();

        // Register the red-team sub-agent with its hot wallet.
        agentId = identityReg.registerAgent("ipfs://QmRedTeamAgent", redTeamer);

        // AuditAttestation is only referenced as a pointer (auditId linkage).
        audit = new AuditAttestation(address(identityReg), address(reputationReg));

        arena = new RedTeamArena(
            address(identityReg),
            address(reputationReg),
            address(audit),
            MIN_STAKE
        );

        // Authorize the fork runner as a verifier.
        arena.setVerifier(verifier, true);

        vm.deal(redTeamer, 10 ether);
        vm.label(redTeamer, "RedTeamer");
        vm.label(verifier, "ForkRunner");
        vm.label(address(arena), "RedTeamArena");
    }

    // -------------------------------------------------------------------------
    // Signing helper
    // -------------------------------------------------------------------------

    function _signClaim(
        uint256 bountyId,
        uint256 _agentId,
        uint256 claimedGas,
        uint256 nonce
    ) internal view returns (bytes memory sig) {
        bytes32 digest = arena.computeClaimDigest(
            bountyId, targetHash, pocLeaf, _agentId, claimedGas, nonce, redTeamer
        );
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(REDTEAM_PK, digest);
        sig = abi.encodePacked(r, s, v);
    }

    function _stake(uint256 claimedGas, uint256 nonce) internal returns (uint256 bountyId) {
        uint256 expectedId = arena.nextBountyId();
        bytes memory sig = _signClaim(expectedId, agentId, claimedGas, nonce);
        vm.prank(redTeamer);
        bountyId = arena.stakeExploitClaim{value: MIN_STAKE}(
            1, targetHash, pocLeaf, agentId, claimedGas, nonce, sig
        );
        assertEq(bountyId, expectedId, "bountyId mismatch");
    }

    // -------------------------------------------------------------------------
    // stake
    // -------------------------------------------------------------------------

    function test_stakeExploitClaim_storesBounty() public {
        uint256 bountyId = _stake(120_000, 1);

        RedTeamArena.Bounty memory b = arena.getBounty(bountyId);
        assertEq(b.auditId, 1);
        assertEq(b.targetHash, targetHash);
        assertEq(b.pocLeaf, pocLeaf);
        assertEq(b.agentId, agentId);
        assertEq(b.redTeamer, redTeamer);
        assertEq(b.stake, MIN_STAKE);
        assertEq(b.claimedGas, 120_000);
        assertEq(uint8(b.status), uint8(RedTeamArena.Status.Staked));
        assertEq(address(arena).balance, MIN_STAKE, "stake not escrowed");
    }

    function test_stakeExploitClaim_belowMinStake_reverts() public {
        bytes memory sig = _signClaim(arena.nextBountyId(), agentId, 100_000, 1);
        vm.prank(redTeamer);
        vm.expectRevert("Stake below minimum");
        arena.stakeExploitClaim{value: MIN_STAKE - 1}(
            1, targetHash, pocLeaf, agentId, 100_000, 1, sig
        );
    }

    function test_stakeExploitClaim_wrongCaller_reverts() public {
        uint256 bountyId = arena.nextBountyId();
        bytes memory sig = _signClaim(bountyId, agentId, 100_000, 1);
        address attacker = address(0xDEAD);
        vm.deal(attacker, 1 ether);
        vm.prank(attacker);
        vm.expectRevert("Caller not agent wallet");
        arena.stakeExploitClaim{value: MIN_STAKE}(
            1, targetHash, pocLeaf, agentId, 100_000, 1, sig
        );
    }

    function test_stakeExploitClaim_replayNonce_reverts() public {
        _stake(100_000, 7);
        bytes memory sig = _signClaim(arena.nextBountyId(), agentId, 100_000, 7);
        vm.prank(redTeamer);
        vm.expectRevert("Nonce already used");
        arena.stakeExploitClaim{value: MIN_STAKE}(
            1, targetHash, pocLeaf, agentId, 100_000, 7, sig
        );
    }

    function test_stakeExploitClaim_badSignature_reverts() public {
        // Sign for a different bountyId than will be assigned.
        bytes memory sig = _signClaim(99, agentId, 100_000, 1);
        vm.prank(redTeamer);
        vm.expectRevert("Invalid claim signature");
        arena.stakeExploitClaim{value: MIN_STAKE}(
            1, targetHash, pocLeaf, agentId, 100_000, 1, sig
        );
    }

    // -------------------------------------------------------------------------
    // confirm
    // -------------------------------------------------------------------------

    function test_confirmExploit_mintsAttestation_andRewards() public {
        uint256 bountyId = _stake(120_000, 1);
        uint256 balBefore = redTeamer.balance;

        bytes32 forkRunHash = keccak256("forge_trace_exploit_passed");
        vm.prank(verifier);
        arena.confirmExploit(bountyId, 39_000_000, 91_000, true, forkRunHash);

        RedTeamArena.Bounty memory b = arena.getBounty(bountyId);
        assertEq(uint8(b.status), uint8(RedTeamArena.Status.Confirmed));
        assertEq(b.forkBlock, 39_000_000);
        assertEq(b.gasUsedExploit, 91_000);
        assertTrue(b.safePathReverted);
        assertEq(b.forkRunHash, forkRunHash);
        assertEq(b.verifier, verifier);

        // Reputation rewarded.
        assertEq(reputationReg.getScore(agentId), arena.EXPLOIT_REP_REWARD());

        // Stake returned to honest red-teamer.
        assertEq(redTeamer.balance, balBefore + MIN_STAKE, "stake not returned");
        assertEq(address(arena).balance, 0, "stake still escrowed");

        // Linked to the audit feed.
        uint256[] memory exploits = arena.getAuditExploits(1);
        assertEq(exploits.length, 1);
        assertEq(exploits[0], bountyId);

        assertEq(arena.measuredExploitGas(bountyId), 91_000);
    }

    function test_confirmExploit_zeroForkBlock_reverts() public {
        uint256 bountyId = _stake(100_000, 1);
        vm.prank(verifier);
        vm.expectRevert("Zero fork block");
        arena.confirmExploit(bountyId, 0, 91_000, true, keccak256("x"));
    }

    function test_confirmExploit_zeroGas_reverts() public {
        uint256 bountyId = _stake(100_000, 1);
        vm.prank(verifier);
        vm.expectRevert("Zero exploit gas");
        arena.confirmExploit(bountyId, 39_000_000, 0, true, keccak256("x"));
    }

    function test_confirmExploit_nonVerifier_reverts() public {
        uint256 bountyId = _stake(100_000, 1);
        vm.prank(redTeamer);
        vm.expectRevert("Not verifier");
        arena.confirmExploit(bountyId, 39_000_000, 91_000, true, keccak256("x"));
    }

    function test_confirmExploit_doubleVerdict_reverts() public {
        uint256 bountyId = _stake(100_000, 1);
        vm.startPrank(verifier);
        arena.confirmExploit(bountyId, 39_000_000, 91_000, true, keccak256("x"));
        vm.expectRevert("Not awaiting verdict");
        arena.confirmExploit(bountyId, 39_000_000, 91_000, true, keccak256("x"));
        vm.stopPrank();
    }

    // -------------------------------------------------------------------------
    // false positive / slash
    // -------------------------------------------------------------------------

    function test_reportFalsePositive_slashesStakeAndRep() public {
        uint256 bountyId = _stake(120_000, 1);

        bytes32 forkRunHash = keccak256("forge_trace_exploit_failed");
        vm.prank(verifier);
        arena.reportFalsePositive(bountyId, forkRunHash);

        RedTeamArena.Bounty memory b = arena.getBounty(bountyId);
        assertEq(uint8(b.status), uint8(RedTeamArena.Status.FalsePositive));
        assertEq(b.stake, 0, "stake should be forfeited");

        // Stake moved to the slashed pool, not returned.
        assertEq(arena.slashedPool(), MIN_STAKE);
        assertEq(address(arena).balance, MIN_STAKE, "slashed stake left contract");

        // Reputation slashed.
        assertEq(reputationReg.getScore(agentId), arena.FALSE_POSITIVE_REP_SLASH());
    }

    function test_reportFalsePositive_nonVerifier_reverts() public {
        uint256 bountyId = _stake(100_000, 1);
        vm.prank(redTeamer);
        vm.expectRevert("Not verifier");
        arena.reportFalsePositive(bountyId, keccak256("x"));
    }

    function test_withdrawSlashedPool() public {
        uint256 bountyId = _stake(100_000, 1);
        vm.prank(verifier);
        arena.reportFalsePositive(bountyId, keccak256("x"));

        address treasury = address(0xCAFE);
        // owner is this test contract (deployer).
        arena.withdrawSlashedPool(treasury);
        assertEq(treasury.balance, MIN_STAKE);
        assertEq(arena.slashedPool(), 0);
    }

    function test_withdrawSlashedPool_nonOwner_reverts() public {
        vm.prank(redTeamer);
        vm.expectRevert("Not owner");
        arena.withdrawSlashedPool(address(0xCAFE));
    }

    // -------------------------------------------------------------------------
    // full swarm scenario: honest + false-positive sub-agents in one audit
    // -------------------------------------------------------------------------

    function test_swarm_honestRewarded_liarSlashed() public {
        // Two sub-agents stake against the same audit.
        uint256 honestPk = 0xA11CE;
        address honest = vm.addr(honestPk);
        uint256 honestAgent = identityReg.registerAgent("ipfs://honest", honest);
        vm.deal(honest, 1 ether);

        // honest stakes
        uint256 hId = arena.nextBountyId();
        bytes32 hDigest = arena.computeClaimDigest(hId, targetHash, pocLeaf, honestAgent, 90_000, 1, honest);
        (uint8 hv, bytes32 hr, bytes32 hs) = vm.sign(honestPk, hDigest);
        vm.prank(honest);
        arena.stakeExploitClaim{value: MIN_STAKE}(
            1, targetHash, pocLeaf, honestAgent, 90_000, 1, abi.encodePacked(hr, hs, hv)
        );

        // liar (the default redTeamer) stakes
        uint256 lId = _stake(50_000, 2);

        // Fork runner confirms honest, rejects liar.
        vm.startPrank(verifier);
        arena.confirmExploit(hId, 39_000_001, 88_500, true, keccak256("honest_trace"));
        arena.reportFalsePositive(lId, keccak256("liar_trace"));
        vm.stopPrank();

        assertEq(reputationReg.getScore(honestAgent), arena.EXPLOIT_REP_REWARD());
        assertEq(reputationReg.getScore(agentId), arena.FALSE_POSITIVE_REP_SLASH());
        assertEq(arena.slashedPool(), MIN_STAKE, "liar stake should be in pool");

        // Only the honest exploit is in the audit feed.
        uint256[] memory exploits = arena.getAuditExploits(1);
        assertEq(exploits.length, 1);
        assertEq(exploits[0], hId);
    }
}
