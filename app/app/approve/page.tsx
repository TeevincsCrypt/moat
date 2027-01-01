import type { Metadata } from 'next';
import { ApproveScreen } from '@/components/approve';

export const metadata: Metadata = { title: 'Approve a request' };
export default function Page() { return <ApproveScreen />; }
