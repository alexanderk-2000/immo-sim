import { PagePlaceholder } from '@/components/placeholder';

export default function Page() {
  return (
    <PagePlaceholder
      title="Szenariovergleich"
      phase="Phase 5 · UI, Export, Persistenz"
      items={[
        'Kennzahlen im Vergleich: IRR, Eigenkapitalmultiple, Cashflow, DSCR',
        'Verläufe von Vermögen und Restschuld im gleichen Diagramm',
        'Export als Excel und PDF',
      ]}
    >
      Bis zu drei Szenarien nebeneinander vergleichen, etwa verschiedene Objekte oder
      Finanzierungsvarianten.
    </PagePlaceholder>
  );
}
