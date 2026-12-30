// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Vault} from "../src/Vault.sol";

interface IBalance {
    function balanceOf(address who) external view returns (uint256);
}

/// @title Probe
/// @notice Never deployed. The app puts this code at a vault's address inside one `eth_call`, to ask: if this vault
///         bought now, what would it get, and what would it get back by selling straight away?
/// @dev    Runs the vault's own code by delegatecall, so fees, transfer taxes and hooks are all included.
contract Probe {
    bytes32 private constant SLOT = keccak256("moat.probe.implementation");

    receive() external payable {}

    /// @return got tokens received. back OKB from selling them all at once, zero when they cannot be sold.
    function probe(address implementation, Vault.Swap memory s) external returns (uint256 got, uint256 back) {
        bytes32 slot = SLOT;
        assembly {
            sstore(slot, implementation)
        }
        uint256 before = IBalance(s.token).balanceOf(address(this));
        (bool ok, bytes memory ret) = implementation.delegatecall(abi.encodeCall(Vault.tradeByVaultKey, (s)));
        if (!ok) {
            assembly {
                revert(add(ret, 32), mload(ret))
            }
        }
        got = IBalance(s.token).balanceOf(address(this)) - before;
        s.buy = false;
        s.amountIn = got;
        s.minOut = 0;
        (ok, ret) = implementation.delegatecall(abi.encodeCall(Vault.tradeByVaultKey, (s)));
        if (ok) back = abi.decode(ret, (uint256));
    }

    /// @dev Pools call back into the vault.
    fallback() external payable {
        bytes32 slot = SLOT;
        assembly {
            calldatacopy(0, 0, calldatasize())
            let ok := delegatecall(gas(), sload(slot), 0, calldatasize(), 0, 0)
            returndatacopy(0, 0, returndatasize())
            switch ok
            case 0 { revert(0, returndatasize()) }
            default { return(0, returndatasize()) }
        }
    }
}
