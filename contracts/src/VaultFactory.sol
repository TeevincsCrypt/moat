// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Clones} from "@openzeppelin/contracts/proxy/Clones.sol";
import {PQ} from "./PQ.sol";
import {Vault} from "./Vault.sol";

/// @title VaultFactory
/// @notice Links an existing wallet to a post-quantum key and opens its vault, in one transaction.
///         Other apps can ask it which post-quantum key a wallet trusts, and check that key's signatures.
/// @dev    No owner, no upgrades, no pause.
contract VaultFactory {
    bytes32 public constant LINK_TYPEHASH = keccak256(
        "VaultLink(uint256 chainId,address factory,address wallet,bytes32 keyHash,bytes32 backupKeyHash,bytes32 traderHash,uint256 deadline)"
    );
    bytes32 public constant APP_TYPEHASH =
        keccak256("VaultAppLogin(uint256 chainId,address factory,address wallet,address app,bytes32 digest)");

    Vault public immutable implementation;
    mapping(address wallet => address) public vaultOf;
    address[] public vaults;

    event Opened(address indexed wallet, address indexed vault, bytes32 indexed keyHash);

    error AlreadyLinked();
    error BadSignature();
    error BadFee();
    error BadTraderGas();
    error Expired();
    error SendFailed();

    constructor(address wokb, address v2, address v3, address v4, address feeTo, uint256 feeBps) {
        if (feeBps > 100 || (feeBps > 0 && feeTo == address(0))) revert BadFee();
        implementation = new Vault(wokb, v2, v3, v4, feeTo, feeBps);
    }

    /// @notice What the new post-quantum key signs. The wallet consents by sending the transaction.
    function linkDigest(
        address wallet,
        bytes32 keyHash,
        bytes32 backupKeyHash,
        Vault.Trader calldata trader,
        uint256 deadline
    ) public view returns (bytes32) {
        return keccak256(
            abi.encode(
                LINK_TYPEHASH,
                block.chainid,
                address(this),
                wallet,
                keyHash,
                backupKeyHash,
                keccak256(abi.encode(trader)),
                deadline
            )
        );
    }

    /// @notice Link the calling wallet to `pk` and open its vault.
    /// @param traderGas part of the OKB sent that goes to the trading key, to pay its network fees.
    ///        The rest is the first deposit.
    function open(
        bytes calldata pk,
        bytes calldata sig,
        bytes32 backupKeyHash,
        Vault.Trader calldata trader,
        uint256 traderGas,
        uint256 deadline
    ) external payable returns (address vault) {
        if (block.timestamp > deadline) revert Expired();
        if (vaultOf[msg.sender] != address(0)) revert AlreadyLinked();
        // Without the second check, opening with trading switched off could send this OKB to nobody.
        if (traderGas > msg.value || (traderGas > 0 && trader.key == address(0))) revert BadTraderGas();
        bytes32 keyHash = keccak256(pk);
        if (!PQ.verify(pk, sig, linkDigest(msg.sender, keyHash, backupKeyHash, trader, deadline))) {
            revert BadSignature();
        }

        vault = Clones.cloneDeterministic(address(implementation), _salt(msg.sender));
        vaultOf[msg.sender] = vault;
        vaults.push(vault);
        Vault(payable(vault)).initialize(msg.sender, keyHash, backupKeyHash, trader);
        emit Opened(msg.sender, vault, keyHash);

        if (traderGas > 0) _send(trader.key, traderGas);
        if (msg.value > traderGas) _send(vault, msg.value - traderGas);
    }

    /// @notice Where `wallet`'s vault is, or will be.
    function predict(address wallet) external view returns (address) {
        return Clones.predictDeterministicAddress(address(implementation), _salt(wallet));
    }

    function vaultCount() external view returns (uint256) {
        return vaults.length;
    }

    // ------------------------------------------------------------------ for other apps

    /// @notice Hash of the post-quantum key `wallet` trusts now, or zero.
    function keyOf(address wallet) public view returns (bytes32) {
        address vault = vaultOf[wallet];
        return vault == address(0) ? bytes32(0) : Vault(payable(vault)).keyHash();
    }

    /// @notice What the key signs for another app. It can never pass for an instruction to the vault.
    function appDigest(address wallet, address app, bytes32 digest) public view returns (bytes32) {
        return keccak256(abi.encode(APP_TYPEHASH, block.chainid, address(this), wallet, app, digest));
    }

    /// @notice Did `wallet`'s post-quantum key approve `digest` for `app`? The app handles reuse and expiry.
    function isAuthorized(address wallet, address app, bytes32 digest, bytes calldata pk, bytes calldata sig)
        external
        view
        returns (bool)
    {
        bytes32 k = keyOf(wallet);
        return k != 0 && k == keccak256(pk) && PQ.verify(pk, sig, appDigest(wallet, app, digest));
    }

    function _salt(address wallet) private pure returns (bytes32) {
        return bytes32(uint256(uint160(wallet)));
    }

    function _send(address to, uint256 amount) private {
        (bool ok,) = to.call{value: amount}("");
        if (!ok) revert SendFailed();
    }
}
