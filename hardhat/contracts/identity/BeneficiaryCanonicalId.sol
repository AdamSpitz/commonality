//SPDX-License-Identifier: MIT
pragma solidity 0.8.33;

error InvalidBeneficiaryIdentity();

/**
 * @title BeneficiaryCanonicalId
 * @notice Derives a beneficiary id that cannot be spelled two ways.
 * @dev The id is keccak256 of `namespace:canonicalIdentifier`. The namespace is
 *      a lowercase slug. The identifier may contain colons of its own (a social
 *      handle such as `uid:123`) but the namespace may not, so `dns` + `example.org`
 *      cannot collide with `dns:example` + `org`.
 */
library BeneficiaryCanonicalId {
    function derive(string memory namespace, string memory canonicalIdentifier)
        internal
        pure
        returns (bytes32 beneficiaryId, bytes32 namespaceHash)
    {
        bytes memory ns = bytes(namespace);
        bytes memory id = bytes(canonicalIdentifier);
        if (!_validNamespace(ns) || id.length == 0) revert InvalidBeneficiaryIdentity();
        beneficiaryId = keccak256(bytes(string.concat(namespace, ":", canonicalIdentifier)));
        namespaceHash = keccak256(ns);
    }

    function _validNamespace(bytes memory ns) private pure returns (bool) {
        if (ns.length == 0 || ns[0] < 0x61 || ns[0] > 0x7a) return false;
        for (uint256 i = 1; i < ns.length; i++) {
            bytes1 c = ns[i];
            bool ok = (c >= 0x61 && c <= 0x7a) || (c >= 0x30 && c <= 0x39) || c == 0x2d;
            if (!ok) return false;
        }
        return true;
    }
}
