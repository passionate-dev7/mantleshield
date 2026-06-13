// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/**
 * @title IERC8004ReputationRegistry
 * @notice Interface for the ERC-8004 Reputation Registry.
 * Deployed at 0x8004BAa17C55a88189AE136b182e5fdA19dE9b63 on Mantle mainnet.
 * Same bytecode self-deployable to Mantle Sepolia 5003 via CREATE2.
 *
 * Source: github.com/erc-8004/erc-8004-contracts (MIT)
 */
interface IERC8004ReputationRegistry {
    /// @notice Submit feedback for an agent — adjusts reputation score
    /// @param agentId The ERC-8004 agent identity
    /// @param score   Positive or negative delta (e.g. -10 for a false positive slash)
    /// @param tag     Short category tag, e.g. "false-positive", "confirmed-finding"
    /// @param endpoint Service endpoint that served this interaction
    /// @param feedbackURI IPFS CID of feedback evidence
    /// @param feedbackHash keccak256 of feedback evidence content
    function giveFeedback(
        uint256 agentId,
        int256 score,
        string calldata tag,
        string calldata endpoint,
        string calldata feedbackURI,
        bytes32 feedbackHash
    ) external;

    /// @notice Get the current reputation score for an agent
    function getScore(uint256 agentId) external view returns (int256 score);

    /// @notice Get total number of feedback entries for an agent
    function getFeedbackCount(uint256 agentId) external view returns (uint256 count);
}
