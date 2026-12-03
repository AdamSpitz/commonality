//SPDX-License-Identifier: MIT
pragma solidity 0.8.33;

import {IAssuranceCondition} from "./IAssuranceCondition.sol";
import {WorkFundingCondition} from "./WorkFundingCondition.sol";

/// @notice Deploys work-funding conditions outside ProjectFactory so that factory stays under EIP-170.
contract ProjectCreationFinalizer {
  function deployWorkCondition(
    address condition,
    address beneficiaryRegistry,
    address factory,
    address recipient,
    bytes32 beneficiaryId,
    uint256 deadline,
    bool thirdParty,
    address ticketProject
  ) external returns (IAssuranceCondition) {
    return new WorkFundingCondition(
      condition, beneficiaryRegistry, factory, recipient, beneficiaryId, deadline, thirdParty, ticketProject
    );
  }
}
