// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

/// @title RoundTrip
/// @notice Never deployed. The app puts this code at a wallet and at its vault inside one `eth_call`, to ask: if this
///         wallet sends its tokens to the vault, do they arrive, and can they leave again?
contract RoundTrip {
    using SafeERC20 for IERC20;

    /// @return got tokens that reach the vault. back tokens that reach the wallet again, zero when they can't leave.
    function go(IERC20 token, address vault, uint256 amount) external returns (uint256 got, uint256 back) {
        uint256 before = token.balanceOf(vault);
        token.safeTransfer(vault, amount);
        got = token.balanceOf(vault) - before;
        before = token.balanceOf(address(this));
        try RoundTrip(vault).give(token, address(this), got) {
            back = token.balanceOf(address(this)) - before;
        } catch {}
    }

    /// @dev What the vault does when its key signs a withdrawal.
    function give(IERC20 token, address to, uint256 amount) external {
        token.safeTransfer(to, amount);
    }
}
