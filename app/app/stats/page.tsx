import type { Metadata } from 'next';
import { StatsScreen } from '@/components/stats';

export const metadata: Metadata = { title: 'Stats' };
export default function Page() { return <StatsScreen />; }
