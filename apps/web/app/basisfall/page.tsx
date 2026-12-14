import { PagePlaceholder } from '@/components/placeholder';

export default function Page() {
  return (
    <PagePlaceholder
      title="Basisfall"
      phase="Phase 1 · Deterministische Engine"
      items={[
        'Jahr-für-Jahr-Tabelle: Miete, Kosten, Zins, Tilgung, Steuer, Cashflow',
        'Verlauf von Restschuld, Marktwert und Eigenkapital',
        'Kennzahlen: IRR, Eigenkapitalmultiple, DSCR, LTV, Break-even, Exit-Matrix',
        'VOFI-Endvermögensvergleich mit dem ETF-Sparplan',
      ]}
    >
      Die deterministische Jahr-für-Jahr-Rechnung deines aktiven Szenarios mit allen Annahmen auf
      Erwartungswerten.
    </PagePlaceholder>
  );
}
