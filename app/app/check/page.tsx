import type { Metadata } from 'next';
import { CheckScreen } from '@/components/check';

export const metadata: Metadata = { title: 'Is your key already public?', description: 'Paste an X Layer address. See the public key it has already given away, the one thing a future quantum computer would need.' };
export default function Page() { return <CheckScreen />; }
