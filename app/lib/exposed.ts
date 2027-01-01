// Has a wallet already shown its public key? An address is only a fingerprint of that key. The key itself comes out with
// the first transaction, because anybody can work it out from the signature. That is done here, in the browser.
import { getAddress, keccak256, recoverPublicKey, serializeTransaction, zeroAddress, type Address, type Hex, type TransactionSerializable } from 'viem';
import { publicKeyToAddress } from 'viem/accounts';
import { FACTORY, client } from './chain';
import { factoryAbi, vaultAbi } from './generated';

export type Verdict = { kind: 'exposed' | 'hidden'; sent: number } | { kind: 'vault' } | { kind: 'contract' };

export async function look(address: Address): Promise<Verdict> {
  const [code, sent] = await Promise.all([client.getCode({ address }), client.getTransactionCount({ address })]);
  // An ordinary wallet can point at some code and still be run by its own key. Its code then starts with ef0100.
  if (code && code !== '0x' && !code.toLowerCase().startsWith('0xef0100')) {
    const owner = FACTORY ? await client.readContract({ address, abi: vaultAbi, functionName: 'owner' }).catch(() => null) : null;
    const vault = owner && owner !== zeroAddress ? await client.readContract({ address: FACTORY!, abi: factoryAbi, functionName: 'vaultOf', args: [owner] }).catch(() => null) : null;
    return { kind: vault && getAddress(vault) === getAddress(address) ? 'vault' : 'contract' };
  }
  return { kind: sent > 0 ? 'exposed' : 'hidden', sent };
}

export type Proof = { publicKey: Hex; hash: Hex; at: number };

/** Finds the wallet's first transaction by halving in on the block where its count left zero, then works out the key. */
export async function firstKey(address: Address, onStep: (share: number) => void): Promise<Proof | null> {
  let low = 0n, high = await client.getBlockNumber();
  const whole = Math.log2(Number(high));
  while (high - low > 1n) {
    const step = (high - low) / 8n || 1n, at: bigint[] = [];
    for (let b = low + step; b < high && at.length < 7; b += step) at.push(b);
    const sent = await Promise.all(at.map((blockNumber) => client.getTransactionCount({ address, blockNumber })));
    const i = sent.findIndex((n) => n > 0);
    if (i < 0) low = at[at.length - 1]; else { high = at[i]; if (i) low = at[i - 1]; }
    onStep(1 - Math.log2(Number(high - low)) / whole);
  }
  const block = await client.getBlock({ blockNumber: high, includeTransactions: true });
  for (const tx of block.transactions) {
    if (tx.from.toLowerCase() !== address.toLowerCase() || !tx.r || !tx.s) continue;
    const old = tx.type === 'legacy' || tx.type === 'eip2930';
    const unsigned = {
      type: tx.type, chainId: tx.chainId, nonce: tx.nonce, to: tx.to, value: tx.value, data: tx.input, gas: tx.gas,
      ...(old ? { gasPrice: tx.gasPrice } : { maxFeePerGas: tx.maxFeePerGas, maxPriorityFeePerGas: tx.maxPriorityFeePerGas }),
      ...(tx.type !== 'legacy' && { accessList: tx.accessList }), ...(tx.type === 'eip7702' && { authorizationList: tx.authorizationList }),
    } as TransactionSerializable;
    // Without a stated parity: 27 and every odd number mean 0, 28 and every even number mean 1.
    const publicKey = await recoverPublicKey({ hash: keccak256(serializeTransaction(unsigned)), signature: { r: tx.r, s: tx.s, yParity: tx.yParity ?? Number(tx.v % 2n === 0n) } }).catch(() => null);
    // Only shown if it really leads back to this address.
    if (publicKey && publicKeyToAddress(publicKey) === getAddress(address)) return { publicKey, hash: tx.hash, at: Number(block.timestamp) * 1000 };
  }
  return null;
}
