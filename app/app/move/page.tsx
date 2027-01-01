import type { Metadata } from 'next';
import { MoveScreen } from '@/components/move';

export const metadata: Metadata = { title: 'Move tokens in' };
export default function Page() { return <MoveScreen />; }
