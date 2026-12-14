import { PagePlaceholder } from '@/components/placeholder';

export default function Page() {
  return (
    <PagePlaceholder
      title="Kaufpreis-Solver"
      phase="Phase 4 · Maximaler Kaufpreis"
      items={[
        'Kombinierbare Zielkriterien (z. B. IRR, Cashflow, Schlagen des ETF)',
        'Bindendes Kriterium und Genauigkeit von 500 €',
        'Sensitivitätstabelle zu Zins, Miete und Eigenkapital',
      ]}
    >
      Ermittelt den höchsten Kaufpreis, bei dem deine Zielkriterien noch erfüllt sind.
    </PagePlaceholder>
  );
}
