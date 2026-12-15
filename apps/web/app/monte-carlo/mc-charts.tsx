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

export interface FanBands {
  p5: readonly number[];
  p25: readonly number[];
  p50: readonly number[];
  p75: readonly number[];
  p95: readonly number[];
}

/**
 * Fan chart for series that may be negative: stacks with `stackStrategy: 'all'` (the default 'samesign' stacking
 * of ECharts breaks bands that cross zero, e.g. cumulative liquidity).
 */
export function SignedFanChart({
  x,
  bands,
  yUnit = '€',
  ...rest
}: ChartBaseProps & { x: ReadonlyArray<number | string>; bands: FanBands; yUnit?: string }) {
  const option = useMemo<EChartsOption>(() => {
    const diff = (a: readonly number[], b: readonly number[]) => a.map((v, i) => v - (b[i] ?? 0));
    const band = (name: string, data: number[], color: string) => ({
      name,
      type: 'line' as const,
      stack: 'fan',
      stackStrategy: 'all' as const,
      data,
      showSymbol: false,
      lineStyle: { width: 0 },
      itemStyle: { color },
      areaStyle: { color, opacity: 0.9 },
      tooltip: { show: false },
    });
    return baseOption({
      legend: { top: 0, data: ['P5–P95', 'P25–P75', 'Median (P50)'] },
      tooltip: {
        trigger: 'axis',
        formatter: (params) => {
          const first = Array.isArray(params) ? params[0] : params;
          const i = first?.dataIndex ?? 0;
          const row = (l: string, a: readonly number[]) =>
            `${l}: <b>${fmtValue(Math.round(a[i] ?? NaN))} ${yUnit}</b>`;
          return [
            `Jahr ${x[i]}`,
            row('P95', bands.p95),
            row('P75', bands.p75),
            row('P50', bands.p50),
            row('P25', bands.p25),
            row('P5', bands.p5),
          ].join('<br/>');
        },
      },
      xAxis: { type: 'category', data: [...x], boundaryGap: false },
      yAxis: { type: 'value', axisLabel: { formatter: (v: number) => fmtAxis(v) } },
      series: [
        {
          name: 'base',
          type: 'line',
          stack: 'fan',
          stackStrategy: 'all',
          data: [...bands.p5],
          showSymbol: false,
          lineStyle: { width: 0 },
          tooltip: { show: false },
        },
        band('P5–P95', diff(bands.p25, bands.p5), '#bae6fd'),
        band('P25–P75', diff(bands.p50, bands.p25), '#7dd3fc'),
        band('P25–P75 ', diff(bands.p75, bands.p50), '#7dd3fc'),
        band('P5–P95 ', diff(bands.p95, bands.p75), '#bae6fd'),
        {
          name: 'Median (P50)',
          type: 'line',
          data: [...bands.p50],
          showSymbol: false,
          lineStyle: { width: 2.5, color: '#0c4a6e' },
          itemStyle: { color: '#0c4a6e' },
          z: 5,
        },
      ],
    });
  }, [x, bands, yUnit]);
  return <EChart option={option} {...rest} />;
}
