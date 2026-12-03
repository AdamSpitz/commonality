// SPDX-License-Identifier: MIT
pragma solidity 0.8.33;

/// @notice Sponsorship is limited to wallets whose code has been explicitly allowed.
library SponsoredAccounts {
  error UntrustedSponsoredAccount(address account);

  function requireAllowed(mapping(bytes32 => bool) storage allowed, address account) internal view {
    bytes32 codehash = account.codehash;
    if (codehash == bytes32(0) || !allowed[codehash]) revert UntrustedSponsoredAccount(account);
  }
}
