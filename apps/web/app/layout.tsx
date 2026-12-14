import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import './globals.css';

export const metadata: Metadata = {
  title: 'Immobilien-Investitions-Simulator',
  description: 'Deterministische und stochastische Simulation vermieteter Wohnimmobilien',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="de">
      <body className="min-h-screen bg-slate-50 text-slate-900 antialiased">
        <main className="mx-auto max-w-5xl px-6 py-10">{children}</main>
        <footer className="mx-auto max-w-5xl px-6 pb-10 text-xs text-slate-500">
          Keine Steuer- oder Anlageberatung. Alle Ergebnisse sind Modellrechnungen auf Basis der
          angegebenen Annahmen.
        </footer>
      </body>
    </html>
  );
}
