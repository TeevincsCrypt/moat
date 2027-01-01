import { encodeAbiParameters, getAddress, keccak256, parseAbi, toHex, zeroHash, type Address, type Hex, type PublicClient } from 'viem';

/** Moat on X Layer mainnet (chain 196). Nobody can change this contract. */
export const MOAT: Address = '0x2E2c9E8859Cd75AE97377780EB381C00e84aaD8B';
export const MOAT_SITE = 'https://moattrade.vercel.app';

export const moatAbi = parseAbi([
  'function vaultOf(address wallet) view returns (address)',
  'function keyOf(address wallet) view returns (bytes32)',
  'function isAuthorized(address wallet, address app, bytes32 digest, bytes pk, bytes sig) view returns (bool)',
]);

type Reader = Pick<PublicClient, 'readContract'>;
export type Approval = { wallet: Address; app: Address; message: string; publicKey: Hex; signature: Hex };

/** The hash of the post-quantum key that `wallet` trusts now, or null if it has none. It changes when the owner replaces the key. */
export async function keyOf(client: Reader, wallet: Address, moat: Address = MOAT): Promise<Hex | null> {
  const key = await client.readContract({ address: moat, abi: moatAbi, functionName: 'keyOf', args: [wallet] });
  return key === zeroHash ? null : key;
}

export const digestOf = (message: string): Hex => keccak256(toHex(message));

const APP_LOGIN = keccak256(toHex('VaultAppLogin(uint256 chainId,address factory,address wallet,address app,bytes32 digest)'));
/** What the vault key really signs. It names the app, so no other app can use it, and it can never pass for an instruction to the vault. */
export const appDigest = (wallet: Address, app: Address, digest: Hex, moat: Address = MOAT, chainId = 196n): Hex =>
  keccak256(encodeAbiParameters(['bytes32', 'uint256', 'address', 'address', 'address', 'bytes32'].map((type) => ({ type })), [APP_LOGIN, chainId, moat, wallet, app, digest]));

/**
 * Did this wallet's vault key approve exactly this message for this app? X Layer checks the post-quantum signature.
 * Pass the wallet, app and message that YOU expect, never the ones that came back with the approval. Put something
 * that is used once in the message, and remember it, or an old approval could be shown to you again.
 */
export function isApproved(client: Reader, expected: { wallet: Address; app: Address; message: string }, proof: { publicKey: Hex; signature: Hex }, moat: Address = MOAT): Promise<boolean> {
  return client.readContract({ address: moat, abi: moatAbi, functionName: 'isAuthorized', args: [expected.wallet, expected.app, digestOf(expected.message), proof.publicKey, proof.signature] });
}

/**
 * In a browser: opens Moat, where the owner reads the message, unlocks the vault key and approves. Call it straight
 * from a click, or the browser may stop the new window.
 */
export function requestApproval({ app, message, site = MOAT_SITE, minutes = 10 }: { app: Address; message: string; site?: string; minutes?: number }): Promise<Approval> {
  const url = `${site}/approve/?${new URLSearchParams({ app: getAddress(app), message, origin: location.origin })}`;
  const popup = window.open(url, 'moat-approve', 'popup,width=480,height=760');
  if (!popup) return Promise.reject(new Error('The browser stopped the Moat window. Allow pop-ups and try again.'));
  return new Promise((resolve, reject) => {
    const end = Date.now() + minutes * 60_000;
    const stop = () => { removeEventListener('message', hear); clearInterval(timer); };
    const hear = (e: MessageEvent) => {
      if (e.origin !== new URL(site).origin || e.source !== popup || e.data?.type !== 'moat:approval') return;
      const { wallet, app: forApp, message: said, publicKey, signature } = e.data as Approval;
      if (said !== message || getAddress(forApp) !== getAddress(app)) return;
      stop(); resolve({ wallet, app: forApp, message: said, publicKey, signature });
    };
    const timer = setInterval(() => { if (popup.closed || Date.now() > end) { stop(); reject(new Error('The owner did not approve.')); } }, 500);
    addEventListener('message', hear);
  });
}
