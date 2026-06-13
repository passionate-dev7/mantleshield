// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "../interfaces/IERC8004IdentityRegistry.sol";
import "../interfaces/IERC8004ReputationRegistry.sol";

/**
 * @title MockERC8004IdentityRegistry
 * @notice Test-only implementation of IERC8004IdentityRegistry.
 *         Used in Foundry tests to avoid dependency on the real ERC-8004 on-chain registry.
 *         NOT deployed to mainnet or Sepolia — only used in forge test environment.
 */
contract MockERC8004IdentityRegistry is IERC8004IdentityRegistry {
    uint256 private _nextId = 1;

    struct AgentEntry {
        string  metadataURI;
        address agentWallet;
        address owner;
    }

    mapping(uint256 => AgentEntry) private _agents;

    function registerAgent(string calldata uri, address wallet)
        external
        returns (uint256 agentId)
    {
        agentId = _nextId++;
        _agents[agentId] = AgentEntry({
            metadataURI: uri,
            agentWallet: wallet,
            owner:       msg.sender
        });
    }

    function updateMetadata(uint256 agentId, string calldata uri) external {
        require(_agents[agentId].owner == msg.sender, "Not owner");
        _agents[agentId].metadataURI = uri;
    }

    function getAgentWallet(uint256 agentId) external view returns (address) {
        return _agents[agentId].agentWallet;
    }

    function ownerOf(uint256 agentId) external view returns (address) {
        return _agents[agentId].owner;
    }

    function isRegistered(uint256 agentId) external view returns (bool) {
        return _agents[agentId].agentWallet != address(0);
    }

    function metadataURI(uint256 agentId) external view returns (string memory) {
        return _agents[agentId].metadataURI;
    }
}

/**
 * @title MockERC8004ReputationRegistry
 * @notice Test-only implementation of IERC8004ReputationRegistry.
 *         Captures giveFeedback calls so tests can assert on reputation changes.
 */
contract MockERC8004ReputationRegistry is IERC8004ReputationRegistry {
    mapping(uint256 => int256) private _scores;

    struct FeedbackEntry {
        uint256 agentId;
        int256  score;
        string  tag;
        string  endpoint;
        string  feedbackURI;
        bytes32 feedbackHash;
    }

    FeedbackEntry[] public feedbackLog;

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
            agentId:     agentId,
            score:       score,
            tag:         tag,
            endpoint:    endpoint,
            feedbackURI: feedbackURI,
            feedbackHash: feedbackHash
        }));
    }

    function getScore(uint256 agentId) external view returns (int256) {
        return _scores[agentId];
    }

    function getFeedbackCount(uint256 agentId) external view returns (uint256 count) {
        for (uint256 i = 0; i < feedbackLog.length; i++) {
            if (feedbackLog[i].agentId == agentId) count++;
        }
    }

    function lastFeedback() external view returns (FeedbackEntry memory) {
        require(feedbackLog.length > 0, "No feedback");
        return feedbackLog[feedbackLog.length - 1];
    }

    function feedbackCount() external view returns (uint256) {
        return feedbackLog.length;
    }
}
