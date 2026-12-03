//SPDX-License-Identifier: MIT
pragma solidity 0.8.33;

import {FixedControllerAssuranceContract} from "./FixedControllerAssuranceContract.sol";

/// @notice Deploys fixed-controller assurance contracts. DelegatableNotes authorizes
///         this factory on its own so AssuranceContractFactory stays under the size limit.
interface IPaymentTokenRegistry {
    function isAllowed(address token) external view returns (bool);
}

interface IFixedBeneficiaryRegistry {
    function payoutAddress(bytes32 id) external view returns (address);
}

error PaymentTokenNotAllowed(address token);

contract FixedControllerFactory {
    uint256 public constant UNCLAIMED_PROCEEDS_WINDOW = 90 days;
    error InvalidRegistry();
    error InvalidRecipient();
    address public immutable beneficiaryRegistry;
    IPaymentTokenRegistry public immutable paymentTokenRegistry;
    mapping(address => bool) public isDeployedPrimaryMarket;

    constructor(address registry, address tokenRegistry) {
        if (registry == address(0) || tokenRegistry == address(0)) revert InvalidRegistry();
        beneficiaryRegistry = registry;
        paymentTokenRegistry = IPaymentTokenRegistry(tokenRegistry);
    }

    function _requireToken(address paymentToken) private view {
        if (!paymentTokenRegistry.isAllowed(paymentToken)) revert PaymentTokenNotAllowed(paymentToken);
    }

    event FixedControllerAssuranceCreated(address indexed assuranceContract);

    function create(
        address owner,
        address recipient,
        address paymentToken,
        address erc1155Addr,
        string memory projectMetadataCid,
        bytes32 beneficiaryId,
        address registry
    ) external returns (FixedControllerAssuranceContract ac) {
        if (registry != beneficiaryRegistry) revert InvalidRegistry();
        if (beneficiaryId == bytes32(0) || recipient == address(0)
            || IFixedBeneficiaryRegistry(registry).payoutAddress(beneficiaryId) != recipient) revert InvalidRecipient();
        _requireToken(paymentToken);
        ac = new FixedControllerAssuranceContract(
            owner, recipient, paymentToken, erc1155Addr, projectMetadataCid, beneficiaryId, registry,
            UNCLAIMED_PROCEEDS_WINDOW
        );
        isDeployedPrimaryMarket[address(ac)] = true;
        emit FixedControllerAssuranceCreated(address(ac));
    }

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
