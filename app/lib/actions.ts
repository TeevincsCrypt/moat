import { createWalletClient, encodeFunctionData, http, maxUint256, parseEther, parseEventLogs, zeroAddress, type Address, type Hex, type TransactionReceipt, type WalletClient } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { RPC, chainNow, client, xlayer } from './chain';
import { Plain } from './errors';
import { vaultAbi } from './generated';
import { Action, actionDigest, encodeSwap, encodeWithdraw, openKey, unlock, type ActionId, type Swap, type VaultKey } from './keys';
import type { Saved } from './store';

/** Enough for several vault key requests at X Layer's usual network fee. */
export const LOW_GAS = parseEther('0.00005');
/** Moved to a new trading key: enough for a few hundred trades. */
export const TRADER_GAS = parseEther('0.002');

/** Gives the connected wallet, or nothing. See `useWallet`. */
export type GetWallet = () => Promise<WalletClient | undefined>;

/** The connected wallet, on X Layer. Adds the network to wallets that do not know it. */
export async function walletOnXLayer(get: GetWallet) {
  const wallet = await get();
  if (!wallet?.account) throw new Plain('Connect your wallet first.');
  const there = async () => (await wallet.getChainId()) === xlayer.id;
  if (!(await there())) {
    await wallet.switchChain({ id: xlayer.id }).catch(async (e) => {
      if (/reject|denied|cancel/i.test(String(e?.details ?? e?.message ?? e))) throw new Plain('Your wallet is on another network. Allow the switch to X Layer, then try again.');
      await wallet.addChain({ chain: xlayer }); // most wallets switch as part of this
      if (!(await there())) await wallet.switchChain({ id: xlayer.id });
    });
    if (!(await there())) throw new Plain('Switch your wallet to X Layer, then try again.');
  }
  return { wallet, account: wallet.account };
}

/** Can this key pay for a request that burns about `gas`, with room to spare? */
export async function canPay(address: Address, gas: bigint) {
  const [balance, price] = await Promise.all([client.getBalance({ address }), client.getGasPrice()]);
  return balance > gas * price * 2n;
}

const extra = (gas: bigint) => (gas * 13n) / 10n;

async function mined(hash: Hex): Promise<TransactionReceipt> {
  const receipt = await client.waitForTransactionReceipt({ hash, timeout: 90_000 });
  if (receipt.status !== 'success') throw new Plain('X Layer included the transaction but it failed, so nothing changed. Try again.');
  return receipt;
}

/** Send a call to the vault from the trading key. No pop-up. */
export async function sendFromTradingKey(tradingKey: Hex, call: { address: Address; functionName: 'trade' | 'freeze' | 'execute'; args?: readonly unknown[] }) {
  const account = privateKeyToAccount(tradingKey);
  const request = { ...call, abi: vaultAbi, account } as Parameters<typeof client.simulateContract>[0];
  await client.simulateContract(request);
  const gas = extra(await client.estimateContractGas(request as Parameters<typeof client.estimateContractGas>[0]));
  const wallet = createWalletClient({ account, chain: xlayer, transport: http(RPC) });
  const data = encodeFunctionData({ abi: vaultAbi, functionName: call.functionName, args: call.args } as Parameters<typeof encodeFunctionData>[0]);
  // Fees are set here from X Layer's own prices, not left to whatever a node suggests.
  const [price, tip, nonce] = await Promise.all([client.getGasPrice(), client.estimateMaxPriorityFeePerGas(), client.getTransactionCount({ address: account.address, blockTag: 'pending' })]);
  return mined(await wallet.sendTransaction({ to: call.address, data, gas, nonce, maxFeePerGas: price * 2n + tip, maxPriorityFeePerGas: tip }));
}

/** Send any contract call from the connected wallet, after checking that it will work. */
export async function sendFromWallet(get: GetWallet, request: { address: Address; abi: readonly unknown[]; functionName: string; args?: readonly unknown[]; value?: bigint }) {
  const { wallet, account } = await walletOnXLayer(get);
  const full = { ...request, account } as Parameters<typeof client.simulateContract>[0];
  await client.simulateContract(full);
  const gas = extra(await client.estimateContractGas(full as Parameters<typeof client.estimateContractGas>[0]));
  const data = encodeFunctionData(request as Parameters<typeof encodeFunctionData>[0]);
  return mined(await wallet.sendTransaction({ account, chain: xlayer, to: request.address, data, gas, value: request.value }));
}

export async function sendOkb(get: GetWallet, to: Address, value: bigint) {
  const { wallet, account } = await walletOnXLayer(get);
  return mined(await wallet.sendTransaction({ account, chain: xlayer, to, value }));
}

export const withKey = async <T,>(saved: Saved, password: string, use: (k: VaultKey) => Promise<T>): Promise<T> => {
  const key = openKey(await unlock(saved.box, password));
  try { return await use(key); } finally { key.wipe(); }
};

/**
 * Sign a request with the vault key and send it. Anybody may carry a signed request, so the trading key pays the
 * network fee when it can. If it cannot, or `via` asks for it, the connected wallet does.
 */
export async function act(vault: Address, key: VaultKey, action: ActionId, data: Hex | ((nonce: bigint) => Hex), send: { tradingKey?: Hex; wallet: GetWallet }) {
  const [nonce, now, keyHash] = await Promise.all([
    client.readContract({ address: vault, abi: vaultAbi, functionName: 'nonce' }),
    chainNow(),
    client.readContract({ address: vault, abi: vaultAbi, functionName: 'keyHash' }),
  ]);
  if (keyHash !== key.hash) throw new Plain('This vault now has a different vault key. Restore it with the newest recovery phrase.');
  const body = typeof data === 'function' ? data(nonce) : data;
  const deadline = now + 300n;
  const args = [action, body, deadline, key.publicKey, key.sign(actionDigest(vault, nonce, deadline, action, body))] as const;
  if (send.tradingKey && (await canPay(privateKeyToAccount(send.tradingKey).address, 500_000n)))
    return sendFromTradingKey(send.tradingKey, { address: vault, functionName: 'execute', args });
  if (!(await send.wallet())) throw new Plain('Your trading key is out of OKB for network fees. Connect your wallet to pay for this one.');
  return sendFromWallet(send.wallet, { address: vault, abi: vaultAbi, functionName: 'execute', args });
}

/**
 * A real attempt to rob a real vault: ask for everything, signed with a vault key made up on the spot. It is sent even
 * though it will be refused, so that the refusal is on record. All it can cost is the network fee.
 */
export async function robForReal(get: GetWallet, vault: Address) {
  const { wallet, account } = await walletOnXLayer(get);
  const [nonce, now] = await Promise.all([client.readContract({ address: vault, abi: vaultAbi, functionName: 'nonce' }), chainNow()]);
  const thief = openKey(crypto.getRandomValues(new Uint8Array(32))), deadline = now + 600n;
  const loot = encodeWithdraw(zeroAddress, account.address, maxUint256);
  const data = encodeFunctionData({ abi: vaultAbi, functionName: 'execute', args: [Action.Withdraw, loot, deadline, thief.publicKey, thief.sign(actionDigest(vault, nonce, deadline, Action.Withdraw, loot))] });
  thief.wipe();
  const hash = await wallet.sendTransaction({ account, chain: xlayer, to: vault, data, gas: 400_000n });
  const receipt = await client.waitForTransactionReceipt({ hash, timeout: 90_000 });
  return { hash, blocked: receipt.status !== 'success' };
}

export const tradeResult = (receipt: TransactionReceipt, vault: Address) =>
  parseEventLogs({ abi: vaultAbi, eventName: 'Traded', logs: receipt.logs }).find((l) => l.address.toLowerCase() === vault.toLowerCase())?.args;

export const vaultKeyTrade = (saved: Saved, password: string, swap: Swap, wallet: GetWallet) =>
  withKey(saved, password, (k) => act(saved.vault, k, Action.Trade, encodeSwap(swap), { tradingKey: saved.tradingKey, wallet }));
