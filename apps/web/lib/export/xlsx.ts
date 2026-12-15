import type { CellObject, WorkBook, WorkSheet } from 'xlsx';
import type { PathResult, ScenarioInput } from '@immo-sim/engine';
import { YEAR_COLUMNS } from '@/components/results/columns';
import { buildKpis, type KpiFormat } from '@/components/results/kpis';
import { flattenInput, type ValueKind } from './labels';

const EUR = '#,##0 "€";[Red]-#,##0 "€"';
const PCT = '0.00%';
const NUM = '#,##0.00';

const KPI_Z: Record<KpiFormat, string> = {
  eur: EUR,
  pct: PCT,
  x: '0.00"×"',
  year: '0',
  int: NUM,
};
const KIND_Z: Partial<Record<ValueKind, string>> = { eur: EUR, pct: PCT };

type Cell = CellObject | string | null;

const text = (v: string, bold = false): CellObject => ({
  t: 's',
  v,
  ...(bold ? { s: { font: { bold: true } } } : {}),
});
const numCell = (v: number | null | undefined, z: string): Cell =>
  v === null || v === undefined || !Number.isFinite(v) ? null : { t: 'n', v, z };

function sheet(XLSX: typeof import('xlsx'), rows: Cell[][], widths: number[]): WorkSheet {
  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws['!cols'] = widths.map((wch) => ({ wch }));
  return ws;
}

function fit(header: string[], min = 12): number[] {
  return header.map((h) => Math.max(min, h.length + 2));
}

/** Builds the workbook (sheets: Kennzahlen, Jahrestabelle, Exit-Matrix, ETF-Vergleich, Annahmen). */
export async function buildWorkbook(
  scenario: ScenarioInput,
  result: PathResult,
): Promise<WorkBook> {
  const XLSX = await import('xlsx');
  const wb = XLSX.utils.book_new();
  const s = result.summary;

  // Kennzahlen
  const kpiRows: Cell[][] = [
    [text('Kennzahl', true), text('Wert', true), text('Erläuterung', true)],
    ...buildKpis(result).map((k): Cell[] => [
      text(k.label),
      numCell(k.value, KPI_Z[k.fmt]) ?? text(k.nullText ?? 'n. a.'),
      text(k.tip),
    ]),
  ];
  XLSX.utils.book_append_sheet(wb, sheet(XLSX, kpiRows, [30, 18, 100]), 'Kennzahlen');

  // Jahrestabelle
  const yearHeader: Cell[] = YEAR_COLUMNS.map((c) => text(`${c.label} (${c.group})`, true));
  const yearRows: Cell[][] = [
    yearHeader,
    ...result.years.map((y) =>
      YEAR_COLUMNS.map((c): Cell => {
        const v = y[c.key] as number | null | undefined;
        const z = c.fmt === 'eur' ? EUR : c.fmt === 'pct' ? PCT : c.fmt === 'ratio' ? NUM : '0';
        return numCell(v, z);
      }),
    ),
  ];
  const yws = sheet(
    XLSX,
    yearRows,
    YEAR_COLUMNS.map((c) => Math.max(13, c.label.length + c.group.length + 5)),
  );
  XLSX.utils.book_append_sheet(wb, yws, 'Jahrestabelle');

  // Exit-Matrix
  const exitHeaderTxt = [
    'Verkaufsjahr',
    'Kalenderjahr',
    'Verkaufspreis',
    'Verkaufskosten',
    'Restschuld',
    'Veräußerungsgewinn § 23 EStG',
    'Innerhalb 10 Jahre',
    'Steuer auf Verkauf',
    'Nettoerlös nach Steuern (Endvermögen Immobilie)',
    'Endvermögen ETF',
    'Vorteil, aufgezinst auf Horizont',
    'EK-IRR',
    'Equity Multiple',
    'Bester Exit',
  ];
  const exitRows: Cell[][] = [
    exitHeaderTxt.map((h) => text(h, true)),
    ...s.exitMatrix.map((e): Cell[] => [
      numCell(e.year, '0'),
      numCell(e.calendarYear, '0'),
      numCell(e.salePrice, EUR),
      numCell(-e.saleCosts, EUR),
      numCell(-e.debtRepaid, EUR),
      numCell(e.saleGain, EUR),
      text(e.withinSpeculationPeriod ? 'ja' : 'nein'),
      numCell(-e.saleTax, EUR),
      numCell(e.netSaleProceedsAfterTax, EUR),
      numCell(e.terminalWealthEtf, EUR),
      numCell(e.advantageAtHorizon, EUR),
      numCell(e.irr, PCT),
      numCell(e.equityMultiple, '0.00"×"'),
      text(e.year === s.bestExitYear ? 'ja' : ''),
    ]),
  ];
  XLSX.utils.book_append_sheet(wb, sheet(XLSX, exitRows, fit(exitHeaderTxt, 14)), 'Exit-Matrix');

  // ETF-Vergleich
  const etfHeaderTxt = [
    'Jahr',
    'Kalenderjahr',
    'Einzahlung',
    'Entnahme',
    'Wert vor Steuern',
    'Vorabpauschale',
    'Steuer gezahlt',
    'Anschaffungskosten (Durchschnitt)',
    'Wert nach Steuern und Flüssen',
  ];
  const etfRows: Cell[][] = [
    [text('ETF-Vergleich (VOFI-Endvermögen)', true), null, null, null],
    [text('Endvermögen Immobilie'), numCell(s.terminalWealthProperty, EUR)],
    [text('Endvermögen ETF'), numCell(s.terminalWealthEtf, EUR)],
    [
      text('Differenz Immobilie − ETF'),
      numCell(s.terminalWealthProperty - s.terminalWealthEtf, EUR),
    ],
    [text('Fehlbetrag ETF (Entnahme > Bestand)'), numCell(s.etfShortfall, EUR)],
    [],
    etfHeaderTxt.map((h) => text(h, true)),
    ...result.etf.map((e, i): Cell[] => [
      numCell(i + 1, '0'),
      numCell(e.calendarYear, '0'),
      numCell(e.contribution, EUR),
      numCell(e.withdrawal, EUR),
      numCell(e.valueBeforeTax, EUR),
      numCell(e.vorabpauschale, EUR),
      numCell(e.taxPaid, EUR),
      numCell(e.costBasis, EUR),
      numCell(e.closingValue, EUR),
    ]),
  ];
  XLSX.utils.book_append_sheet(
    wb,
    sheet(XLSX, etfRows, [36, 16, 16, 16, 18, 16, 16, 24, 24]),
    'ETF-Vergleich',
  );

  // Annahmen
  const flat = flattenInput(scenario);
  const assumptionRows: Cell[][] = [
    [text('Parameter', true), text('Wert', true), text('Pfad', true)],
    ...flat.map((e): Cell[] => {
      const z = KIND_Z[e.kind];
      const val: Cell =
        typeof e.value === 'number'
          ? { t: 'n', v: e.value, ...(z ? { z } : {}) }
          : typeof e.value === 'boolean'
            ? text(e.value ? 'ja' : 'nein')
            : text(e.value);
      return [text(e.label), val, text(e.path)];
    }),
    [],
    [
      text(
        'Hinweis: Keine Steuer- oder Anlageberatung. Modellrechnung auf Basis der angegebenen Annahmen.',
      ),
    ],
  ];
  XLSX.utils.book_append_sheet(wb, sheet(XLSX, assumptionRows, [52, 28, 48]), 'Annahmen');

  return wb;
}

export function exportFileName(scenario: ScenarioInput, ext: string): string {
  const slug = (scenario.name || 'szenario').toLowerCase().replace(/[^a-z0-9]+/g, '-');
  return `immo-sim-${slug}.${ext}`;
}

/** Builds and downloads the Excel workbook (browser). */
export async function exportXlsx(scenario: ScenarioInput, result: PathResult): Promise<void> {
  const XLSX = await import('xlsx');
  const wb = await buildWorkbook(scenario, result);
  XLSX.writeFile(wb, exportFileName(scenario, 'xlsx'), { compression: true });
}
