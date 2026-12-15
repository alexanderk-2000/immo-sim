'use client';

import { useEffect, useRef, useState } from 'react';
import type { ECharts, EChartsOption } from 'echarts';

/**
 * ECharts canvas for result pages. With `printable` the finished chart is also captured as an image
 * (getDataURL) that replaces the canvas in print media, so charts survive window.print() / PDF export.
 */
export function ResultChart({
  option,
  ariaLabel,
  height = 300,
  printable = false,
}: {
  option: EChartsOption;
  ariaLabel: string;
  height?: number;
  printable?: boolean;
}) {
  const elRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<ECharts | null>(null);
  const optionRef = useRef(option);
  optionRef.current = option;
  const [image, setImage] = useState<string | null>(null);

  useEffect(() => {
    const el = elRef.current;
    if (!el) return;
    let cancelled = false;
    let observer: ResizeObserver | null = null;
    void import('echarts').then((echarts) => {
      if (cancelled) return;
      const chart = echarts.init(el, undefined, { renderer: 'canvas' });
      chartRef.current = chart;
      if (printable) {
        chart.on('finished', () => {
          // Skip snapshots while the canvas is hidden/collapsed (e.g. print media) to keep the last good one.
          if (el.clientWidth < 200) return;
          setImage(chart.getDataURL({ type: 'png', pixelRatio: 2, backgroundColor: '#fff' }));
        });
      }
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
  }, [printable]);

  useEffect(() => {
    chartRef.current?.setOption(option, true);
  }, [option]);

  return (
    <>
      <div
        ref={elRef}
        role="img"
        aria-label={ariaLabel}
        style={{ height }}
        className={`w-full ${image ? 'print:hidden' : ''}`}
      />
      {image && (
        <img
          src={image}
          alt={ariaLabel}
          className="hidden w-full print:block"
          style={{ height: 'auto' }}
        />
      )}
    </>
  );
}
