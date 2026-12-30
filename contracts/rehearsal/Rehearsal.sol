// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {VaultFactory} from "../src/VaultFactory.sol";

/// @dev Plays one person or program in the rehearsal.
contract Actor {
    receive() external payable {}

    function go(address to, uint256 value, bytes calldata data) external returns (bool ok, bytes memory ret) {
        return to.call{value: value}(data);
    }
}

/// @title Rehearsal
/// @notice Never deployed. tools/rehearse.mjs places this code at an unused address inside one `eth_call`, so the real
///         contracts run against live X Layer state and its real ML-DSA verifier without spending anything.
contract Rehearsal {
    struct Call {
        uint8 actor;
        address to;
        uint256 value;
        bytes data;
        /// When set, the word of `data` at `patchAt` becomes the vault's balance of this token.
        address patchToken;
        uint256 patchAt;
    }

    struct Result {
        bool ok;
        uint256 gas;
        bytes ret;
    }

    struct Setup {
        address wokb;
        address v2;
        address v3;
        address v4;
        address feeTo;
        uint256 feeBps;
        uint256 actors;
        address wallet;
        address vault;
    }

    function run(Setup calldata s, Call[] calldata calls) external returns (Result[] memory r) {
        Actor[] memory actors = new Actor[](s.actors);
        for (uint256 i; i < s.actors; ++i) {
            actors[i] = new Actor();
        }
        VaultFactory f = new VaultFactory(s.wokb, s.v2, s.v3, s.v4, s.feeTo, s.feeBps);
        require(f.predict(s.wallet) == s.vault && address(actors[0]) == s.wallet, "addresses");
        payable(s.wallet).transfer(address(this).balance);

        r = new Result[](calls.length);
        for (uint256 i; i < calls.length; ++i) {
            Call memory c = calls[i];
            bytes memory data = c.data;
            if (c.patchToken != address(0)) {
                (, bytes memory b) = c.patchToken.call(abi.encodeWithSignature("balanceOf(address)", s.vault));
                uint256 at = c.patchAt + 32;
                assembly {
                    mstore(add(data, at), mload(add(b, 32)))
                }
            }
            uint256 g = gasleft();
            (r[i].ok, r[i].ret) = actors[c.actor].go(c.to, c.value, data);
            r[i].gas = g - gasleft();
        }
    }
}
