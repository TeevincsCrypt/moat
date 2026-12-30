'use client';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { formatUnits, getAddress, isAddress, type Address } from 'viem';
import { useWalletClient } from 'wagmi';
import { sendFromTradingKey, tradeResult, vaultKeyTrade } from '@/lib/actions';
import { WOKB, chainNow, client } from '@/lib/chain';
import { Plain, explain } from '@/lib/errors';
import { amount, okb, parse, percent, short } from '@/lib/format';
import { vaultAbi } from '@/lib/generated';
import { findPools, quote, readToken } from '@/lib/pools';
import { patch, type Done, type Saved } from '@/lib/store';
import { useHoldings, useTask, useVault } from '@/lib/use';
import { NeedVault, Password, Problem, Tx } from './ui';

/** Seen trading against OKB on December 30, 2026. Names are read from the chain. */
const SEEN: Address[] = ['0xB6CEceAB302E2E4948951eE7843FC24E92933061', '0xe5AA3e35E30a48A08c6B213FcBbbf94B17dBF204', '0xB2561520d2A3CbFD3759D6Dc59a49402C8451111', '0xFF561747a5b116d721feF476438CB944A7fe511d'].map((a) => getAddress(a.toLowerCase()));

export const TradeScreen = () => <NeedVault>{(s) => <Trade saved={s} />}</NeedVault>;

function useSettled<T>(value: T, ms = 450) {
  const [v, set] = useState(value);
  useEffect(() => { const t = setTimeout(() => set(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}

function Trade({ saved }: { saved: Saved }) {
  const { data: state } = useVault(saved.vault);
  const { data: wallet } = useWalletClient();
  const held = useHoldings(saved.vault, state?.tokenCount);
  const seen = useQuery({ queryKey: ['seen'], staleTime: Infinity, queryFn: () => Promise.all(SEEN.map(readToken)) });
  const [text, setText] = useState(''), [buy, setBuy] = useState(true), [size, setSize] = useState('');
  const [slip, setSlip] = useState(3), [accept, setAccept] = useState(false), [done, setDone] = useState<Done | null>(null);
  const { busy, error, run, setError } = useTask();
  useEffect(() => { const t = new URLSearchParams(location.search).get('token'); if (t) { setText(t); setBuy(false); } }, []);

  const address = isAddress(text.trim(), { strict: false }) ? getAddress(text.trim().toLowerCase()) : null;
  const usable = address && address !== getAddress(WOKB) ? address : null;
  const token = useQuery({ queryKey: ['token', usable], enabled: !!usable, staleTime: Infinity, queryFn: () => readToken(usable!) });
  const pools = useQuery({ queryKey: ['pools', usable], enabled: !!token.data, staleTime: 60_000, queryFn: () => findPools(usable!) });
  const position = held.data?.find((h) => h.address === usable);

  const decimals = buy ? 18 : (token.data?.decimals ?? 18);
  const wanted = parse(size, decimals);
  const typed = useSettled(wanted);
  // Only ever ask about the amount now on screen, never one left over from the other side of the trade.
  const settled = typed === wanted ? wanted : null;
  const have = buy ? state?.okb : (position?.balance ?? 0n);
  const enough = wanted === null || have === undefined || wanted <= have;
  const q = useQuery({
    queryKey: ['quote', usable, buy, settled?.toString(), pools.data?.length], enabled: !!pools.data?.length && !!settled && !!state && enough && !busy,
    refetchInterval: 12_000, queryFn: () => quote(saved.vault, state!.implementation, pools.data!, buy, usable!, settled!),
  });
  const fresh = settled ? q.data : undefined;
  // How much of the limits this takes: the contract decides, by cost, when selling.
  const risk = useQuery({
    queryKey: ['risk', usable, buy, settled?.toString(), state?.remaining.toString()], enabled: !!usable && !!settled && enough,
    queryFn: async () => (buy ? settled! : client.readContract({ address: saved.vault, abi: vaultAbi, functionName: 'saleRisk', args: [usable!, settled!] }).catch(() => null)),
  });
  const off = state && (state.trader.key === '0x0000000000000000000000000000000000000000' || BigInt(Math.floor(Date.now() / 1000)) > state.trader.expiry);
  const over = !!state && risk.data !== undefined && (risk.data === null || risk.data > state.trader.perTrade || risk.data > state.remaining);
  const needsVaultKey = !!off || over;
  const loss = fresh?.back !== undefined && settled ? 1 - Number((fresh.back * 1_000_000n) / settled) / 1_000_000 : null;
  const stuck = buy && fresh?.back === 0n;
  const risky = stuck || (loss !== null && loss > 0.25);
  const symbol = token.data?.symbol ?? '';

  const go = (password?: string) => run('trade', async () => {
    if (!usable || !wanted || !state || !token.data || !pools.data) return;
    setDone(null);
    const now = await quote(saved.vault, state.implementation, pools.data, buy, usable, wanted, false);
    if (!now) throw new Plain('No pool will take this trade right now.');
    if (fresh && now.out * 100n < fresh.out * BigInt(100 - slip)) throw new Plain('The price changed since the quote you saw. Check the new one and try again.');
    if (buy && now.back === 0n && !accept) throw new Plain('This token cannot be sold back right now. Tick the box if you still want it.');
    const swap = { venue: now.pool.venue, buy, token: usable, amountIn: wanted, minOut: (now.out * BigInt(1000 - slip * 10)) / 1000n, deadline: (await chainNow()) + 120n, route: now.pool.route };
    const receipt = password === undefined
      ? await sendFromTradingKey(saved.tradingKey, { address: saved.vault, functionName: 'trade', args: [swap] })
      : await vaultKeyTrade(saved, password, swap, wallet);
    const r = tradeResult(receipt, saved.vault);
    const entry: Done = { hash: receipt.transactionHash, at: Date.now(), buy, token: usable, symbol: token.data.symbol, decimals: token.data.decimals, amountIn: String(r?.amountIn ?? wanted), amountOut: String(r?.amountOut ?? 0n), byVaultKey: password !== undefined };
    patch({ history: [entry, ...saved.history].slice(0, 100) });
    setDone(entry); setSize(''); setAccept(false);
  });

  const choose = (a: string) => { setText(a); setSize(''); setDone(null); setError(null); setAccept(false); };
  return (
    <main>
      <h1>Trade</h1>
      <div className="stack">
        <label>Token address<input className="mono" placeholder="0x…" autoComplete="off" spellCheck={false} value={text} onChange={(e) => choose(e.target.value)} /></label>
        {!usable && <>
          {text.trim() && <p className="note">{address ? 'That is wrapped OKB itself. Pick another token.' : 'That is not a complete token address.'}</p>}
          {!!held.data?.length && <><span className="soft small">In your vault</span><div className="chips">{held.data.map((t) => <button key={t.address} className="plain chip" onClick={() => { choose(t.address); setBuy(false); }}>{t.symbol}</button>)}</div></>}
          <span className="soft small">Traded recently on X Layer. Not recommendations.</span>
          <div className="chips">{seen.data?.map((t) => <button key={t.address} className="plain chip" onClick={() => { choose(t.address); setBuy(true); }}>{t.symbol}</button>)}</div>
        </>}
        {usable && token.data && <div className="row"><h2>{symbol} <span className="mono soft">{short(usable)}</span></h2><button className="link" onClick={() => choose('')}>Change token</button></div>}
        {(token.error || pools.error) && <Problem text={token.error ? 'There is no readable token at that address on X Layer.' : explain(pools.error)} />}
        {pools.data?.length === 0 && <p className="note">Moat found no OKB pool for {symbol} on Uniswap v2, v3 or v4, so it can’t trade it.</p>}
      </div>

      {!!pools.data?.length && (
        <div className="card fast">
          <div className="seg"><button aria-pressed={buy} onClick={() => { setBuy(true); setSize(''); }}>Buy</button><button aria-pressed={!buy} onClick={() => { setBuy(false); setSize(''); }}>Sell</button></div>
          <label>{buy ? 'Spend, in OKB' : `Sell, in ${symbol}`}<input className="big" inputMode="decimal" placeholder="0" value={size} onChange={(e) => { setSize(e.target.value); setAccept(false); setError(null); }} /></label>
          <div className="row"><span className="soft small">{have === undefined ? ' ' : buy ? `Vault holds ${okb(have)}` : `Vault holds ${amount(have, decimals)} ${symbol}`}</span>
            <div className="chips">{[25, 50, 100].map((n) => <button key={n} type="button" className="plain chip" disabled={!have} onClick={() => setSize(formatUnits((have! * BigInt(n)) / 100n, decimals))}>{n === 100 ? 'All' : `${n}%`}</button>)}</div></div>
          {size && wanted === null && <p className="note">Enter a plain number, like 0.05.</p>}
          {!enough && <p className="note">That is more than the vault holds.</p>}
          {!!wanted && enough && (q.error ? <Problem text={explain(q.error)} /> : settled && q.data === null
            ? <p className="note bad">No pool will take this trade right now. The token may block it, or there is too little liquidity.</p>
            : <dl aria-live="polite">
                <dt>You get about</dt><dd>{fresh ? (buy ? `${amount(fresh.out, token.data?.decimals)} ${symbol}` : okb(fresh.out)) : '…'}</dd>
                <dt>Price impact</dt><dd>{fresh ? (fresh.impact === undefined ? 'unknown' : percent(fresh.impact)) : '…'}</dd>
                {buy && <><dt>Selling straight back would lose</dt><dd>{loss === null ? '…' : stuck ? 'all of it' : percent(loss)}</dd></>}
                <dt>Moat fee, included</dt><dd>0.25%</dd>
                <dt>Pool</dt><dd>{fresh?.pool.name ?? '…'}</dd>
                <dt>Uses of today’s limit</dt><dd>{needsVaultKey ? 'needs vault key' : risk.data === undefined || risk.data === null ? '…' : okb(risk.data)}</dd>
              </dl>)}
          <label>Slippage allowed<select value={slip} onChange={(e) => setSlip(Number(e.target.value))}>{[1, 3, 5, 10, 20].map((n) => <option key={n} value={n}>{n}%</option>)}</select></label>
          {fresh && risky && <>
            <p className="note bad">{stuck ? `${symbol} cannot be sold back right now. If you buy it, you may never get your OKB back.` : `Selling straight back would lose ${percent(loss!)}. The token may charge a heavy tax or have little liquidity.`}</p>
            <label className="check"><input type="checkbox" checked={accept} onChange={(e) => setAccept(e.target.checked)} />I understand and still want to buy.</label></>}
          <Problem text={error} />
          {needsVaultKey && !!wanted && enough
            ? <><p className="note">{off ? 'Your trading key is off or has expired. ' : risk.data === null ? 'The trading key can only sell what this vault bought. ' : 'This is above your limits. '}Your vault key can approve it.</p>
                <Password button={buy ? `Buy ${symbol}` : `Sell ${symbol}`} busy={!!busy} disabled={!fresh || (risky && !accept)} onDone={(p) => void go(p)} /></>
            : <button className="fastb full" disabled={!!busy || !fresh || !enough || risk.data === undefined || (risky && !accept)} onClick={() => void go()}>{busy ? 'Trading…' : buy ? `Buy ${symbol}` : `Sell ${symbol}`}</button>}
        </div>
      )}
      {done && <p className="note good" role="status">{done.buy ? `Bought ${amount(BigInt(done.amountOut), done.decimals)} ${done.symbol} for ${okb(BigInt(done.amountIn))}.` : `Sold ${amount(BigInt(done.amountIn), done.decimals)} ${done.symbol} for ${okb(BigInt(done.amountOut))}.`} <Tx hash={done.hash} /></p>}
      {state && <p className="soft">{okb(state.remaining)} left of today’s {okb(state.trader.dailyLimit)} limit. Selling what you bought today is free.</p>}
    </main>
  );
}
