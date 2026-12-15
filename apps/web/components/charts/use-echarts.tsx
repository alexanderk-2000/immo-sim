'use client';

import { useEffect, useRef } from 'react';
import type { ECharts, EChartsOption } from 'echarts';

/** Shared palette (colour-blind friendly). */
export const PALETTE = ['#0369a1', '#c2410c', '#15803d', '#7e22ce', '#be123c', '#a16207'];

const nf = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 2 });
const compact = new Intl.NumberFormat('de-DE', { notation: 'compact', maximumFractionDigits: 1 });

export const fmtAxis = (v: number) => compact.format(v);
export const fmtValue = (v: number) => nf.format(v);

export interface ChartBaseProps {
  /** Accessible description of the chart. */
  ariaLabel: string;
  height?: number;
  className?: string;
}

/**
 * Renders an ECharts option into a div. echarts is imported dynamically (client only),
 * the chart resizes with its container and is disposed on unmount.
 */
export function EChart({
  option,
  ariaLabel,
  height = 320,
  className,
}: ChartBaseProps & { option: EChartsOption }) {
  const elRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<ECharts | null>(null);
  const optionRef = useRef(option);
  optionRef.current = option;

  useEffect(() => {
    const el = elRef.current;
    if (!el) return;
    let cancelled = false;
    let observer: ResizeObserver | null = null;
    void import('echarts').then((echarts) => {
      if (cancelled) return;
      const chart = echarts.init(el, undefined, { renderer: 'canvas' });
      chartRef.current = chart;
      chart.setOption(optionRef.current);
      observer = new ResizeObserver(() => chart.resize());
      observer.observe(el);
    });
    return () => {
      cancelled = true;
      observer?.disconnect();
      chartRef.current?.dispose();
      chartRef.current = null;
    };
  }, []);

  useEffect(() => {
    chartRef.current?.setOption(option, true);
  }, [option]);

  return (
    <div
      ref={elRef}
      role="img"
      aria-label={ariaLabel}
      style={{ height }}
      className={`w-full ${className ?? ''}`}
    />
  );
}

export const baseOption = (extra: EChartsOption = {}): EChartsOption => ({
  color: PALETTE,
  textStyle: { fontFamily: 'inherit' },
  grid: { left: 64, right: 24, top: 40, bottom: 48 },
  animation: false,
  ...extra,
});
