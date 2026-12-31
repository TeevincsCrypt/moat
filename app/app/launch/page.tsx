import type { Metadata } from 'next';
import { LaunchScreen } from '@/components/launch';

export const metadata: Metadata = { title: 'Launch', robots: { index: false, follow: false } };
export default function Page() { return <LaunchScreen />; }
