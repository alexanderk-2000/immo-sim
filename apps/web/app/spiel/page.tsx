import { PagePlaceholder } from '@/components/placeholder';

export default function Page() {
  return (
    <PagePlaceholder
      title="Spielmodus"
      phase="Phase 3 · Spielmodus & Entscheidungen"
      items={[
        'Zufälliger Pfad, P10-/P90-Pfad oder historisches Replay',
        'Ereignisse mit Verzweigung und Entscheidungsoptionen',
        'Regel-Modus (Realoptionen: z. B. Verkauf bei Kursziel)',
      ]}
    >
      Du durchläufst die Haltedauer Jahr für Jahr, erlebst Ereignisse (Mieterwechsel, Zinsanstieg,
      Sonderumlage) und triffst Entscheidungen.
    </PagePlaceholder>
  );
}
