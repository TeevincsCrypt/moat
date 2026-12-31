'use client';
import { useQuery } from '@tanstack/react-query';
import type { IChartApi, ISeriesApi, ISeriesMarkersPluginApi, Time, UTCTimestamp } from 'lightweight-charts';
import { useEffect, useRef, useState } from 'react';
import { explain } from '@/lib/errors';
import { usd } from '@/lib/format';
import { FRAMES, candles, type Frame, type Market } from '@/lib/market';
import type { Done } from '@/lib/store';

type Parts = { chart: IChartApi; price: ISeriesApi<'Candlestick'>; volume: ISeriesApi<'Histogram'>; marks: ISeriesMarkersPluginApi<Time> };

export function Chart({ market, state, mine }: { market?: Market; state: string | null; mine: Done[] }) {
  const box = useRef<HTMLDivElement>(null);
  const [parts, setParts] = useState<Parts | null>(null), [frame, setFrame] = useState<Frame>('15m');
  const shown = useRef('');
  const q = useQuery({ queryKey: ['candles', market?.pool, frame], enabled: !!market, refetchInterval: 60_000, retry: 2, retryDelay: 6000, queryFn: () => candles(market!, frame) });

  useEffect(() => {
    let chart: IChartApi | undefined, gone = false;
    void import('lightweight-charts').then((lib) => {
      if (gone || !box.current) return;
      const css = getComputedStyle(document.documentElement), c = (n: string) => css.getPropertyValue(n).trim();
      chart = lib.createChart(box.current, {
        autoSize: true, layout: { background: { color: 'transparent' }, textColor: c('--soft'), fontFamily: getComputedStyle(document.body).fontFamily, fontSize: 12 },
        grid: { vertLines: { visible: false }, horzLines: { color: '#ffffff0d' } }, rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.08, bottom: 0.24 } },
        timeScale: { borderVisible: false, timeVisible: true, secondsVisible: false }, localization: { priceFormatter: usd }, handleScroll: { vertTouchDrag: false },
      });
      const price = chart.addSeries(lib.CandlestickSeries, { upColor: c('--green'), downColor: c('--red'), wickUpColor: c('--green'), wickDownColor: c('--red'), borderVisible: false, priceFormat: { type: 'custom', formatter: usd, minMove: 1e-12 } });
      const volume = chart.addSeries(lib.HistogramSeries, { priceScaleId: 'volume', lastValueVisible: false, priceLineVisible: false });
      volume.priceScale().applyOptions({ scaleMargins: { top: 0.84, bottom: 0 } });
      setParts({ chart, price, volume, marks: lib.createSeriesMarkers(price, []) });
    });
    return () => { gone = true; chart?.remove(); };
  }, []);

  const key = `${market?.pool} ${frame}`;
  useEffect(() => {
    if (!parts) return;
    const rows = market ? (q.data ?? []) : [];
    parts.price.setData(rows.map((r) => ({ ...r, time: r.time as UTCTimestamp })));
    parts.volume.setData(rows.map((r) => ({ time: r.time as UTCTimestamp, value: r.volume, color: r.close >= r.open ? '#8be9b440' : '#ff8f7a40' })));
    // Your own trades, on the candle they happened in.
    parts.marks.setMarkers(rows.length ? [...mine].reverse().flatMap((d) => { const at = rows.findLast((r) => r.time * 1000 <= d.at); return at ? [{ time: at.time as UTCTimestamp, position: d.buy ? 'belowBar' as const : 'aboveBar' as const, shape: d.buy ? 'arrowUp' as const : 'arrowDown' as const, color: '#ffbe5c', text: d.buy ? 'You bought' : 'You sold' }] : []; }) : []);
    if (rows.length && shown.current !== key) { shown.current = key; parts.chart.timeScale().setVisibleLogicalRange({ from: Math.max(-2, rows.length - Math.max(40, (box.current?.clientWidth ?? 600) / 8)), to: rows.length + 3 }); }
  }, [parts, q.data, market, key, mine]);

  const wait = state ?? (q.error ? explain(q.error) : !market || q.isPending ? 'Loading chart…' : !q.data?.length ? 'No candles for this period yet.' : null);
  return (
    <div className="card">
      <div className="frames" role="group" aria-label="Candle length">{(Object.keys(FRAMES) as Frame[]).map((f) => <button key={f} aria-pressed={frame === f} onClick={() => setFrame(f)}>{f}</button>)}</div>
      <div className={`chart${state ? ' none' : ''}`} role="img" aria-label={market ? `Price chart of ${market.symbol} in dollars, now ${usd(market.price)}` : 'Price chart'}>{wait && <p className="wait soft">{wait}</p>}<div ref={box} style={{ height: '100%', visibility: wait ? 'hidden' : 'visible' }} /></div>
    </div>
  );
}
