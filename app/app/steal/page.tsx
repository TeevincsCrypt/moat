import type { Metadata } from 'next';
import { StealScreen } from '@/components/steal';

export const metadata: Metadata = { title: 'Try to steal it' };
export default function Page() { return <StealScreen />; }
