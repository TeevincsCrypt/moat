// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

/// @title PQ
/// @notice Checks ML-DSA-65 (FIPS 204) signatures with X Layer's built-in verifier.
/// @dev The verifier takes publicKey (1952) || signature (3309) || message and answers one word, 1 when valid.
///      A chain without the verifier returns no data, which must read as "invalid", never as "valid".
library PQ {
    address internal constant VERIFIER = 0x786C617965720000000000000000000000000100;
    uint256 internal constant PK_LEN = 1952;
    uint256 internal constant SIG_LEN = 3309;

    function verify(bytes calldata pk, bytes calldata sig, bytes32 digest) internal view returns (bool) {
        // The verifier splits its input by position, so exact lengths are part of the check.
        if (pk.length != PK_LEN || sig.length != SIG_LEN) return false;
        (bool ok, bytes memory out) = VERIFIER.staticcall(bytes.concat(pk, sig, digest));
        return ok && out.length == 32 && abi.decode(out, (uint256)) == 1;
    }
}
