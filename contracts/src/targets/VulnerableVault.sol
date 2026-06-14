// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/**
 * @title VulnerableVault
 * @notice A deliberately vulnerable native-MNT vault, deployed to Mantle Sepolia as a
 *         LIVE target for the MantleShield red-team swarm.
 *
 * This is NOT a mock: it is a real contract deployed on chain that the fork-exploit
 * runner attacks on an anvil --fork of Mantle Sepolia. The vulnerability is a classic
 * checks-effects-interactions violation (reentrancy) in withdraw(): it sends MNT BEFORE
 * zeroing the balance, so a malicious receiver can re-enter and drain the pool.
 *
 * The red-team sub-agent's PoC forks the chain at the latest block, deploys the
 * attacker, and drains the live vault on the fork. Because it runs on a fork, no real
 * funds are at risk, but the exploit is executed against the real deployed bytecode and
 * the gas is measured on that exact fork block state.
 */
contract VulnerableVault {
    mapping(address => uint256) public balances;
    uint256 public totalDeposits;

    event Deposited(address indexed who, uint256 amount);
    event Withdrawn(address indexed who, uint256 amount);

    /// @notice Deposit native MNT into the vault.
    function deposit() external payable {
        require(msg.value > 0, "Zero deposit");
        balances[msg.sender] += msg.value;
        totalDeposits += msg.value;
        emit Deposited(msg.sender, msg.value);
    }

    /// @notice VULNERABLE withdraw: pays out the caller's FULL balance via an external
    ///         call BEFORE zeroing it (checks-effects-interactions violation). A malicious
    ///         receiver re-enters withdraw() during the .call while its recorded balance is
    ///         still non-zero, so the vault pays the same balance repeatedly and drains the
    ///         entire pool. This is the canonical reentrancy and is fully exploitable under
    ///         Solidity 0.8 (no underflow path, unlike a partial-amount accounting bug).
    function withdraw() external {
        uint256 bal = balances[msg.sender];
        require(bal > 0, "Nothing to withdraw");

        // INTERACTION before EFFECT — the reentrancy bug.
        (bool ok, ) = payable(msg.sender).call{value: bal}("");
        require(ok, "Transfer failed");

        balances[msg.sender] = 0;
        totalDeposits -= bal;
        emit Withdrawn(msg.sender, bal);
    }

    receive() external payable {}
}

/**
 * @title SafeVault
 * @notice The fixed reference implementation (checks-effects-interactions).
 *         The fork runner deploys this on the same fork and asserts the SAME exploit
 *         tx REVERTS against it, proving the finding is real and the fix is correct.
 */
contract SafeVault {
    mapping(address => uint256) public balances;
    uint256 public totalDeposits;

    function deposit() external payable {
        require(msg.value > 0, "Zero deposit");
        balances[msg.sender] += msg.value;
        totalDeposits += msg.value;
    }

    /// @notice SAFE withdraw: balance zeroed BEFORE the external call. A reentrant call
    ///         sees a zero balance and reverts ("Nothing to withdraw").
    function withdraw() external {
        uint256 bal = balances[msg.sender];
        require(bal > 0, "Nothing to withdraw");

        // EFFECT before INTERACTION — reentrancy-safe.
        balances[msg.sender] = 0;
        totalDeposits -= bal;

        (bool ok, ) = payable(msg.sender).call{value: bal}("");
        require(ok, "Transfer failed");
    }

    receive() external payable {}
}
