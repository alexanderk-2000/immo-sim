import {
  CAPITAL_INCOME_TAX,
  CHURCH_TAX_RATES,
  DEGRESSIVE_AFA_5A,
  INCOME_TAX_TARIFFS,
  LINEAR_AFA_RULES,
  LOSS_CARRYFORWARD_PARAMS,
  MAINTENANCE_TAX_RULES,
  PRIVATE_SALE_RULES,
  SOLI_PARAMS,
  SPECIAL_AFA_7B,
  TRANSFER_TAX_RATES,
  VORABPAUSCHALE_BASE_RATES,
  type ConfigMeta,
  type ScenarioInput,
} from '@immo-sim/engine';

export interface ConfigNote {
  label: string;
  meta: ConfigMeta;
}

const yearOf = (iso: string) => Number(iso.slice(0, 4));

function overlaps(meta: ConfigMeta, from: number, to: number): boolean {
  const mFrom = yearOf(meta.validFrom);
  const mTo = meta.validTo === null ? Infinity : yearOf(meta.validTo);
  return mFrom <= to && mTo >= from;
}

/** Config entries (with source and status) that the scenario's calculation relies on. */
export function relevantConfig(s: ScenarioInput, exitYear: number): ConfigNote[] {
  const from = s.simulation.startYear;
  const to = from + exitYear - 1;
  const inRange = <T extends { meta: ConfigMeta }>(arr: readonly T[]) =>
    arr.filter((e) => overlaps(e.meta, from, to));
  const notes: ConfigNote[] = [];
  for (const t of inRange(INCOME_TAX_TARIFFS))
    notes.push({ label: `Einkommensteuertarif § 32a EStG ab ${t.year}`, meta: t.meta });
  for (const t of inRange(SOLI_PARAMS))
    notes.push({ label: `Solidaritätszuschlag ab ${t.year}`, meta: t.meta });
  for (const t of inRange(LINEAR_AFA_RULES))
    notes.push({ label: 'Lineare AfA § 7 Abs. 4 EStG', meta: t.meta });
  if (s.investor.depreciation.method === 'degressive_7_5a')
    notes.push({ label: 'Degressive AfA § 7 Abs. 5a EStG', meta: DEGRESSIVE_AFA_5A.meta });
  if (s.investor.depreciation.special7b)
    notes.push({ label: 'Sonder-AfA § 7b EStG', meta: SPECIAL_AFA_7B.meta });
  notes.push({
    label: 'Erhaltungsaufwand / Rücklage (BFH IX R 19/24)',
    meta: MAINTENANCE_TAX_RULES.meta,
  });
  notes.push({ label: 'Private Veräußerungsgeschäfte § 23 EStG', meta: PRIVATE_SALE_RULES.meta });
  for (const t of inRange(LOSS_CARRYFORWARD_PARAMS))
    notes.push({ label: 'Verlustvortrag § 10d EStG', meta: t.meta });
  const gre = TRANSFER_TAX_RATES.find((r) => r.state === s.property.federalState);
  if (gre) notes.push({ label: `Grunderwerbsteuer ${gre.state}`, meta: gre.meta });
  if (s.investor.churchTax.enabled)
    notes.push({ label: 'Kirchensteuer', meta: CHURCH_TAX_RATES.meta });
  notes.push({ label: 'Abgeltungsteuer (ETF-Vergleich)', meta: CAPITAL_INCOME_TAX.meta });
  for (const t of inRange(VORABPAUSCHALE_BASE_RATES))
    notes.push({ label: `Basiszins Vorabpauschale ${t.year}`, meta: t.meta });
  return notes;
}

export interface TariffWarning {
  headline: string;
  detail: string;
}

/** Warning if the income tax tariff has to be extrapolated beyond its verified year (status 'uncertain'). */
export function tariffWarning(s: ScenarioInput, exitYear: number): TariffWarning | null {
  const last = s.simulation.startYear + exitYear - 1;
  const uncertain = INCOME_TAX_TARIFFS.filter(
    (t) => t.meta.status === 'uncertain' && overlaps(t.meta, s.simulation.startYear, last),
  );
  const t = uncertain[uncertain.length - 1];
  if (!t) return null;
  const firstExtrapolated = t.year + 1;
  return {
    headline:
      last >= firstExtrapolated
        ? `Steuertarif fortgeschrieben ab ${firstExtrapolated} (Status: unsicher)`
        : `Steuertarif ${t.year} nicht abschließend verifiziert (Status: unsicher)`,
    detail: t.meta.note ?? t.meta.source,
  };
}
