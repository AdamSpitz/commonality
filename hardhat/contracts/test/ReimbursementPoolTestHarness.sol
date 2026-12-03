// SPDX-License-Identifier: MIT
pragma solidity 0.8.33;

import {MultiERC1155AssuranceContract} from "../individual-projects/AssuranceContracts.sol";

/// @notice Test-only fault injection for an unreachable backing-invariant failure.
contract ReimbursementPoolTestHarness is MultiERC1155AssuranceContract {
    constructor(address owner, address recipient, address token, address receipts, string memory metadata)
        MultiERC1155AssuranceContract(owner, recipient, token, receipts, metadata) {}

    function setPotForTest(uint256 amount) external { pot = amount; }
}
