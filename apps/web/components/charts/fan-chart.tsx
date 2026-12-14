'use client';

import { useMemo } from 'react';
import type { EChartsOption } from 'echarts';
import { EChart, baseOption, fmtAxis, fmtValue, type ChartBaseProps } from './use-echarts';

export interface Percentiles {
  p5: readonly number[];
  p25: readonly number[];
  p50: readonly number[];
  p75: readonly number[];
  p95: readonly number[];
}

export interface FanChartProps extends ChartBaseProps {
  x: ReadonlyArray<number | string>;
  bands: Percentiles;
  xLabel?: string;
  yUnit?: string;
}

const BAND_COLORS = ['#7dd3fc', '#38bdf8', '#38bdf8', '#7dd3fc'];

export function FanChart({ x, bands, xLabel, yUnit = '€', ...rest }: FanChartProps) {
  const option = useMemo<EChartsOption>(() => {
    const diff = (a: readonly number[], b: readonly number[]) => a.map((v, i) => v - (b[i] ?? 0));
    const stacked = (name: string, data: number[], color: string) => ({
      name,
      type: 'line' as const,
      stack: 'fan',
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
            `${l}: <b>${fmtValue(a[i] ?? NaN)} ${yUnit}</b>`;
          return [
            `${xLabel ?? 'Jahr'} ${x[i]}`,
            row('P95', bands.p95),
            row('P75', bands.p75),
            row('P50', bands.p50),
            row('P25', bands.p25),
            row('P5', bands.p5),
          ].join('<br/>');
        },
      },
      xAxis: {
        type: 'category',
        data: [...x],
        name: xLabel,
        nameLocation: 'middle',
        nameGap: 28,
        boundaryGap: false,
      },
      yAxis: { type: 'value', axisLabel: { formatter: (v: number) => fmtAxis(v) } },
      series: [
        // Transparent base so that the visible bands stack on top of P5.
        {
          name: 'base',
          type: 'line',
          stack: 'fan',
          data: [...bands.p5],
          showSymbol: false,
          lineStyle: { width: 0 },
          tooltip: { show: false },
        },
        stacked('P5–P95', diff(bands.p25, bands.p5), BAND_COLORS[0]!),
        stacked('P25–P75', diff(bands.p50, bands.p25), BAND_COLORS[1]!),
        stacked('P25–P75 ', diff(bands.p75, bands.p50), BAND_COLORS[2]!),
        stacked('P5–P95 ', diff(bands.p95, bands.p75), BAND_COLORS[3]!),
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
  }, [x, bands, xLabel, yUnit]);
  return <EChart option={option} {...rest} />;
}
