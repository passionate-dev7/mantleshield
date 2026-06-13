// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "forge-std/Test.sol";
import "../src/GasAttestation.sol";

/**
 * @title GasAttestationTest
 * @notice Foundry tests for GasAttestation.sol
 *
 * Test coverage:
 *   - attest(): stores record with correct MNT savings computation
 *   - gasSaved(): gas delta helper
 *   - linkToAudit(): batch linking + retrieval
 *   - totalSavedMNT(): aggregate savings across audit batch
 *   - eigenDAWeightedSaving(): DA layer multiplier
 *   - estimateCalldataSavings(): calldata byte cost estimation
 *   - Boundary conditions: daLayers (1-4), optimized < original
 *   - MNT computation: savedMNT = gasDelta × gasPrice
 */
contract GasAttestationTest is Test {
    GasAttestation public gasAttester;
    address internal benchmarker = address(0xABCD);
    bytes32 internal contractHash = keccak256("test_contract_source");

    function setUp() public {
        // Test contract is the deployer => owner + first authorized benchmarker.
        gasAttester = new GasAttestation();
        // Authorize the benchmarker EOA used throughout the suite.
        gasAttester.setBenchmarker(benchmarker, true);
        vm.label(benchmarker, "Benchmarker");
    }

    // -------------------------------------------------------------------------
    // attest() tests
    // -------------------------------------------------------------------------

    function test_attest_basic() public {
        vm.prank(benchmarker);
        uint256 recordId = gasAttester.attest(
            contractHash,
            "Replace string with bytes32 for state var 'symbol'",
            "G-10",
            50_000,      // originalGas
            45_800,      // optimizedGas
            64,          // savedBytes (calldata)
            2,           // daLayers
            1_000_000,   // gasPrice (1 Gwei in wei)
            keccak256("orig_tx_hash"),
            keccak256("opt_tx_hash")
        );

        assertEq(recordId, 1);
        assertEq(gasAttester.recordCount(), 1);

        GasAttestation.GasRecord memory rec = gasAttester.getRecord(recordId);
        assertEq(rec.contractHash, contractHash);
        assertEq(rec.originalGas, 50_000);
        assertEq(rec.optimizedGas, 45_800);
        assertEq(rec.savedBytes, 64);
        assertEq(rec.daLayers, 2);
        assertEq(rec.gasPrice, 1_000_000);
        assertEq(rec.benchmarker, benchmarker);

        // savedMNT = gasDelta × gasPrice = 4200 × 1_000_000 = 4_200_000_000
        uint256 expectedSavedMNT = (50_000 - 45_800) * 1_000_000;
        assertEq(rec.savedMNT, expectedSavedMNT);

        // mntPer1000Calls = savedMNT × 1000
        assertEq(rec.mntPer1000Calls, expectedSavedMNT * 1000);

        assertEq(keccak256(bytes(rec.ruleId)), keccak256(bytes("G-10")));
    }

    function test_attest_emitsEvent() public {
        vm.prank(benchmarker);
        vm.expectEmit(true, true, false, true);
        emit GasAttestation.GasBenchmarked(
            1,
            contractHash,
            "G-03",
            50_000,
            45_000,
            (50_000 - 45_000) * 500_000,
            1,
            benchmarker
        );

        gasAttester.attest(
            contractHash,
            "Calldata vs memory optimization",
            "G-03",
            50_000,
            45_000,
            128,
            1,
            500_000,
            bytes32(0),
            bytes32(0)
        );
    }

    // -------------------------------------------------------------------------
    // Boundary / revert tests
    // -------------------------------------------------------------------------

    function test_attest_invalidDALayers_0_reverts() public {
        vm.prank(benchmarker);
        vm.expectRevert("DA layers must be 1-4");
        gasAttester.attest(contractHash, "test", "G-01", 50_000, 45_000, 0, 0, 1_000, bytes32(0), bytes32(0));
    }

    function test_attest_invalidDALayers_5_reverts() public {
        vm.prank(benchmarker);
        vm.expectRevert("DA layers must be 1-4");
        gasAttester.attest(contractHash, "test", "G-01", 50_000, 45_000, 0, 5, 1_000, bytes32(0), bytes32(0));
    }

    function test_attest_optimizedGreaterThanOriginal_reverts() public {
        vm.prank(benchmarker);
        vm.expectRevert("Optimized gas must be <= original");
        gasAttester.attest(contractHash, "test", "G-01", 40_000, 50_000, 0, 1, 1_000, bytes32(0), bytes32(0));
    }

    function test_attest_zeroContractHash_reverts() public {
        vm.prank(benchmarker);
        vm.expectRevert("Zero contract hash");
        gasAttester.attest(bytes32(0), "test", "G-01", 50_000, 45_000, 0, 1, 1_000, bytes32(0), bytes32(0));
    }

    function test_attest_zeroGasPrice_reverts() public {
        vm.prank(benchmarker);
        vm.expectRevert("Gas price must be > 0");
        gasAttester.attest(contractHash, "test", "G-01", 50_000, 45_000, 0, 1, 0, bytes32(0), bytes32(0));
    }

    function test_attest_equalGasOptimized_ok() public {
        // optimizedGas == originalGas is valid (0 savings — edge case)
        vm.prank(benchmarker);
        uint256 recordId = gasAttester.attest(
            contractHash, "No savings", "G-99", 50_000, 50_000, 0, 1, 1_000, bytes32(0), bytes32(0)
        );
        GasAttestation.GasRecord memory rec = gasAttester.getRecord(recordId);
        assertEq(rec.savedMNT, 0);
    }

    // -------------------------------------------------------------------------
    // gasSaved()
    // -------------------------------------------------------------------------

    function test_gasSaved_correct() public {
        vm.prank(benchmarker);
        uint256 recordId = gasAttester.attest(
            contractHash, "Pack struct", "G-05", 60_000, 50_000, 32, 2, 1_000, bytes32(0), bytes32(0)
        );
        assertEq(gasAttester.gasSaved(recordId), 10_000);
    }

    // -------------------------------------------------------------------------
    // linkToAudit() + totalSavedMNT()
    // -------------------------------------------------------------------------

    function test_linkToAudit_and_retrieve() public {
        vm.startPrank(benchmarker);
        uint256 r1 = gasAttester.attest(contractHash, "opt1", "G-01", 50_000, 45_000, 0, 1, 1_000, bytes32(0), bytes32(0));
        uint256 r2 = gasAttester.attest(contractHash, "opt2", "G-02", 80_000, 70_000, 0, 2, 2_000, bytes32(0), bytes32(0));
        vm.stopPrank();

        bytes32 batchId = keccak256(abi.encodePacked(contractHash, block.timestamp));
        uint256[] memory ids = new uint256[](2);
        ids[0] = r1;
        ids[1] = r2;

        gasAttester.linkToAudit(batchId, ids);

        uint256[] memory linked = gasAttester.getAuditGasRecords(batchId);
        assertEq(linked.length, 2);
        assertEq(linked[0], r1);
        assertEq(linked[1], r2);
    }

    function test_totalSavedMNT() public {
        vm.startPrank(benchmarker);
        uint256 r1 = gasAttester.attest(contractHash, "opt1", "G-01", 50_000, 45_000, 0, 1, 1_000, bytes32(0), bytes32(0));
        // savedMNT for r1 = (50000-45000) * 1000 = 5_000_000
        uint256 r2 = gasAttester.attest(contractHash, "opt2", "G-02", 80_000, 70_000, 0, 2, 2_000, bytes32(0), bytes32(0));
        // savedMNT for r2 = (80000-70000) * 2000 = 20_000_000
        vm.stopPrank();

        bytes32 batchId = keccak256("batch1");
        uint256[] memory ids = new uint256[](2);
        ids[0] = r1;
        ids[1] = r2;
        gasAttester.linkToAudit(batchId, ids);

        uint256 total = gasAttester.totalSavedMNT(batchId);
        assertEq(total, 5_000_000 + 20_000_000);
    }

    // -------------------------------------------------------------------------
    // eigenDAWeightedSaving()
    // -------------------------------------------------------------------------

    function test_eigenDAWeightedSaving() public {
        vm.prank(benchmarker);
        uint256 recordId = gasAttester.attest(
            contractHash, "EigenDA opt", "EDA-01", 100_000, 90_000, 256, 3, 1_000, bytes32(0), bytes32(0)
        );
        // savedMNT = 10_000 * 1_000 = 10_000_000
        // weightedSaving = 10_000_000 * 3 = 30_000_000
        uint256 weighted = gasAttester.eigenDAWeightedSaving(recordId);
        assertEq(weighted, 10_000_000 * 3);
    }

    // -------------------------------------------------------------------------
    // estimateCalldataSavings()
    // -------------------------------------------------------------------------

    function test_estimateCalldataSavings() public view {
        // 64 non-zero bytes saved, 0 zero bytes, gasPrice = 1_000
        // gasUnits = 64 * 16 = 1_024
        // estimatedSavedMNT = 1_024 * 1_000 = 1_024_000
        uint256 est = gasAttester.estimateCalldataSavings(64, 0, 1_000);
        assertEq(est, 1_024_000);
    }

    function test_estimateCalldataSavings_mixedBytes() public view {
        // 32 non-zero + 32 zero, gasPrice = 2_000
        // gasUnits = 32*16 + 32*4 = 512 + 128 = 640
        // estimatedSavedMNT = 640 * 2_000 = 1_280_000
        uint256 est = gasAttester.estimateCalldataSavings(32, 32, 2_000);
        assertEq(est, 1_280_000);
    }

    // -------------------------------------------------------------------------
    // Multiple records accumulation
    // -------------------------------------------------------------------------

    function test_multipleRecords_incrementalCount() public {
        vm.startPrank(benchmarker);
        for (uint256 i = 0; i < 5; i++) {
            gasAttester.attest(contractHash, "opt", "G-01", 50_000, 40_000, 0, 1, 1_000, bytes32(0), bytes32(0));
        }
        vm.stopPrank();
        assertEq(gasAttester.recordCount(), 5);
    }
}
