import type { Metadata } from 'next';
import { VaultScreen } from '@/components/vault';

export const metadata: Metadata = { title: 'Your vault' };
export default function Page() { return <VaultScreen />; }
