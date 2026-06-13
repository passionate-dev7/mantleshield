// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/**
 * @title GasAttestation
 * @notice On-chain registry for measured gas optimization benchmarks on Mantle.
 *
 * Mantle gas model context (EigenDA-aware):
 *   - L1 data posting dominates total tx cost at ~90% (calldata + storage writes to EigenDA)
 *   - L2 execution is near-free compared to L1 data fees
 *   - Optimization axis: minimize bytes posted to EigenDA, prefer storage over calldata,
 *     compress struct packing for DA cost, use custom errors (4 bytes vs 40+ calldata)
 *
 * This contract stores MEASURED benchmarks — not estimates.
 * The agent deploys two micro-benchmark contracts to Mantle Sepolia, executes both,
 * captures gasUsed from receipt, and stores the delta here.
 *
 * Gas savings are denominated in MNT (18 decimals) to make the value tangible.
 * Formula: savedMNT = gasDelta × block.basefee (in MNT wei)
 *
 * EigenDA layer tracking:
 *   daLayers = 1: affects single blob batch
 *   daLayers = 2: affects two nested batches (e.g. rollup + data availability layer)
 *   daLayers = 3-4: deep data availability impact (rare, high-value savings)
 */
contract GasAttestation {
    // -------------------------------------------------------------------------
    // Constants — Mantle EigenDA model
    // -------------------------------------------------------------------------

    /// @notice Mantle calldata byte cost coefficient (L1 data fee dominant)
    /// @dev Non-zero bytes cost 16 gas, zero bytes cost 4 gas on L1 data layer.
    ///      On Mantle EigenDA, effective cost per non-zero byte is ~68 gwei equivalent.
    uint256 public constant MANTLE_NONZERO_BYTE_COST = 16;
    uint256 public constant MANTLE_ZERO_BYTE_COST     = 4;

    /// @notice MNT precision (18 decimals — same as ETH)
    uint256 public constant MNT_DECIMALS = 1e18;

    // -------------------------------------------------------------------------
    // Structs
    // -------------------------------------------------------------------------

    /// @notice Gas benchmark record — stores both original and optimized measurements
    struct GasRecord {
        bytes32 contractHash;     // keccak256 of the contract source being optimized
        string  suggestion;       // e.g. "Replace string with bytes32 for state var 'symbol'"
        uint256 originalGas;      // measured gasUsed of original benchmark tx
        uint256 optimizedGas;     // measured gasUsed of optimized benchmark tx
        uint256 savedBytes;       // calldata bytes saved per function call (EigenDA perspective)
        uint256 savedMNT;         // measured MNT wei savings per tx at benchmark gas price
        uint256 mntPer1000Calls;  // projected MNT savings per 1000 calls (at benchmark price)
        uint256 daLayers;         // EigenDA batch layers impacted (1-4)
        uint256 gasPrice;         // block.basefee at time of benchmark (in wei)
        uint256 timestamp;        // block.timestamp when recorded
        address benchmarker;      // agent wallet that ran the benchmark tx pair
        bytes32 originalTxHash;   // tx hash of original benchmark on Mantle Sepolia (off-chain proof)
        bytes32 optimizedTxHash;  // tx hash of optimized benchmark on Mantle Sepolia (off-chain proof)
        string  ruleId;           // Mantle gas rule that triggered this benchmark (e.g. "G-03")
    }

    // -------------------------------------------------------------------------
    // Storage
    // -------------------------------------------------------------------------

    /// @notice Records indexed by recordId (1-indexed)
    mapping(uint256 => GasRecord) public records;
    uint256 public recordCount;

    /// @notice Batch: audit-scoped set of gas records (bytes32 auditBatchId → recordIds)
    /// @dev auditBatchId = keccak256(abi.encodePacked(auditContractHash, auditTimestamp))
    mapping(bytes32 => uint256[]) public auditGasRecords;

    /// @notice Which batch a record belongs to (0 = unlinked). Prevents re-linking a
    ///         record into a different batch (delink/spoof attack).
    mapping(uint256 => bytes32) public recordBatch;

    // -------------------------------------------------------------------------
    // Access control
    // -------------------------------------------------------------------------

    /// @notice Contract owner (set to deployer). Manages the benchmarker allowlist.
    address public owner;

    /// @notice Only authorized benchmarkers may anchor "measured" records or link batches.
    ///         Without this, anyone could anchor fabricated gas savings or delink real ones.
    mapping(address => bool) public authorizedBenchmarkers;

    event BenchmarkerSet(address indexed benchmarker, bool authorized);

    modifier onlyOwner() {
        require(msg.sender == owner, "Not owner");
        _;
    }

    modifier onlyBenchmarker() {
        require(authorizedBenchmarkers[msg.sender], "Not authorized benchmarker");
        _;
    }

    constructor() {
        owner = msg.sender;
        authorizedBenchmarkers[msg.sender] = true;
        emit BenchmarkerSet(msg.sender, true);
    }

    /// @notice Grant or revoke benchmarker authorization.
    function setBenchmarker(address benchmarker, bool authorized) external onlyOwner {
        authorizedBenchmarkers[benchmarker] = authorized;
        emit BenchmarkerSet(benchmarker, authorized);
    }

    // -------------------------------------------------------------------------
    // Events
    // -------------------------------------------------------------------------

    event GasBenchmarked(
        uint256 indexed recordId,
        bytes32 indexed contractHash,
        string  ruleId,
        uint256 originalGas,
        uint256 optimizedGas,
        uint256 savedMNT,
        uint256 daLayers,
        address benchmarker
    );

    event AuditLinked(
        bytes32 indexed auditBatchId,
        uint256[] recordIds
    );

    // -------------------------------------------------------------------------
    // Core: record a benchmark
    // -------------------------------------------------------------------------

    /**
     * @notice Record a measured gas optimization benchmark.
     *
     * @param contractHash    keccak256 of contract source being benchmarked
     * @param suggestion      Human-readable description of the optimization
     * @param ruleId          Mantle gas rule identifier (e.g. "G-03", "G-10", "EDA-01")
     * @param originalGas     gasUsed measured from the original benchmark tx
     * @param optimizedGas    gasUsed measured from the optimized benchmark tx
     * @param savedBytes      Calldata bytes saved per call (0 if not calldata optimization)
     * @param daLayers        EigenDA layers impacted (1-4)
     * @param gasPrice        block.basefee at time of benchmark (passed by agent from receipt)
     * @param originalTxHash  Transaction hash of original benchmark on Mantle Sepolia
     * @param optimizedTxHash Transaction hash of optimized benchmark on Mantle Sepolia
     * @return recordId       Sequential record identifier
     */
    function attest(
        bytes32 contractHash,
        string  calldata suggestion,
        string  calldata ruleId,
        uint256 originalGas,
        uint256 optimizedGas,
        uint256 savedBytes,
        uint256 daLayers,
        uint256 gasPrice,
        bytes32 originalTxHash,
        bytes32 optimizedTxHash
    ) external onlyBenchmarker returns (uint256 recordId) {
        require(contractHash != bytes32(0), "Zero contract hash");
        require(originalGas > 0, "Original gas must be > 0");
        require(optimizedGas <= originalGas, "Optimized gas must be <= original");
        require(daLayers >= 1 && daLayers <= 4, "DA layers must be 1-4");
        require(gasPrice > 0, "Gas price must be > 0");

        uint256 gasDelta = originalGas - optimizedGas;

        // MNT savings = gas delta × gas price (both in EVM native units → result in wei)
        uint256 savedMNT = gasDelta * gasPrice;

        // Projected savings per 1000 calls (linear extrapolation at same gas price)
        uint256 mntPer1000Calls = savedMNT * 1000;

        recordId = ++recordCount;

        records[recordId] = GasRecord({
            contractHash:     contractHash,
            suggestion:       suggestion,
            originalGas:      originalGas,
            optimizedGas:     optimizedGas,
            savedBytes:       savedBytes,
            savedMNT:         savedMNT,
            mntPer1000Calls:  mntPer1000Calls,
            daLayers:         daLayers,
            gasPrice:         gasPrice,
            timestamp:        block.timestamp,
            benchmarker:      msg.sender,
            originalTxHash:   originalTxHash,
            optimizedTxHash:  optimizedTxHash,
            ruleId:           ruleId
        });

        emit GasBenchmarked(
            recordId,
            contractHash,
            ruleId,
            originalGas,
            optimizedGas,
            savedMNT,
            daLayers,
            msg.sender
        );
    }

    // -------------------------------------------------------------------------
    // Batch linking
    // -------------------------------------------------------------------------

    /**
     * @notice Link a set of gas records to an audit batch.
     *         Called by the agent after all benchmarks for an audit are recorded.
     *
     * @param auditBatchId keccak256(abi.encodePacked(contractHash, auditTimestamp))
     * @param recordIds    Array of recordIds to associate with this audit
     */
    function linkToAudit(bytes32 auditBatchId, uint256[] calldata recordIds)
        external
        onlyBenchmarker
    {
        require(auditBatchId != bytes32(0), "Zero batch id");
        require(auditGasRecords[auditBatchId].length == 0, "Batch already linked");
        for (uint256 i = 0; i < recordIds.length; i++) {
            uint256 rid = recordIds[i];
            require(records[rid].timestamp != 0, "Record not found");
            // A record can belong to exactly one batch — blocks delink/re-link spoofing.
            require(recordBatch[rid] == bytes32(0), "Record already linked");
            recordBatch[rid] = auditBatchId;
        }
        auditGasRecords[auditBatchId] = recordIds;
        emit AuditLinked(auditBatchId, recordIds);
    }

    // -------------------------------------------------------------------------
    // View helpers
    // -------------------------------------------------------------------------

    function getRecord(uint256 recordId) external view returns (GasRecord memory) {
        return records[recordId];
    }

    function gasSaved(uint256 recordId) external view returns (uint256) {
        GasRecord storage rec = records[recordId];
        require(rec.timestamp != 0, "Record not found");
        return rec.originalGas - rec.optimizedGas;
    }

    function getAuditGasRecords(bytes32 auditBatchId) external view returns (uint256[] memory) {
        return auditGasRecords[auditBatchId];
    }

    /**
     * @notice Compute the total MNT saved across all records in an audit batch.
     * @return total Sum of savedMNT for all records in the batch (in wei)
     */
    function totalSavedMNT(bytes32 auditBatchId) external view returns (uint256 total) {
        uint256[] storage ids = auditGasRecords[auditBatchId];
        for (uint256 i = 0; i < ids.length; i++) {
            total += records[ids[i]].savedMNT;
        }
    }

    /**
     * @notice Compute EigenDA-weighted savings for a record.
     *         Returns savedMNT multiplied by daLayers (higher DA impact = higher effective saving).
     */
    function eigenDAWeightedSaving(uint256 recordId) external view returns (uint256) {
        GasRecord storage rec = records[recordId];
        require(rec.timestamp != 0, "Record not found");
        return rec.savedMNT * rec.daLayers;
    }

    /**
     * @notice Estimate calldata cost savings in MNT wei for a given byte count reduction.
     *         Uses Mantle's non-zero byte cost coefficient.
     *
     * @param savedNonZeroBytes  Number of non-zero calldata bytes saved
     * @param savedZeroBytes     Number of zero calldata bytes saved
     * @param currentGasPrice    Current block.basefee (in gwei or wei, caller's convention)
     * @return estimatedSavedMNT Estimated MNT savings (same denomination as gasPrice input)
     */
    function estimateCalldataSavings(
        uint256 savedNonZeroBytes,
        uint256 savedZeroBytes,
        uint256 currentGasPrice
    ) external pure returns (uint256 estimatedSavedMNT) {
        uint256 gasUnits = (savedNonZeroBytes * MANTLE_NONZERO_BYTE_COST)
                         + (savedZeroBytes    * MANTLE_ZERO_BYTE_COST);
        estimatedSavedMNT = gasUnits * currentGasPrice;
    }
}
