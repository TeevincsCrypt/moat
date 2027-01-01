'use client';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { formatUnits, getAddress, isAddress, type Address } from 'viem';
import { sendFromTradingKey, tradeResult, vaultKeyTrade } from '@/lib/actions';
import { FACTORY, WOKB, addressUrl, chainNow, client } from '@/lib/chain';
import { Plain, explain } from '@/lib/errors';
import { ago, amount, count, move, okb, parse, percent, short, usd } from '@/lib/format';
import { vaultAbi } from '@/lib/generated';
import { labelOf, type Label } from '@/lib/known';
import { listed, marketsOf, prints, type Market } from '@/lib/market';
import { findPools, openToVaults, quote, readToken, type Pool, type Token } from '@/lib/pools';
import { patch, type Done, type Saved } from '@/lib/store';
import { useHoldings, useReady, useSaved, useTask, useVault, useWallet, type VaultState } from '@/lib/use';
import { Chart } from './chart';
import { Password, Problem, Tx } from './ui';

/** Seen trading against OKB on December 30, 2026. Shown when the chart service cannot be reached. */
const SEEN: Address[] = ['0xB6CEceAB302E2E4948951eE7843FC24E92933061', '0xe5AA3e35E30a48A08c6B213FcBbbf94B17dBF204', '0xB2561520d2A3CbFD3759D6Dc59a49402C8451111', '0xFF561747a5b116d721feF476438CB944A7fe511d'].map((a) => getAddress(a.toLowerCase()));

function useSettled<T>(value: T, ms = 450) {
  const [v, set] = useState(value);
  useEffect(() => { const t = setTimeout(() => set(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}

const Move = ({ x }: { x: number | null | undefined }) => (x === null || x === undefined ? <span className="soft">–</span> : <span className={x < 0 ? 'down' : 'up'}>{move(x)}</span>);
/** A plain mark made from the address. Loading a token's own picture would tell its creator who is looking. */
export const Mark = ({ token, symbol }: { token: Address; symbol: string }) => <span className="mark" aria-hidden="true" style={{ background: `oklch(0.5 0.1 ${parseInt(token.slice(2, 6), 16) % 360})` }}>{[...symbol][0]}</span>;

export const Badge = ({ label }: { label: Label }) => (!label ? null : label.kind === 'verified' ? <span className="badge ok" title={`Same address as ${label.issuer} publishes`}>Verified</span> : label.kind === 'copy' ? <span className="badge no">Not the real {label.of}</span> : <span className="badge hot">New, high risk</span>);

export function TradeScreen() {
  const ready = useReady();
  const saved = useSaved();
  if (!ready) return <main aria-busy="true"><p className="soft">Loading…</p></main>;
  return <Terminal saved={saved} />;
}

function Terminal({ saved }: { saved: Saved | null }) {
  const { data: state } = useVault(saved?.vault);
  const held = useHoldings(saved?.vault, state?.tokenCount);
  const [text, setText] = useState(''), [buy, setBuy] = useState(true), [tab, setTab] = useState<'trending' | 'new' | 'held'>('trending');
  useEffect(() => { const q = new URLSearchParams(location.search), t = q.get('token'); if (t) { setText(t); setBuy(q.get('side') === 'buy'); } }, []);

  const address = isAddress(text.trim(), { strict: false }) ? getAddress(text.trim().toLowerCase()) : null;
  const usable = address && address !== getAddress(WOKB) ? address : null;
  const list = useQuery({ queryKey: ['listed', tab], enabled: tab !== 'held', refetchInterval: 60_000, staleTime: 30_000, retry: 2, retryDelay: 6000, queryFn: async () => { const all = await listed(tab as 'trending' | 'new'); return tab === 'new' ? openToVaults(all) : all; } });
  const seen = useQuery({ queryKey: ['seen'], enabled: !!list.error, staleTime: Infinity, queryFn: () => Promise.all(SEEN.map(readToken)) });
  const token = useQuery({ queryKey: ['token', usable], enabled: !!usable, staleTime: Infinity, queryFn: () => readToken(usable!) });
  const pools = useQuery({ queryKey: ['pools', usable], enabled: !!token.data, staleTime: 60_000, queryFn: () => findPools(usable!) });
  const markets = useQuery({ queryKey: ['markets', usable], enabled: !!usable, refetchInterval: 30_000, retry: 2, retryDelay: 6000, queryFn: () => marketsOf(usable!) });
  const market = markets.data?.[0];
  const label = usable && token.data ? labelOf(usable, token.data.symbol, markets.data?.length ? Math.min(...markets.data.map((m) => m.createdAt)) : undefined) : null;

  // Some pools are only known once the market data arrives, so look once more if none was found before that.
  const missed = !!market && pools.data?.length === 0;
  useEffect(() => { if (missed) void pools.refetch(); }, [missed]); // eslint-disable-line react-hooks/exhaustive-deps

  const choose = (a: string, side = true) => {
    setText(a); setBuy(side);
    history.replaceState(null, '', a ? `?token=${a}${side ? '&side=buy' : ''}` : location.pathname);
    if (a) scrollTo({ top: 0 });
  };
  // On a wide screen there is room for the list and a token, so start with one open.
  const first = list.data?.[0]?.token;
  useEffect(() => { if (first && !text && !new URLSearchParams(location.search).get('token') && matchMedia('(min-width: 1100px)').matches) setText(first); }, [first]); // eslint-disable-line react-hooks/exhaustive-deps

  const word = usable ? '' : text.trim().toLowerCase();
  const rows = (list.data ?? []).filter((m) => !word || m.symbol.toLowerCase().includes(word));
  const row = (a: Address, symbol: string, small: string, right: React.ReactNode, under: React.ReactNode, side = true, since?: number) => (
    <li key={a}><button className="pick" aria-current={usable === a ? 'true' : undefined} onClick={() => choose(a, side)}><Mark token={a} symbol={symbol} /><span><b>{symbol}</b><small>{small}</small><Badge label={labelOf(a, symbol, since)} /></span><span className="n"><b>{right}</b><small>{under}</small></span></button></li>
  );
  return (
    <main className={`term${usable ? ' open' : ''}`}>
      <aside className="card finder">
        <h1>Trade</h1>
        <label className="find"><span className="hide">Search or paste a token address</span><input placeholder="Search, or paste a token address" autoComplete="off" spellCheck={false} value={text} onFocus={(e) => e.target.select()} onChange={(e) => (isAddress(e.target.value.trim(), { strict: false }) ? choose(e.target.value.trim()) : setText(e.target.value))} /></label>
        <div className="seg small">{([['trending', 'Trending'], ['new', 'New'], ...(saved ? [['held', 'Yours']] : [])] as [typeof tab, string][]).map(([id, name]) => <button key={id} aria-pressed={tab === id} onClick={() => setTab(id)}>{name}</button>)}</div>
        {address && !usable && <p className="note">That is wrapped OKB itself. Pick another token.</p>}
        <ul className="picks">
          {tab === 'held' ? held.data?.map((t) => row(t.address, t.symbol, `${amount(t.balance, t.decimals)} held`, t.cost ? okb(t.cost) : '–', 'paid', false))
            : list.error ? seen.data?.map((t) => row(t.address, t.symbol, short(t.address), '', ''))
            : rows.map((m) => row(m.token, m.symbol, tab === 'new' ? `${ago(m.createdAt)} old` : `${usd(m.volume)} traded`, usd(m.price), <Move x={m.change?.h24} />, true, m.createdAt))}
        </ul>
        {tab === 'held' ? !held.data?.length && <p className="soft">{held.data ? 'Tokens you buy show up here.' : 'Reading X Layer…'}</p>
          : list.isPending ? <p className="soft">Loading tokens…</p>
          : list.error ? <p className="soft small">{explain(list.error)} These tokens traded on X Layer in December.</p>
          : !rows.length && <p className="soft">{word ? 'No match in this list. Paste the token’s address to open it.' : 'Nothing to show right now.'}</p>}
        <p className="soft small">Not recommendations. Anyone can create a token, and most lose their value.</p>
      </aside>

      <section className="board2" aria-label="Chart and trades">
        {!usable ? <div className="card empty"><h2>Pick a token</h2><p className="soft">Its chart and recent trades show up here.</p></div> : <>
          <div className="card head">
            <button className="link back" onClick={() => choose('')}>All tokens</button>
            <div className="row"><div className="name">{token.data && <Mark token={usable} symbol={token.data.symbol} />}<div><h2>{token.data?.symbol ?? '…'}</h2><a className="mono soft" href={addressUrl(usable)} target="_blank" rel="noreferrer">{short(usable)}</a></div></div>
              <div className="price"><b>{usd(market?.price ?? null)}</b><Move x={market?.change?.h24} /></div></div>
            {token.error && <Problem text="There is no readable token at that address on X Layer." />}
            {label && <p className={`note${label.kind === 'verified' ? '' : label.kind === 'copy' ? ' bad' : ' warn'}`}>{label.kind === 'verified' ? <><b>Verified.</b> This is the address {label.issuer} publishes. <a href={label.source} target="_blank" rel="noreferrer">See their list</a></>
              : label.kind === 'copy' ? <><b>Not the real {label.of}.</b> It uses the same name, but it isn’t the {label.of} that {label.issuer} issues on X Layer.</>
              : <><b>New, high risk.</b> Its first pool is less than two days old. Prices of tokens this young can fall to almost nothing in minutes.</>}</p>}
            {market && <dl className="facts2">
              <div><dt>Value of all tokens</dt><dd>{usd(market.fdv)}</dd></div><div><dt>In the pool</dt><dd>{usd(market.liquidity)}</dd></div><div><dt>Traded, 24h</dt><dd>{usd(market.volume)}</dd></div>
              <div><dt>Buys / sells, 24h</dt><dd><span className="up">{count(market.buys).replace('.00', '')}</span> / <span className="down">{count(market.sells).replace('.00', '')}</span></dd></div><div><dt>5m</dt><dd><Move x={market.change?.m5} /></dd></div><div><dt>1h</dt><dd><Move x={market.change?.h1} /></dd></div><div><dt>Pool age</dt><dd>{ago(market.createdAt)}</dd></div></dl>}
          </div>
          <Chart market={market} state={markets.error ? explain(markets.error) : markets.data && !market ? 'No chart for this token yet.' : null} mine={saved?.history.filter((h) => h.token === usable) ?? []} />
          <Tape market={market} symbol={token.data?.symbol ?? ''} mine={saved?.history.filter((h) => h.token === usable) ?? []} />
        </>}
      </section>

      <section className="side" aria-label="Your order">
        {!saved ? <div className="card fast"><h2>Trade from a vault</h2><p>Open a vault to trade here with no wallet pop-ups. If the trading key leaks, the thief still can’t withdraw.</p>
            {FACTORY && <Link className="button fastb full" href="/open/">Open a vault</Link>}<Link className="button plain full" href="/restore/">Restore a vault</Link></div>
          : usable && token.data ? <Order key={usable} saved={saved} state={state} token={token.data} usable={usable} pools={pools.data} poolsError={pools.error} position={held.data?.find((h) => h.address === usable)} buy={buy} setBuy={setBuy} />
          : <div className="card fast"><h2>{usable ? 'Loading…' : 'Your vault'}</h2><p>{state ? `${okb(state.okb)} ready to trade.` : 'Reading X Layer…'}</p></div>}
        {saved && state && <Limits state={state} />}
      </section>
      <p className="soft small credit">Prices, charts and recent trades: <a href="https://www.geckoterminal.com/x-layer/pools" target="_blank" rel="noreferrer">GeckoTerminal</a>. It can see which tokens you look at, but never your keys or vault. What your trade pays is quoted by X Layer itself.</p>
    </main>
  );
}

function Limits({ state }: { state: VaultState }) {
  const { dailyLimit, perTrade } = state.trader;
  const left = dailyLimit ? Number((state.remaining * 1000n) / dailyLimit) / 10 : 0;
  return <div className="card limits"><div className="row"><span className="soft">Daily limit left</span><b>{amount(state.remaining)} of {okb(dailyLimit)}</b></div><div className="meter" role="img" aria-label={`${Math.round(left)}% of today’s limit is left`}><i style={{ width: `${left}%` }} /></div>
    <p className="soft small">{okb(perTrade)} at most per trade. Selling what you bought today is free. <Link href="/safety/">Change</Link></p></div>;
}

function Tape({ market, symbol, mine }: { market?: Market; symbol: string; mine: Done[] }) {
  const [own, setOwn] = useState(false);
  const q = useQuery({ queryKey: ['prints', market?.pool], enabled: !!market && !own, refetchInterval: 20_000, retry: 2, retryDelay: 6000, queryFn: () => prints(market!) });
  return (
    <div className="card tape">
      <div className="seg small"><button aria-pressed={!own} onClick={() => setOwn(false)}>Everyone’s trades</button><button aria-pressed={own} onClick={() => setOwn(true)}>Yours</button></div>
      {own ? !mine.length ? <p className="soft">Your {symbol} trades from this device show up here.</p>
          : <div className="scroll"><table className="table"><thead><tr><th>When</th><th>Side</th><th className="n">OKB</th><th className="n">{symbol}</th><th className="n">Details</th></tr></thead><tbody>{mine.map((d) => <tr key={d.hash}><td>{ago(d.at)}</td><td className={d.buy ? 'up' : 'down'}>{d.buy ? 'Buy' : 'Sell'}</td><td className="n">{amount(BigInt(d.buy ? d.amountIn : d.amountOut))}</td><td className="n">{amount(BigInt(d.buy ? d.amountOut : d.amountIn), d.decimals)}</td><td className="n"><Tx hash={d.hash}>View</Tx></td></tr>)}</tbody></table></div>
        : q.error ? <p className="soft">{explain(q.error)}</p> : !q.data ? <p className="soft">{market ? 'Loading trades…' : 'No trades to show yet.'}</p>
          : <div className="scroll"><table className="table"><thead><tr><th>When</th><th>Side</th><th className="n">Dollars</th><th className="n">{symbol}</th><th className="n">Price</th><th className="n">Details</th></tr></thead><tbody>{q.data.map((t, i) => <tr key={t.hash + i}><td>{ago(t.at)}</td><td className={t.buy ? 'up' : 'down'}>{t.buy ? 'Buy' : 'Sell'}</td><td className="n">{usd(t.usd)}</td><td className="n">{count(t.amount)}</td><td className="n">{usd(t.price)}</td><td className="n"><Tx hash={t.hash}>View</Tx></td></tr>)}</tbody></table></div>}
    </div>
  );
}

type Held = NonNullable<ReturnType<typeof useHoldings>['data']>[number];
function Position({ saved, state, h, pools }: { saved: Saved; state: VaultState; h: Held; pools: Pool[] }) {
  const worth = useQuery({ queryKey: ['worth', h.address, h.balance.toString()], refetchInterval: 30_000, staleTime: 15_000, queryFn: () => quote(saved.vault, state.implementation, pools, false, h.address, h.balance, false) });
  const now = worth.data?.out, gain = now !== undefined && h.cost > 0n ? (Number(now) / Number(h.cost) - 1) * 100 : null;
  return <div className="card"><div className="row"><h3>Your {h.symbol}</h3><b><Move x={gain} /></b></div><dl><dt>You hold</dt><dd>{amount(h.balance, h.decimals)}</dd><dt>You paid</dt><dd>{h.cost ? okb(h.cost) : '–'}</dd><dt>Sells for now</dt><dd>{worth.isPending ? '…' : worth.error ? 'unknown' : worth.data ? okb(worth.data.out) : 'can’t sell'}</dd></dl></div>;
}

function Order({ saved, state, token: info, usable, pools: found, poolsError, position, buy, setBuy }: { saved: Saved; state?: VaultState; token: Token; usable: Address; pools?: Pool[]; poolsError: unknown; position?: Held; buy: boolean; setBuy: (b: boolean) => void }) {
  const wallet = useWallet();
  const token = { data: info }, pools = { data: found };
  const [size, setSize] = useState(''), [slip, setSlip] = useState(3), [accept, setAccept] = useState(false), [done, setDone] = useState<Done | null>(null);
  const { busy, error, run, setError } = useTask();

  const decimals = buy ? 18 : (token.data?.decimals ?? 18);
  const wanted = parse(size, decimals);
  const typed = useSettled(wanted);
  // Only ever ask about the amount now on screen, never one left over from the other side of the trade.
  const settled = typed === wanted ? wanted : null;
  const have = buy ? state?.okb : (position?.balance ?? 0n);
  // For buying, the buttons are shares of what the trading key may spend in one go, so none of them needs the vault key.
  const most = !buy || !state ? have : [state.okb, state.trader.perTrade, state.remaining].reduce((x, y) => (x < y ? x : y));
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

  if (poolsError) return <div className="card fast"><Problem text={explain(poolsError)} /></div>;
  if (!found) return <div className="card fast"><p className="soft">Looking for pools…</p></div>;
  if (!found.length) return <p className="note">Moat found no pool for {symbol} and OKB that a vault can use, so it can’t trade it. It uses Uniswap v2, v3 and v4.</p>;
  return (
    <>
      <div className="card fast">
        <div className="seg"><button aria-pressed={buy} onClick={() => { setBuy(true); setSize(''); setAccept(false); }}>Buy</button><button aria-pressed={!buy} onClick={() => { setBuy(false); setSize(''); setAccept(false); }}>Sell</button></div>
        <label>{buy ? 'Spend, in OKB' : `Sell, in ${symbol}`}<input className="big" inputMode="decimal" placeholder="0" value={size} onChange={(e) => { setSize(e.target.value); setAccept(false); setError(null); }} /></label>
        <div className="row"><span className="soft small">{have === undefined ? ' ' : buy ? `Vault holds ${okb(have)}` : `Vault holds ${amount(have, decimals)} ${symbol}`}</span>
          <div className="chips">{[25, 50, 100].map((n) => <button key={n} type="button" className="plain chip" disabled={!most} title={buy ? 'Of the most your trading key can spend now' : undefined} onClick={() => setSize(formatUnits((most! * BigInt(n)) / 100n, decimals))}>{n < 100 ? `${n}%` : buy ? 'Max' : 'All'}</button>)}</div></div>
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
      {done && <p className="note good" role="status">{done.buy ? `Bought ${amount(BigInt(done.amountOut), done.decimals)} ${done.symbol} for ${okb(BigInt(done.amountIn))}.` : `Sold ${amount(BigInt(done.amountIn), done.decimals)} ${done.symbol} for ${okb(BigInt(done.amountOut))}.`} <Tx hash={done.hash} /></p>}
      {state && position && <Position saved={saved} state={state} h={position} pools={found} />}
    </>
  );
}
