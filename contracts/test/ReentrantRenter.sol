// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {RentalEscrow} from "../RentalEscrow.sol";

contract ReentrantRenter {
    RentalEscrow private immutable _escrow;
    bool public acceptsEther = true;
    bool public reentrySucceeded;
    uint256 public attempts;

    constructor(RentalEscrow escrow) {
        _escrow = escrow;
    }

    function requestAndCancel(uint256 itemId, uint16 rentalDays) external payable {
        uint256 rentalId = _escrow.requestRental{value: msg.value}(itemId, rentalDays);
        _escrow.cancelRequest(rentalId);
    }

    function setAcceptsEther(bool value) external {
        acceptsEther = value;
    }

    function withdraw() external {
        _escrow.withdraw();
    }

    receive() external payable {
        require(acceptsEther, "ETH rejected");
        attempts++;
        try _escrow.withdraw() {
            reentrySucceeded = true;
        } catch {}
    }
}
