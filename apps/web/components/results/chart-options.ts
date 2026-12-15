import type { EChartsOption } from 'echarts';
import type { PathResult } from '@immo-sim/engine';
import { PALETTE, baseOption, fmtAxis, fmtValue } from '@/components/charts/use-echarts';

const eurTip = (v: unknown) => `${fmtValue(Number(v))} €`;
const pctFmt = new Intl.NumberFormat('de-DE', { style: 'percent', maximumFractionDigits: 1 });

const yearAxis = (years: readonly number[]) => ({
  type: 'category' as const,
  data: years.map(String),
  name: 'Jahr',
  nameLocation: 'middle' as const,
  nameGap: 28,
});

const eurAxis = (name?: string) => ({
  type: 'value' as const,
  name,
  axisLabel: { formatter: (v: number) => fmtAxis(v) },
});

export function cashflowOption(r: PathResult): EChartsOption {
  const years = r.years.map((y) => y.year);
  return baseOption({
    legend: { top: 0 },
    grid: { left: 64, right: 64, top: 40, bottom: 48 },
    tooltip: { trigger: 'axis', valueFormatter: eurTip },
    xAxis: yearAxis(years),
    yAxis: [eurAxis('Jährlich (€)'), eurAxis('Kumuliert (€)')],
    series: [
      {
        name: 'CF vor Steuern',
        type: 'bar',
        data: r.years.map((y) => y.cashFlowBeforeTax),
        itemStyle: { color: '#94a3b8' },
      },
      {
        name: 'CF nach Steuern',
        type: 'bar',
        data: r.years.map((y) => y.cashFlowAfterTax),
        itemStyle: { color: PALETTE[0] },
      },
      {
        name: 'Kum. Liquidität',
        type: 'line',
        yAxisIndex: 1,
        showSymbol: false,
        data: r.years.map((y) => y.cumulativeLiquidity),
        lineStyle: { width: 2, color: PALETTE[1] },
        itemStyle: { color: PALETTE[1] },
      },
    ],
  });
}

export function balanceOption(r: PathResult): EChartsOption {
  const years = r.years.map((y) => y.year);
  const line = (name: string, data: number[], color: string, dashed = false) => ({
    name,
    type: 'line' as const,
    showSymbol: false,
    data,
    lineStyle: { width: 2, color, type: dashed ? ('dashed' as const) : ('solid' as const) },
    itemStyle: { color },
  });
  return baseOption({
    legend: { top: 0 },
    tooltip: { trigger: 'axis', valueFormatter: eurTip },
    xAxis: yearAxis(years),
    yAxis: eurAxis(),
    series: [
      line(
        'Restschuld',
        r.years.map((y) => y.outstandingDebt),
        PALETTE[1]!,
      ),
      line(
        'Marktwert',
        r.years.map((y) => y.marketValue),
        PALETTE[0]!,
      ),
      line(
        'Nettovermögen',
        r.years.map((y) => y.netWorth),
        PALETTE[2]!,
      ),
    ],
  });
}

export function exitOption(r: PathResult): EChartsOption {
  const m = r.summary.exitMatrix;
  const best = r.summary.bestExitYear;
  const bestIdx = m.findIndex((e) => e.year === best);
  return baseOption({
    legend: { top: 0 },
    grid: { left: 64, right: 64, top: 40, bottom: 48 },
    tooltip: {
      trigger: 'axis',
      valueFormatter: (v) => (v === null || v === undefined ? '–' : String(v)),
    },
    xAxis: yearAxis(m.map((e) => e.year)),
    yAxis: [
      eurAxis('Endvermögen (€)'),
      {
        type: 'value',
        name: 'IRR',
        axisLabel: { formatter: (v: number) => pctFmt.format(v) },
        splitLine: { show: false },
      },
    ],
    series: [
      {
        name: 'Endvermögen Immobilie',
        type: 'bar',
        data: m.map((e, i) => ({
          value: Math.round(e.netSaleProceedsAfterTax),
          itemStyle: { color: i === bestIdx ? PALETTE[2] : PALETTE[0] },
        })),
        markPoint:
          bestIdx >= 0
            ? {
                symbolSize: 46,
                label: { formatter: 'Best', fontSize: 10 },
                data: [
                  {
                    coord: [bestIdx, Math.round(m[bestIdx]!.netSaleProceedsAfterTax)],
                    name: 'Bester Exit',
                  },
                ],
              }
            : undefined,
      },
      {
        name: 'Endvermögen ETF',
        type: 'line',
        showSymbol: false,
        data: m.map((e) => Math.round(e.terminalWealthEtf)),
        lineStyle: { width: 2, type: 'dashed', color: PALETTE[3] },
        itemStyle: { color: PALETTE[3] },
      },
      {
        name: 'EK-IRR',
        type: 'line',
        yAxisIndex: 1,
        showSymbol: false,
        connectNulls: false,
        data: m.map((e) => (e.irr === null ? null : Math.round(e.irr * 10000) / 10000)),
        lineStyle: { width: 2, color: PALETTE[1] },
        itemStyle: { color: PALETTE[1] },
      },
    ],
  });
}

export interface OverlaySeries {
  name: string;
  data: (number | null)[];
}

/** Overlay of one metric over several scenarios (years padded with null). */
export function overlayOption(
  maxYears: number,
  series: readonly OverlaySeries[],
  kind: 'line' | 'bar',
): EChartsOption {
  const years = Array.from({ length: maxYears }, (_, i) => i + 1);
  return baseOption({
    legend: { top: 0 },
    tooltip: { trigger: 'axis', valueFormatter: (v) => (v == null ? '–' : eurTip(v)) },
    xAxis: yearAxis(years),
    yAxis: eurAxis(),
    series: series.map((s) =>
      kind === 'line'
        ? {
            name: s.name,
            type: 'line' as const,
            showSymbol: false,
            data: s.data,
            lineStyle: { width: 2 },
          }
        : { name: s.name, type: 'bar' as const, data: s.data },
    ),
  });
}
