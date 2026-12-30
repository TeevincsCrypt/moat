// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuardTransient} from "@openzeppelin/contracts/utils/ReentrancyGuardTransient.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {PQ} from "./PQ.sol";
import {IWOKB, IV2Factory, IV2Pair, IV3Factory, IV3Pool, IV4Manager} from "./Interfaces.sol";

/// @title Vault
/// @notice One person's trading vault with two keys.
///         - The trading key is an ordinary key. It can swap OKB for tokens and back, within limits. It cannot
///           withdraw, approve or choose where the proceeds go: they always return to this vault.
///         - The vault key is a post-quantum ML-DSA-65 key. Only it can withdraw, change limits or change keys.
///         The wallet that opened the vault can stop trading in an emergency, and nothing else.
/// @dev    Each vault is a minimal clone. Its code cannot be changed by anyone.
///
///         What the limits do and do not promise: a stolen trading key can still make bad trades on purpose. In one
///         window it can put at most `dailyLimit` OKB at risk, measured by what the vault PAID for things. Unrealised
///         profit is not counted, because any onchain price it could be measured with can be pushed around by a thief.
///         Two full windows can fall close together, on either side of the moment one ends.
contract Vault is ReentrancyGuardTransient {
    using SafeERC20 for IERC20;

    enum Venue {
        V2,
        V3,
        V4
    }

    enum Action {
        Withdraw,
        SetTrader,
        RotateKey,
        SetBackup,
        Trade
    }

    struct Trader {
        address key;
        uint64 expiry;
        uint128 perTrade;
        uint128 dailyLimit;
    }

    /// @param buy true: OKB to `token`. false: `token` to OKB.
    /// @param route V2: empty. V3: abi.encode(uint24 fee). V4: abi.encode(PoolKey).
    struct Swap {
        Venue venue;
        bool buy;
        address token;
        uint256 amountIn;
        uint256 minOut;
        uint256 deadline;
        bytes route;
    }

    /// @dev What this vault bought and still holds, in two parts.
    ///      `today`: bought by the trading key in window `window`. Its cost already counted against that window's limit,
    ///      so selling it again in the same window is free. Without this, a day's buying would lock a trader in.
    ///      The rest: everything else. Selling it counts, by cost. The parts are never averaged together inside a
    ///      window, or a thief could use overpriced buys to sell older tokens for free.
    struct Position {
        uint256 bought;
        uint256 cost;
        uint256 today;
        uint256 todayCost;
        uint64 window;
        bool listed;
    }

    /// @dev Kept here because X Layer limits how far back anyone can search its logs.
    struct Activity {
        uint128 volume; // OKB
        uint64 lastDay;
        uint32 activeDays;
        uint32 trades;
    }

    bytes32 public constant ACTION_TYPEHASH =
        keccak256("VaultAction(uint256 chainId,address vault,uint256 nonce,uint256 deadline,uint8 action,bytes32 dataHash)");
    bytes32 public constant KEY_PROOF_TYPEHASH =
        keccak256("VaultKeyProof(uint256 chainId,address vault,uint256 nonce,bytes32 newKeyHash)");
    bytes32 public constant RECOVERY_TYPEHASH =
        keccak256("VaultRecovery(uint256 chainId,address vault,uint256 recoveryNonce,uint256 deadline)");

    uint256 public constant WINDOW = 1 days;
    uint256 public constant RECOVERY_DELAY = 2 days;

    uint160 private constant MIN_SQRT = 4295128739 + 1;
    uint160 private constant MAX_SQRT = 1461446703485210103287273052203988822378723970342 - 1;

    address public immutable factory;
    IWOKB public immutable wokb;
    IV2Factory public immutable v2;
    IV3Factory public immutable v3;
    IV4Manager public immutable v4;
    address public immutable feeTo;
    uint256 public immutable feeBps;

    address public owner;
    bytes32 public keyHash;
    bytes32 public backupKeyHash;
    uint256 public nonce;
    /// @dev Apart from `nonce`, so that a stolen backup key cannot cancel what the vault key is about to do.
    uint256 public recoveryNonce;
    uint64 public recoveryReadyAt;
    Trader public trader;
    uint64 public windowStart;
    uint256 public windowUsed;
    mapping(address token => Position) private _positions;
    /// @notice Every token this vault ever bought, in order. For display only.
    address[] public tokens;
    Activity public activity;

    /// @dev The only V3 pool allowed to call back, during one swap. Always assign zero, never `delete`: solc 0.8.28 to
    ///      0.8.33 with via-IR can clear permanent storage instead (TransientStorageClearingHelperCollision).
    address private transient _pool;

    event Traded(address indexed token, bool buy, uint256 amountIn, uint256 amountOut, bool byVaultKey);
    event Withdrawn(address indexed token, address indexed to, uint256 amount);
    event TraderSet(address indexed key, uint64 expiry, uint128 perTrade, uint128 dailyLimit);
    event Frozen(address by);
    event KeyChanged(bytes32 indexed oldKeyHash, bytes32 indexed newKeyHash);
    event BackupSet(bytes32 indexed backupKeyHash);
    event RecoveryStarted(uint64 readyAt);
    event RecoveryStopped();

    error NotAllowed();
    error AlreadyOpen();
    error BadSignature();
    error Expired();
    error OverTradeLimit();
    error OverDailyLimit();
    error NotBoughtHere();
    error BadSwap();
    error NoPool();
    error TooLittleOut();
    error BadKey();
    error TooEarly();
    error AlreadyStarted();
    error SendFailed();

    constructor(address wokb_, address v2_, address v3_, address v4_, address feeTo_, uint256 feeBps_) {
        factory = msg.sender;
        wokb = IWOKB(wokb_);
        v2 = IV2Factory(v2_);
        v3 = IV3Factory(v3_);
        v4 = IV4Manager(v4_);
        feeTo = feeTo_;
        feeBps = feeBps_;
    }

    receive() external payable {}

    /// @dev Called by the factory in the transaction that creates the clone.
    function initialize(address owner_, bytes32 keyHash_, bytes32 backup_, Trader calldata trader_) external {
        if (msg.sender != factory) revert NotAllowed();
        if (owner != address(0)) revert AlreadyOpen();
        owner = owner_;
        _setKey(keyHash_);
        _setBackup(backup_);
        _setTrader(trader_);
    }

    // ------------------------------------------------------------------ trading key

    /// @notice Swap within the limits. Only the trading key.
    function trade(Swap calldata s) external nonReentrant returns (uint256 out) {
        Trader memory t = trader;
        if (msg.sender != t.key) revert NotAllowed();
        if (block.timestamp > t.expiry) revert Expired();
        if (_windowOver()) {
            windowStart = uint64(block.timestamp);
            windowUsed = 0;
        }

        // Selling is measured by what the tokens cost, since a thief can sell into a price they have pushed down.
        uint256 risk = s.buy ? s.amountIn : saleRisk(s.token, s.amountIn);
        if (risk > t.perTrade) revert OverTradeLimit();
        if (windowUsed + risk > t.dailyLimit) revert OverDailyLimit();
        windowUsed += risk;

        out = _swap(s, false);
    }

    /// @notice Stop the trading key now. The opening wallet or the trading key itself can do this.
    /// @dev Turning trading back on takes the vault key.
    function freeze() external {
        if (msg.sender != owner && msg.sender != trader.key) revert NotAllowed();
        delete trader;
        emit Frozen(msg.sender);
    }

    /// @notice What the trading key may still put at risk in this window.
    function remainingToday() external view returns (uint256) {
        uint256 used = _windowOver() ? 0 : windowUsed;
        return used >= trader.dailyLimit ? 0 : trader.dailyLimit - used;
    }

    function tokenCount() external view returns (uint256) {
        return tokens.length;
    }

    /// @notice How much of the limits it takes for the trading key to sell `amount` of `token` now.
    function saleRisk(address token, uint256 amount) public view returns (uint256) {
        Position memory p = positions(token);
        if (amount > p.today + p.bought) revert NotBoughtHere();
        if (amount <= p.today) return 0;
        return Math.mulDiv(p.cost, amount - p.today, p.bought, Math.Rounding.Ceil);
    }

    /// @notice What the vault bought and still holds of `token`, as of now.
    function positions(address token) public view returns (Position memory p) {
        p = _positions[token];
        if (p.window != windowStart || _windowOver()) {
            p.bought += p.today;
            p.cost += p.todayCost;
            p.today = 0;
            p.todayCost = 0;
            p.window = windowStart;
        }
    }

    // ------------------------------------------------------------------ vault key

    /// @notice What the vault key signs for `action`.
    function actionDigest(Action action, bytes calldata data, uint256 deadline) public view returns (bytes32) {
        return keccak256(
            abi.encode(ACTION_TYPEHASH, block.chainid, address(this), nonce, deadline, action, keccak256(data))
        );
    }

    /// @notice What a new key signs to show that somebody holds it.
    function keyProofDigest(bytes32 newKeyHash) public view returns (bytes32) {
        return keccak256(abi.encode(KEY_PROOF_TYPEHASH, block.chainid, address(this), nonce, newKeyHash));
    }

    /// @notice What the backup key signs to start a recovery.
    function recoveryDigest(uint256 deadline) public view returns (bytes32) {
        return keccak256(abi.encode(RECOVERY_TYPEHASH, block.chainid, address(this), recoveryNonce, deadline));
    }

    /// @notice Do what the vault key has signed. Anybody may send it. Using the vault key also stops a recovery.
    /// @dev Data: Withdraw (address token, address to, uint256 amount), where token 0 is OKB and the largest uint256
    ///      means everything. SetTrader (Trader). RotateKey (bytes newKey, bytes proof). SetBackup (bytes32).
    ///      Trade (Swap).
    function execute(Action action, bytes calldata data, uint256 deadline, bytes calldata pk, bytes calldata sig)
        external
        nonReentrant
    {
        if (block.timestamp > deadline) revert Expired();
        if (keccak256(pk) != keyHash) revert BadKey();
        if (!PQ.verify(pk, sig, actionDigest(action, data, deadline))) revert BadSignature();

        if (action == Action.RotateKey) {
            (bytes memory newPk, bytes memory proof) = abi.decode(data, (bytes, bytes));
            this.checkKeyProof(newPk, proof);
            _setKey(keccak256(newPk));
        }
        ++nonce;
        if (recoveryReadyAt != 0) {
            recoveryReadyAt = 0;
            emit RecoveryStopped();
        }

        if (action == Action.Withdraw) {
            (address token, address to, uint256 amount) = abi.decode(data, (address, address, uint256));
            _withdraw(token, to, amount);
        } else if (action == Action.SetTrader) {
            _setTrader(abi.decode(data, (Trader)));
        } else if (action == Action.SetBackup) {
            _setBackup(abi.decode(data, (bytes32)));
        } else if (action == Action.Trade) {
            this.tradeByVaultKey(abi.decode(data, (Swap)));
        }
    }

    /// @dev Only reachable from `execute`. External so that the swap can be read from calldata.
    function tradeByVaultKey(Swap calldata s) external returns (uint256) {
        if (msg.sender != address(this)) revert NotAllowed();
        return _swap(s, true);
    }

    function checkKeyProof(bytes calldata newPk, bytes calldata proof) external view {
        if (!PQ.verify(newPk, proof, keyProofDigest(keccak256(newPk)))) revert BadSignature();
    }

    // ------------------------------------------------------------------ recovery

    /// @notice The backup key asks to become the vault key. It can after two days, unless the vault key is used.
    function startRecovery(uint256 deadline, bytes calldata pk, bytes calldata sig) external {
        if (block.timestamp > deadline) revert Expired();
        if (recoveryReadyAt != 0) revert AlreadyStarted();
        if (keccak256(pk) != backupKeyHash) revert BadKey();
        if (!PQ.verify(pk, sig, recoveryDigest(deadline))) revert BadSignature();
        ++recoveryNonce;
        recoveryReadyAt = uint64(block.timestamp + RECOVERY_DELAY);
        emit RecoveryStarted(recoveryReadyAt);
    }

    /// @notice Finish a recovery after the wait. Trading stays off until the new vault key turns it on.
    function finishRecovery() external {
        if (recoveryReadyAt == 0 || block.timestamp < recoveryReadyAt) revert TooEarly();
        bytes32 next = backupKeyHash;
        recoveryReadyAt = 0;
        _setBackup(0);
        _setKey(next);
        ++nonce;
        delete trader;
        emit Frozen(address(this));
    }

    // ------------------------------------------------------------------ swaps

    function _swap(Swap calldata s, bool byVaultKey) private returns (uint256 out) {
        if (block.timestamp > s.deadline) revert Expired();
        address token = s.token;
        // The upper bound keeps the signed amounts that V3 and V4 take from changing meaning.
        if (
            s.amountIn == 0 || s.amountIn > uint128(type(int128).max) || token == address(0) || token == address(wokb)
                || token == address(this)
        ) revert BadSwap();
        _wrapAll();

        // A pool can stop early when it runs out of liquidity, so what was really spent is measured, not assumed.
        uint256 spent;
        if (s.buy) {
            uint256 fee = s.amountIn * feeBps / 10_000;
            uint256 routed = s.amountIn - fee;
            uint256 before = IERC20(token).balanceOf(address(this));
            uint256 okbBefore = wokb.balanceOf(address(this));
            _route(s, address(wokb), token, routed);
            spent = okbBefore - wokb.balanceOf(address(this));
            if (spent > routed) revert BadSwap();
            fee = fee * spent / routed;
            _payFee(fee);
            spent += fee;
            out = IERC20(token).balanceOf(address(this)) - before;

            Position memory p = positions(token);
            if (byVaultKey) {
                p.bought += out;
                p.cost += spent;
            } else {
                p.today += out;
                p.todayCost += spent;
            }
            if (!p.listed) {
                p.listed = true;
                tokens.push(token);
            }
            _positions[token] = p;
            _count(spent);
        } else {
            uint256 before = wokb.balanceOf(address(this));
            uint256 held = IERC20(token).balanceOf(address(this));
            _route(s, token, address(wokb), s.amountIn);
            spent = held - IERC20(token).balanceOf(address(this));
            if (spent > s.amountIn) revert BadSwap();
            out = wokb.balanceOf(address(this)) - before;
            _count(out);
            uint256 fee = out * feeBps / 10_000;
            _payFee(fee);
            out -= fee;
            _reduce(token, spent);
        }
        if (out < s.minOut || out == 0) revert TooLittleOut();
        emit Traded(token, s.buy, spent, out, byVaultKey);
    }

    function _route(Swap calldata s, address tokenIn, address tokenOut, uint256 amountIn) private {
        if (s.venue == Venue.V2) {
            address pair = v2.getPair(tokenIn, tokenOut);
            if (pair == address(0)) revert NoPool();
            bool zeroIn = tokenIn < tokenOut;
            IERC20(tokenIn).safeTransfer(pair, amountIn);
            // Read after the transfer: some tax tokens trade in this same pair while being transferred.
            (uint256 rIn, uint256 rOut,) = IV2Pair(pair).getReserves();
            if (!zeroIn) (rIn, rOut) = (rOut, rIn);
            // Read what arrived, so tokens that charge a transfer tax still work.
            uint256 net = (IERC20(tokenIn).balanceOf(pair) - rIn) * 997;
            uint256 out = net * rOut / (rIn * 1000 + net);
            IV2Pair(pair).swap(zeroIn ? 0 : out, zeroIn ? out : 0, address(this), "");
        } else if (s.venue == Venue.V3) {
            address pool = v3.getPool(tokenIn, tokenOut, abi.decode(s.route, (uint24)));
            if (pool == address(0)) revert NoPool();
            bool zeroIn = tokenIn < tokenOut;
            _pool = pool;
            IV3Pool(pool).swap(
                address(this), zeroIn, int256(amountIn), zeroIn ? MIN_SQRT : MAX_SQRT, abi.encode(tokenIn, amountIn)
            );
            _pool = address(0);
        } else {
            IV4Manager.PoolKey memory key = abi.decode(s.route, (IV4Manager.PoolKey));
            // The pool must hold exactly this token and OKB, native or wrapped.
            address okb = key.currency0 == address(0) ? address(0) : address(wokb);
            (address a, address b) = okb < s.token ? (okb, s.token) : (s.token, okb);
            if (key.currency0 != a || key.currency1 != b) revert BadSwap();
            if (s.buy && okb == address(0)) wokb.withdraw(amountIn);
            v4.unlock(abi.encode(key, s.buy == (a == okb), amountIn));
            _wrapAll();
        }
    }

    function uniswapV3SwapCallback(int256 d0, int256 d1, bytes calldata data) external {
        if (msg.sender != _pool || _pool == address(0)) revert NotAllowed();
        (address tokenIn, uint256 max) = abi.decode(data, (address, uint256));
        uint256 owed = uint256(d0 > 0 ? d0 : d1);
        if (owed > max) revert BadSwap();
        IERC20(tokenIn).safeTransfer(msg.sender, owed);
    }

    /// @dev The manager only calls back whoever called `unlock`, so this data is always our own.
    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        if (msg.sender != address(v4)) revert NotAllowed();
        (IV4Manager.PoolKey memory key, bool zeroForOne, uint256 amountIn) =
            abi.decode(data, (IV4Manager.PoolKey, bool, uint256));
        int256 delta = v4.swap(
            key, IV4Manager.SwapParams(zeroForOne, -int256(amountIn), zeroForOne ? MIN_SQRT : MAX_SQRT), ""
        );
        int128 d0 = int128(delta >> 128);
        int128 d1 = int128(delta);
        (int128 dIn, int128 dOut) = zeroForOne ? (d0, d1) : (d1, d0);
        (address cIn, address cOut) =
            zeroForOne ? (key.currency0, key.currency1) : (key.currency1, key.currency0);
        // A hook can change both sides, so neither is taken on trust.
        if (dIn > 0 || dOut <= 0) revert BadSwap();
        uint256 owed = uint256(-int256(dIn));
        if (owed > amountIn) revert BadSwap();
        if (cIn == address(0)) {
            v4.settle{value: owed}();
        } else {
            v4.sync(cIn);
            IERC20(cIn).safeTransfer(address(v4), owed);
            v4.settle();
        }
        v4.take(cOut, address(this), uint256(int256(dOut)));
        return "";
    }

    // ------------------------------------------------------------------ internals

    /// @dev "Everything" exists because a thief with the trading key could otherwise block a signed withdrawal of an
    ///      exact balance, by making a tiny trade just before it lands.
    function _withdraw(address token, address to, uint256 amount) private {
        if (to == address(0) || to == address(this)) revert NotAllowed();
        if (token == address(0)) {
            uint256 native = address(this).balance;
            if (amount == type(uint256).max) amount = native + wokb.balanceOf(address(this));
            if (native < amount) wokb.withdraw(amount - native);
            (bool ok,) = to.call{value: amount}("");
            if (!ok) revert SendFailed();
        } else {
            if (amount == type(uint256).max) amount = IERC20(token).balanceOf(address(this));
            _reduce(token, amount);
            IERC20(token).safeTransfer(to, amount);
        }
        emit Withdrawn(token, to, amount);
    }

    /// @dev Takes `amount` tokens off the position, the part bought today first. Costs left behind round up.
    function _reduce(address token, uint256 amount) private {
        Position memory p = positions(token);
        uint256 part = Math.min(amount, p.today);
        if (part > 0) {
            p.todayCost = Math.mulDiv(p.todayCost, p.today - part, p.today, Math.Rounding.Ceil);
            p.today -= part;
        }
        part = Math.min(amount - part, p.bought);
        if (part > 0) {
            p.cost = Math.mulDiv(p.cost, p.bought - part, p.bought, Math.Rounding.Ceil);
            p.bought -= part;
        }
        _positions[token] = p;
    }

    function _count(uint256 okb) private {
        Activity memory a = activity;
        uint64 day = uint64(block.timestamp / 1 days);
        if (day != a.lastDay) {
            a.lastDay = day;
            ++a.activeDays;
        }
        ++a.trades;
        a.volume += uint128(okb);
        activity = a;
    }

    function _windowOver() private view returns (bool) {
        return block.timestamp >= windowStart + WINDOW;
    }

    function _payFee(uint256 fee) private {
        if (fee > 0) IERC20(address(wokb)).safeTransfer(feeTo, fee);
    }

    function _wrapAll() private {
        uint256 native = address(this).balance;
        if (native > 0) wokb.deposit{value: native}();
    }

    function _setTrader(Trader memory t) private {
        trader = t;
        emit TraderSet(t.key, t.expiry, t.perTrade, t.dailyLimit);
    }

    function _setKey(bytes32 next) private {
        if (next == backupKeyHash) revert BadKey();
        emit KeyChanged(keyHash, next);
        keyHash = next;
    }

    function _setBackup(bytes32 next) private {
        if (next != 0 && next == keyHash) revert BadKey();
        backupKeyHash = next;
        emit BackupSet(next);
    }
}
