// SPDX-License-Identifier: MIT
pragma solidity 0.8.33;

/// @notice Sponsorship is limited to wallets whose code has been explicitly allowed.
/// @dev Validation may read `codehash`, not the account's storage (ERC-7562). A shared proxy
///      codehash does not pin the implementation, and installed executors or hooks are not
///      visible here. Allowlist only code whose `execute` path matches `AccountCallDecoder`.
library SponsoredAccounts {
  error UntrustedSponsoredAccount(address account);

  function requireAllowed(mapping(bytes32 => bool) storage allowed, address account) internal view {
    bytes32 codehash = account.codehash;
    if (codehash == bytes32(0) || !allowed[codehash]) revert UntrustedSponsoredAccount(account);
  }
}
