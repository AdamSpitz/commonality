//SPDX-License-Identifier: MIT
pragma solidity 0.8.33;

/// Structural canonical-id rules shared by creator contracts and prospective rounds.
/// A channel must be one supported prefix plus a component with no `:` or `/`.
/// A suffix must not contain the separator that will be inserted, so
/// `twitter:uid:1` + `2:post` cannot equal `twitter:uid:1:2` + `post`.
library CanonicalContentId {
    /// Unknown prefix and a nested separator are both invalid. Callers keep their own errors.
    function channelIssue(string memory canonical) internal pure returns (bool unknownPrefix, bool nestedSeparator) {
        bytes memory value = bytes(canonical);
        uint256 prefix = _prefixLength(value);
        if (prefix == 0) return (true, false);
        for (uint256 i = prefix; i < value.length; i++) {
            if (value[i] == ":" || value[i] == "/") return (false, true);
        }
    }

    function separator(string memory channelCanonicalId, string memory defaultSeparator) internal pure returns (string memory) {
        return _startsWith(bytes(channelCanonicalId), bytes("substack:")) ? "/" : defaultSeparator;
    }

    function suffixContainsSeparator(string memory contentSuffix, string memory contentSeparator) internal pure returns (bool) {
        bytes memory suffix = bytes(contentSuffix);
        bytes memory marker = bytes(contentSeparator);
        if (marker.length == 0) return false;
        bytes1 banned = marker[0];
        for (uint256 i = 0; i < suffix.length; i++) {
            if (suffix[i] == banned) return true;
        }
        return false;
    }

    function _prefixLength(bytes memory value) private pure returns (uint256) {
        if (_startsWith(value, bytes("twitter:uid:"))) return 12;
        if (_startsWith(value, bytes("youtube:channel:"))) return 16;
        if (_startsWith(value, bytes("substack:"))) return 9;
        return 0;
    }

    function _startsWith(bytes memory value, bytes memory prefix) private pure returns (bool) {
        if (value.length <= prefix.length) return false;
        for (uint256 i = 0; i < prefix.length; i++) {
            if (value[i] != prefix[i]) return false;
        }
        return true;
    }
}
