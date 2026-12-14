import {
  FEDERAL_STATE_NAMES,
  INCOME_TAX_TARIFFS,
  TRANSFER_TAX_RATES,
  VORABPAUSCHALE_BASE_RATES,
  berlinEtw2Zi,
  scenarioInputSchema,
  transferTaxRateFor,
  type ConfigMeta,
} from '@immo-sim/engine';
import { formatEur, formatNum, formatPct } from '@/lib/format';

const statusLabel: Record<ConfigMeta['status'], string> = {
  verified: 'geprüft',
  uncertain: 'unsicher',
  assumption: 'Annahme',
};

const statusClass: Record<ConfigMeta['status'], string> = {
  verified: 'bg-emerald-100 text-emerald-800',
  uncertain: 'bg-amber-100 text-amber-800',
  assumption: 'bg-sky-100 text-sky-800',
};

function Badge({ status }: { status: ConfigMeta['status'] }) {
  return (
    <span className={`rounded px-2 py-0.5 text-xs ${statusClass[status]}`}>
      {statusLabel[status]}
    </span>
  );
}

export default function Home() {
  const result = scenarioInputSchema.safeParse(berlinEtw2Zi);
  const s = result.success ? result.data : null;
  const grest = s
    ? (s.purchase.transferTaxRate ?? transferTaxRateFor(s.property.federalState).rate)
    : 0;

  return (
    <div className="space-y-10">
      <header>
        <p className="text-sm font-medium text-slate-500">Phase 0 · Setup & Datenmodell</p>
        <h1 className="mt-1 text-3xl font-semibold">Immobilien-Investitions-Simulator</h1>
        <p className="mt-2 text-slate-600">
          Deterministisch, Monte Carlo und Spielmodus für vermietete ETW und MFH. Die Rechenengine
          ist angelegt; die Berechnung folgt in Phase 1.
        </p>
      </header>

      <section className="rounded-lg border border-slate-200 bg-white p-6">
        <h2 className="text-lg font-semibold">Beispielszenario: {berlinEtw2Zi.name}</h2>
        {s ? (
          <dl className="mt-4 grid grid-cols-2 gap-x-8 gap-y-2 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-slate-500">Kaufpreis</dt>
              <dd className="font-medium">{formatEur(s.purchase.price)}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Wohnfläche</dt>
              <dd className="font-medium">{formatNum(s.property.livingArea)} m²</dd>
            </div>
            <div>
              <dt className="text-slate-500">€/m²</dt>
              <dd className="font-medium">{formatEur(s.purchase.price / s.property.livingArea)}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Kaltmiete p. M.</dt>
              <dd className="font-medium">
                {formatEur(s.property.units[0]!.lease.currentMonthlyColdRent)}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Kaufpreisfaktor</dt>
              <dd className="font-medium">
                {formatNum(
                  s.purchase.price /
                    (s.property.units.reduce((a, u) => a + u.lease.currentMonthlyColdRent, 0) * 12),
                )}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">
                Grunderwerbsteuer ({FEDERAL_STATE_NAMES[s.property.federalState]})
              </dt>
              <dd className="font-medium">{formatPct(grest)}</dd>
            </div>
          </dl>
        ) : (
          <pre className="mt-4 text-sm text-red-700">
            {JSON.stringify(result.error?.issues, null, 2)}
          </pre>
        )}
        <p className="mt-4 text-sm text-emerald-700">
          {result.success
            ? '✓ Schema-Validierung erfolgreich'
            : '✗ Schema-Validierung fehlgeschlagen'}
        </p>
      </section>

      <section className="rounded-lg border border-slate-200 bg-white p-6">
        <h2 className="text-lg font-semibold">Steuerparameter (Config)</h2>
        <table className="mt-4 w-full text-left text-sm">
          <thead className="text-slate-500">
            <tr>
              <th className="py-1">Parameter</th>
              <th>Wert</th>
              <th>Quelle</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {INCOME_TAX_TARIFFS.map((t) => (
              <tr key={t.year}>
                <td className="py-1.5">Grundfreibetrag {t.year}</td>
                <td>{formatEur(t.basicAllowance)}</td>
                <td className="text-slate-500">{t.meta.source}</td>
                <td>
                  <Badge status={t.meta.status} />
                </td>
              </tr>
            ))}
            {VORABPAUSCHALE_BASE_RATES.map((b) => (
              <tr key={b.year}>
                <td className="py-1.5">Basiszins Vorabpauschale {b.year}</td>
                <td>{formatPct(b.rate)}</td>
                <td className="text-slate-500">{b.meta.source}</td>
                <td>
                  <Badge status={b.meta.status} />
                </td>
              </tr>
            ))}
            {TRANSFER_TAX_RATES.map((r) => (
              <tr key={r.state}>
                <td className="py-1.5">GrESt {FEDERAL_STATE_NAMES[r.state]}</td>
                <td>{formatPct(r.rate)}</td>
                <td className="text-slate-500">{r.meta.source}</td>
                <td>
                  <Badge status={r.meta.status} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
