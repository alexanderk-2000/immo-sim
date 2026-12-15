import { formatKpiValue, type Kpi } from './kpis';

export function KpiTiles({ kpis, compact = false }: { kpis: Kpi[]; compact?: boolean }) {
  return (
    <dl
      className={`grid gap-3 ${compact ? 'grid-cols-3' : 'grid-cols-2 md:grid-cols-3 lg:grid-cols-4'}`}
    >
      {kpis.map((k) => {
        const negative = k.value !== null && k.value < 0 && k.fmt === 'eur';
        return (
          <div
            key={k.id}
            title={k.tip}
            data-kpi={k.id}
            className="break-inside-avoid rounded-lg border border-slate-200 bg-white p-3"
          >
            <dt className="text-xs font-medium text-slate-500">{k.label}</dt>
            <dd
              className={`mt-1 text-xl font-semibold tabular-nums ${negative ? 'text-red-700' : 'text-slate-900'}`}
            >
              {formatKpiValue(k)}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}
