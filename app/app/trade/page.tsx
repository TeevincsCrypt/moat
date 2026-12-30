import type { Metadata } from 'next';
import { TradeScreen } from '@/components/trade';

export const metadata: Metadata = { title: 'Trade' };
export default function Page() { return <TradeScreen />; }
