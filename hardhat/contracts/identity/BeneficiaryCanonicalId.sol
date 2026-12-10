//SPDX-License-Identifier: MIT
pragma solidity 0.8.33;

error InvalidBeneficiaryIdentity();

/**
 * @title BeneficiaryCanonicalId
 * @notice Derives a beneficiary id from a namespace and an identifier.
 * @dev The id is keccak256 of `namespace:canonicalIdentifier`. Both parts must
 *      be non-empty. The verifier signs that exact id and the namespace hash;
 *      a different spelling is a different id unless the verifier signs it.
 */
library BeneficiaryCanonicalId {
    function derive(string memory namespace, string memory canonicalIdentifier)
        internal
        pure
        returns (bytes32 beneficiaryId, bytes32 namespaceHash)
    {
        bytes memory ns = bytes(namespace);
        bytes memory id = bytes(canonicalIdentifier);
        if (ns.length == 0 || id.length == 0) revert InvalidBeneficiaryIdentity();
        beneficiaryId = keccak256(bytes(string.concat(namespace, ":", canonicalIdentifier)));
        namespaceHash = keccak256(ns);
    }
}
