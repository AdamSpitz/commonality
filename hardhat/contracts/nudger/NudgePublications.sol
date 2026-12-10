// SPDX-License-Identifier: MIT
pragma solidity 0.8.33;

error InvalidBatchDigest();

/**
 * @title NudgePublications
 * @notice Allows nudgers to publish batches of nudges by recording a content digest.
 *         Each nudger calls publishNudgeBatch with the raw sha2-256 digest of a JSON document
 *         containing nudges and any per-nudge revocations of previous batches.
 *         A bytes32 cannot hold a full CID. Clients rebuild a CIDv1 (raw codec, sha2-256)
 *         from this digest. The event log is the complete canonical state — no on-chain storage needed.
 */
contract NudgePublications {
    /**
     * @notice Emitted when a nudger publishes a new batch
     * @param nudger The address of the nudger publishing the batch
     * @param batchDigest Raw sha2-256 digest of the NudgeBatch JSON document, not a full CID
     */
    event NudgesPublished(
        address indexed nudger,
        bytes32 indexed batchDigest
    );

    /**
     * @notice Publish a batch of nudges by recording its content digest onchain
     * @param batchDigest Raw sha2-256 digest of the NudgeBatch JSON document
     */
    function publishNudgeBatch(bytes32 batchDigest) external {
        if (batchDigest == bytes32(0)) revert InvalidBatchDigest();
        emit NudgesPublished(msg.sender, batchDigest);
    }
}
