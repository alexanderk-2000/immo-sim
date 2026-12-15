import Link from 'next/link';
import { NAV_ITEMS } from '@/lib/nav-items';
import { ExamplePicker } from '@/components/wizard/example-picker';

const DESCRIPTIONS: Record<string, string> = {
  '/datenraum': 'Exposé und Unterlagen hochladen – Claude schlägt Eingaben mit Quellenzitat vor.',
  '/zwilling': 'Grundrisse und Fotos zu einem 3D-Modell mit Wohnfläche nach WoFlV verarbeiten.',
  '/eingabe':
    'Objekt, Mieten, Kauf, Finanzierung, Steuer und Exit erfassen – jeder Default sichtbar.',
  '/basisfall': 'Deterministische Jahr-für-Jahr-Rechnung mit Cashflow, Restschuld und Vermögen.',
  '/monte-carlo': 'Streuung der Ergebnisse, Nachschuss-Risiko und Vergleich mit dem ETF-Sparplan.',
  '/spiel': 'Die Haltedauer Jahr für Jahr durchspielen und Entscheidungen treffen.',
  '/solver': 'Maximal vertretbarer Kaufpreis für deine Zielkriterien.',
  '/vergleich': 'Bis zu drei Szenarien nebeneinander vergleichen.',
};

export default function Home() {
  return (
    <div className="space-y-10">
      <header>
        <h1 className="text-3xl font-semibold">Immobilien-Investitions-Simulator</h1>
        <p className="mt-2 max-w-2xl text-slate-600">
          Deterministisch, Monte Carlo und Spielmodus für vermietete Eigentumswohnungen und
          Mehrfamilienhäuser in Deutschland. Beginne mit der Eingabe deines Szenarios.
        </p>
      </header>
      <ul className="grid gap-4 sm:grid-cols-2">
        {NAV_ITEMS.map((item) => (
          <li key={item.href}>
            <Link
              href={item.href}
              className="block h-full rounded-lg border border-slate-200 bg-white p-5 hover:border-sky-500 focus-visible:outline-2 focus-visible:outline-sky-600"
            >
              <h2 className="font-semibold">{item.label}</h2>
              <p className="mt-1 text-sm text-slate-600">{DESCRIPTIONS[item.href]}</p>
            </Link>
          </li>
        ))}
      </ul>
      <section aria-labelledby="beispiele" className="space-y-3">
        <h2 id="beispiele" className="text-xl font-semibold">
          Beispielobjekte zum Testen
        </h2>
        <p className="max-w-2xl text-sm text-slate-600">
          Lade ein fiktives Beispielobjekt als neues Szenario und probiere Basisfall, Monte Carlo,
          Spielmodus und Solver damit aus.
        </p>
        <ExamplePicker withLinks />
      </section>
      <p className="text-sm text-slate-600">
        Welche Annahmen und Quellen stecken dahinter?{' '}
        <Link href="/annahmen" className="text-sky-700 underline">
          Annahmen & Quellen
        </Link>
      </p>
    </div>
  );
}
