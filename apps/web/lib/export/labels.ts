import type { ScenarioInput } from '@immo-sim/engine';

export type ValueKind = 'eur' | 'pct' | 'num' | 'text' | 'date' | 'bool';

/** German labels for input paths; array indices are written as `*`. Unlisted paths fall back to the path. */
const LABELS: Record<string, [string, ValueKind]> = {
  schemaVersion: ['Schema-Version', 'num'],
  name: ['Name', 'text'],
  description: ['Beschreibung', 'text'],
  'property.kind': ['Objektart', 'text'],
  'property.federalState': ['Bundesland', 'text'],
  'property.municipality': ['Gemeinde', 'text'],
  'property.constructionYear': ['Baujahr', 'num'],
  'property.completionYear': ['Fertigstellungsjahr', 'num'],
  'property.livingArea': ['Wohnfläche (m²)', 'num'],
  'property.condition': ['Zustand', 'text'],
  'property.units.*.id': ['Einheit: ID', 'text'],
  'property.units.*.label': ['Einheit: Bezeichnung', 'text'],
  'property.units.*.livingArea': ['Einheit: Wohnfläche (m²)', 'num'],
  'property.units.*.lease.currentMonthlyColdRent': [
    'Einheit: aktuelle Nettokaltmiete (€/Monat)',
    'eur',
  ],
  'property.units.*.lease.marketRentPerSqm': ['Einheit: Marktmiete (€/m²)', 'num'],
  'property.units.*.lease.localComparativeRentPerSqm': [
    'Einheit: ortsübliche Vergleichsmiete (€/m²)',
    'num',
  ],
  'property.units.*.lease.contract.type': ['Einheit: Mietvertragsart', 'text'],
  'property.units.*.lease.tenancyStart': ['Einheit: Mietbeginn', 'date'],
  'property.units.*.lease.lastIncreaseDate': ['Einheit: letzte Mieterhöhung', 'date'],
  'property.units.*.lease.cappingLimit': ['Einheit: Kappungsgrenze', 'pct'],
  'property.units.*.lease.rentControlArea': ['Einheit: Gebiet mit Mietpreisbremse', 'bool'],
  'property.units.*.lease.turnoverProbability': [
    'Einheit: Mieterwechsel-Wahrscheinlichkeit p. a.',
    'pct',
  ],
  'property.units.*.lease.vacancyMonthsOnTurnover': ['Einheit: Leerstandsmonate je Wechsel', 'num'],
  'property.units.*.lease.rentLossRate': ['Einheit: Mietausfallquote', 'pct'],
  'property.land.mode': ['Bodenwert: Methode', 'text'],
  'property.land.landValueShare': ['Bodenwertanteil', 'pct'],
  'property.land.standardLandValuePerSqm': ['Bodenrichtwert (€/m²)', 'eur'],
  'property.land.plotArea': ['Grundstücksfläche (m²)', 'num'],
  'property.land.ownershipShare': ['Miteigentumsanteil', 'pct'],
  'property.components.*.type': ['Bauteil: Art', 'text'],
  'property.components.*.ageYears': ['Bauteil: Alter (Jahre)', 'num'],
  'property.components.*.remainingLifeYears': ['Bauteil: Restnutzungsdauer (Jahre)', 'num'],
  'property.components.*.renewalCostPerSqm': ['Bauteil: Erneuerungskosten (€/m²)', 'eur'],
  'property.components.*.costShare': ['Bauteil: Kostenanteil', 'pct'],
  'property.components.*.paidFromWegReserve': ['Bauteil: aus WEG-Rücklage', 'bool'],
  'purchase.contractDate': ['Kaufvertrag', 'date'],
  'purchase.handoverDate': ['Übergabe', 'date'],
  'purchase.price': ['Kaufpreis (€)', 'eur'],
  'purchase.notaryAndLandRegistryRate': ['Notar und Grundbuch', 'pct'],
  'purchase.brokerRate': ['Maklerprovision', 'pct'],
  'purchase.inventoryValue': ['Inventar (€)', 'eur'],
  'purchase.immediateMeasures.*.label': ['Sofortmaßnahme: Bezeichnung', 'text'],
  'purchase.immediateMeasures.*.amount': ['Sofortmaßnahme: Betrag (€)', 'eur'],
  'purchase.immediateMeasures.*.kind': ['Sofortmaßnahme: Art', 'text'],
  'operatingCosts.nonRecoverableHousingFee': ['Nicht umlagefähiges Hausgeld (€/Monat)', 'eur'],
  'operatingCosts.maintenanceReserveContribution': ['Erhaltungsrücklage (€/Monat)', 'eur'],
  'operatingCosts.wegManagementFee': ['WEG-Verwaltung (€/Monat)', 'eur'],
  'operatingCosts.rentalManagementFee': ['Mietverwaltung (€/Monat)', 'eur'],
  'operatingCosts.ownMaintenancePerSqmYear': ['Eigene Instandhaltung (€/m² p. a.)', 'eur'],
  'operatingCosts.costGrowthRate': ['Kostensteigerung p. a.', 'pct'],
  'financing.tranches.*.type': ['Tranche: Art', 'text'],
  'financing.tranches.*.id': ['Tranche: ID', 'text'],
  'financing.tranches.*.label': ['Tranche: Bezeichnung', 'text'],
  'financing.tranches.*.principal': ['Tranche: Darlehensbetrag (€)', 'eur'],
  'financing.tranches.*.interestRate': ['Tranche: Sollzins', 'pct'],
  'financing.tranches.*.fixedRatePeriodYears': ['Tranche: Zinsbindung (Jahre)', 'num'],
  'financing.tranches.*.initialRepaymentRate': ['Tranche: anfängliche Tilgung', 'pct'],
  'financing.tranches.*.specialRepaymentRightRate': ['Tranche: Sondertilgungsrecht p. a.', 'pct'],
  'financing.followUp.mode': ['Anschlussfinanzierung: Modus', 'text'],
  'financing.followUp.interestRate': ['Anschlussfinanzierung: Zins', 'pct'],
  'financing.followUp.bankMargin': ['Anschlussfinanzierung: Bankmarge', 'pct'],
  'financing.followUpFixedRatePeriodYears': ['Anschlussfinanzierung: Zinsbindung (Jahre)', 'num'],
  'investor.otherTaxableIncome.start': ['Übriges zvE zu Beginn (€)', 'eur'],
  'investor.otherTaxableIncome.growthRate': ['zvE-Wachstum p. a.', 'pct'],
  'investor.otherTaxableIncome.jumps.*.year': ['zvE-Sprung: Jahr', 'num'],
  'investor.otherTaxableIncome.jumps.*.value': ['zvE-Sprung: neuer Wert (€)', 'eur'],
  'investor.assessment': ['Veranlagung', 'text'],
  'investor.churchTax.enabled': ['Kirchensteuerpflicht', 'bool'],
  'investor.churchTax.rate': ['Kirchensteuersatz', 'pct'],
  'investor.depreciation.method': ['AfA-Methode', 'text'],
  'investor.depreciation.special7b': ['Sonder-AfA § 7b EStG', 'bool'],
  'investor.depreciation.remainingUsefulLifeReportYears': [
    'Restnutzungsdauer laut Gutachten (Jahre)',
    'num',
  ],
  'exit.holdingPeriod': ['Haltedauer (Jahre)', 'num'],
  'exit.saleCostRate': ['Verkaufskosten', 'pct'],
  'exit.valuation.mode': ['Bewertung beim Verkauf: Modus', 'text'],
  'exit.valuation.multiple': ['Bewertung: Vielfaches der Jahresmiete', 'num'],
  'exit.valuation.annualAppreciation': ['Bewertung: Wertsteigerung p. a.', 'pct'],
  'benchmark.expectedReturn': ['ETF: erwartete Rendite p. a.', 'pct'],
  'benchmark.volatility': ['ETF: Volatilität', 'pct'],
  'benchmark.ter': ['ETF: laufende Kosten (TER)', 'pct'],
  'benchmark.partialExemption': ['ETF: Teilfreistellung', 'pct'],
  'benchmark.baseRateAssumption': ['ETF: Basiszins-Annahme', 'pct'],
  'benchmark.saverAllowance': ['ETF: Sparer-Pauschbetrag (€)', 'eur'],
  'simulation.horizonYears': ['Simulationshorizont (Jahre)', 'num'],
  'simulation.startYear': ['Startjahr', 'num'],
  'simulation.paths': ['Monte-Carlo-Pfade', 'num'],
  'simulation.seed': ['Seed', 'num'],
};

const ENUM_DE: Record<string, string> = {
  ETW: 'Eigentumswohnung',
  MFH: 'Mehrfamilienhaus',
  single: 'Einzelveranlagung',
  joint: 'Zusammenveranlagung',
  linear: 'linear (§ 7 Abs. 4 EStG)',
  degressive_7_5a: 'degressiv (§ 7 Abs. 5a EStG)',
  growth: 'Wertsteigerung',
  multiple: 'Vielfaches der Jahresmiete',
  optimal: 'optimal',
  new: 'Neubau',
  good: 'gut',
  average: 'durchschnittlich',
  poor: 'schlecht',
};

export interface FlatEntry {
  path: string;
  label: string;
  kind: ValueKind;
  value: string | number | boolean;
}

function walk(v: unknown, path: (string | number)[], out: FlatEntry[]): void {
  if (v === null || v === undefined) return;
  if (Array.isArray(v)) {
    v.forEach((x, i) => walk(x, [...path, i], out));
    return;
  }
  if (typeof v === 'object') {
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) walk(x, [...path, k], out);
    return;
  }
  const pattern = path.map((p) => (typeof p === 'number' ? '*' : p)).join('.');
  const idx = path.filter((p): p is number => typeof p === 'number');
  const entry = LABELS[pattern];
  const base = entry?.[0] ?? pattern;
  const label = idx.length ? `${base} [${idx.map((i) => i + 1).join('.')}]` : base;
  let value = v as string | number | boolean;
  if (typeof value === 'string') value = ENUM_DE[value] ?? value;
  const kind =
    entry?.[1] ?? (typeof v === 'number' ? 'num' : typeof v === 'boolean' ? 'bool' : 'text');
  out.push({ path: path.join('.'), label, kind, value });
}

/** Flattens a scenario into labelled key/value rows (skips the Monte-Carlo process details and correlation matrix). */
export function flattenInput(s: ScenarioInput): FlatEntry[] {
  const out: FlatEntry[] = [];
  const { simulation, ...rest } = s;
  walk(rest, [], out);
  walk(
    {
      horizonYears: simulation.horizonYears,
      startYear: simulation.startYear,
      paths: simulation.paths,
      seed: simulation.seed,
    },
    ['simulation'],
    out,
  );
  return out;
}
