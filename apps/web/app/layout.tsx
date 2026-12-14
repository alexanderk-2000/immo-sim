import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Nav } from '@/components/nav';
import { ScenarioProvider } from '@/lib/scenario-store';
import './globals.css';

export const metadata: Metadata = {
  title: 'Immobilien-Investitions-Simulator',
  description: 'Deterministische und stochastische Simulation vermieteter Wohnimmobilien',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="de">
      <body className="min-h-screen bg-slate-50 text-slate-900 antialiased">
        <ScenarioProvider>
          <header className="border-b border-slate-200 bg-white">
            <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-6 py-3">
              <Link href="/" className="font-semibold">
                Immo-Sim
              </Link>
              <Nav />
            </div>
          </header>
          <main className="mx-auto max-w-6xl px-6 py-10">{children}</main>
        </ScenarioProvider>
        <footer className="mx-auto flex max-w-6xl flex-wrap justify-between gap-2 px-6 pb-10 text-xs text-slate-500">
          <span>
            Keine Steuer- oder Anlageberatung. Alle Ergebnisse sind Modellrechnungen auf Basis der
            angegebenen Annahmen.
          </span>
          <Link href="/annahmen" className="underline">
            Annahmen & Quellen
          </Link>
        </footer>
      </body>
    </html>
  );
}
