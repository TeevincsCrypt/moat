// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {IV4Manager} from "../src/Interfaces.sol";

interface IERC20Min {
    function transfer(address to, uint256 amount) external returns (bool);
    function balanceOf(address who) external view returns (uint256);
}

/// Stand-in for X Layer's verifier. A "signature" is valid when it starts with keccak256(pk, message).
/// The real verifier is exercised by tools/rehearse.mjs against mainnet.
contract MockVerifier {
    fallback(bytes calldata input) external returns (bytes memory) {
        if (input.length < 5261) return abi.encode(uint256(0));
        bool ok = bytes32(input[1952:1984]) == keccak256(bytes.concat(input[:1952], input[5261:]));
        return abi.encode(ok ? uint256(1) : uint256(0));
    }
}

/// WETH9 behaviour, including the 2300 gas that `withdraw` forwards.
contract MockWOKB {
    mapping(address => uint256) public balanceOf;

    receive() external payable {
        deposit();
    }

    function deposit() public payable {
        balanceOf[msg.sender] += msg.value;
    }

    function withdraw(uint256 a) external {
        balanceOf[msg.sender] -= a;
        payable(msg.sender).transfer(a);
    }

    function transfer(address to, uint256 a) external returns (bool) {
        balanceOf[msg.sender] -= a;
        balanceOf[to] += a;
        return true;
    }
}

contract MockToken {
    mapping(address => uint256) public balanceOf;
    uint256 public taxBps;
    uint256 public extraBps; // taken from the sender on top of the amount
    bool public returnFalse;
    bool public returnNothing;
    address public callTarget;
    bytes public callData;
    bool public lastCallOk;
    bytes public lastCallError;

    function mint(address to, uint256 a) external {
        balanceOf[to] += a;
    }

    function setTax(uint256 tax, uint256 extra) external {
        (taxBps, extraBps) = (tax, extra);
    }

    function setReturns(bool no, bool nothing) external {
        (returnFalse, returnNothing) = (no, nothing);
    }

    function setCall(address target, bytes calldata data) external {
        (callTarget, callData) = (target, data);
    }

    function transfer(address to, uint256 a) external returns (bool) {
        if (callTarget != address(0)) (lastCallOk, lastCallError) = callTarget.call(callData);
        if (returnFalse) return false;
        balanceOf[msg.sender] -= a + a * extraBps / 10_000;
        balanceOf[to] += a - a * taxBps / 10_000;
        if (returnNothing) {
            assembly {
                return(0, 0)
            }
        }
        return true;
    }
}

contract MockV2Pair {
    address public token0;
    address public token1;
    uint112 r0;
    uint112 r1;

    constructor(address a, address b) {
        (token0, token1) = a < b ? (a, b) : (b, a);
    }

    function sync() public {
        r0 = uint112(IERC20Min(token0).balanceOf(address(this)));
        r1 = uint112(IERC20Min(token1).balanceOf(address(this)));
    }

    function getReserves() external view returns (uint112, uint112, uint32) {
        return (r0, r1, 0);
    }

    function swap(uint256 out0, uint256 out1, address to, bytes calldata) external {
        if (out0 > 0) IERC20Min(token0).transfer(to, out0);
        if (out1 > 0) IERC20Min(token1).transfer(to, out1);
        uint256 b0 = IERC20Min(token0).balanceOf(address(this));
        uint256 b1 = IERC20Min(token1).balanceOf(address(this));
        uint256 in0 = b0 > r0 - out0 ? b0 - (r0 - out0) : 0;
        uint256 in1 = b1 > r1 - out1 ? b1 - (r1 - out1) : 0;
        require((b0 * 1000 - in0 * 3) * (b1 * 1000 - in1 * 3) >= uint256(r0) * r1 * 1e6, "K");
        sync();
    }
}

contract MockV2Factory {
    mapping(address => mapping(address => address)) public getPair;

    function create(address a, address b) external returns (MockV2Pair p) {
        p = new MockV2Pair(a, b);
        getPair[a][b] = getPair[b][a] = address(p);
    }
}

interface IV3Callback {
    function uniswapV3SwapCallback(int256, int256, bytes calldata) external;
}

/// Fixed-rate pool whose behaviour a test can bend.
contract MockV3Pool {
    address public token0;
    address public token1;
    uint256 public num0 = 1; // out per in when selling token0
    uint256 public den0 = 1;
    uint256 public num1 = 1; // out per in when selling token1
    uint256 public den1 = 1;
    uint256 public maxIn = type(uint256).max;
    uint256 public overcharge;
    bool public twice;

    constructor(address a, address b) {
        (token0, token1) = a < b ? (a, b) : (b, a);
    }

    function setRate(address tokenIn, uint256 n, uint256 d) external {
        if (tokenIn == token0) (num0, den0) = (n, d);
        else (num1, den1) = (n, d);
    }

    function setTricks(uint256 maxIn_, uint256 overcharge_, bool twice_) external {
        (maxIn, overcharge, twice) = (maxIn_, overcharge_, twice_);
    }

    function swap(address to, bool zero, int256 amount, uint160, bytes calldata data)
        external
        returns (int256 d0, int256 d1)
    {
        uint256 amtIn = uint256(amount) > maxIn ? maxIn : uint256(amount);
        uint256 out = zero ? amtIn * num0 / den0 : amtIn * num1 / den1;
        if (out > 0) IERC20Min(zero ? token1 : token0).transfer(to, out);
        amtIn += overcharge;
        (d0, d1) = zero ? (int256(amtIn), -int256(out)) : (-int256(out), int256(amtIn));
        IV3Callback(msg.sender).uniswapV3SwapCallback(d0, d1, data);
        if (twice) IV3Callback(msg.sender).uniswapV3SwapCallback(d0, d1, data);
    }
}

contract MockV3Factory {
    mapping(bytes32 => address) pools;

    function _k(address a, address b, uint24 fee) private pure returns (bytes32) {
        return a < b ? keccak256(abi.encode(a, b, fee)) : keccak256(abi.encode(b, a, fee));
    }

    function getPool(address a, address b, uint24 fee) external view returns (address) {
        return pools[_k(a, b, fee)];
    }

    function create(address a, address b, uint24 fee) external returns (MockV3Pool p) {
        p = new MockV3Pool(a, b);
        pools[_k(a, b, fee)] = address(p);
    }
}

interface IUnlockCallback {
    function unlockCallback(bytes calldata) external returns (bytes memory);
}

/// Fixed-rate v4 manager with real unlock, sync, settle and take accounting.
/// `bendIn` and `bendOut` play a hook that changes the caller's amounts.
contract MockV4Manager {
    uint256 public num = 1;
    uint256 public den = 1;
    int128 public bendIn;
    int128 public bendOut;
    address locker;
    address synced;
    uint256 syncedBalance;
    mapping(address => int256) public owed;
    address[2] used;

    receive() external payable {}

    function setRate(uint256 n, uint256 d) external {
        (num, den) = (n, d);
    }

    function setHook(int128 in_, int128 out_) external {
        (bendIn, bendOut) = (in_, out_);
    }

    function unlock(bytes calldata data) external returns (bytes memory r) {
        require(locker == address(0), "locked");
        locker = msg.sender;
        r = IUnlockCallback(msg.sender).unlockCallback(data);
        locker = address(0);
        require(owed[used[0]] == 0 && owed[used[1]] == 0, "CurrencyNotSettled");
    }

    function swap(IV4Manager.PoolKey calldata key, IV4Manager.SwapParams calldata p, bytes calldata)
        external
        returns (int256)
    {
        require(msg.sender == locker, "not locker");
        int128 dIn = int128(p.amountSpecified) + bendIn;
        int128 dOut = int128(uint128(uint256(-p.amountSpecified) * num / den)) + bendOut;
        (int128 d0, int128 d1) = p.zeroForOne ? (dIn, dOut) : (dOut, dIn);
        used = [key.currency0, key.currency1];
        owed[key.currency0] += d0;
        owed[key.currency1] += d1;
        return (int256(d0) << 128) | int256(uint256(uint128(d1)));
    }

    function sync(address c) external {
        synced = c;
        syncedBalance = IERC20Min(c).balanceOf(address(this));
    }

    function settle() external payable returns (uint256 paid) {
        if (synced == address(0)) {
            paid = msg.value;
        } else {
            require(msg.value == 0, "NonzeroNativeValue");
            paid = IERC20Min(synced).balanceOf(address(this)) - syncedBalance;
        }
        owed[synced] += int256(paid);
        synced = address(0);
    }

    function take(address c, address to, uint256 a) external {
        owed[c] -= int256(a);
        if (c == address(0)) {
            (bool ok,) = to.call{value: a}("");
            require(ok, "native");
        } else {
            IERC20Min(c).transfer(to, a);
        }
    }
}

/// @dev A plain token, or one that only its first holder can send, as scam tokens do: it gets in and never comes out.
contract MockTrap {
    string public symbol;
    uint8 public constant decimals = 18;
    address private immutable boss;
    bool private immutable trap;
    mapping(address => uint256) public balanceOf;

    constructor(string memory symbol_, bool trap_) {
        (symbol, trap, boss) = (symbol_, trap_, msg.sender);
        balanceOf[msg.sender] = 1000 ether;
    }

    function transfer(address to, uint256 a) external returns (bool) {
        require(!trap || msg.sender == boss, "sniper");
        balanceOf[msg.sender] -= a;
        balanceOf[to] += a;
        return true;
    }
}
