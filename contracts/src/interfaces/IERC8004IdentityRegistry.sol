// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/**
 * @title IERC8004IdentityRegistry
 * @notice Interface for the ERC-8004 Identity Registry.
 * Deployed at 0x8004A169FB4a3325136EB29fA0ceB6D2e539a432 on Mantle mainnet.
 * Same bytecode self-deployable to Mantle Sepolia 5003 via CREATE2.
 *
 * Source: github.com/erc-8004/erc-8004-contracts (MIT)
 */
interface IERC8004IdentityRegistry {
    /// @notice Register a new agent and return its agentId
    /// @param metadataURI IPFS CID of registration-v1 JSON
    /// @param agentWallet Hot wallet address for the agent (signs EIP-712 findings)
    function registerAgent(string calldata metadataURI, address agentWallet)
        external
        returns (uint256 agentId);

    /// @notice Update agent metadata URI
    function updateMetadata(uint256 agentId, string calldata metadataURI) external;

    /// @notice Get the hot wallet for an agent
    function getAgentWallet(uint256 agentId) external view returns (address wallet);

    /// @notice Get the owner of an agent identity
    function ownerOf(uint256 agentId) external view returns (address owner);

    /// @notice Check if agentId is registered
    function isRegistered(uint256 agentId) external view returns (bool);

    /// @notice Get agent metadata URI
    function metadataURI(uint256 agentId) external view returns (string memory);
}
