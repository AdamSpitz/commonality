//SPDX-License-Identifier: MIT
pragma solidity 0.8.33;

import {FixedControllerAssuranceContract} from "./FixedControllerAssuranceContract.sol";

/// @notice Deploys assurance contracts that pay one fixed wallet (no beneficiary identity). DelegatableNotes authorizes
///         this factory on its own so AssuranceContractFactory stays under the size limit.
interface IPaymentTokenRegistry {
    function isAllowed(address token) external view returns (bool);
}

error PaymentTokenNotAllowed(address token);

contract FixedControllerFactory {
    uint256 public constant UNCLAIMED_PROCEEDS_WINDOW = 90 days;
    error InvalidRegistry();
    IPaymentTokenRegistry public immutable paymentTokenRegistry;
    mapping(address => bool) public isDeployedPrimaryMarket;

    constructor(address tokenRegistry) {
        if (tokenRegistry == address(0)) revert InvalidRegistry();
        paymentTokenRegistry = IPaymentTokenRegistry(tokenRegistry);
    }

    function _requireToken(address paymentToken) private view {
        if (!paymentTokenRegistry.isAllowed(paymentToken)) revert PaymentTokenNotAllowed(paymentToken);
    }

    event FixedControllerAssuranceCreated(address indexed assuranceContract);

    function createDirect(
        address owner,
        address recipient,
        address paymentToken,
        address erc1155Addr,
        string memory projectMetadataCid
    ) external returns (FixedControllerAssuranceContract ac) {
        _requireToken(paymentToken);
        ac = new FixedControllerAssuranceContract(
            owner, recipient, paymentToken, erc1155Addr, projectMetadataCid, bytes32(0), address(0),
            UNCLAIMED_PROCEEDS_WINDOW
        );
        isDeployedPrimaryMarket[address(ac)] = true;
        emit FixedControllerAssuranceCreated(address(ac));
    }
}
