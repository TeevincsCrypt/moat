// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Base} from "./Base.sol";
import {Test} from "forge-std/Test.sol";
import {Vault} from "../src/Vault.sol";
import "./Mocks.sol";

/// A thief who holds the trading key, controls every price and tries everything.
/// One token is worth one OKB. The thief's prices are never better than that, only worse.
contract Thief is Test {
    Vault vault;
    MockToken token;
    MockWOKB wokb;
    MockV3Pool pool;
    address hot;
    uint256 limit;

    uint256 public windowValue; // what the vault was worth when this window began
    uint256 public worstLoss;
    uint256 public buys;
    uint256 public sells;
    bool public stolen;

    constructor(Vault v, MockToken t, MockWOKB w, MockV3Pool p, address hot_, uint256 limit_) {
        (vault, token, wokb, pool, hot, limit) = (v, t, w, p, hot_, limit_);
        windowValue = value();
    }

    function value() public view returns (uint256) {
        return address(vault).balance + wokb.balanceOf(address(vault)) + token.balanceOf(address(vault));
    }

    function _try(bool buy, uint256 amount, uint256 price) private {
        pool.setRate(buy ? address(wokb) : address(token), bound(price, 0, 1e18), 1e18);
        if (block.timestamp >= vault.windowStart() + 1 days) windowValue = value();
        vm.prank(hot);
        try vault.trade(
            Vault.Swap(Vault.Venue.V3, buy, address(token), amount, 0, block.timestamp, abi.encode(uint24(3000)))
        ) {
            buy ? ++buys : ++sells;
        } catch {}
        uint256 v = value();
        if (v < windowValue && windowValue - v > worstLoss) worstLoss = windowValue - v;
    }

    function buyBadly(uint256 amount, uint256 price) external {
        _try(true, bound(amount, 1, 2.5 ether), price);
    }

    function sellBadly(uint256 amount, uint256 price) external {
        Vault.Position memory p = vault.positions(address(token));
        _try(false, bound(amount, 1, p.bought + p.today + 1), price);
    }

    function sellAll(uint256 price) external {
        Vault.Position memory p = vault.positions(address(token));
        _try(false, p.today > 0 ? p.today : p.bought, price);
    }

    function wait_(uint256 time) external {
        vm.warp(block.timestamp + bound(time, 1 minutes, 1 days));
    }

    /// Every other door, with whatever data.
    function pokeAround(uint8 which, bytes calldata junk, uint256 n) external {
        bytes[7] memory calls = [
            abi.encodeCall(Vault.execute, (Vault.Action.Withdraw, abi.encode(0, hot, n), block.timestamp, junk, junk)),
            abi.encodeCall(Vault.startRecovery, (block.timestamp, junk, junk)),
            abi.encodeCall(Vault.finishRecovery, ()),
            abi.encodeCall(Vault.unlockCallback, (junk)),
            abi.encodeCall(Vault.uniswapV3SwapCallback, (int256(n), 0, abi.encode(address(wokb), n))),
            abi.encodeCall(Vault.initialize, (hot, bytes32(n), 0, Vault.Trader(hot, type(uint64).max, 1, 1))),
            abi.encodeCall(
                Vault.tradeByVaultKey,
                (Vault.Swap(Vault.Venue.V3, true, address(token), n, 0, block.timestamp, abi.encode(uint24(3000))))
            )
        ];
        vm.prank(hot);
        (bool ok,) = address(vault).call(calls[which % 7]);
        if (ok) stolen = true;
    }
}

contract FuzzTest is Base {
    Thief thiefBot;
    uint256 supply;

    function setUp() public override {
        super.setUp();
        // The owner already holds tokens, bought at a fair price with the vault key.
        _exec(pk, Vault.Action.Trade, abi.encode(_swap(Vault.Venue.V3, true, 8 ether)));
        thiefBot = new Thief(vault, token, wokb, pool, hot, 5 ether);
        targetContract(address(thiefBot));
    }

    /// Whatever the order of calls, one window never costs more than the daily limit.
    function invariant_loss_per_window_is_capped() public view {
        assertLe(thiefBot.worstLoss(), 5 ether + 100); // 100 wei of rounding
        assertLe(vault.windowUsed(), 5 ether);
    }

    /// Money only ever goes to the pool and the fee address.
    function invariant_nothing_leaves_except_through_swaps() public view {
        assertFalse(thiefBot.stolen());
        assertEq(hot.balance, 0.01 ether);
        assertEq(wokb.balanceOf(hot) + token.balanceOf(hot), 0);
        assertEq(
            address(vault).balance + wokb.balanceOf(address(vault)) + wokb.balanceOf(address(pool))
                + wokb.balanceOf(feeTo),
            1020 ether
        );
        assertEq(token.balanceOf(address(vault)) + token.balanceOf(address(pool)), 1000 ether);
    }

    /// The key hierarchy never moves without the vault key.
    function invariant_keys_and_nonce_unchanged() public view {
        assertEq(vault.keyHash(), keccak256(pk));
        assertEq(vault.backupKeyHash(), keccak256(backup));
        assertEq(vault.nonce(), 1);
        assertEq(vault.recoveryNonce(), 0);
    }

    /// The test above would prove little if the thief never got a trade through or never got near the limit.
    function test_thief_can_lose_exactly_the_limit() public {
        thiefBot.buyBadly(2 ether, 1);
        thiefBot.buyBadly(2 ether, 1);
                assertEq(thiefBot.buys(), 2);
        assertApproxEqAbs(thiefBot.worstLoss(), 4 ether, 10);
        // Today's few overpriced tokens and one more OKB's worth of older ones. More than that is refused.
        thiefBot.sellBadly(1 ether, 100);
        assertEq(thiefBot.sells(), 0); // one fee's worth above the limit
        thiefBot.sellBadly(0.99 ether, 100);
        assertEq(thiefBot.sells(), 1);
        assertGt(thiefBot.worstLoss(), 4.98 ether);
        thiefBot.sellBadly(1 ether, 100);
        assertEq(thiefBot.sells(), 1);
        assertLe(thiefBot.worstLoss(), 5 ether + 100);
    }

    function testFuzz_only_the_vault_key_withdraws(bytes32 seed, bytes calldata junk, uint256 amount) public {
        vm.assume(uint256(seed) != 1);
        bytes memory key = _pk(uint256(seed));
        bytes memory data = abi.encode(address(0), thief, amount);
        bytes memory sig = _sig(key, vault.actionDigest(Vault.Action.Withdraw, data, block.timestamp));
        vm.expectRevert(Vault.BadKey.selector);
        vault.execute(Vault.Action.Withdraw, data, block.timestamp, key, sig);
        vm.expectRevert(Vault.BadSignature.selector);
        vault.execute(Vault.Action.Withdraw, data, block.timestamp, pk, sig);
        vm.expectRevert(Vault.BadSignature.selector);
        vault.execute(Vault.Action.Withdraw, data, block.timestamp, pk, junk);
    }

    function testFuzz_limits(uint256 amount, uint128 per, uint128 day) public {
        amount = bound(amount, 1, 10 ether);
        _exec(pk, Vault.Action.SetTrader, abi.encode(_trader(per, day)));
        Vault.Swap memory s = _swap(Vault.Venue.V3, true, amount);
        if (amount > per) {
            _tradeFails(s, Vault.OverTradeLimit.selector);
        } else if (amount > day) {
            _tradeFails(s, Vault.OverDailyLimit.selector);
        } else if (amount == 1) {
            _trade(s);
        } else {
            assertGt(_trade(s), 0);
            assertEq(vault.windowUsed(), amount);
        }
    }

    function testFuzz_position_never_loosens(uint96 a, uint96 b, uint96 part, bool nextDay) public {
        uint256 first = _trade(_swap(Vault.Venue.V3, true, bound(a, 1000, 2 ether)));
        if (nextDay) vm.warp(block.timestamp + 1 days);
        uint256 second = _trade(_swap(Vault.Venue.V3, true, bound(b, 1000, 2 ether)));
        Vault.Position memory p = vault.positions(address(token));
        uint256 tokens = p.bought + p.today;
        uint256 cost = p.cost + p.todayCost;
        assertEq(p.today, nextDay ? second : first + second);
        uint256 amount = bound(part, 1, p.today);
        _exec(pk, Vault.Action.Withdraw, abi.encode(address(token), safe, amount));
        p = vault.positions(address(token));
        assertEq(p.bought + p.today, tokens - amount);
        assertLe(p.cost + p.todayCost, cost);
        // Cost per remaining token never drops, or the limits would allow more than before.
        if (p.today > 0) assertGe(p.todayCost * 1e4 / p.today, 1e4);
    }
}
