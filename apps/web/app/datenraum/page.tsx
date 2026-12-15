import type { Metadata } from 'next';
import { Dataroom } from '@/components/dataroom/dataroom';

export const metadata: Metadata = { title: 'Datenraum · Immo-Sim' };

export default function DatenraumPage() {
  return <Dataroom />;
}
