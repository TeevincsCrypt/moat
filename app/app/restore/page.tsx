import type { Metadata } from 'next';
import { RestoreScreen } from '@/components/restore';

export const metadata: Metadata = { title: 'Restore a vault' };
export default function Page() { return <RestoreScreen />; }
