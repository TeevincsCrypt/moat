import type { Metadata } from 'next';
import { DocsScreen } from '@/components/docs';

export const metadata: Metadata = { title: 'For other apps' };
export default function Page() { return <DocsScreen />; }
