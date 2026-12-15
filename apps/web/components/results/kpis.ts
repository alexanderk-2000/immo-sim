import type { PathResult } from '@immo-sim/engine';
import { formatEur, formatNum, formatPct } from '@/lib/format';

export type KpiFormat = 'eur' | 'pct' | 'x' | 'year' | 'int';

export interface Kpi {
  id: string;
  label: string;
  value: number | null;
  fmt: KpiFormat;
  tip: string;
  /** Direction in which a larger/smaller value is better (scenario comparison); undefined = no judgement. */
  better?: 'max' | 'min';
  /** Text shown if value is null. */
  nullText?: string;
}

export function formatKpiValue(k: Pick<Kpi, 'value' | 'fmt' | 'nullText'>): string {
  if (k.value === null || !Number.isFinite(k.value)) return k.nullText ?? '–';
  switch (k.fmt) {
    case 'eur':
      return formatEur(k.value);
    case 'pct':
      return formatPct(k.value);
    case 'x':
      return `${formatNum(k.value)} ×`;
    case 'year':
      return `Jahr ${k.value}`;
    case 'int':
      return formatNum(k.value);
  }
}

/** All headline figures of a deterministic result, in display order. */
export function buildKpis(result: PathResult): Kpi[] {
  const s = result.summary;
  return [
    {
      id: 'equity0',
      label: 'Eigenkapitaleinsatz',
      value: s.equity0,
      fmt: 'eur',
      tip: 'Kaufpreis + Nebenkosten + Sofortmaßnahmen − Darlehensbeträge, fällig bei Übergabe (t = 0).',
    },
    {
      id: 'irr',
      label: 'EK-IRR nach Steuern',
      value: s.irrAfterTax,
      fmt: 'pct',
      better: 'max',
      tip: 'Interner Zinsfuß auf das eingesetzte Eigenkapital: Cashflows nach Steuern inkl. Nettoverkaufserlös nach § 23 EStG im Exit-Jahr.',
    },
    {
      id: 'em',
      label: 'Equity Multiple',
      value: s.equityMultiple,
      fmt: 'x',
      better: 'max',
      tip: 'Summe aller Rückflüsse (Cashflows + Nettoverkaufserlös) geteilt durch die Summe aller Einzahlungen.',
    },
    {
      id: 'coc',
      label: 'Cash-on-Cash Jahr 1',
      value: s.cashOnCashYear1,
      fmt: 'pct',
      better: 'max',
      tip: 'Cashflow vor Steuern des ersten Jahres geteilt durch den Eigenkapitaleinsatz.',
    },
    {
      id: 'breakEven',
      label: 'Break-even-Jahr',
      value: s.breakEvenYear,
      fmt: 'year',
      better: 'min',
      nullText: 'nicht erreicht',
      tip: 'Erstes Jahr, ab dem −Eigenkapital + kumulierte Liquidität + Nettoverkaufserlös dauerhaft ≥ 0 ist (bei Verkauf in diesem Jahr).',
    },
    {
      id: 'minLiq',
      label: 'Min. kum. Liquidität',
      value: s.minCumulativeLiquidity,
      fmt: 'eur',
      better: 'max',
      tip: 'Tiefster Stand der kumulierten Cashflows nach Steuern in der Haltedauer. Negativ = Nachschussbedarf aus privater Liquidität.',
    },
    {
      id: 'wealthProp',
      label: 'Endvermögen Immobilie',
      value: s.terminalWealthProperty,
      fmt: 'eur',
      better: 'max',
      tip: 'VOFI-Endvermögen des Immobilieninvestors: Verkaufspreis − Verkaufskosten − Restschuld − Steuer auf den Veräußerungsgewinn (§ 23 EStG).',
    },
    {
      id: 'wealthEtf',
      label: 'Endvermögen ETF',
      value: s.terminalWealthEtf,
      fmt: 'eur',
      tip: 'VOFI-Endvermögen des Vergleichsanlegers: gleiches Eigenkapital und identische Zahlungsströme im ETF, nach Abgeltungsteuer und Vorabpauschale.',
    },
    {
      id: 'delta',
      label: 'Δ Immobilie − ETF',
      value: s.terminalWealthProperty - s.terminalWealthEtf,
      fmt: 'eur',
      better: 'max',
      tip: 'Endvermögensvorteil der Immobilie gegenüber dem ETF-Sparplan (positiv = Immobilie vorn).',
    },
    {
      id: 'exitYear',
      label: 'Verkaufsjahr',
      value: s.exitYear,
      fmt: 'year',
      tip: 'Simulationsjahr des Verkaufs (Ende des Jahres).',
    },
    {
      id: 'bestExit',
      label: 'Bester Exit',
      value: s.bestExitYear,
      fmt: 'year',
      tip: 'Verkaufsjahr mit dem größten auf den Horizont aufgezinsten Vorteil gegenüber dem ETF.',
    },
    {
      id: 'saleTax',
      label: 'Steuer auf Verkauf',
      value: s.saleTax,
      fmt: 'eur',
      better: 'min',
      tip: 'Zusätzliche Einkommensteuer inkl. Soli/KiSt auf den Veräußerungsgewinn (§ 23 Abs. 1 Nr. 1 EStG, nur innerhalb von 10 Jahren).',
    },
    {
      id: 'dscrMin',
      label: 'Min. DSCR',
      value: s.dscrMin,
      fmt: 'int',
      better: 'max',
      tip: 'Niedrigste Schuldendienstdeckung (NOI / (Zins + planmäßige Tilgung)) in der Haltedauer.',
    },
    {
      id: 'maxShortfall',
      label: 'Größte Jahresunterdeckung',
      value: s.maxShortfall,
      fmt: 'eur',
      better: 'min',
      tip: 'Höchster Nachschuss eines einzelnen Jahres = max(0, −Cashflow nach Steuern).',
    },
  ];
}

/** Index of the best scenario per KPI id (ties → first); undefined if not comparable. */
export function bestIndex(kpi: Kpi[][], id: string): number | undefined {
  const vals = kpi.map((list) => list.find((k) => k.id === id));
  const dir = vals[0]?.better;
  if (!dir) return undefined;
  let best: number | undefined;
  vals.forEach((k, i) => {
    if (!k || k.value === null || !Number.isFinite(k.value)) return;
    if (best === undefined) {
      best = i;
      return;
    }
    const b = vals[best]!.value!;
    if (dir === 'max' ? k.value > b : k.value < b) best = i;
  });
  // No highlight if all comparable values are equal.
  const nums = vals.flatMap((k) => (k && k.value !== null ? [k.value] : []));
  if (nums.length > 1 && nums.every((n) => Math.abs(n - nums[0]!) < 1e-9)) return undefined;
  return best;
}
