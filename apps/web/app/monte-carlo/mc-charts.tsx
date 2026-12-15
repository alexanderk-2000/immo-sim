'use client';

import { useMemo } from 'react';
import type { EChartsOption } from 'echarts';
import {
  EChart,
  PALETTE,
  baseOption,
  fmtAxis,
  fmtValue,
  type ChartBaseProps,
} from '@/components/charts/use-echarts';

export interface BinnedSeries {
  name: string;
  counts: readonly number[];
  color?: string;
}

/** Histogram from precomputed bins (all series share `edges`); y axis = share of paths. */
export function BinnedHistogram({
  edges,
  series,
  xLabel,
  valueFormat = fmtAxis,
  ...rest
}: ChartBaseProps & {
  edges: readonly number[];
  series: readonly BinnedSeries[];
  xLabel?: string;
  valueFormat?: (v: number) => string;
}) {
  const option = useMemo<EChartsOption>(() => {
    const totals = series.map((s) => s.counts.reduce((a, b) => a + b, 0) || 1);
    const labels = edges.slice(0, -1).map((e, i) => valueFormat((e + (edges[i + 1] ?? e)) / 2));
    return baseOption({
      legend: series.length > 1 ? { top: 0 } : undefined,
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        formatter: (params) => {
          const ps = Array.isArray(params) ? params : [params];
          const i = ps[0]?.dataIndex ?? 0;
          const head = `${valueFormat(edges[i] ?? NaN)} bis ${valueFormat(edges[i + 1] ?? NaN)}`;
          return [
            head,
            ...ps.map((p) => `${p.seriesName}: <b>${fmtValue(Number(p.value))} %</b> der Pfade`),
          ].join('<br/>');
        },
      },
      xAxis: {
        type: 'category',
        data: labels,
        name: xLabel,
        nameLocation: 'middle',
        nameGap: 30,
      },
      yAxis: { type: 'value', axisLabel: { formatter: (v: number) => `${fmtValue(v)} %` } },
      series: series.map((s, k) => ({
        name: s.name,
        type: 'bar' as const,
        data: s.counts.map((c) => (c / totals[k]!) * 100),
        barGap: '-100%',
        barCategoryGap: '4%',
        itemStyle: { color: s.color ?? PALETTE[k], opacity: series.length > 1 ? 0.6 : 1 },
      })),
    });
  }, [edges, series, xLabel, valueFormat]);
  return <EChart option={option} {...rest} />;
}

export interface TornadoRow {
  label: string;
  deltaLow: number;
  deltaHigh: number;
}

/** Diverging bars: change of the output for the low / high variant of each driver (sorted by swing). */
export function TornadoChart({ rows, ...rest }: ChartBaseProps & { rows: readonly TornadoRow[] }) {
  const option = useMemo<EChartsOption>(
    () =>
      baseOption({
        legend: { top: 0, data: ['Parameter niedrig (−)', 'Parameter hoch (+)'] },
        grid: { left: 170, right: 32, top: 40, bottom: 40 },
        tooltip: {
          trigger: 'axis',
          axisPointer: { type: 'shadow' },
          valueFormatter: (v) => `${fmtValue(Math.round(Number(v)))} €`,
        },
        xAxis: { type: 'value', axisLabel: { formatter: (v: number) => fmtAxis(v) } },
        yAxis: { type: 'category', data: rows.map((r) => r.label), inverse: true },
        series: [
          {
            name: 'Parameter niedrig (−)',
            type: 'bar',
            stack: 'a',
            data: rows.map((r) => r.deltaLow),
            itemStyle: { color: PALETTE[1] },
          },
          {
            name: 'Parameter hoch (+)',
            type: 'bar',
            stack: 'b',
            barGap: '-100%',
            data: rows.map((r) => r.deltaHigh),
            itemStyle: { color: PALETTE[0] },
          },
        ],
      }),
    [rows],
  );
  return <EChart option={option} {...rest} />;
}
