'use client';

import { useMemo } from 'react';
import type { EChartsOption } from 'echarts';
import { EChart, baseOption, fmtAxis, fmtValue, type ChartBaseProps } from './use-echarts';

export interface BarSeries {
  name: string;
  values: readonly number[];
  color?: string;
}

export interface BarChartProps extends ChartBaseProps {
  categories: readonly string[];
  series: readonly BarSeries[];
  /** Horizontal bars (categories on the y axis). */
  horizontal?: boolean;
  /** Stack series on the same bar; with positive and negative values this gives diverging bars (tornado). */
  stacked?: boolean;
  unit?: string;
}

export function BarChart({
  categories,
  series,
  horizontal = false,
  stacked = false,
  unit = '€',
  ...rest
}: BarChartProps) {
  const option = useMemo<EChartsOption>(() => {
    const cat = { type: 'category' as const, data: [...categories], inverse: horizontal };
    const val = {
      type: 'value' as const,
      axisLabel: { formatter: (v: number) => fmtAxis(v) },
    };
    return baseOption({
      legend: series.length > 1 ? { top: 0 } : undefined,
      grid: { left: horizontal ? 160 : 64, right: 24, top: 40, bottom: 40 },
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        valueFormatter: (v) => `${fmtValue(Number(v))} ${unit}`,
      },
      xAxis: horizontal ? val : cat,
      yAxis: horizontal ? cat : val,
      series: series.map((s) => ({
        name: s.name,
        type: 'bar' as const,
        stack: stacked ? 'total' : undefined,
        data: [...s.values],
        itemStyle: s.color ? { color: s.color } : undefined,
      })),
    });
  }, [categories, series, horizontal, stacked, unit]);
  return <EChart option={option} {...rest} />;
}
