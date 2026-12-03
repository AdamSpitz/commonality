//SPDX-License-Identifier: MIT
pragma solidity 0.8.33;

import {IdentityHeldProceeds} from "../individual-projects/IdentityHeldProceeds.sol";

error OnlyProspectiveRoundFactory();
error InvalidMaterializedContentTokens();
error MaterializedContentTokensAlreadySet();

/** Assurance market carrying the channel and one-time materialization link for a prospective round. */
contract ProspectiveContentAssuranceContract is IdentityHeldProceeds {
    address public immutable prospectiveRoundFactory;
    bytes32 public immutable channelId;
    address public materializedContentTokens;

    event MaterializedContentTokensSet(address indexed tokenContract);

    constructor(
        address owner,
        address registry,
        address paymentToken,
        address erc1155Address,
        string memory metadataCid,
        bytes32 _channelId
    ) IdentityHeldProceeds(owner, paymentToken, erc1155Address, metadataCid, registry, _channelId, address(0), 90 days, false) {
        prospectiveRoundFactory = owner;
        channelId = _channelId;
    }

    function setMaterializedContentTokens(address tokenContract) external {
        if (msg.sender != prospectiveRoundFactory) revert OnlyProspectiveRoundFactory();
        if (tokenContract == address(0)) revert InvalidMaterializedContentTokens();
        if (materializedContentTokens != address(0)) revert MaterializedContentTokensAlreadySet();
        materializedContentTokens = tokenContract;
        emit MaterializedContentTokensSet(tokenContract);
    }
}
