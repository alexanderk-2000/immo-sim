const eur = new Intl.NumberFormat('de-DE', {
  style: 'currency',
  currency: 'EUR',
  maximumFractionDigits: 0,
});
const pct = new Intl.NumberFormat('de-DE', {
  style: 'percent',
  minimumFractionDigits: 1,
  maximumFractionDigits: 2,
});
const num = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 2 });

export const formatEur = (v: number) => eur.format(v);
export const formatPct = (v: number) => pct.format(v);
export const formatNum = (v: number) => num.format(v);
