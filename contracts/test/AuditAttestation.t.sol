// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "forge-std/Test.sol";
import "../src/AuditAttestation.sol";
import "../src/test/MockERC8004Registries.sol";

/**
 * @title AuditAttestationTest
 * @notice Foundry tests for AuditAttestation.sol
 *
 * Test coverage:
 *   - attestDirect(): EIP-712 sig verification + record storage
 *   - commit() + attest(): full commit-reveal flow
 *   - recordFindings(): per-finding EIP-712 sig verification
 *   - verifyPoC(): Merkle proof verification for PoC anchoring
 *   - challengeFinding(): 7-day window enforcement
 *   - resolveChallenge(): auto-slash via mock ReputationRegistry
 *   - isInChallengeWindow(): time boundary
 *   - computeAuditDigest() / computeFindingDigest(): off-chain signing helpers
 */
contract AuditAttestationTest is Test {
    AuditAttestation public attestation;
    MockERC8004IdentityRegistry public identityReg;
    MockERC8004ReputationRegistry public reputationReg;

    // Agent private key for EIP-712 signing
    uint256 internal constant AGENT_PK = 0xA11CE;
    address internal agentWallet;

    // Auditor EOA: the wallet that calls attest(). Caller-authentication now requires
    // msg.sender == getAgentWallet(agentId), so the auditor IS the agent hot wallet.
    address internal auditor;

    // Test fixture data
    bytes32 internal targetHash = keccak256("test_contract_source_v1");
    bytes32 internal pocRoot     = keccak256("poc_files_merkle_root");

    // Default audit payload fields bound into the signature.
    string  internal constant FINDINGS_URI = "ipfs://QmFindingsReport";
    bytes32 internal constant GAS_ATT_ID    = bytes32(0);

    uint256 internal agentId;

    function setUp() public {
        agentWallet = vm.addr(AGENT_PK);
        auditor     = agentWallet;

        identityReg   = new MockERC8004IdentityRegistry();
        reputationReg = new MockERC8004ReputationRegistry();

        attestation = new AuditAttestation(address(identityReg), address(reputationReg));

        // Register the agent with its hot wallet
        agentId = identityReg.registerAgent("ipfs://QmAgentMeta", agentWallet);

        vm.label(auditor,     "Auditor");
        vm.label(agentWallet, "AgentWallet");
        vm.label(address(attestation), "AuditAttestation");
    }

    // -------------------------------------------------------------------------
    // Helpers: EIP-712 signing
    // -------------------------------------------------------------------------

    /// @dev Sign over the full audit struct using the default findingsURI / gasAttId / auditor.
    ///      stakedRep is bound into the signature, so the caller passes the same value to attest().
    function _signAudit(
        bytes32 _targetHash,
        uint256 _agentId,
        uint8   _riskScore,
        bytes32 _pocRoot,
        uint256 _stakedRep,
        uint256 _nonce
    ) internal view returns (bytes memory sig) {
        bytes32 digest = attestation.computeAuditDigest(
            _targetHash, FINDINGS_URI, _pocRoot, GAS_ATT_ID,
            _riskScore, _agentId, _stakedRep, _nonce, auditor
        );
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(AGENT_PK, digest);
        sig = abi.encodePacked(r, s, v);
    }

    function _signFinding(
        bytes32 _targetHash,
        uint256 _agentId,
        uint8   _severity,
        bytes32 _findingId,
        string memory _rationale,
        uint256 _nonce
    ) internal view returns (bytes memory sig) {
        bytes32 digest = attestation.computeFindingDigest(
            _targetHash, _agentId, _severity, _findingId, _rationale, _nonce
        );
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(AGENT_PK, digest);
        sig = abi.encodePacked(r, s, v);
    }

    // -------------------------------------------------------------------------
    // attestDirect() tests
    // -------------------------------------------------------------------------

    function test_attestDirect_basic() public {
        uint256 nonce = 0;
        bytes memory sig = _signAudit(targetHash, agentId, 75, pocRoot, 10, nonce);

        vm.prank(auditor);
        uint256 auditId = attestation.attestDirect(
            targetHash,
            FINDINGS_URI,
            pocRoot,
            bytes32(0),
            75,
            agentId,
            10,  // stakedRep: FINDING_STAKE × 1 critical finding
            nonce,
            sig
        );

        assertEq(auditId, 1);
        assertEq(attestation.auditCount(), 1);

        AuditAttestation.AuditRecord memory rec = attestation.getRecord(auditId);
        assertEq(rec.targetHash,  targetHash);
        assertEq(rec.pocRoot,     pocRoot);
        assertEq(rec.riskScore,   75);
        assertEq(rec.agentId,     agentId);
        assertEq(rec.auditor,     auditor);
        assertEq(rec.stakedRep,   10);
        assertFalse(rec.challenged);
        assertFalse(rec.resolved);
    }

    function test_attestDirect_wrongSignature_reverts() public {
        uint256 badPk = 0xBAD;
        bytes32 digest = attestation.computeAuditDigest(
            targetHash, FINDINGS_URI, pocRoot, GAS_ATT_ID, 75, agentId, 10, 0, auditor
        );
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(badPk, digest);
        bytes memory badSig = abi.encodePacked(r, s, v);

        vm.prank(auditor);
        vm.expectRevert("Invalid agent signature");
        attestation.attestDirect(
            targetHash, FINDINGS_URI, pocRoot, bytes32(0), 75, agentId, 10, 0, badSig
        );
    }

    function test_attestDirect_unregisteredAgent_reverts() public {
        uint256 fakeAgentId = 9999;
        uint256 nonce = 0;
        bytes32 digest = attestation.computeAuditDigest(
            targetHash, FINDINGS_URI, pocRoot, GAS_ATT_ID, 50, fakeAgentId, 0, nonce, auditor
        );
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(AGENT_PK, digest);
        bytes memory sig = abi.encodePacked(r, s, v);

        vm.prank(auditor);
        vm.expectRevert("Agent not registered");
        attestation.attestDirect(
            targetHash, FINDINGS_URI, pocRoot, bytes32(0), 50, fakeAgentId, 0, nonce, sig
        );
    }

    function test_attestDirect_riskScoreOver100_reverts() public {
        bytes memory sig = _signAudit(targetHash, agentId, 101, pocRoot, 0, 0);

        vm.prank(auditor);
        vm.expectRevert("Risk score > 100");
        attestation.attestDirect(
            targetHash, FINDINGS_URI, pocRoot, bytes32(0), 101, agentId, 0, 0, sig
        );
    }

    function test_attestDirect_emitsEvent() public {
        uint256 nonce = 0;
        bytes memory sig = _signAudit(targetHash, agentId, 80, pocRoot, 20, nonce);

        vm.expectEmit(true, true, true, true);
        emit AuditAttestation.Attested(1, targetHash, agentId, 80, pocRoot, auditor, 20);

        vm.prank(auditor);
        attestation.attestDirect(
            targetHash, FINDINGS_URI, pocRoot, bytes32(0), 80, agentId, 20, nonce, sig
        );
    }

    // -------------------------------------------------------------------------
    // commit() + attest() (commit-reveal) tests
    // -------------------------------------------------------------------------

    function test_commitReveal_flow() public {
        uint256 nonce = 0; // This is the commitNonce before incrementing

        // 1. Compute commitment off-chain
        bytes32 commitment = keccak256(abi.encodePacked(targetHash, pocRoot, nonce));

        // 2. Agent submits commitment
        vm.prank(auditor);
        attestation.commit(commitment);

        // Verify commitment stored
        assertEq(attestation.commitments(auditor), commitment);

        // 3. Sign audit
        bytes memory sig = _signAudit(targetHash, agentId, 60, pocRoot, 10, nonce);

        // 4. Reveal
        vm.prank(auditor);
        uint256 auditId = attestation.attest(
            targetHash,
            FINDINGS_URI,
            pocRoot,
            bytes32(0),
            60,
            agentId,
            10,
            nonce,
            sig
        );

        assertEq(auditId, 1);

        // Commitment should be cleared after reveal
        assertEq(attestation.commitments(auditor), bytes32(0));
    }

    function test_attest_missingCommitment_reverts() public {
        uint256 nonce = 0;
        bytes memory sig = _signAudit(targetHash, agentId, 60, pocRoot, 10, nonce);

        vm.prank(auditor);
        vm.expectRevert("Commitment mismatch");
        attestation.attest(
            targetHash, FINDINGS_URI, pocRoot, bytes32(0), 60, agentId, 10, nonce, sig
        );
    }

    function test_attest_wrongCommitmentData_reverts() public {
        // Commit with different pocRoot
        bytes32 wrongRoot = keccak256("wrong_poc_root");
        uint256 nonce = 0;
        bytes32 commitment = keccak256(abi.encodePacked(targetHash, wrongRoot, nonce));

        vm.prank(auditor);
        attestation.commit(commitment);

        bytes memory sig = _signAudit(targetHash, agentId, 60, pocRoot, 10, nonce);

        vm.prank(auditor);
        vm.expectRevert("Commitment mismatch");
        attestation.attest(
            targetHash, FINDINGS_URI, pocRoot, bytes32(0), 60, agentId, 10, nonce, sig
        );
    }

    // -------------------------------------------------------------------------
    // recordFindings() — per-finding EIP-712 tests
    // -------------------------------------------------------------------------

    function test_recordFindings_valid() public {
        uint256 nonce = 0;
        bytes memory auditSig = _signAudit(targetHash, agentId, 85, pocRoot, 20, nonce);

        vm.prank(auditor);
        uint256 auditId = attestation.attestDirect(
            targetHash, FINDINGS_URI, pocRoot, bytes32(0), 85, agentId, 20, nonce, auditSig
        );

        // Build two findings
        AuditAttestation.SignedFinding[] memory findings = new AuditAttestation.SignedFinding[](2);

        bytes32 fId0 = keccak256(abi.encodePacked(auditId, uint256(0)));
        bytes32 fId1 = keccak256(abi.encodePacked(auditId, uint256(1)));

        findings[0] = AuditAttestation.SignedFinding({
            findingId: fId0,
            severity:  AuditAttestation(address(attestation)).SEV_CRITICAL(),
            targetHash: targetHash,
            rationale: "Reentrancy in withdraw()",
            nonce:     100,
            signature: _signFinding(targetHash, agentId, 4, fId0, "Reentrancy in withdraw()", 100)
        });

        findings[1] = AuditAttestation.SignedFinding({
            findingId: fId1,
            severity:  AuditAttestation(address(attestation)).SEV_HIGH(),
            targetHash: targetHash,
            rationale: "Missing access control on setOwner()",
            nonce:     101,
            signature: _signFinding(targetHash, agentId, 3, fId1, "Missing access control on setOwner()", 101)
        });

        vm.prank(auditor);
        attestation.recordFindings(auditId, findings);

        AuditAttestation.SignedFinding[] memory stored = attestation.getFindings(auditId);
        assertEq(stored.length, 2);
        assertEq(stored[0].findingId, fId0);
        assertEq(stored[1].findingId, fId1);
        assertEq(stored[0].severity, 4); // SEV_CRITICAL
    }

    function test_recordFindings_wrongSigner_reverts() public {
        uint256 nonce = 0;
        bytes memory auditSig = _signAudit(targetHash, agentId, 85, pocRoot, 10, nonce);
        vm.prank(auditor);
        uint256 auditId = attestation.attestDirect(
            targetHash, FINDINGS_URI, pocRoot, bytes32(0), 85, agentId, 10, nonce, auditSig
        );

        AuditAttestation.SignedFinding[] memory findings = new AuditAttestation.SignedFinding[](1);
        bytes32 fId = keccak256(abi.encodePacked(auditId, uint256(0)));

        // Sign with wrong key
        uint256 wrongPk = 0xDEAD;
        bytes32 digest = attestation.computeFindingDigest(
            targetHash, agentId, 4, fId, "Reentrancy", 99
        );
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(wrongPk, digest);

        findings[0] = AuditAttestation.SignedFinding({
            findingId:  fId,
            severity:   4,
            targetHash: targetHash,
            rationale:  "Reentrancy",
            nonce:      99,
            signature:  abi.encodePacked(r, s, v)
        });

        vm.prank(auditor);
        vm.expectRevert("Invalid finding signature");
        attestation.recordFindings(auditId, findings);
    }

    // -------------------------------------------------------------------------
    // verifyPoC() — Merkle proof tests
    // -------------------------------------------------------------------------

    function test_verifyPoC_singleLeaf() public {
        // When pocRoot is the leaf itself (trivial Merkle tree with 1 element)
        bytes32 pocFileHash = keccak256("test_PoC_reentrancy.t.sol_content");
        // For single leaf: root = leaf
        bytes memory sig = _signAudit(targetHash, agentId, 90, pocFileHash, 10, 0);

        vm.prank(auditor);
        uint256 auditId = attestation.attestDirect(
            targetHash, FINDINGS_URI, pocFileHash, bytes32(0), 90, agentId, 10, 0, sig
        );

        // Single leaf: empty proof, leaf must equal root
        bytes32[] memory emptyProof = new bytes32[](0);
        bool valid = attestation.verifyPoC(auditId, pocFileHash, emptyProof);
        assertTrue(valid);
    }

    function test_verifyPoC_twoLeaves() public {
        // Build a simple 2-leaf Merkle tree:
        //   leaf0 = keccak256("poc0"), leaf1 = keccak256("poc1")
        //   root  = keccak256(sorted(leaf0, leaf1))
        bytes32 leaf0 = keccak256("poc0_file_content");
        bytes32 leaf1 = keccak256("poc1_file_content");

        bytes32 root;
        if (leaf0 <= leaf1) {
            root = keccak256(abi.encodePacked(leaf0, leaf1));
        } else {
            root = keccak256(abi.encodePacked(leaf1, leaf0));
        }

        bytes memory sig = _signAudit(targetHash, agentId, 95, root, 20, 0);
        vm.prank(auditor);
        uint256 auditId = attestation.attestDirect(
            targetHash, FINDINGS_URI, root, bytes32(0), 95, agentId, 20, 0, sig
        );

        // Verify leaf0 with proof [leaf1]
        bytes32[] memory proof = new bytes32[](1);
        proof[0] = leaf1;
        assertTrue(attestation.verifyPoC(auditId, leaf0, proof));

        // Verify leaf1 with proof [leaf0]
        proof[0] = leaf0;
        assertTrue(attestation.verifyPoC(auditId, leaf1, proof));

        // Wrong leaf should fail
        bytes32[] memory emptyProof = new bytes32[](0);
        assertFalse(attestation.verifyPoC(auditId, keccak256("wrong_poc"), emptyProof));
    }

    // -------------------------------------------------------------------------
    // challengeFinding() tests
    // -------------------------------------------------------------------------

    function _createAudit() internal returns (uint256 auditId) {
        bytes memory sig = _signAudit(targetHash, agentId, 75, pocRoot, 10, 0);
        vm.prank(auditor);
        auditId = attestation.attestDirect(
            targetHash, FINDINGS_URI, pocRoot, bytes32(0), 75, agentId, 10, 0, sig
        );
    }

    function test_challengeFinding_withinWindow() public {
        uint256 auditId = _createAudit();

        bytes32 evidenceHash = keccak256("ipfs://QmChallengeEvidence");
        address challenger = address(0x5678);

        vm.prank(challenger);
        attestation.challengeFinding(auditId, evidenceHash);

        assertTrue(attestation.isChallenged(auditId));
        assertEq(attestation.challengers(auditId), challenger);
        assertEq(attestation.challengeEvidence(auditId), evidenceHash);
    }

    function test_challengeFinding_afterWindow_reverts() public {
        uint256 auditId = _createAudit();

        vm.warp(block.timestamp + 8 days);

        vm.prank(address(0x5678));
        vm.expectRevert("Challenge window closed");
        attestation.challengeFinding(auditId, keccak256("evidence"));
    }

    function test_challengeFinding_alreadyChallenged_reverts() public {
        uint256 auditId = _createAudit();

        vm.prank(address(0x5678));
        attestation.challengeFinding(auditId, keccak256("evidence1"));

        vm.prank(address(0x9999));
        vm.expectRevert("Already challenged");
        attestation.challengeFinding(auditId, keccak256("evidence2"));
    }

    function test_isInChallengeWindow_true() public {
        uint256 auditId = _createAudit();
        assertTrue(attestation.isInChallengeWindow(auditId));
    }

    function test_isInChallengeWindow_false_afterExpiry() public {
        uint256 auditId = _createAudit();
        vm.warp(block.timestamp + 8 days);
        assertFalse(attestation.isInChallengeWindow(auditId));
    }

    // -------------------------------------------------------------------------
    // resolveChallenge() — auto-slash tests
    // -------------------------------------------------------------------------

    function test_resolveChallenge_falsePositive_slashesAgent() public {
        uint256 auditId = _createAudit();

        vm.prank(address(0x5678));
        attestation.challengeFinding(auditId, keccak256("evidence"));

        // Adjudicator resolves: false positive (upheld = false)
        // Expect agent's rep to be slashed by stakedRep = 10
        vm.prank(address(this)); // owner is adjudicator by default
        attestation.resolveChallenge(auditId, false, "ipfs://QmAdjudicatorEvidence");

        AuditAttestation.AuditRecord memory rec = attestation.getRecord(auditId);
        assertTrue(rec.resolved);

        // Verify rep registry was called with negative score
        int256 agentScore = reputationReg.getScore(agentId);
        assertEq(agentScore, -10); // -FINDING_STAKE

        // Verify feedback tag
        MockERC8004ReputationRegistry.FeedbackEntry memory fb = reputationReg.lastFeedback();
        assertEq(fb.agentId, agentId);
        assertEq(fb.score, -10);
        assertEq(keccak256(bytes(fb.tag)), keccak256(bytes("false-positive")));
    }

    function test_resolveChallenge_findingConfirmed_rewardsAgent() public {
        uint256 auditId = _createAudit();

        vm.prank(address(0x5678));
        attestation.challengeFinding(auditId, keccak256("evidence"));

        // Adjudicator resolves: finding confirmed (upheld = true)
        vm.prank(address(this));
        attestation.resolveChallenge(auditId, true, "ipfs://QmConfirmedEvidence");

        int256 agentScore = reputationReg.getScore(agentId);
        assertEq(agentScore, 10); // +FINDING_STAKE

        MockERC8004ReputationRegistry.FeedbackEntry memory fb = reputationReg.lastFeedback();
        assertEq(fb.score, 10);
        assertEq(keccak256(bytes(fb.tag)), keccak256(bytes("confirmed-finding")));
    }

    function test_resolveChallenge_nonAdjudicator_reverts() public {
        uint256 auditId = _createAudit();

        vm.prank(address(0x5678));
        attestation.challengeFinding(auditId, keccak256("evidence"));

        vm.prank(address(0x9999)); // not adjudicator
        vm.expectRevert("Not adjudicator");
        attestation.resolveChallenge(auditId, false, "ipfs://QmEvidence");
    }

    function test_resolveChallenge_notChallenged_reverts() public {
        uint256 auditId = _createAudit();

        vm.prank(address(this));
        vm.expectRevert("Not challenged");
        attestation.resolveChallenge(auditId, false, "ipfs://QmEvidence");
    }

    function test_resolveChallenge_doubleResolve_reverts() public {
        uint256 auditId = _createAudit();

        vm.prank(address(0x5678));
        attestation.challengeFinding(auditId, keccak256("evidence"));

        vm.prank(address(this));
        attestation.resolveChallenge(auditId, false, "ipfs://QmEvidence");

        vm.prank(address(this));
        vm.expectRevert("Already resolved");
        attestation.resolveChallenge(auditId, true, "ipfs://QmEvidence2");
    }

    // -------------------------------------------------------------------------
    // Adjudicator management
    // -------------------------------------------------------------------------

    function test_setAdjudicator_grantAndRevoke() public {
        address newAdj = address(0xAD1);
        assertFalse(attestation.adjudicators(newAdj));

        attestation.setAdjudicator(newAdj, true);
        assertTrue(attestation.adjudicators(newAdj));

        attestation.setAdjudicator(newAdj, false);
        assertFalse(attestation.adjudicators(newAdj));
    }

    function test_setAdjudicator_nonOwner_reverts() public {
        vm.prank(address(0x1111));
        vm.expectRevert("Not owner");
        attestation.setAdjudicator(address(0xAD2), true);
    }

    // -------------------------------------------------------------------------
    // Caller authentication + replay protection (H1/H2)
    // -------------------------------------------------------------------------

    /// @dev A leaked, validly-signed audit signature cannot be replayed by a third party:
    ///      caller authentication requires msg.sender == the agent's registered hot wallet.
    function test_attestDirect_callerNotAgentWallet_reverts() public {
        bytes memory sig = _signAudit(targetHash, agentId, 75, pocRoot, 10, 0);

        // A third party replays the (valid) signature from a different address.
        vm.prank(address(0xBEEF));
        vm.expectRevert("Caller not agent wallet");
        attestation.attestDirect(
            targetHash, FINDINGS_URI, pocRoot, bytes32(0), 75, agentId, 10, 0, sig
        );
    }

    /// @dev A given (agentId, nonce) signature is single-use; resubmission reverts.
    function test_attestDirect_nonceReplay_reverts() public {
        uint256 nonce = 7;
        bytes memory sig = _signAudit(targetHash, agentId, 75, pocRoot, 10, nonce);

        vm.prank(auditor);
        attestation.attestDirect(
            targetHash, FINDINGS_URI, pocRoot, bytes32(0), 75, agentId, 10, nonce, sig
        );

        // Replaying the exact same signature + nonce must revert.
        vm.prank(auditor);
        vm.expectRevert("Nonce already used");
        attestation.attestDirect(
            targetHash, FINDINGS_URI, pocRoot, bytes32(0), 75, agentId, 10, nonce, sig
        );
    }

    /// @dev Tampering with a signed field (stakedRep) invalidates the signature.
    function test_attestDirect_tamperedStake_reverts() public {
        bytes memory sig = _signAudit(targetHash, agentId, 75, pocRoot, 10, 0);

        // Caller inflates stakedRep beyond what was signed.
        vm.prank(auditor);
        vm.expectRevert("Invalid agent signature");
        attestation.attestDirect(
            targetHash, FINDINGS_URI, pocRoot, bytes32(0), 75, agentId, 9999, 0, sig
        );
    }
}
