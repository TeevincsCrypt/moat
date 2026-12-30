import type { Metadata } from 'next';
import { OpenScreen } from '@/components/open';

export const metadata: Metadata = { title: 'Open a vault' };
export default function Page() { return <OpenScreen />; }
