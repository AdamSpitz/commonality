//SPDX-License-Identifier: MIT
pragma solidity 0.8.33;

import {IdentityHeldProceeds} from "./IdentityHeldProceeds.sol";

/**
 * @notice A LazyGiving assurance contract whose successful proceeds stay here
 *         until the named beneficiary claims or refuses them.
 */
contract BeneficiaryAssuranceContract is IdentityHeldProceeds {
    constructor(
        address owner,
        address paymentToken,
        address erc1155Addr,
        string memory projectMetadataCid,
        bytes32 _beneficiaryId,
        address registry,
        uint256 unclaimedWindow
    ) IdentityHeldProceeds(owner, paymentToken, erc1155Addr, projectMetadataCid, registry, _beneficiaryId, address(0), unclaimedWindow, false) {}

    /// @notice The locker, which is this contract, not the person who will be paid.
    ///         Claim looks up the named person's current payout address. That address is often
    ///         unknown at creation and can change. Do not treat this view as the payee, and do
    ///         not expect it to match `claim()`'s destination. Contributions enter only through
    ///         buy, which credits `pot`. Tokens sent here directly are not contributions and are
    ///         ignored on purpose; a sweep would turn an accidental transfer into claimable proceeds.
    function recipient() external view returns (address) {
        return _recipient;
    }
}
