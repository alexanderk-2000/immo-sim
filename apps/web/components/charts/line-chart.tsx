'use client';

import { useMemo } from 'react';
import type { EChartsOption } from 'echarts';
import { EChart, baseOption, fmtAxis, fmtValue, type ChartBaseProps } from './use-echarts';

export interface LineSeries {
  name: string;
  data: readonly number[];
  dashed?: boolean;
}

export interface LineChartProps extends ChartBaseProps {
  /** X values (e.g. years), same length as every series. */
  x: ReadonlyArray<number | string>;
  series: readonly LineSeries[];
  xLabel?: string;
  yUnit?: string;
}

export function LineChart({ x, series, xLabel, yUnit = '€', ...rest }: LineChartProps) {
  const option = useMemo<EChartsOption>(
    () =>
      baseOption({
        legend: { top: 0 },
        tooltip: {
          trigger: 'axis',
          valueFormatter: (v) => `${fmtValue(Number(v))} ${yUnit}`,
        },
        xAxis: {
          type: 'category',
          data: [...x],
          name: xLabel,
          nameLocation: 'middle',
          nameGap: 28,
        },
        yAxis: { type: 'value', axisLabel: { formatter: (v: number) => fmtAxis(v) } },
        series: series.map((s) => ({
          name: s.name,
          type: 'line' as const,
          showSymbol: false,
          data: [...s.data],
          lineStyle: { width: 2, type: s.dashed ? ('dashed' as const) : ('solid' as const) },
        })),
      }),
    [x, series, xLabel, yUnit],
  );
  return <EChart option={option} {...rest} />;
}
