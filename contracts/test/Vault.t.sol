// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Base} from "./Base.sol";
import {Vault} from "../src/Vault.sol";
import {VaultFactory} from "../src/VaultFactory.sol";
import {IV4Manager} from "../src/Interfaces.sol";
import {ReentrancyGuardTransient} from "@openzeppelin/contracts/utils/ReentrancyGuardTransient.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import "./Mocks.sol";

contract Refuses {
    receive() external payable {
        revert();
    }
}

/// Tries to get back into the vault while receiving a withdrawal.
contract Reenters {
    bytes public data;
    bytes public err;
    bool public ok;

    function set(bytes calldata d) external {
        data = d;
    }

    receive() external payable {
        (ok, err) = msg.sender.call(data);
    }
}

contract VaultTest is Base {
    // ------------------------------------------------------------------ opening

    function test_open() public view {
        assertEq(factory.vaultOf(wallet), address(vault));
        assertEq(factory.predict(wallet), address(vault));
        assertEq(factory.vaultCount(), 1);
        assertEq(factory.vaults(0), address(vault));
        assertEq(vault.owner(), wallet);
        assertEq(vault.keyHash(), keccak256(pk));
        assertEq(vault.backupKeyHash(), keccak256(backup));
        assertEq(hot.balance, 0.01 ether);
        assertEq(address(vault).balance, 20 ether);
        assertEq(vault.remainingToday(), 5 ether);
    }

    function test_open_errors() public {
        address w = makeAddr("second");
        vm.deal(w, 10 ether);
        Vault.Trader memory t = _trader(1 ether, 1 ether);
        bytes memory key = _pk(9);
        bytes32 h = keccak256(key);
        uint256 d = vm.getBlockTimestamp(); // via-IR would read block.timestamp again after a warp
        bytes memory sig = _sig(key, factory.linkDigest(w, h, 0, t, d));

        // Signed for w, sent by somebody else: a copied signature cannot link another wallet.
        vm.prank(thief);
        vm.expectRevert(VaultFactory.BadSignature.selector);
        factory.open(key, sig, 0, t, 0, d);

        vm.startPrank(w);
        vm.expectRevert(VaultFactory.BadTraderGas.selector);
        factory.open{value: 1}(key, sig, 0, t, 2, d);
        vm.expectRevert(VaultFactory.BadSignature.selector);
        factory.open(key, sig, bytes32(uint256(1)), t, 0, d);
        vm.warp(d + 1);
        vm.expectRevert(VaultFactory.Expired.selector);
        factory.open(key, sig, 0, t, 0, d);
        vm.warp(d);

        Vault.Trader memory off;
        bytes memory sigOff = _sig(key, factory.linkDigest(w, h, 0, off, d));
        vm.expectRevert(VaultFactory.BadTraderGas.selector);
        factory.open{value: 1 ether}(key, sigOff, 0, off, 1, d);

        t.key = address(new Refuses());
        bytes memory sigRefuse = _sig(key, factory.linkDigest(w, h, 0, t, d));
        vm.expectRevert(VaultFactory.SendFailed.selector);
        factory.open{value: 1 ether}(key, sigRefuse, 0, t, 1, d);

        // The backup cannot be the same key.
        bytes memory sigSame = _sig(key, factory.linkDigest(w, h, h, off, d));
        vm.expectRevert(Vault.BadKey.selector);
        factory.open(key, sigSame, h, off, 0, d);

        // Opening with trading off and nothing deposited is fine. Twice is not.
        factory.open(key, sigOff, 0, off, 0, d);
        vm.expectRevert(VaultFactory.AlreadyLinked.selector);
        factory.open(key, sigOff, 0, off, 0, d);
        vm.stopPrank();
    }

    function test_factory_fee_checks() public {
        vm.expectRevert(VaultFactory.BadFee.selector);
        new VaultFactory(address(1), address(1), address(1), address(1), feeTo, 101);
        vm.expectRevert(VaultFactory.BadFee.selector);
        new VaultFactory(address(1), address(1), address(1), address(1), address(0), 1);
        new VaultFactory(address(1), address(1), address(1), address(1), address(0), 0);
    }

    function test_initialize_is_closed() public {
        Vault.Trader memory t = _trader(1, 1);
        vm.expectRevert(Vault.NotAllowed.selector);
        vault.initialize(thief, 0, 0, t);
        vm.prank(address(factory));
        vm.expectRevert(Vault.AlreadyOpen.selector);
        vault.initialize(thief, 0, 0, t);
        Vault impl = factory.implementation();
        vm.expectRevert(Vault.NotAllowed.selector);
        impl.initialize(thief, 0, 0, t);
    }

    // ------------------------------------------------------------------ trading

    function _roundTrip(Vault.Swap memory s) internal {
        uint256 start = _okb();
        uint256 out = _trade(s);
        assertEq(token.balanceOf(address(vault)), out);
        assertEq(_okb(), start - 1 ether);
        assertEq(wokb.balanceOf(feeTo), 0.0025 ether);
        assertEq(vault.positions(address(token)).todayCost, 1 ether);
        assertEq(vault.remainingToday(), 4 ether);

        s.buy = false;
        s.amountIn = out;
        uint256 back = _trade(s);
        assertEq(_okb(), start - 1 ether + back);
        assertGt(back, 0.98 ether);
        assertEq(token.balanceOf(address(vault)), 0);
        assertEq(vault.positions(address(token)).today, 0);
        assertEq(vault.remainingToday(), 4 ether);
    }

    function test_v2() public {
        _roundTrip(_swap(Vault.Venue.V2, true, 1 ether));
    }

    function test_v3() public {
        _roundTrip(_swap(Vault.Venue.V3, true, 1 ether));
    }

    function test_v4_native() public {
        _roundTrip(_swap(Vault.Venue.V4, true, 1 ether));
    }

    function test_v4_wrapped() public {
        Vault.Swap memory s = _swap(Vault.Venue.V4, true, 1 ether);
        s.route = _v4Key(false);
        _roundTrip(s);
    }

    /// The token's address can sort before or after WOKB. Cover both.
    function test_both_token_orders() public {
        uint256 seen;
        for (uint256 i; i < 40 && seen != 3; ++i) {
            token = new MockToken();
            uint256 bit = address(token) < address(wokb) ? 1 : 2;
            if (seen & bit != 0) continue;
            seen |= bit;
            _pools(token);
            for (uint256 v; v < 4; ++v) {
                Vault.Swap memory s = _swap(Vault.Venue(v > 2 ? 2 : v), true, 0.1 ether);
                if (v == 3) s.route = _v4Key(false);
                s.amountIn = _trade(s);
                s.buy = false;
                assertGt(_trade(s), 0.098 ether);
            }
        }
        assertEq(seen, 3);
    }

    function test_trade_only_trading_key() public {
        Vault.Swap memory s = _swap(Vault.Venue.V2, true, 1 ether);
        vm.prank(wallet);
        vm.expectRevert(Vault.NotAllowed.selector);
        vault.trade(s);
        vm.prank(thief);
        vm.expectRevert(Vault.NotAllowed.selector);
        vault.trade(s);
        vm.prank(hot);
        vm.expectRevert(Vault.NotAllowed.selector);
        vault.tradeByVaultKey(s);
    }

    function test_trade_expiry_and_deadline() public {
        Vault.Swap memory s = _swap(Vault.Venue.V2, true, 1 ether);
        s.deadline = block.timestamp - 1;
        _tradeFails(s, Vault.Expired.selector);
        vm.warp(block.timestamp + 30 days);
        s.deadline = block.timestamp;
        _trade(s); // the last second of the key's life
        vm.warp(block.timestamp + 1);
        s.deadline = block.timestamp;
        _tradeFails(s, Vault.Expired.selector);
    }

    function test_trade_bad_inputs() public {
        Vault.Swap memory s = _swap(Vault.Venue.V2, true, 0);
        _tradeFails(s, Vault.BadSwap.selector);
        s.amountIn = 1 ether;
        address[3] memory bad = [address(0), address(wokb), address(vault)];
        for (uint256 i; i < 3; ++i) {
            s.token = bad[i];
            _tradeFails(s, Vault.BadSwap.selector);
        }
        s.token = address(new MockToken());
        _tradeFails(s, Vault.NoPool.selector);
        s.venue = Vault.Venue.V3;
        s.route = abi.encode(FEE);
        _tradeFails(s, Vault.NoPool.selector);

        s = _swap(Vault.Venue.V2, true, 1 ether);
        s.minOut = 1 ether;
        _tradeFails(s, Vault.TooLittleOut.selector);

        // Amounts too large for a signed number must not turn into something else.
        Vault.Swap memory big = _swap(Vault.Venue.V3, true, uint256(1) << 255);
        _execFails(pk, Vault.Action.Trade, abi.encode(big), Vault.BadSwap.selector);
    }

    function test_v4_pool_must_be_token_and_okb() public {
        Vault.Swap memory s = _swap(Vault.Venue.V4, true, 1 ether);
        address other = address(new MockToken());
        s.route = abi.encode(IV4Manager.PoolKey(address(0), other, 0, 10, address(0)));
        _tradeFails(s, Vault.BadSwap.selector);
        (address a, address b) = other < address(token) ? (other, address(token)) : (address(token), other);
        s.route = abi.encode(IV4Manager.PoolKey(a, b, 0, 10, address(0)));
        _tradeFails(s, Vault.BadSwap.selector);
        s.route = abi.encode(IV4Manager.PoolKey(address(token), address(0), 0, 10, address(0)));
        _tradeFails(s, Vault.BadSwap.selector);
    }

    function test_activity_and_token_list() public {
        uint256 out = _trade(_swap(Vault.Venue.V3, true, 1 ether));
        uint256 back = _trade(_swap(Vault.Venue.V3, false, out));
        (uint128 volume,, uint32 activeDays, uint32 trades) = vault.activity();
        assertApproxEqAbs(volume, 1 ether + back * 10_000 / 9975, 1);
        assertEq(activeDays, 1);
        assertEq(trades, 2);
        vm.warp(block.timestamp + 1 days);
        _trade(_swap(Vault.Venue.V3, true, 1 ether)); // bought again: listed once
        (,, activeDays, trades) = vault.activity();
        assertEq(activeDays, 2);
        assertEq(trades, 3);
        assertEq(vault.tokenCount(), 1);
        assertEq(vault.tokens(0), address(token));
    }

    // ------------------------------------------------------------------ limits

    function test_limits() public {
        _tradeFails(_swap(Vault.Venue.V2, true, 2 ether + 1), Vault.OverTradeLimit.selector);
        _trade(_swap(Vault.Venue.V2, true, 2 ether));
        _trade(_swap(Vault.Venue.V3, true, 2 ether));
        _tradeFails(_swap(Vault.Venue.V4, true, 1 ether + 1), Vault.OverDailyLimit.selector);
        _trade(_swap(Vault.Venue.V4, true, 1 ether));
        assertEq(vault.remainingToday(), 0);
        _tradeFails(_swap(Vault.Venue.V2, true, 1), Vault.OverDailyLimit.selector);

        vm.warp(block.timestamp + 1 days - 1);
        _tradeFails(_swap(Vault.Venue.V2, true, 1), Vault.OverDailyLimit.selector);
        vm.warp(block.timestamp + 1);
        assertEq(vault.remainingToday(), 5 ether);
        _trade(_swap(Vault.Venue.V2, true, 2 ether));
        assertEq(vault.remainingToday(), 3 ether);
    }

    /// In the first draft a trader who had bought up to the limit could not sell until the next day.
    function test_can_always_sell_what_was_bought_today() public {
        _trade(_swap(Vault.Venue.V3, true, 2 ether));
        _trade(_swap(Vault.Venue.V3, true, 2 ether));
        _trade(_swap(Vault.Venue.V3, true, 1 ether));
        assertEq(vault.remainingToday(), 0);
        uint256 all = token.balanceOf(address(vault));
        assertEq(vault.saleRisk(address(token), all), 0);
        _trade(_swap(Vault.Venue.V3, false, all));
        assertEq(token.balanceOf(address(vault)), 0);
    }

    function test_selling_older_tokens_counts_by_cost() public {
        uint256 out = _trade(_swap(Vault.Venue.V3, true, 2 ether));
        vm.warp(block.timestamp + 1 days);
        assertEq(vault.saleRisk(address(token), out), 2 ether);
        assertEq(vault.saleRisk(address(token), out / 2), 1 ether);
        assertEq(vault.positions(address(token)).today, 0);

        _trade(_swap(Vault.Venue.V3, true, 1 ether)); // today's part, sold first and for free
        _trade(_swap(Vault.Venue.V3, false, out / 2));
        assertEq(vault.remainingToday(), 4 ether);
        _trade(_swap(Vault.Venue.V3, false, out / 2));
        assertEq(vault.remainingToday(), 3 ether);
        _trade(_swap(Vault.Venue.V3, false, out / 2));
        assertEq(vault.remainingToday(), 2 ether);
        assertEq(token.balanceOf(address(vault)), 0);
        _tradeFails(_swap(Vault.Venue.V3, false, 1), Vault.NotBoughtHere.selector);
    }

    /// A thief buys today at an absurd price, hoping the extra "cost" lets older tokens out for free.
    function test_overpriced_buy_does_not_free_older_tokens() public {
        uint256 old = _trade(_swap(Vault.Venue.V3, true, 2 ether));
        vm.warp(block.timestamp + 1 days);
        pool.setRate(address(wokb), 1, 1e12);
        _trade(_swap(Vault.Venue.V3, true, 2 ether));
        _trade(_swap(Vault.Venue.V3, true, 2 ether));
        assertEq(vault.remainingToday(), 1 ether);
        assertGe(vault.saleRisk(address(token), old), 1.99 ether);
        _tradeFails(_swap(Vault.Venue.V3, false, old), Vault.OverDailyLimit.selector);
    }

    function test_deposited_tokens_need_the_vault_key() public {
        token.mint(address(vault), 5 ether);
        _tradeFails(_swap(Vault.Venue.V3, false, 1), Vault.NotBoughtHere.selector);
        _exec(pk, Vault.Action.Trade, abi.encode(_swap(Vault.Venue.V3, false, 5 ether)));
        assertEq(token.balanceOf(address(vault)), 0);
    }

    function test_vault_key_trades_above_limits_and_counts_as_older() public {
        _exec(pk, Vault.Action.Trade, abi.encode(_swap(Vault.Venue.V3, true, 10 ether)));
        assertEq(vault.remainingToday(), 5 ether);
        Vault.Position memory p = vault.positions(address(token));
        assertEq(p.today, 0);
        assertEq(p.cost, 10 ether);
        _tradeFails(_swap(Vault.Venue.V3, false, p.bought), Vault.OverTradeLimit.selector);
        _trade(_swap(Vault.Venue.V3, false, p.bought / 10));
        assertEq(vault.remainingToday(), 4 ether);
    }

    function test_new_limits_keep_what_was_used() public {
        _trade(_swap(Vault.Venue.V3, true, 2 ether));
        _exec(pk, Vault.Action.SetTrader, abi.encode(_trader(1 ether, 1 ether)));
        assertEq(vault.remainingToday(), 0);
        _tradeFails(_swap(Vault.Venue.V3, true, 1), Vault.OverDailyLimit.selector);
        _exec(pk, Vault.Action.SetTrader, abi.encode(_trader(3 ether, 6 ether)));
        assertEq(vault.remainingToday(), 4 ether);
        _trade(_swap(Vault.Venue.V3, true, 3 ether));
    }

    // ------------------------------------------------------------------ pools that stop early or lie

    function test_partial_fill_counts_what_was_spent() public {
        pool.setTricks(0.5 ether, 0, false);
        uint256 start = _okb();
        _trade(_swap(Vault.Venue.V3, true, 1 ether));
        uint256 spent = start - _okb();
        assertEq(vault.positions(address(token)).todayCost, spent);
        assertApproxEqAbs(spent, 0.5 ether * 10_000 / uint256(9975), 1);
        assertApproxEqAbs(wokb.balanceOf(feeTo), spent * 25 / 10_000, 1);

        // Selling: tokens that stay in the vault stay sellable.
        pool.setTricks(type(uint256).max, 0, false);
        _trade(_swap(Vault.Venue.V3, true, 1 ether));
        uint256 held = token.balanceOf(address(vault));
        pool.setTricks(0.5 ether, 0, false);
        _trade(_swap(Vault.Venue.V3, false, held));
        assertEq(token.balanceOf(address(vault)), held - 0.5 ether);
        assertEq(vault.positions(address(token)).today, held - 0.5 ether);
    }

    function test_v3_pool_cannot_overcharge() public {
        pool.setTricks(type(uint256).max, 1, false);
        _tradeFails(_swap(Vault.Venue.V3, true, 1 ether), Vault.BadSwap.selector);
        pool.setTricks(type(uint256).max, 0, true); // asks to be paid twice
        _tradeFails(_swap(Vault.Venue.V3, true, 1 ether), Vault.BadSwap.selector);
        _exec(pk, Vault.Action.Trade, abi.encode(_swap(Vault.Venue.V2, true, 1 ether)));
        _tradeFails(_swap(Vault.Venue.V3, false, 0.1 ether), Vault.BadSwap.selector);
    }

    function test_callbacks_are_closed() public {
        bytes memory data = abi.encode(address(wokb), uint256(1 ether));
        vm.prank(address(pool));
        vm.expectRevert(Vault.NotAllowed.selector);
        vault.uniswapV3SwapCallback(1, 0, data);
        _trade(_swap(Vault.Venue.V3, true, 1 ether));
        vm.prank(address(pool)); // still closed after a swap
        vm.expectRevert(Vault.NotAllowed.selector);
        vault.uniswapV3SwapCallback(1, 0, data);
        vm.prank(address(0));
        vm.expectRevert(Vault.NotAllowed.selector);
        vault.uniswapV3SwapCallback(1, 0, data);
        vm.prank(thief);
        vm.expectRevert(Vault.NotAllowed.selector);
        vault.unlockCallback("");
    }

    function test_v4_hooks_that_change_amounts() public {
        Vault.Swap memory s = _swap(Vault.Venue.V4, true, 1 ether);
        v4.setHook(-1, 0); // charge more than was offered
        _tradeFails(s, Vault.BadSwap.selector);
        v4.setHook(0, -2 ether); // give nothing and ask for tokens too
        _tradeFails(s, Vault.BadSwap.selector);
        v4.setHook(2 ether, 0); // claim to owe us the input
        _tradeFails(s, Vault.BadSwap.selector);
        v4.setHook(0, -0.5 ether); // take a cut: allowed, and minOut is the protection
        s.minOut = 0.9 ether;
        _tradeFails(s, Vault.TooLittleOut.selector);
        s.minOut = 0.49 ether;
        assertApproxEqAbs(_trade(s), 0.4975 ether, 1);
        v4.setHook(0.4 ether, 0); // charge less: only what was taken is counted, the rest is wrapped again
        s.minOut = 0;
        uint256 start = _okb();
        uint256 cost = vault.positions(address(token)).todayCost;
        _trade(s);
        assertEq(vault.positions(address(token)).todayCost - cost, start - _okb());
        assertEq(address(vault).balance, 0);
    }

    // ------------------------------------------------------------------ hostile tokens

    function test_tax_tokens() public {
        token.setTax(500, 0);
        for (uint256 v; v < 3; ++v) {
            if (v == 1) continue; // a real v3 pool refuses tokens that arrive short
            uint256 out = _trade(_swap(Vault.Venue(v), true, 1 ether));
            assertEq(out, token.balanceOf(address(vault)));
            assertLt(out, 0.95 ether);
            if (v == 0) assertGt(_trade(_swap(Vault.Venue(v), false, out)), 0.88 ether);
        }
        // v4 notices the shortfall itself, so nothing is lost.
        uint256 held = token.balanceOf(address(vault));
        vm.prank(hot);
        vm.expectRevert("CurrencyNotSettled");
        vault.trade(_swap(Vault.Venue.V4, false, held));
    }

    function test_token_that_takes_extra() public {
        _trade(_swap(Vault.Venue.V2, true, 1 ether));
        _trade(_swap(Vault.Venue.V2, true, 1 ether));
        token.setTax(0, 100);
        _tradeFails(_swap(Vault.Venue.V2, false, 1 ether), Vault.BadSwap.selector);
    }

    function test_token_that_returns_false() public {
        _trade(_swap(Vault.Venue.V2, true, 1 ether));
        token.setReturns(true, false);
        vm.prank(hot);
        vm.expectRevert(abi.encodeWithSelector(SafeERC20.SafeERC20FailedOperation.selector, address(token)));
        vault.trade(_swap(Vault.Venue.V2, false, 0.5 ether));
        _tradeFails(_swap(Vault.Venue.V2, true, 0.5 ether), Vault.TooLittleOut.selector);
        // It cannot trap anything else.
        _withdraw(address(0), safe, type(uint256).max);
        assertGt(safe.balance, 18.9 ether);
    }

    function test_token_that_returns_nothing() public {
        _trade(_swap(Vault.Venue.V2, true, 1 ether));
        token.setReturns(false, true);
        _trade(_swap(Vault.Venue.V2, false, 0.5 ether));
        _withdraw(address(token), safe, type(uint256).max);
        assertGt(token.balanceOf(safe), 0.4 ether);
    }

    function test_token_that_calls_back() public {
        // It even holds the trading key, so only the guard stands in its way.
        Vault.Trader memory t = _trader(2 ether, 5 ether);
        Vault.Swap memory s = _swap(Vault.Venue.V2, true, 1 ether);
        _trade(s);
        token.setCall(address(vault), abi.encodeCall(Vault.trade, (s)));
        t.key = address(token);
        _exec(pk, Vault.Action.SetTrader, abi.encode(t));
        s.buy = false;
        s.amountIn = 0.5 ether;
        vm.prank(address(token));
        vault.trade(s);
        assertFalse(token.lastCallOk());
        assertEq(
            bytes4(token.lastCallError()), ReentrancyGuardTransient.ReentrancyGuardReentrantCall.selector
        );
        // Asking for a second payment from inside a v3 swap.
        token.setCall(
            address(vault),
            abi.encodeCall(Vault.uniswapV3SwapCallback, (1 ether, 0, abi.encode(address(wokb), 1 ether)))
        );
        s.venue = Vault.Venue.V3;
        s.route = abi.encode(FEE);
        s.amountIn = 0.1 ether;
        vm.prank(address(token));
        vault.trade(s);
        assertFalse(token.lastCallOk());
        assertEq(bytes4(token.lastCallError()), Vault.NotAllowed.selector);
    }

    // ------------------------------------------------------------------ freezing

    function test_freeze() public {
        vm.prank(thief);
        vm.expectRevert(Vault.NotAllowed.selector);
        vault.freeze();
        vm.prank(wallet);
        vault.freeze();
        _tradeFails(_swap(Vault.Venue.V2, true, 1), Vault.NotAllowed.selector);
        assertEq(vault.remainingToday(), 0);
        vm.prank(hot);
        vm.expectRevert(Vault.NotAllowed.selector);
        vault.freeze();
        _exec(pk, Vault.Action.SetTrader, abi.encode(_trader(1 ether, 1 ether)));
        _trade(_swap(Vault.Venue.V2, true, 1 ether));
        vm.prank(hot);
        vault.freeze();
        _withdraw(address(0), safe, 1 ether); // freezing never blocks withdrawals
        assertEq(safe.balance, 1 ether);
    }

    // ------------------------------------------------------------------ withdrawing

    function test_withdraw() public {
        _withdraw(address(0), safe, 3 ether);
        assertEq(safe.balance, 3 ether);
        _trade(_swap(Vault.Venue.V3, true, 2 ether)); // wraps the rest
        vm.deal(address(vault), 1 ether);
        _withdraw(address(0), safe, 4 ether); // partly native, partly wrapped
        assertEq(safe.balance, 7 ether);
        _withdraw(address(wokb), safe, 1 ether);
        assertEq(wokb.balanceOf(safe), 1 ether);

        uint256 held = token.balanceOf(address(vault));
        _withdraw(address(token), safe, held / 2);
        assertEq(vault.positions(address(token)).today, held - held / 2);
        _withdraw(address(token), safe, type(uint256).max);
        assertEq(token.balanceOf(safe), held);
        assertEq(vault.positions(address(token)).today, 0);

        uint256 rest = _okb();
        _withdraw(address(0), safe, type(uint256).max);
        assertEq(safe.balance, 7 ether + rest);
        assertEq(_okb(), 0);
    }

    function test_withdraw_errors() public {
        _execFails(pk, Vault.Action.Withdraw, abi.encode(address(0), address(0), 1), Vault.NotAllowed.selector);
        _execFails(pk, Vault.Action.Withdraw, abi.encode(address(0), vault, 1), Vault.NotAllowed.selector);
        address refuses = address(new Refuses());
        _execFails(pk, Vault.Action.Withdraw, abi.encode(address(0), refuses, 1), Vault.SendFailed.selector);
    }

    /// The thief trades just before the withdrawal lands. "Everything" still works with the same signature.
    function test_thief_cannot_block_a_full_withdrawal() public {
        bytes memory data = abi.encode(address(0), safe, type(uint256).max);
        bytes memory sig = _sig(pk, vault.actionDigest(Vault.Action.Withdraw, data, block.timestamp));
        _trade(_swap(Vault.Venue.V2, true, 1000));
        vault.execute(Vault.Action.Withdraw, data, block.timestamp, pk, sig);
        assertEq(safe.balance, 20 ether - 1000);
    }

    function test_withdraw_cannot_be_reentered() public {
        Reenters r = new Reenters();
        bytes memory data = abi.encode(address(0), address(r), 1 ether);
        bytes memory again = abi.encode(address(0), address(r), 2 ether);
        // The inner call is correctly signed for the next nonce, so only the guard can stop it.
        uint256 slotNonce = vault.nonce();
        bytes32 next = keccak256(
            abi.encode(
                vault.ACTION_TYPEHASH(), block.chainid, vault, slotNonce + 1, block.timestamp, uint8(0), keccak256(again)
            )
        );
        r.set(abi.encodeCall(Vault.execute, (Vault.Action.Withdraw, again, block.timestamp, pk, _sig(pk, next))));
        _exec(pk, Vault.Action.Withdraw, data);
        assertFalse(r.ok());
        assertEq(bytes4(r.err()), ReentrancyGuardTransient.ReentrancyGuardReentrantCall.selector);
        assertEq(address(r).balance, 1 ether);
    }

    // ------------------------------------------------------------------ vault key signatures

    function test_signature_covers_everything() public {
        bytes memory data = abi.encode(address(0), safe, 1 ether);
        uint256 d = vm.getBlockTimestamp(); // via-IR would read block.timestamp again after a warp
        bytes memory sig = _sig(pk, vault.actionDigest(Vault.Action.Withdraw, data, d));

        bytes memory redirected = abi.encode(address(0), thief, 1 ether);
        vm.expectRevert(Vault.BadSignature.selector);
        vault.execute(Vault.Action.Withdraw, redirected, d, pk, sig);
        vm.expectRevert(Vault.BadSignature.selector);
        vault.execute(Vault.Action.SetBackup, data, d, pk, sig);
        vm.expectRevert(Vault.BadSignature.selector);
        vault.execute(Vault.Action.Withdraw, data, d + 1, pk, sig);
        vm.expectRevert(Vault.BadSignature.selector);
        vault.execute(Vault.Action.Withdraw, data, d, pk, bytes.concat(sig, hex"00"));
        vm.expectRevert(Vault.BadSignature.selector);
        vault.execute(Vault.Action.Withdraw, data, d, pk, "");
        bytes memory thiefKey = _pk(666);
        bytes memory thiefSig = _sig(thiefKey, vault.actionDigest(Vault.Action.Withdraw, data, d));
        vm.expectRevert(Vault.BadKey.selector);
        vault.execute(Vault.Action.Withdraw, data, d, thiefKey, thiefSig);

        vm.chainId(1);
        vm.expectRevert(Vault.BadSignature.selector);
        vault.execute(Vault.Action.Withdraw, data, d, pk, sig);
        vm.chainId(31337);

        vm.warp(d + 1);
        vm.expectRevert(Vault.Expired.selector);
        vault.execute(Vault.Action.Withdraw, data, d, pk, sig);
        vm.warp(d);

        vm.prank(thief); // anybody may send it, and it still goes where it was signed for
        vault.execute(Vault.Action.Withdraw, data, d, pk, sig);
        assertEq(safe.balance, 1 ether);
        vm.expectRevert(Vault.BadSignature.selector); // replay
        vault.execute(Vault.Action.Withdraw, data, d, pk, sig);
    }

    function test_signature_for_one_vault_fails_on_another() public {
        address w = makeAddr("second");
        vm.deal(w, 5 ether);
        Vault mine = vault;
        vault = _open(w, pk, 0, _trader(1 ether, 1 ether), 0, 5 ether); // same key, other vault
        bytes memory data = abi.encode(address(0), safe, 1 ether);
        bytes memory sig = _sig(pk, mine.actionDigest(Vault.Action.Withdraw, data, block.timestamp));
        vm.expectRevert(Vault.BadSignature.selector);
        vault.execute(Vault.Action.Withdraw, data, block.timestamp, pk, sig);
    }

    /// On a chain without X Layer's verifier the call returns nothing. That must never read as valid.
    function test_no_verifier_means_invalid() public {
        bytes memory data = abi.encode(address(0), safe, 1 ether);
        bytes memory sig = _sig(pk, vault.actionDigest(Vault.Action.Withdraw, data, block.timestamp));
        vm.etch(VERIFIER, "");
        vm.expectRevert(Vault.BadSignature.selector);
        vault.execute(Vault.Action.Withdraw, data, block.timestamp, pk, sig);
    }

    function test_unknown_action_reverts() public {
        bytes memory call = abi.encodeCall(Vault.execute, (Vault.Action.Trade, "", block.timestamp, pk, ""));
        call[35] = 0x05;
        (bool ok,) = address(vault).call(call);
        assertFalse(ok);
    }

    // ------------------------------------------------------------------ changing keys

    function _rotation(bytes memory next, bytes memory signer) internal view returns (bytes memory) {
        return abi.encode(next, _sig(signer, vault.keyProofDigest(keccak256(next))));
    }

    function test_rotate_key() public {
        bytes memory next = _pk(3);
        _execFails(pk, Vault.Action.RotateKey, _rotation(next, _pk(4)), Vault.BadSignature.selector);
        _execFails(pk, Vault.Action.RotateKey, _rotation(backup, backup), Vault.BadKey.selector);
        _exec(pk, Vault.Action.RotateKey, _rotation(next, next));
        assertEq(vault.keyHash(), keccak256(next));
        assertEq(factory.keyOf(wallet), keccak256(next));
        _execFails(pk, Vault.Action.Withdraw, abi.encode(address(0), safe, 1), Vault.BadKey.selector);
        pk = next;
        _withdraw(address(0), safe, 1);
    }

    function test_set_backup() public {
        _execFails(pk, Vault.Action.SetBackup, abi.encode(keccak256(pk)), Vault.BadKey.selector);
        _exec(pk, Vault.Action.SetBackup, abi.encode(keccak256(_pk(5))));
        assertEq(vault.backupKeyHash(), keccak256(_pk(5)));
        _exec(pk, Vault.Action.SetBackup, abi.encode(bytes32(0)));
        assertEq(vault.backupKeyHash(), 0);
    }

    // ------------------------------------------------------------------ recovery

    function _start() internal {
        bytes memory sig = _sig(backup, vault.recoveryDigest(block.timestamp));
        vault.startRecovery(block.timestamp, backup, sig);
    }

    function test_recovery() public {
        vm.expectRevert(Vault.TooEarly.selector);
        vault.finishRecovery();
        _start();
        vm.warp(block.timestamp + 2 days - 1);
        vm.expectRevert(Vault.TooEarly.selector);
        vault.finishRecovery();
        vm.warp(block.timestamp + 1);
        vault.finishRecovery();
        assertEq(vault.keyHash(), keccak256(backup));
        assertEq(vault.backupKeyHash(), 0);
        assertEq(vault.recoveryReadyAt(), 0);
        _tradeFails(_swap(Vault.Venue.V2, true, 1), Vault.NotAllowed.selector);
        _execFails(pk, Vault.Action.Withdraw, abi.encode(address(0), safe, 1), Vault.BadKey.selector);
        pk = backup;
        _withdraw(address(0), safe, 20 ether);
        vm.expectRevert(Vault.TooEarly.selector);
        vault.finishRecovery();
    }

    function test_recovery_errors() public {
        uint256 d = vm.getBlockTimestamp(); // via-IR would read block.timestamp again after a warp
        bytes memory sig = _sig(backup, vault.recoveryDigest(d));
        bytes memory wrong = _sig(pk, vault.recoveryDigest(d));
        vm.expectRevert(Vault.BadKey.selector);
        vault.startRecovery(d, pk, wrong);
        vm.expectRevert(Vault.BadSignature.selector);
        vault.startRecovery(d, backup, wrong);
        vm.warp(d + 1);
        vm.expectRevert(Vault.Expired.selector);
        vault.startRecovery(d, backup, sig);
        vm.warp(d);
        vault.startRecovery(d, backup, sig);
        vm.expectRevert(Vault.AlreadyStarted.selector);
        vault.startRecovery(d, backup, sig);
        _withdraw(address(0), safe, 1); // using the vault key stops it
        assertEq(vault.recoveryReadyAt(), 0);
        vm.expectRevert(Vault.BadSignature.selector); // and the old request cannot be replayed
        vault.startRecovery(d, backup, sig);
    }

    /// In the first draft a stolen backup key could cancel any withdrawal by getting in just before it.
    function test_backup_key_cannot_block_the_vault_key() public {
        bytes memory data = abi.encode(address(0), safe, 1 ether);
        bytes memory sig = _sig(pk, vault.actionDigest(Vault.Action.Withdraw, data, block.timestamp));
        _start();
        vault.execute(Vault.Action.Withdraw, data, block.timestamp, pk, sig);
        assertEq(safe.balance, 1 ether);
    }

    /// In the first draft this left one key as both vault key and backup.
    function test_cannot_rotate_to_the_backup_during_recovery() public {
        _start();
        _execFails(pk, Vault.Action.RotateKey, _rotation(backup, backup), Vault.BadKey.selector);
    }

    // ------------------------------------------------------------------ other apps

    function test_other_apps() public {
        address app = makeAddr("app");
        bytes32 digest = keccak256("log in");
        bytes memory sig = _sig(pk, factory.appDigest(wallet, app, digest));
        assertTrue(factory.isAuthorized(wallet, app, digest, pk, sig));
        assertFalse(factory.isAuthorized(wallet, thief, digest, pk, sig));
        assertFalse(factory.isAuthorized(wallet, app, keccak256("other"), pk, sig));
        assertFalse(factory.isAuthorized(thief, app, digest, pk, sig));
        assertFalse(factory.isAuthorized(wallet, app, digest, _pk(9), sig));
        assertEq(factory.keyOf(thief), 0);
        // An approval for an app is not an instruction to the vault.
        vm.expectRevert(Vault.BadSignature.selector);
        vault.execute(Vault.Action.Withdraw, abi.encode(address(0), app, 1), block.timestamp, pk, sig);
    }
}
