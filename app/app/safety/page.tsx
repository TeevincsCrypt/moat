import type { Metadata } from 'next';
import { SafetyScreen } from '@/components/safety';

export const metadata: Metadata = { title: 'Safety' };
export default function Page() { return <SafetyScreen />; }
