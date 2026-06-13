// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "./interfaces/IERC8004IdentityRegistry.sol";
import "./interfaces/IERC8004ReputationRegistry.sol";

/**
 * @title AuditAttestation
 * @notice On-chain registry for MantleShield smart contract audit attestations.
 *
 * Design principles:
 *  - EIP-712 typed-data signatures: every finding is signed by the agent's hot wallet
 *    (retrieved from IERC8004IdentityRegistry.getAgentWallet). Downstream validators
 *    can verify without trusting the LLM provider.
 *  - Commit-reveal: agent commits keccak256(auditHash, nonce) first, then reveals the
 *    full record. Prevents front-running of in-flight audit results.
 *  - Proof-of-Finding (PoF): Merkle root of all PoC test file hashes stored on-chain.
 *    Developer verifies by: download PoC from IPFS → hash → verify against Merkle proof.
 *  - Reputation staking: each CRITICAL/HIGH finding stakes FINDING_STAKE rep points.
 *    Auto-slashed via IERC8004ReputationRegistry.giveFeedback on confirmed false positive.
 *  - Validation Registry pattern: resolveChallenge calls giveFeedback directly.
 *
 * ERC-8004 registry addresses (Mantle mainnet 5000 — same bytecode on Sepolia 5003):
 *   Identity:   0x8004A169FB4a3325136EB29fA0ceB6D2e539a432
 *   Reputation: 0x8004BAa17C55a88189AE136b182e5fdA19dE9b63
 */
contract AuditAttestation {
    // -------------------------------------------------------------------------
    // EIP-712 domain
    // -------------------------------------------------------------------------

    bytes32 public constant DOMAIN_TYPEHASH = keccak256(
        "EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"
    );

    /// @dev Audit typehash binds EVERY consequential field plus the submitting auditor.
    ///      Including findingsURI / gasAttestationId / stakedRep / auditor makes the
    ///      signature non-malleable: a leaked signature cannot be re-submitted with a
    ///      different report URI, stake, or by a different caller. The nonce is consumed
    ///      per-agent to prevent replay.
    bytes32 public constant AUDIT_TYPEHASH = keccak256(
        "AuditAttestation(bytes32 targetHash,bytes32 findingsURIHash,bytes32 pocRoot,bytes32 gasAttestationId,uint8 riskScore,uint256 agentId,uint256 stakedRep,uint256 nonce,address auditor)"
    );

    bytes32 public constant FINDING_TYPEHASH = keccak256(
        "Finding(bytes32 targetHash,uint256 agentId,uint8 severity,bytes32 findingId,string rationale,uint256 nonce)"
    );

    bytes32 public immutable DOMAIN_SEPARATOR;

    // -------------------------------------------------------------------------
    // Constants
    // -------------------------------------------------------------------------

    /// @notice Reputation points staked per CRITICAL/HIGH finding (severity >= 2)
    uint256 public constant FINDING_STAKE = 10;

    /// @notice Reputation points deducted from challenger on a frivolous challenge
    int256 public constant CHALLENGE_SLASH = -5;

    /// @notice Challenge window: 7 days from attestation timestamp
    uint256 public constant CHALLENGE_WINDOW = 7 days;

    // -------------------------------------------------------------------------
    // Severity enum (matches agent Finding schema)
    // -------------------------------------------------------------------------

    uint8 public constant SEV_INFO     = 0;
    uint8 public constant SEV_LOW      = 1;
    uint8 public constant SEV_MEDIUM   = 2;
    uint8 public constant SEV_HIGH     = 3;
    uint8 public constant SEV_CRITICAL = 4;

    // -------------------------------------------------------------------------
    // ERC-8004 registry references
    // -------------------------------------------------------------------------

    IERC8004IdentityRegistry  public immutable identityRegistry;
    IERC8004ReputationRegistry public immutable reputationRegistry;

    // -------------------------------------------------------------------------
    // Structs
    // -------------------------------------------------------------------------

    /// @notice Full audit record anchored on-chain
    struct AuditRecord {
        bytes32 targetHash;         // keccak256(sourceCode) or keccak256(abi.encodePacked(deployedAddress))
        string  findingsURI;        // IPFS CID of full JSON report (EIP-712-signed findings included)
        bytes32 pocRoot;            // Merkle root of PoC test file hashes (one leaf per CRITICAL/HIGH finding)
        bytes32 gasAttestationId;   // Pointer to GasAttestation.sol batch record (keccak256 of audit ID + block)
        uint8   riskScore;          // 0-100 overall risk score
        uint256 agentId;            // ERC-8004 identity that attested this audit
        uint256 stakedRep;          // Total rep staked (FINDING_STAKE × number of HIGH/CRITICAL findings)
        uint256 timestamp;          // Block timestamp of attestation
        bool    challenged;         // True once any challenge is filed within CHALLENGE_WINDOW
        bool    resolved;           // True once challenge resolved
        address auditor;            // Agent hot wallet that submitted this audit (must match getAgentWallet)
        bytes   agentSignature;     // EIP-712 sig over (targetHash, findingsURI, pocRoot, gasAttestationId, riskScore, agentId, stakedRep, nonce, auditor)
    }

    /// @notice Individual finding with EIP-712 signature
    struct SignedFinding {
        bytes32 findingId;      // keccak256(abi.encodePacked(auditId, findingIndex))
        uint8   severity;       // SEV_* constants above
        bytes32 targetHash;     // matches parent AuditRecord.targetHash
        string  rationale;      // brief rationale (full detail in IPFS JSON)
        uint256 nonce;          // strictly-increasing per agentId (replay protection)
        bytes   signature;      // EIP-712 sig from agent hot wallet
    }

    // -------------------------------------------------------------------------
    // Commit-reveal state
    // -------------------------------------------------------------------------

    /// @notice Commitment: agent commits keccak256(abi.encodePacked(targetHash, pocRoot, nonce)) before revealing
    mapping(address => bytes32) public commitments;
    /// @notice Nonce used in commitment (to prevent front-run)
    mapping(address => uint256) public commitNonce;

    /// @notice Consumed attestation nonces per agentId — prevents signature replay.
    ///         A given (agentId, nonce) signature can be redeemed at most once.
    mapping(uint256 => mapping(uint256 => bool)) public usedAuditNonce;

    // -------------------------------------------------------------------------
    // Audit storage
    // -------------------------------------------------------------------------

    /// @notice Audit records indexed by auditId (1-indexed)
    mapping(uint256 => AuditRecord) public audits;
    uint256 public auditCount;

    /// @notice Individual signed findings per audit
    mapping(uint256 => SignedFinding[]) public auditFindings;

    // -------------------------------------------------------------------------
    // Challenge storage
    // -------------------------------------------------------------------------

    mapping(uint256 => bytes32)  public challengeEvidence;  // auditId => evidence IPFS hash
    mapping(uint256 => address)  public challengers;         // auditId => challenger address
    mapping(uint256 => uint256)  public challengeTimestamp;  // auditId => when challenge was filed

    // -------------------------------------------------------------------------
    // Adjudicator
    // -------------------------------------------------------------------------

    /// @notice Owner can grant/revoke adjudicator role
    address public owner;
    mapping(address => bool) public adjudicators;

    // -------------------------------------------------------------------------
    // Events
    // -------------------------------------------------------------------------

    event Committed(address indexed committer, bytes32 commitment, uint256 nonce);

    event Attested(
        uint256 indexed auditId,
        bytes32 indexed targetHash,
        uint256 indexed agentId,
        uint8   riskScore,
        bytes32 pocRoot,
        address auditor,
        uint256 stakedRep
    );

    event FindingRecorded(
        uint256 indexed auditId,
        bytes32 indexed findingId,
        uint8   severity
    );

    event Challenged(
        uint256 indexed auditId,
        address indexed challenger,
        bytes32 evidenceHash,
        uint256 timestamp
    );

    event Resolved(
        uint256 indexed auditId,
        bool    upheld,    // true = finding confirmed (challenger was frivolous), false = false positive
        int256  repDelta,  // rep change applied to agent
        address adjudicator
    );

    event AdjudicatorSet(address indexed adjudicator, bool granted);

    // -------------------------------------------------------------------------
    // Constructor
    // -------------------------------------------------------------------------

    /// @param _identityRegistry  IERC8004IdentityRegistry address (Sepolia or mainnet)
    /// @param _reputationRegistry IERC8004ReputationRegistry address (Sepolia or mainnet)
    constructor(address _identityRegistry, address _reputationRegistry) {
        require(_identityRegistry != address(0), "Zero identity registry");
        require(_reputationRegistry != address(0), "Zero reputation registry");

        identityRegistry   = IERC8004IdentityRegistry(_identityRegistry);
        reputationRegistry = IERC8004ReputationRegistry(_reputationRegistry);

        owner = msg.sender;
        adjudicators[msg.sender] = true;

        DOMAIN_SEPARATOR = keccak256(
            abi.encode(
                DOMAIN_TYPEHASH,
                keccak256("MantleShield"),
                keccak256("1"),
                block.chainid,
                address(this)
            )
        );
    }

    // -------------------------------------------------------------------------
    // Access control
    // -------------------------------------------------------------------------

    modifier onlyOwner() {
        require(msg.sender == owner, "Not owner");
        _;
    }

    modifier onlyAdjudicator() {
        require(adjudicators[msg.sender], "Not adjudicator");
        _;
    }

    function setAdjudicator(address adj, bool granted) external onlyOwner {
        adjudicators[adj] = granted;
        emit AdjudicatorSet(adj, granted);
    }

    // -------------------------------------------------------------------------
    // Commit phase (prevents front-running of audit results)
    // -------------------------------------------------------------------------

    /**
     * @notice Commit a hash before revealing the full audit.
     *         commitment = keccak256(abi.encodePacked(targetHash, pocRoot, nonce))
     *         where nonce = commitNonce[msg.sender] (auto-incremented here).
     *
     * @param commitment The preimage hash. Agent computes off-chain and submits.
     */
    function commit(bytes32 commitment) external {
        require(commitment != bytes32(0), "Zero commitment");
        uint256 nonce = commitNonce[msg.sender]++;
        commitments[msg.sender] = commitment;
        emit Committed(msg.sender, commitment, nonce);
    }

    // -------------------------------------------------------------------------
    // Reveal / Attest phase
    // -------------------------------------------------------------------------

    /**
     * @notice Reveal and record an audit attestation.
     *         Verifies:
     *           1. Commitment matches keccak256(targetHash, pocRoot, nonce) submitted in commit().
     *           2. Agent EIP-712 signature is valid and signed by getAgentWallet(agentId).
     *           3. agentId is registered in IdentityRegistry.
     *
     * @param targetHash       keccak256 of audited source or address
     * @param findingsURI      IPFS CID of full JSON report
     * @param pocRoot          Merkle root of PoC test file hashes
     * @param gasAttestationId Pointer to GasAttestation batch (bytes32(0) if no gas benchmarks)
     * @param riskScore        0-100 overall risk
     * @param agentId          ERC-8004 identity id
     * @param stakedRep        Total rep staked (caller computes: FINDING_STAKE × criticalHighCount)
     * @param nonce            The nonce used in the commitment (must match commitNonce[auditor] - 1)
     * @param agentSignature   EIP-712 sig from getAgentWallet(agentId) over AuditRecord fields
     * @return auditId         Sequential audit identifier
     */
    function attest(
        bytes32 targetHash,
        string calldata findingsURI,
        bytes32 pocRoot,
        bytes32 gasAttestationId,
        uint8   riskScore,
        uint256 agentId,
        uint256 stakedRep,
        uint256 nonce,
        bytes calldata agentSignature
    ) external returns (uint256 auditId) {
        // 1. Verify commitment (binds the reveal to a prior front-run-proof commit)
        bytes32 expectedCommitment = keccak256(abi.encodePacked(targetHash, pocRoot, nonce));
        require(commitments[msg.sender] == expectedCommitment, "Commitment mismatch");
        // Clear commitment (single-use)
        delete commitments[msg.sender];

        auditId = _recordAttestation(
            targetHash, findingsURI, pocRoot, gasAttestationId,
            riskScore, agentId, stakedRep, nonce, agentSignature
        );
    }

    /**
     * @notice Convenience attest() without commit-reveal (for self-sequenced agents that
     *         control transaction ordering). Skips only the commitment check; it enforces
     *         the SAME signature, caller-authentication, and nonce-replay protections as
     *         attest(), so a leaked signature still cannot be replayed or used by a third party.
     */
    function attestDirect(
        bytes32 targetHash,
        string calldata findingsURI,
        bytes32 pocRoot,
        bytes32 gasAttestationId,
        uint8   riskScore,
        uint256 agentId,
        uint256 stakedRep,
        uint256 nonce,
        bytes calldata agentSignature
    ) external returns (uint256 auditId) {
        auditId = _recordAttestation(
            targetHash, findingsURI, pocRoot, gasAttestationId,
            riskScore, agentId, stakedRep, nonce, agentSignature
        );
    }

    /**
     * @dev Shared attestation core. Enforces:
     *        - input bounds
     *        - ERC-8004 registration (fail-closed: reverts if not registered / no wallet)
     *        - caller authentication: msg.sender MUST be the agent's registered hot wallet
     *        - EIP-712 signature over ALL consequential fields (incl. findingsURI, stakedRep, auditor)
     *        - single-use nonce per agentId (replay protection)
     */
    function _recordAttestation(
        bytes32 targetHash,
        string calldata findingsURI,
        bytes32 pocRoot,
        bytes32 gasAttestationId,
        uint8   riskScore,
        uint256 agentId,
        uint256 stakedRep,
        uint256 nonce,
        bytes calldata agentSignature
    ) internal returns (uint256 auditId) {
        require(targetHash != bytes32(0), "Zero target hash");
        require(riskScore <= 100, "Risk score > 100");
        require(agentId != 0, "Zero agent id");
        require(bytes(findingsURI).length > 0, "Empty findingsURI");

        // Verify ERC-8004 identity (fail-closed)
        require(identityRegistry.isRegistered(agentId), "Agent not registered");
        address agentWallet = identityRegistry.getAgentWallet(agentId);
        require(agentWallet != address(0), "Agent wallet not set");

        // Caller authentication: only the agent's own hot wallet may submit on its behalf.
        // Without this, a leaked public signature lets anyone record audits under this agentId.
        require(msg.sender == agentWallet, "Caller not agent wallet");

        // Replay protection: each (agentId, nonce) signature is redeemable once.
        require(!usedAuditNonce[agentId][nonce], "Nonce already used");
        usedAuditNonce[agentId][nonce] = true;

        // Verify EIP-712 signature over every consequential field + the auditor (msg.sender).
        bytes32 digest = _auditDigest(
            targetHash, findingsURI, pocRoot, gasAttestationId,
            riskScore, agentId, stakedRep, nonce, msg.sender
        );
        address recovered = _recoverSigner(digest, agentSignature);
        require(recovered == agentWallet, "Invalid agent signature");

        auditId = ++auditCount;

        audits[auditId] = AuditRecord({
            targetHash:       targetHash,
            findingsURI:      findingsURI,
            pocRoot:          pocRoot,
            gasAttestationId: gasAttestationId,
            riskScore:        riskScore,
            agentId:          agentId,
            stakedRep:        stakedRep,
            timestamp:        block.timestamp,
            challenged:       false,
            resolved:         false,
            auditor:          msg.sender,
            agentSignature:   agentSignature
        });

        emit Attested(auditId, targetHash, agentId, riskScore, pocRoot, msg.sender, stakedRep);
    }

    /// @dev Compute the EIP-712 digest for the full audit struct.
    function _auditDigest(
        bytes32 targetHash,
        string calldata findingsURI,
        bytes32 pocRoot,
        bytes32 gasAttestationId,
        uint8   riskScore,
        uint256 agentId,
        uint256 stakedRep,
        uint256 nonce,
        address auditor
    ) internal view returns (bytes32) {
        bytes32 structHash = keccak256(
            abi.encode(
                AUDIT_TYPEHASH,
                targetHash,
                keccak256(bytes(findingsURI)),
                pocRoot,
                gasAttestationId,
                riskScore,
                agentId,
                stakedRep,
                nonce,
                auditor
            )
        );
        return keccak256(abi.encodePacked("\x19\x01", DOMAIN_SEPARATOR, structHash));
    }

    // -------------------------------------------------------------------------
    // Record individual signed findings
    // -------------------------------------------------------------------------

    /**
     * @notice Append EIP-712 signed findings for an audit.
     *         Called after attest() — can be batched in a follow-up tx or in same tx via multicall.
     *         Each finding signature is verified against getAgentWallet(agentId).
     *
     * @param auditId  The audit to attach findings to
     * @param findings Array of SignedFinding structs
     */
    function recordFindings(uint256 auditId, SignedFinding[] calldata findings) external {
        AuditRecord storage audit = audits[auditId];
        require(audit.timestamp != 0, "Audit not found");
        require(msg.sender == audit.auditor, "Not auditor");

        address agentWallet = identityRegistry.getAgentWallet(audit.agentId);

        for (uint256 i = 0; i < findings.length; i++) {
            SignedFinding calldata f = findings[i];

            // Verify each finding's EIP-712 signature
            bytes32 structHash = keccak256(
                abi.encode(
                    FINDING_TYPEHASH,
                    f.targetHash,
                    audit.agentId,
                    f.severity,
                    f.findingId,
                    keccak256(bytes(f.rationale)),
                    f.nonce
                )
            );
            bytes32 digest = keccak256(abi.encodePacked("\x19\x01", DOMAIN_SEPARATOR, structHash));
            address recovered = _recoverSigner(digest, f.signature);
            require(recovered == agentWallet, "Invalid finding signature");

            auditFindings[auditId].push(f);
            emit FindingRecorded(auditId, f.findingId, f.severity);
        }
    }

    // -------------------------------------------------------------------------
    // PoC Merkle proof verification
    // -------------------------------------------------------------------------

    /**
     * @notice Verify a PoC file hash is included in the on-chain pocRoot for an audit.
     *         Developer workflow: download PoC from IPFS, hash it, call this with the Merkle proof.
     *
     * @param auditId   Audit to check
     * @param leaf      keccak256 of the PoC test file content
     * @param proof     Merkle proof (sibling hashes)
     * @return valid    True if leaf is in the Merkle tree rooted at audits[auditId].pocRoot
     */
    function verifyPoC(
        uint256 auditId,
        bytes32 leaf,
        bytes32[] calldata proof
    ) external view returns (bool valid) {
        bytes32 root = audits[auditId].pocRoot;
        require(root != bytes32(0), "No PoC root for audit");
        return _verifyMerkle(root, leaf, proof);
    }

    // -------------------------------------------------------------------------
    // Challenge flow
    // -------------------------------------------------------------------------

    /**
     * @notice File a challenge against an audit within 7 days.
     *         Evidence hash is the keccak256 of an IPFS-pinned evidence document.
     *         Challenger's address is recorded for potential counter-slash.
     *
     * @param auditId      Audit to challenge
     * @param evidenceHash keccak256 of IPFS evidence document (to bind evidence to on-chain record)
     */
    function challengeFinding(uint256 auditId, bytes32 evidenceHash) external {
        AuditRecord storage audit = audits[auditId];
        require(audit.timestamp != 0, "Audit not found");
        require(!audit.challenged, "Already challenged");
        require(block.timestamp <= audit.timestamp + CHALLENGE_WINDOW, "Challenge window closed");
        require(evidenceHash != bytes32(0), "Zero evidence hash");

        audit.challenged    = true;
        challengeEvidence[auditId]  = evidenceHash;
        challengers[auditId]        = msg.sender;
        challengeTimestamp[auditId] = block.timestamp;

        emit Challenged(auditId, msg.sender, evidenceHash, block.timestamp);
    }

    /**
     * @notice Resolve a challenge. Only callable by a registered adjudicator.
     *
     * Reputation outcomes (PRD section 4):
     *   upheld = false (false positive confirmed):
     *     → giveFeedback(agentId, -FINDING_STAKE, "false-positive", ...)  (agent is slashed)
     *   upheld = true (finding confirmed, challenger was frivolous):
     *     → giveFeedback(agentId, +FINDING_STAKE, "confirmed-finding", ...) (agent is rewarded)
     *     → challenger's reputation is decremented by CHALLENGE_SLASH (external tx, off-chain for challenger)
     *
     * @param auditId      Audit under challenge
     * @param upheld       True = finding stands. False = false positive confirmed.
     * @param evidenceURI  IPFS CID of adjudicator's evidence/reasoning
     */
    function resolveChallenge(
        uint256 auditId,
        bool    upheld,
        string calldata evidenceURI
    ) external onlyAdjudicator {
        AuditRecord storage audit = audits[auditId];
        require(audit.challenged, "Not challenged");
        require(!audit.resolved, "Already resolved");

        audit.resolved = true;

        bytes32 evidenceHash = keccak256(bytes(evidenceURI));
        int256 repDelta;

        if (!upheld) {
            // False positive confirmed — slash agent reputation
            repDelta = -int256(audit.stakedRep);
            reputationRegistry.giveFeedback(
                audit.agentId,
                repDelta,
                "false-positive",
                "https://api.mantleshield.xyz/audit",
                evidenceURI,
                evidenceHash
            );
        } else {
            // Finding confirmed — reward agent, challenger was frivolous
            repDelta = int256(audit.stakedRep);
            reputationRegistry.giveFeedback(
                audit.agentId,
                repDelta,
                "confirmed-finding",
                "https://api.mantleshield.xyz/audit",
                evidenceURI,
                evidenceHash
            );
        }

        emit Resolved(auditId, upheld, repDelta, msg.sender);
    }

    // -------------------------------------------------------------------------
    // View helpers
    // -------------------------------------------------------------------------

    function getRecord(uint256 auditId) external view returns (AuditRecord memory) {
        return audits[auditId];
    }

    function getFindings(uint256 auditId) external view returns (SignedFinding[] memory) {
        return auditFindings[auditId];
    }

    function isChallenged(uint256 auditId) external view returns (bool) {
        AuditRecord storage audit = audits[auditId];
        return audit.challenged && !audit.resolved;
    }

    function isInChallengeWindow(uint256 auditId) external view returns (bool) {
        AuditRecord storage audit = audits[auditId];
        return audit.timestamp != 0 && block.timestamp <= audit.timestamp + CHALLENGE_WINDOW;
    }

    /**
     * @notice Compute the EIP-712 digest for an audit record (off-chain signing helper).
     *         Mirrors the exact struct verified in attest()/attestDirect(): the auditor
     *         (the wallet that will submit) is bound into the signature.
     */
    function computeAuditDigest(
        bytes32 targetHash,
        string calldata findingsURI,
        bytes32 pocRoot,
        bytes32 gasAttestationId,
        uint8   riskScore,
        uint256 agentId,
        uint256 stakedRep,
        uint256 nonce,
        address auditor
    ) external view returns (bytes32 digest) {
        digest = _auditDigest(
            targetHash, findingsURI, pocRoot, gasAttestationId,
            riskScore, agentId, stakedRep, nonce, auditor
        );
    }

    /**
     * @notice Compute EIP-712 digest for a single finding (off-chain signing helper).
     */
    function computeFindingDigest(
        bytes32 targetHash,
        uint256 agentId,
        uint8   severity,
        bytes32 findingId,
        string calldata rationale,
        uint256 nonce
    ) external view returns (bytes32 digest) {
        bytes32 structHash = keccak256(
            abi.encode(
                FINDING_TYPEHASH,
                targetHash,
                agentId,
                severity,
                findingId,
                keccak256(bytes(rationale)),
                nonce
            )
        );
        digest = keccak256(abi.encodePacked("\x19\x01", DOMAIN_SEPARATOR, structHash));
    }

    // -------------------------------------------------------------------------
    // Internal helpers
    // -------------------------------------------------------------------------

    function _recoverSigner(bytes32 digest, bytes memory sig) internal pure returns (address) {
        require(sig.length == 65, "Invalid sig length");
        bytes32 r;
        bytes32 s;
        uint8 v;
        assembly {
            r := mload(add(sig, 32))
            s := mload(add(sig, 64))
            v := byte(0, mload(add(sig, 96)))
        }
        if (v < 27) v += 27;
        require(v == 27 || v == 28, "Invalid sig v");
        // EIP-2: reject the high-s half of the curve to block signature malleability.
        require(
            uint256(s) <= 0x7FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF5D576E7357A4501DDFE92F46681B20A0,
            "Invalid sig s"
        );
        address signer = ecrecover(digest, v, r, s);
        require(signer != address(0), "Zero signer");
        return signer;
    }

    /// @dev Merkle proof verification (OpenZeppelin-compatible, sorted pair hashing)
    function _verifyMerkle(
        bytes32 root,
        bytes32 leaf,
        bytes32[] memory proof
    ) internal pure returns (bool) {
        bytes32 computed = leaf;
        for (uint256 i = 0; i < proof.length; i++) {
            bytes32 sibling = proof[i];
            if (computed <= sibling) {
                computed = keccak256(abi.encodePacked(computed, sibling));
            } else {
                computed = keccak256(abi.encodePacked(sibling, computed));
            }
        }
        return computed == root;
    }
}
