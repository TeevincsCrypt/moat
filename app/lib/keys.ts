import { hkdf } from '@noble/hashes/hkdf.js';
import { sha512 } from '@noble/hashes/sha2.js';
import { generateMnemonic, mnemonicToEntropy, validateMnemonic } from '@scure/bip39';
import { wordlist } from '@scure/bip39/wordlists/english.js';
import { bytesToHex, encodeAbiParameters, hexToBytes, keccak256, toHex, type Address, type Hex } from 'viem';
import { keygenFromSeed, sign } from 'xlayer-pqc/ml-dsa';

// ---- recovery phrase to ML-DSA-65 key

export const newPhrase = () => generateMnemonic(wordlist, 256);
const tidy = (phrase: string) => phrase.trim().toLowerCase().split(/\s+/).join(' ');
export const isPhrase = (phrase: string) => {
  const p = tidy(phrase);
  return p.split(' ').length === 24 && validateMnemonic(p, wordlist);
};

/** The key's seed. 24 words hold 256 bits of randomness, so stretching adds nothing. */
export const seedOf = (phrase: string) =>
  hkdf(sha512, mnemonicToEntropy(tidy(phrase), wordlist), undefined, new TextEncoder().encode('moat vault key v1'), 32);

export type VaultKey = { publicKey: Hex; hash: Hex; sign: (digest: Hex) => Hex; wipe: () => void };
export function openKey(seed: Uint8Array): VaultKey {
  const { publicKey, secretKey } = keygenFromSeed(seed);
  const pk = bytesToHex(publicKey);
  return { publicKey: pk, hash: keccak256(pk), sign: (d) => bytesToHex(sign(secretKey, hexToBytes(d))), wipe: () => { secretKey.fill(0); seed.fill(0); } };
}

/** A short code to write beside the words, so people can tell which paper belongs to which vault. It gives nothing away. */
export const codeOf = (keyHash: Hex) => keyHash.slice(2, 8).toUpperCase();

// ---- keeping the seed under a password

export type Box = { salt: Hex; iv: Hex; data: Hex };
const ROUNDS = 600_000;

async function passwordKey(password: string, salt: Uint8Array<ArrayBuffer>) {
  const raw = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ROUNDS }, raw, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
const own = (hex: Hex) => new Uint8Array(hexToBytes(hex));

export async function lock(seed: Uint8Array, password: string): Promise<Box> {
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await passwordKey(password, salt), new Uint8Array(seed));
  return { salt: bytesToHex(salt), iv: bytesToHex(iv), data: bytesToHex(new Uint8Array(data)) };
}

export class WrongPassword extends Error {}
export async function unlock(box: Box, password: string): Promise<Uint8Array> {
  const key = await passwordKey(password, own(box.salt));
  try {
    return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: own(box.iv) }, key, own(box.data)));
  } catch {
    throw new WrongPassword();
  }
}

// ---- what gets signed. Worked out here and never taken from the network, so a lying server cannot swap a request.

export type Trader = { key: Address; expiry: bigint; perTrade: bigint; dailyLimit: bigint };
export type PoolKey = { currency0: Address; currency1: Address; fee: number; tickSpacing: number; hooks: Address };
export type Swap = { venue: number; buy: boolean; token: Address; amountIn: bigint; minOut: bigint; deadline: bigint; route: Hex };
export const Action = { Withdraw: 0, SetTrader: 1, RotateKey: 2, SetBackup: 3, Trade: 4 } as const;
export type ActionId = (typeof Action)[keyof typeof Action];

const CHAIN = 196n;
const type = (s: string) => keccak256(toHex(s));
const hash = (types: string[], values: unknown[]) => keccak256(encodeAbiParameters(types.map((t) => ({ type: t })), values));
const TRADER = [{ type: 'tuple', components: [{ name: 'key', type: 'address' }, { name: 'expiry', type: 'uint64' }, { name: 'perTrade', type: 'uint128' }, { name: 'dailyLimit', type: 'uint128' }] }] as const;
const SWAP = [{ type: 'tuple', components: [{ name: 'venue', type: 'uint8' }, { name: 'buy', type: 'bool' }, { name: 'token', type: 'address' }, { name: 'amountIn', type: 'uint256' }, { name: 'minOut', type: 'uint256' }, { name: 'deadline', type: 'uint256' }, { name: 'route', type: 'bytes' }] }] as const;

export const encodeTrader = (t: Trader) => encodeAbiParameters(TRADER, [t]);
export const encodeSwap = (s: Swap) => encodeAbiParameters(SWAP, [s]);
export const encodeWithdraw = (token: Address, to: Address, amount: bigint) =>
  encodeAbiParameters([{ type: 'address' }, { type: 'address' }, { type: 'uint256' }], [token, to, amount]);

export const linkDigest = (factory: Address, wallet: Address, keyHash: Hex, backup: Hex, trader: Trader, deadline: bigint) =>
  hash(['bytes32', 'uint256', 'address', 'address', 'bytes32', 'bytes32', 'bytes32', 'uint256'], [
    type('VaultLink(uint256 chainId,address factory,address wallet,bytes32 keyHash,bytes32 backupKeyHash,bytes32 traderHash,uint256 deadline)'),
    CHAIN, factory, wallet, keyHash, backup, keccak256(encodeTrader(trader)), deadline]);

export const actionDigest = (vault: Address, nonce: bigint, deadline: bigint, action: ActionId, data: Hex) =>
  hash(['bytes32', 'uint256', 'address', 'uint256', 'uint256', 'uint8', 'bytes32'], [
    type('VaultAction(uint256 chainId,address vault,uint256 nonce,uint256 deadline,uint8 action,bytes32 dataHash)'),
    CHAIN, vault, nonce, deadline, action, keccak256(data)]);

export const encodeRotation = (vault: Address, nonce: bigint, next: VaultKey) =>
  encodeAbiParameters([{ type: 'bytes' }, { type: 'bytes' }], [next.publicKey, next.sign(
    hash(['bytes32', 'uint256', 'address', 'uint256', 'bytes32'], [
      type('VaultKeyProof(uint256 chainId,address vault,uint256 nonce,bytes32 newKeyHash)'), CHAIN, vault, nonce, next.hash]))]);

export const recoveryDigest = (vault: Address, recoveryNonce: bigint, deadline: bigint) =>
  hash(['bytes32', 'uint256', 'address', 'uint256', 'uint256'], [
    type('VaultRecovery(uint256 chainId,address vault,uint256 recoveryNonce,uint256 deadline)'), CHAIN, vault, recoveryNonce, deadline]);
