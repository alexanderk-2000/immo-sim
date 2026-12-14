'use client';

import { useMemo } from 'react';
import type { EChartsOption } from 'echarts';
import { EChart, baseOption, fmtAxis, fmtValue, type ChartBaseProps } from './use-echarts';

export interface HistogramProps extends ChartBaseProps {
  values: readonly number[];
  bins?: number;
  xLabel?: string;
  /** Show the share of paths instead of the absolute count. */
  asShare?: boolean;
}

export function histogramBins(values: readonly number[], bins: number) {
  if (values.length === 0) return { edges: [] as number[], counts: [] as number[] };
  let min = Infinity;
  let max = -Infinity;
  for (const v of values) {
    if (v < min) min = v;
    if (v > max) max = v;
  }
  const width = (max - min) / bins || 1;
  const counts = new Array<number>(bins).fill(0);
  for (const v of values) {
    const idx = Math.min(bins - 1, Math.floor((v - min) / width));
    counts[idx] = (counts[idx] ?? 0) + 1;
  }
  const edges = Array.from({ length: bins + 1 }, (_, i) => min + i * width);
  return { edges, counts };
}

export function Histogram({ values, bins = 30, xLabel, asShare = true, ...rest }: HistogramProps) {
  const option = useMemo<EChartsOption>(() => {
    const { edges, counts } = histogramBins(values, bins);
    const total = values.length || 1;
    const labels = counts.map((_, i) =>
      fmtAxis(Math.round(((edges[i] ?? 0) + (edges[i + 1] ?? 0)) / 2)),
    );
    return baseOption({
      tooltip: {
        trigger: 'axis',
        formatter: (params) => {
          const p = Array.isArray(params) ? params[0] : params;
          const i = p?.dataIndex ?? 0;
          return `${fmtValue(edges[i] ?? 0)} bis ${fmtValue(edges[i + 1] ?? 0)}<br/>${fmtValue(
            counts[i] ?? 0,
          )} Pfade (${fmtValue(((counts[i] ?? 0) / total) * 100)} %)`;
        },
      },
      xAxis: { type: 'category', data: labels, name: xLabel, nameLocation: 'middle', nameGap: 30 },
      yAxis: {
        type: 'value',
        axisLabel: {
          formatter: (v: number) => (asShare ? `${fmtValue((v / total) * 100)} %` : fmtAxis(v)),
        },
      },
      series: [{ type: 'bar', data: counts, barCategoryGap: '4%' }],
    });
  }, [values, bins, xLabel, asShare]);
  return <EChart option={option} {...rest} />;
}
