// SPDX-License-Identifier: MIT
pragma solidity 0.8.33;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @notice Keeps part of every transferFrom. Used to prove notes do not credit a nominal amount
///         the contract never received.
contract ShortTransferERC20 is ERC20 {
  constructor() ERC20("Short Transfer", "SHORT") {}

  function mint(address to, uint256 amount) external {
    _mint(to, amount);
  }

  function transferFrom(address from, address to, uint256 value) public override returns (bool) {
    _spendAllowance(from, _msgSender(), value);
    uint256 kept = value / 10;
    if (kept == 0) kept = 1;
    _transfer(from, to, value - kept);
    _burn(from, kept);
    return true;
  }
}
