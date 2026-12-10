//SPDX-License-Identifier: MIT
pragma solidity 0.8.33;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Guardable} from "./Guardable.sol";

error TokenNotAllowed(address token);
error InvalidTokenAddress();

/// @notice Owner-managed allowlist of settlement tokens. One shared source for factories and the UI.
/// @dev Allowing a token installs trust, so it stays owner-only (timelocked). Disallowing one
///      only withdraws trust, so the guardian can do it immediately.
contract PaymentTokenRegistry is Guardable {
    mapping(address token => bool allowed) public isAllowed;
    mapping(address token => bool listed) private _listed;
    address[] private _tokens;

    event TokenAllowed(address indexed token);
    event TokenDisallowed(address indexed token);

    constructor(address owner) Ownable(owner) {}

    function allow(address token) external onlyOwner {
        if (token == address(0)) revert InvalidTokenAddress();
        if (isAllowed[token]) return;
        isAllowed[token] = true;
        if (!_listed[token]) {
            _listed[token] = true;
            _tokens.push(token);
        }
        emit TokenAllowed(token);
    }

    function disallow(address token) external onlyOwnerOrGuardian {
        if (!isAllowed[token]) return;
        isAllowed[token] = false;
        emit TokenDisallowed(token);
    }

    function requireAllowed(address token) external view {
        if (!isAllowed[token]) revert TokenNotAllowed(token);
    }

    function tokenCount() external view returns (uint256) {
        return _tokens.length;
    }

    /// @notice Every token ever allowed, including ones later disallowed. Check `isAllowed`.
    function tokenAt(uint256 index) external view returns (address) {
        return _tokens[index];
    }
}
