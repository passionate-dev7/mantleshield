// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "./interfaces/IERC8004IdentityRegistry.sol";
import "./interfaces/IERC8004ReputationRegistry.sol";

/**
 * @title ERC8004IdentityRegistry
 * @notice Conforming ERC-8004 Identity Registry for MantleShield.
 *
 * The canonical 0x8004… registry addresses do NOT exist on Mantle Sepolia 5003
 * (cast code returns 0x). Rather than claim a non-existent dependency, MantleShield
 * deploys its OWN conforming registry implementing IERC8004IdentityRegistry and
 * points all contracts/agent/frontend env at THIS address.
 *
 * Each agent is a sovereign identity: an owner registers it with a hot wallet that
 * signs EIP-712 attestations. AuditAttestation reads getAgentWallet()/isRegistered()
 * to authenticate the signer and the caller.
 */
contract ERC8004IdentityRegistry is IERC8004IdentityRegistry {
    struct AgentEntry {
        string  metadataURI;
        address agentWallet;
        address owner;
    }

    uint256 private _nextId = 1;
    mapping(uint256 => AgentEntry) private _agents;

    event AgentRegistered(uint256 indexed agentId, address indexed owner, address agentWallet, string metadataURI);
    event MetadataUpdated(uint256 indexed agentId, string metadataURI);

    /// @inheritdoc IERC8004IdentityRegistry
    function registerAgent(string calldata uri, address wallet)
        external
        returns (uint256 agentId)
    {
        require(wallet != address(0), "Zero agent wallet");
        agentId = _nextId++;
        _agents[agentId] = AgentEntry({ metadataURI: uri, agentWallet: wallet, owner: msg.sender });
        emit AgentRegistered(agentId, msg.sender, wallet, uri);
    }

    /// @inheritdoc IERC8004IdentityRegistry
    function updateMetadata(uint256 agentId, string calldata uri) external {
        require(_agents[agentId].owner == msg.sender, "Not owner");
        _agents[agentId].metadataURI = uri;
        emit MetadataUpdated(agentId, uri);
    }

    /// @inheritdoc IERC8004IdentityRegistry
    function getAgentWallet(uint256 agentId) external view returns (address) {
        return _agents[agentId].agentWallet;
    }

    /// @inheritdoc IERC8004IdentityRegistry
    function ownerOf(uint256 agentId) external view returns (address) {
        return _agents[agentId].owner;
    }

    /// @inheritdoc IERC8004IdentityRegistry
    function isRegistered(uint256 agentId) external view returns (bool) {
        return _agents[agentId].agentWallet != address(0);
    }

    /// @inheritdoc IERC8004IdentityRegistry
    function metadataURI(uint256 agentId) external view returns (string memory) {
        return _agents[agentId].metadataURI;
    }
}

/**
 * @title ERC8004ReputationRegistry
 * @notice Conforming ERC-8004 Reputation Registry for MantleShield.
 *
 * AuditAttestation.resolveChallenge() calls giveFeedback() to slash (false positive)
 * or reward (confirmed finding) an agent. Each call emits FeedbackGiven so the
 * frontend can render the on-chain reputation feed via bounded getLogs.
 *
 * giveFeedback is intentionally permissionless at the registry layer (any reviewer can
 * rate an agent, mirroring ERC-8004 semantics). The economically-consequential slashing
 * path runs only through AuditAttestation's adjudicator-gated resolveChallenge().
 */
contract ERC8004ReputationRegistry is IERC8004ReputationRegistry {
    struct FeedbackEntry {
        uint256 agentId;
        address reviewer;
        int256  score;
        string  tag;
        string  endpoint;
        string  feedbackURI;
        bytes32 feedbackHash;
    }

    mapping(uint256 => int256) private _scores;
    FeedbackEntry[] public feedbackLog;

    event FeedbackGiven(uint256 indexed agentId, address indexed reviewer, int256 score, string tag);

    /// @inheritdoc IERC8004ReputationRegistry
    function giveFeedback(
        uint256 agentId,
        int256  score,
        string calldata tag,
        string calldata endpoint,
        string calldata feedbackURI,
        bytes32 feedbackHash
    ) external {
        _scores[agentId] += score;
        feedbackLog.push(FeedbackEntry({
            agentId:      agentId,
            reviewer:     msg.sender,
            score:        score,
            tag:          tag,
            endpoint:     endpoint,
            feedbackURI:  feedbackURI,
            feedbackHash: feedbackHash
        }));
        emit FeedbackGiven(agentId, msg.sender, score, tag);
    }

    /// @inheritdoc IERC8004ReputationRegistry
    function getScore(uint256 agentId) external view returns (int256) {
        return _scores[agentId];
    }

    /// @inheritdoc IERC8004ReputationRegistry
    function getFeedbackCount(uint256 agentId) external view returns (uint256 count) {
        uint256 len = feedbackLog.length;
        for (uint256 i = 0; i < len; i++) {
            if (feedbackLog[i].agentId == agentId) count++;
        }
    }

    /// @notice Total feedback entries across all agents.
    function feedbackCount() external view returns (uint256) {
        return feedbackLog.length;
    }
}
