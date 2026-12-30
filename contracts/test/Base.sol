// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {Vault} from "../src/Vault.sol";
import {VaultFactory} from "../src/VaultFactory.sol";
import {IV4Manager} from "../src/Interfaces.sol";
import "./Mocks.sol";

abstract contract Base is Test {
    address constant VERIFIER = 0x786C617965720000000000000000000000000100;
    uint24 constant FEE = 3000;

    MockWOKB wokb;
    MockV2Factory v2;
    MockV3Factory v3;
    MockV4Manager v4;
    MockToken token;
    MockV2Pair pair;
    MockV3Pool pool;
    VaultFactory factory;
    Vault vault;

    address wallet = makeAddr("wallet");
    address hot = makeAddr("trading key");
    address thief = makeAddr("thief");
    address feeTo = makeAddr("fees");
    address safe = makeAddr("safe place");

    bytes pk = _pk(1);
    bytes backup = _pk(2);

    function setUp() public virtual {
        vm.warp(1_800_000_000);
        vm.etch(VERIFIER, address(new MockVerifier()).code);
        wokb = new MockWOKB();
        v2 = new MockV2Factory();
        v3 = new MockV3Factory();
        v4 = new MockV4Manager();
        token = new MockToken();
        factory = new VaultFactory(address(wokb), address(v2), address(v3), address(v4), feeTo, 25);
        _pools(token);
        vm.deal(wallet, 1000 ether);
        vault = _open(wallet, pk, keccak256(backup), _trader(2 ether, 5 ether), 0.01 ether, 20.01 ether);
    }

    function _pools(MockToken t) internal {
        vm.deal(address(this), 10_000 ether);
        pair = v2.create(address(wokb), address(t));
        pool = v3.create(address(wokb), address(t), FEE);
        _fund(address(pair), t);
        _fund(address(pool), t);
        _fund(address(v4), t);
        vm.deal(address(v4), 1000 ether);
        pair.sync();
    }

    function _fund(address to, MockToken t) internal {
        wokb.deposit{value: 1000 ether}();
        wokb.transfer(to, 1000 ether);
        t.mint(to, 1000 ether);
    }

    // ---- keys and signatures (stand-in scheme, see MockVerifier)

    function _pk(uint256 seed) internal pure returns (bytes memory) {
        return bytes.concat(bytes32(seed), new bytes(1920));
    }

    function _sig(bytes memory key, bytes32 digest) internal pure returns (bytes memory) {
        return bytes.concat(keccak256(bytes.concat(key, digest)), new bytes(3277));
    }

    function _trader(uint128 per, uint128 day) internal view returns (Vault.Trader memory) {
        return Vault.Trader(hot, uint64(block.timestamp + 30 days), per, day);
    }

    function _open(address who, bytes memory key, bytes32 bk, Vault.Trader memory t, uint256 gas_, uint256 value)
        internal
        returns (Vault)
    {
        bytes memory sig = _sig(key, factory.linkDigest(who, keccak256(key), bk, t, block.timestamp));
        vm.prank(who);
        return Vault(payable(factory.open{value: value}(key, sig, bk, t, gas_, block.timestamp)));
    }

    function _exec(bytes memory key, Vault.Action a, bytes memory data) internal {
        bytes memory sig = _sig(key, vault.actionDigest(a, data, block.timestamp));
        vault.execute(a, data, block.timestamp, key, sig);
    }

    function _execFails(bytes memory key, Vault.Action a, bytes memory data, bytes4 err) internal {
        bytes memory sig = _sig(key, vault.actionDigest(a, data, block.timestamp));
        vm.expectRevert(err);
        vault.execute(a, data, block.timestamp, key, sig);
    }

    function _withdraw(address t, address to, uint256 amount) internal {
        _exec(pk, Vault.Action.Withdraw, abi.encode(t, to, amount));
    }

    // ---- swaps

    function _swap(Vault.Venue venue, bool buy, uint256 amount) internal view returns (Vault.Swap memory) {
        bytes memory route;
        if (venue == Vault.Venue.V3) route = abi.encode(FEE);
        if (venue == Vault.Venue.V4) route = _v4Key(true);
        return Vault.Swap(venue, buy, address(token), amount, 0, block.timestamp, route);
    }

    function _v4Key(bool native) internal view returns (bytes memory) {
        address okb = native ? address(0) : address(wokb);
        (address a, address b) = okb < address(token) ? (okb, address(token)) : (address(token), okb);
        return abi.encode(IV4Manager.PoolKey(a, b, 0, 10, address(0)));
    }

    function _trade(Vault.Swap memory s) internal returns (uint256) {
        vm.prank(hot);
        return vault.trade(s);
    }

    function _tradeFails(Vault.Swap memory s, bytes4 err) internal {
        vm.prank(hot);
        vm.expectRevert(err);
        vault.trade(s);
    }

    function _okb() internal view returns (uint256) {
        return wokb.balanceOf(address(vault)) + address(vault).balance;
    }
}
