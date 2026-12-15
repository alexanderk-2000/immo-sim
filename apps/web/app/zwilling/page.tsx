import type { Metadata } from 'next';
import { TwinWorkbench } from '@/components/twin/TwinWorkbench';

export const metadata: Metadata = { title: '3D-Zwilling · Immo-Sim' };

export default function ZwillingPage() {
  return <TwinWorkbench />;
}
