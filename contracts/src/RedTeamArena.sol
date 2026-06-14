// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "./interfaces/IERC8004IdentityRegistry.sol";
import "./interfaces/IERC8004ReputationRegistry.sol";

/**
 * @title RedTeamArena
 * @notice Adversarial self-proving red-team swarm for MantleShield.
 *
 * The auditor spawns ERC-8004-staked red-team sub-agents. Each sub-agent stakes
 * native MNT and claims it can exploit a specific finding on a live fork of Mantle.
 * An off-chain fork-exploit runner (anvil --fork of Mantle Sepolia) actually executes
 * the PoC against the target on the forked block state, measures the exploit gas on
 * that same block, and verifies the SAFE path reverts. Only then does the runner —
 * acting as the arena's authorized verifier for that bounty — mint an on-chain
 * exploit attestation here.
 *
 * Anti-fabrication design:
 *  - An attestation is minted ONLY if the runner reports exploitSucceeded == true.
 *  - The fork block number and the measured exploit gasUsed are recorded on-chain in
 *    the same call, so the "gas delta measured on the same block state" claim is
 *    captured immutably alongside the verdict.
 *  - The red-teamer's claim is EIP-712 signed by its ERC-8004 hot wallet, so the
 *    sub-agent is cryptographically bound to the exploit it filed.
 *  - A sub-agent that files a false positive (claimed an exploit the runner could NOT
 *    reproduce on the fork) is slashed: its MNT stake is forfeited to the bounty
 *    reward pool AND its ERC-8004 reputation is slashed via giveFeedback.
 *  - A sub-agent whose exploit IS reproduced earns its stake back plus a reputation
 *    reward, and the attestation is permanently linked to the parent AuditAttestation
 *    audit and its PoC Merkle leaf.
 *
 * Roles:
 *  - owner: configures the verifier set and the minimum stake.
 *  - verifier: the fork-exploit runner wallet(s) authorized to mint/report verdicts.
 *    The runner is the only party that has actually executed the fork; gating the
 *    verdict behind it prevents a sub-agent from self-certifying its own exploit.
 */
contract RedTeamArena {
    // -------------------------------------------------------------------------
    // EIP-712 domain + typehash for the red-team exploit claim
    // -------------------------------------------------------------------------

    bytes32 public constant DOMAIN_TYPEHASH = keccak256(
        "EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"
    );

    /// @dev The sub-agent signs its exploit claim binding the bounty, target, PoC leaf,
    ///      the agent identity, and the claimed gas. Non-malleable: the recorded gas and
    ///      PoC leaf must match what was signed.
    bytes32 public constant CLAIM_TYPEHASH = keccak256(
        "ExploitClaim(uint256 bountyId,bytes32 targetHash,bytes32 pocLeaf,uint256 agentId,uint256 claimedGas,uint256 nonce,address redTeamer)"
    );

    bytes32 public immutable DOMAIN_SEPARATOR;

    // -------------------------------------------------------------------------
    // Constants
    // -------------------------------------------------------------------------

    /// @notice Reputation reward for a reproduced exploit (confirmed by the fork runner).
    int256 public constant EXPLOIT_REP_REWARD = 15;

    /// @notice Reputation slash for a false-positive exploit claim.
    int256 public constant FALSE_POSITIVE_REP_SLASH = -20;

    // -------------------------------------------------------------------------
    // ERC-8004 registries
    // -------------------------------------------------------------------------

    IERC8004IdentityRegistry  public immutable identityRegistry;
    IERC8004ReputationRegistry public immutable reputationRegistry;

    /// @notice Pointer to the AuditAttestation contract the bounties target.
    address public immutable auditAttestation;

    // -------------------------------------------------------------------------
    // Access control
    // -------------------------------------------------------------------------

    address public owner;
    mapping(address => bool) public verifiers;

    /// @notice Minimum native MNT stake required to file an exploit claim.
    uint256 public minStake;

    // -------------------------------------------------------------------------
    // Bounty / claim lifecycle
    // -------------------------------------------------------------------------

    enum Status {
        None,        // 0 — never filed
        Staked,      // 1 — red-teamer staked + filed a signed claim, awaiting fork verdict
        Confirmed,   // 2 — fork runner reproduced the exploit; attestation minted
        FalsePositive // 3 — fork runner could not reproduce; stake + rep slashed
    }

    /// @dev Single canonical record returned by getBounty(). The on-chain storage is
    ///      split into a claim part and a verdict part (below) to keep the ABI-encoder
    ///      stack shallow, but getBounty() composes them into one struct for consumers.
    struct Bounty {
        uint256 auditId;          // AuditAttestation audit this bounty attacks
        bytes32 targetHash;       // keccak256 of the target contract source / address
        bytes32 pocLeaf;          // keccak256 of the PoC test content (leaf in AuditAttestation.pocRoot)
        uint256 agentId;          // ERC-8004 identity of the red-team sub-agent
        address redTeamer;        // sub-agent hot wallet that staked + signed the claim
        uint256 stake;            // native MNT staked (forfeited on false positive)
        uint256 claimedGas;       // gas the sub-agent claimed the exploit would consume
        uint256 nonce;            // per-agent replay-protection nonce
        Status  status;           // lifecycle state
        // --- filled on verdict (fork runner) ---
        uint256 forkBlock;        // Mantle block number the anvil fork was pinned to
        uint256 gasUsedExploit;   // MEASURED gasUsed of the exploit tx on the fork
        bool    safePathReverted; // true if the original/safe tx reverted on the same fork state
        bytes32 forkRunHash;      // keccak256 of the runner's full forge trace (off-chain proof)
        address verifier;         // fork runner wallet that reported the verdict
        uint256 verdictTimestamp; // block.timestamp of the verdict
    }

    /// @dev Claim part (set at stake time).
    struct Claim {
        uint256 auditId;
        bytes32 targetHash;
        bytes32 pocLeaf;
        uint256 agentId;
        address redTeamer;
        uint256 stake;
        uint256 claimedGas;
        uint256 nonce;
        Status  status;
    }

    /// @dev Verdict part (set by the fork runner).
    struct Verdict {
        uint256 forkBlock;
        uint256 gasUsedExploit;
        bool    safePathReverted;
        bytes32 forkRunHash;
        address verifier;
        uint256 verdictTimestamp;
    }

    /// @notice 1-indexed bounty claims.
    mapping(uint256 => Claim) public claims;
    /// @notice 1-indexed bounty verdicts (populated on confirm/false-positive).
    mapping(uint256 => Verdict) public verdicts;
    uint256 public bountyCount;

    /// @notice Per-agent consumed claim nonce — blocks claim signature replay.
    mapping(uint256 => mapping(uint256 => bool)) public usedClaimNonce;

    /// @notice Reward pool of slashed stakes, claimable by the contract owner (treasury).
    uint256 public slashedPool;

    /// @notice Confirmed exploit attestations linked to an audit (for frontend feeds).
    mapping(uint256 => uint256[]) public auditExploits; // auditId => bountyIds (confirmed)

    // -------------------------------------------------------------------------
    // Events
    // -------------------------------------------------------------------------

    event VerifierSet(address indexed verifier, bool authorized);
    event MinStakeSet(uint256 minStake);

    event ExploitStaked(
        uint256 indexed bountyId,
        uint256 indexed auditId,
        uint256 indexed agentId,
        address redTeamer,
        bytes32 pocLeaf,
        uint256 stake,
        uint256 claimedGas
    );

    event ExploitConfirmed(
        uint256 indexed bountyId,
        uint256 indexed auditId,
        uint256 indexed agentId,
        uint256 forkBlock,
        uint256 gasUsedExploit,
        bool    safePathReverted,
        bytes32 forkRunHash,
        address verifier
    );

    event ExploitFalsePositive(
        uint256 indexed bountyId,
        uint256 indexed auditId,
        uint256 indexed agentId,
        uint256 slashedStake,
        bytes32 forkRunHash,
        address verifier
    );

    event StakeReturned(uint256 indexed bountyId, address indexed redTeamer, uint256 amount);
    event SlashedPoolWithdrawn(address indexed to, uint256 amount);

    // -------------------------------------------------------------------------
    // Constructor
    // -------------------------------------------------------------------------

    constructor(
        address _identityRegistry,
        address _reputationRegistry,
        address _auditAttestation,
        uint256 _minStake
    ) {
        require(_identityRegistry != address(0), "Zero identity registry");
        require(_reputationRegistry != address(0), "Zero reputation registry");
        require(_auditAttestation != address(0), "Zero audit attestation");

        identityRegistry   = IERC8004IdentityRegistry(_identityRegistry);
        reputationRegistry = IERC8004ReputationRegistry(_reputationRegistry);
        auditAttestation   = _auditAttestation;
        minStake           = _minStake;

        owner = msg.sender;
        verifiers[msg.sender] = true;

        DOMAIN_SEPARATOR = keccak256(
            abi.encode(
                DOMAIN_TYPEHASH,
                keccak256("MantleShieldRedTeam"),
                keccak256("1"),
                block.chainid,
                address(this)
            )
        );

        emit VerifierSet(msg.sender, true);
    }

    // -------------------------------------------------------------------------
    // Access control
    // -------------------------------------------------------------------------

    modifier onlyOwner() {
        require(msg.sender == owner, "Not owner");
        _;
    }

    modifier onlyVerifier() {
        require(verifiers[msg.sender], "Not verifier");
        _;
    }

    function setVerifier(address verifier, bool authorized) external onlyOwner {
        verifiers[verifier] = authorized;
        emit VerifierSet(verifier, authorized);
    }

    function setMinStake(uint256 _minStake) external onlyOwner {
        minStake = _minStake;
        emit MinStakeSet(_minStake);
    }

    // -------------------------------------------------------------------------
    // Phase 1: stake + file a signed exploit claim
    // -------------------------------------------------------------------------

    /**
     * @notice A red-team sub-agent stakes native MNT and files a signed exploit claim
     *         against a specific finding (identified by its PoC leaf) of an audit.
     *
     * The claim is EIP-712 signed by the sub-agent's ERC-8004 hot wallet. The caller
     * MUST be that hot wallet (msg.sender == getAgentWallet(agentId)) so a leaked
     * signature cannot be used by a third party. The stake is held until the fork
     * runner returns a verdict.
     *
     * @param auditId    AuditAttestation audit being attacked
     * @param targetHash keccak256 of the target source / address
     * @param pocLeaf    keccak256 of the PoC test content (a leaf of the audit's pocRoot)
     * @param agentId    ERC-8004 identity of the sub-agent
     * @param claimedGas gas the sub-agent claims the exploit consumes (verified later)
     * @param nonce      per-agent replay nonce
     * @param signature  EIP-712 sig over the ExploitClaim struct, from getAgentWallet(agentId)
     * @return bountyId  sequential bounty identifier
     */
    function stakeExploitClaim(
        uint256 auditId,
        bytes32 targetHash,
        bytes32 pocLeaf,
        uint256 agentId,
        uint256 claimedGas,
        uint256 nonce,
        bytes calldata signature
    ) external payable returns (uint256 bountyId) {
        require(auditId != 0, "Zero audit id");
        require(targetHash != bytes32(0), "Zero target hash");
        require(pocLeaf != bytes32(0), "Zero poc leaf");
        require(agentId != 0, "Zero agent id");
        require(msg.value >= minStake, "Stake below minimum");

        // ERC-8004 registration (fail-closed).
        require(identityRegistry.isRegistered(agentId), "Agent not registered");
        address agentWallet = identityRegistry.getAgentWallet(agentId);
        require(agentWallet != address(0), "Agent wallet not set");

        // Only the sub-agent's own hot wallet may stake on its behalf.
        require(msg.sender == agentWallet, "Caller not agent wallet");

        // Replay protection.
        require(!usedClaimNonce[agentId][nonce], "Nonce already used");
        usedClaimNonce[agentId][nonce] = true;

        // Verify the EIP-712 claim signature. The sub-agent signs the bountyId that
        // will be assigned to this claim (the current bountyCount + 1), binding the
        // signature to a single, sequential bounty slot.
        bountyId = bountyCount + 1;
        bytes32 digest = _claimDigest(
            bountyId, targetHash, pocLeaf, agentId, claimedGas, nonce, msg.sender
        );
        address recovered = _recoverSigner(digest, signature);
        require(recovered == agentWallet, "Invalid claim signature");

        bountyCount = bountyId;

        claims[bountyId] = Claim({
            auditId:    auditId,
            targetHash: targetHash,
            pocLeaf:    pocLeaf,
            agentId:    agentId,
            redTeamer:  msg.sender,
            stake:      msg.value,
            claimedGas: claimedGas,
            nonce:      nonce,
            status:     Status.Staked
        });

        emit ExploitStaked(bountyId, auditId, agentId, msg.sender, pocLeaf, msg.value, claimedGas);
    }

    // -------------------------------------------------------------------------
    // Phase 2: fork runner reports the verdict
    // -------------------------------------------------------------------------

    /**
     * @notice The fork-exploit runner reports a CONFIRMED exploit and mints the
     *         attestation. Callable only by an authorized verifier (the wallet that
     *         actually ran the anvil --fork PoC).
     *
     * An attestation exists if and only if this function succeeds; there is no path
     * to mint a confirmed exploit without recording the fork block and the measured
     * exploit gas on the same call. The runner asserts the exploit assertion passed on
     * the forked block AND the safe path reverted on the same state.
     *
     * @param bountyId         the staked bounty
     * @param forkBlock        Mantle block the anvil fork was pinned to
     * @param gasUsedExploit   MEASURED gasUsed of the exploit tx on that fork block
     * @param safePathReverted true if the original/safe call reverted on the same fork state
     * @param forkRunHash      keccak256 of the runner's full forge trace (off-chain proof)
     */
    function confirmExploit(
        uint256 bountyId,
        uint256 forkBlock,
        uint256 gasUsedExploit,
        bool    safePathReverted,
        bytes32 forkRunHash
    ) external onlyVerifier {
        Claim storage c = claims[bountyId];
        require(c.status == Status.Staked, "Not awaiting verdict");
        require(forkBlock != 0, "Zero fork block");
        require(gasUsedExploit != 0, "Zero exploit gas");
        require(forkRunHash != bytes32(0), "Zero fork run hash");

        c.status = Status.Confirmed;
        verdicts[bountyId] = Verdict({
            forkBlock:        forkBlock,
            gasUsedExploit:   gasUsedExploit,
            safePathReverted: safePathReverted,
            forkRunHash:      forkRunHash,
            verifier:         msg.sender,
            verdictTimestamp: block.timestamp
        });

        auditExploits[c.auditId].push(bountyId);

        // Reward the sub-agent's ERC-8004 reputation for a reproduced exploit.
        reputationRegistry.giveFeedback(
            c.agentId,
            EXPLOIT_REP_REWARD,
            "exploit-confirmed",
            "https://api.mantleshield.xyz/redteam",
            "",
            forkRunHash
        );

        // Return the stake to the sub-agent (honest red-teamer gets capital back).
        uint256 amount = c.stake;
        c.stake = 0;
        if (amount > 0) {
            (bool ok, ) = payable(c.redTeamer).call{value: amount}("");
            require(ok, "Stake return failed");
            emit StakeReturned(bountyId, c.redTeamer, amount);
        }

        emit ExploitConfirmed(
            bountyId, c.auditId, c.agentId,
            forkBlock, gasUsedExploit, safePathReverted, forkRunHash, msg.sender
        );
    }

    /**
     * @notice The fork-exploit runner reports a FALSE POSITIVE: the sub-agent claimed an
     *         exploit the runner could NOT reproduce on the fork. The sub-agent's MNT
     *         stake is forfeited to the slashed pool and its ERC-8004 reputation is
     *         slashed via giveFeedback. Callable only by an authorized verifier.
     *
     * @param bountyId    the staked bounty
     * @param forkRunHash keccak256 of the runner's full forge trace (proof the PoC failed)
     */
    function reportFalsePositive(
        uint256 bountyId,
        bytes32 forkRunHash
    ) external onlyVerifier {
        Claim storage c = claims[bountyId];
        require(c.status == Status.Staked, "Not awaiting verdict");
        require(forkRunHash != bytes32(0), "Zero fork run hash");

        c.status = Status.FalsePositive;
        verdicts[bountyId] = Verdict({
            forkBlock:        0,
            gasUsedExploit:   0,
            safePathReverted: false,
            forkRunHash:      forkRunHash,
            verifier:         msg.sender,
            verdictTimestamp: block.timestamp
        });

        // Forfeit the stake to the slashed pool.
        uint256 slashed = c.stake;
        c.stake = 0;
        slashedPool += slashed;

        // Slash the sub-agent's ERC-8004 reputation.
        reputationRegistry.giveFeedback(
            c.agentId,
            FALSE_POSITIVE_REP_SLASH,
            "exploit-false-positive",
            "https://api.mantleshield.xyz/redteam",
            "",
            forkRunHash
        );

        emit ExploitFalsePositive(
            bountyId, c.auditId, c.agentId, slashed, forkRunHash, msg.sender
        );
    }

    /// @notice Owner withdraws the accumulated slashed-stake pool (treasury / bounty fund).
    function withdrawSlashedPool(address to) external onlyOwner {
        require(to != address(0), "Zero recipient");
        uint256 amount = slashedPool;
        slashedPool = 0;
        (bool ok, ) = payable(to).call{value: amount}("");
        require(ok, "Withdraw failed");
        emit SlashedPoolWithdrawn(to, amount);
    }

    // -------------------------------------------------------------------------
    // Views
    // -------------------------------------------------------------------------

    function getBounty(uint256 bountyId) external view returns (Bounty memory) {
        Claim storage c = claims[bountyId];
        Verdict storage v = verdicts[bountyId];
        return Bounty({
            auditId:          c.auditId,
            targetHash:       c.targetHash,
            pocLeaf:          c.pocLeaf,
            agentId:          c.agentId,
            redTeamer:        c.redTeamer,
            stake:            c.stake,
            claimedGas:       c.claimedGas,
            nonce:            c.nonce,
            status:           c.status,
            forkBlock:        v.forkBlock,
            gasUsedExploit:   v.gasUsedExploit,
            safePathReverted: v.safePathReverted,
            forkRunHash:      v.forkRunHash,
            verifier:         v.verifier,
            verdictTimestamp: v.verdictTimestamp
        });
    }

    function getAuditExploits(uint256 auditId) external view returns (uint256[] memory) {
        return auditExploits[auditId];
    }

    /// @notice The MEASURED gasUsed of a confirmed exploit on the fork block. The frontend
    ///         compares this against the sub-agent's signed claimedGas to surface the
    ///         claimed-vs-measured gas delta.
    function measuredExploitGas(uint256 bountyId) external view returns (uint256) {
        require(claims[bountyId].status == Status.Confirmed, "Not confirmed");
        return verdicts[bountyId].gasUsedExploit;
    }

    /**
     * @notice Off-chain signing helper: compute the EIP-712 digest a sub-agent signs.
     *         Mirrors the digest verified in stakeExploitClaim(); bountyId MUST be
     *         (bountyCount + 1) at the time of staking.
     */
    function computeClaimDigest(
        uint256 bountyId,
        bytes32 targetHash,
        bytes32 pocLeaf,
        uint256 agentId,
        uint256 claimedGas,
        uint256 nonce,
        address redTeamer
    ) external view returns (bytes32) {
        return _claimDigest(bountyId, targetHash, pocLeaf, agentId, claimedGas, nonce, redTeamer);
    }

    /// @notice Convenience: the bountyId the next stake will receive.
    function nextBountyId() external view returns (uint256) {
        return bountyCount + 1;
    }

    // -------------------------------------------------------------------------
    // Internal
    // -------------------------------------------------------------------------

    function _claimDigest(
        uint256 bountyId,
        bytes32 targetHash,
        bytes32 pocLeaf,
        uint256 agentId,
        uint256 claimedGas,
        uint256 nonce,
        address redTeamer
    ) internal view returns (bytes32) {
        bytes32 structHash = keccak256(
            abi.encode(
                CLAIM_TYPEHASH,
                bountyId,
                targetHash,
                pocLeaf,
                agentId,
                claimedGas,
                nonce,
                redTeamer
            )
        );
        return keccak256(abi.encodePacked("\x19\x01", DOMAIN_SEPARATOR, structHash));
    }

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
}
