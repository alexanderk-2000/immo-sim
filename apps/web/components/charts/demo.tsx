'use client';

import { useMemo } from 'react';
import { BarChart, FanChart, Histogram, LineChart } from '.';

/** Deterministic pseudo-random generator so that the demo is stable across renders. */
function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function normal(rnd: () => number) {
  return Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());
}

export function ChartDemo() {
  const data = useMemo(() => {
    const years = Array.from({ length: 31 }, (_, i) => i);
    const rnd = mulberry32(7);
    const med = years.map((y) => 60_000 + y * 9_000 + y * y * 150);
    const spread = (k: number) => years.map((y, i) => med[i]! + k * Math.sqrt(y) * 14_000);
    const bands = {
      p5: spread(-1.645),
      p25: spread(-0.674),
      p50: med,
      p75: spread(0.674),
      p95: spread(1.645),
    };
    const line = [
      { name: 'Immobilie (Eigenkapital)', data: med },
      { name: 'ETF-Sparplan', data: years.map((y) => 60_000 * Math.pow(1.06, y)) },
      {
        name: 'Restschuld',
        data: years.map((y) => Math.max(0, 230_000 - y * 9_500)),
        dashed: true,
      },
    ];
    const hist = Array.from({ length: 4000 }, () => 450_000 + normal(rnd) * 160_000);
    return { years, bands, line, hist };
  }, []);

  const tornadoCats = [
    'Marktzins ±1 %-Pkt.',
    'Preisfaktor Exit ±3',
    'Marktmiete ±10 %',
    'Leerstand ±1 Monat',
    'Instandhaltung ±20 %',
  ];
  const tornado = [
    { name: 'Ungünstig', values: [-62_000, -48_000, -31_000, -14_000, -9_000], color: '#be123c' },
    { name: 'Günstig', values: [55_000, 51_000, 33_000, 12_000, 9_500], color: '#15803d' },
  ];

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card title="Fächer-Diagramm: Eigenkapital (Perzentile)">
        <FanChart
          ariaLabel="Beispiel-Fächerdiagramm der Eigenkapital-Perzentile"
          x={data.years}
          xLabel="Jahr"
          bands={data.bands}
        />
      </Card>
      <Card title="Liniendiagramm: Immobilie vs. ETF">
        <LineChart
          ariaLabel="Beispiel-Liniendiagramm Immobilie gegen ETF"
          x={data.years}
          xLabel="Jahr"
          series={data.line}
        />
      </Card>
      <Card title="Histogramm: Endvermögen">
        <Histogram
          ariaLabel="Beispiel-Histogramm des Endvermögens"
          values={data.hist}
          xLabel="Endvermögen in €"
        />
      </Card>
      <Card title="Tornado: Einfluss auf das Endvermögen">
        <BarChart
          ariaLabel="Beispiel-Tornadodiagramm"
          categories={tornadoCats}
          series={tornado}
          horizontal
          stacked
        />
      </Card>
    </div>
  );
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <figure className="rounded-lg border border-slate-200 bg-white p-4">
      <figcaption className="mb-2 text-sm font-semibold">{title}</figcaption>
      {children}
    </figure>
  );
}
