# Engine-Modulverträge (verbindlich für parallele Arbeit)

Alle Module liegen unter `packages/engine/src/`, Tests unter `packages/engine/test/<modul>.test.ts`.
Alle Funktionen sind **pure** (keine globalen Zustände, kein `Date.now()`, kein `Math.random()`).

## Gemeinsame Konventionen

- Raten als Dezimalbruch (0,035 = 3,5 %), Geld in EUR (number, ungerundet außer wo das Gesetz rundet).
- **Simulationsjahre = Kalenderjahre.** Jahr `t` (1-basiert) ↔ `calendarYear = simulation.startYear + t − 1`.
  Monate vor `purchase.handoverDate` im ersten Jahr haben keine Miet-/Kosten-/Darlehens-Cashflows.
- Arrays „pro Jahr“ haben die Länge `years` und Index `0` = Simulationsjahr 1.
- Vorzeichen in Modul-Outputs: **Beträge positiv** (Zins = 1.000 heißt 1.000 € Zinsaufwand). Erst der
  Orchestrator (`simulate.ts`) setzt das `YearState`-Vorzeichen (Ausgaben negativ).
- Neue Parameter mit Rechtsbezug: **neue** Datei unter `src/config/...` mit `ConfigMeta` anlegen; bestehende
  Config-Dateien, `src/index.ts`, `src/schema/*`, `package.json` **nicht ändern** (macht die Hauptsession).
- Datumsangaben ISO `YYYY-MM-DD`; Hilfsfunktionen in `src/util/date.ts` (gehört dem Loan-Agenten; andere
  Agenten dürfen eigene private Helfer in ihrem Modul haben).

## Phase 1

### `finance/loan.ts`

```ts
export interface LoanYear {
  calendarYear: number;
  openingBalance: number;
  closingBalance: number;
  interest: number;
  scheduledRepayment: number;
  specialRepayment: number;
  commitmentFees: number;
  repaymentGrant: number; // KfW-Tilgungszuschuss (reduziert Restschuld, kein Cash)
  disbursed: number;
  nominalRate: number; // am Jahresende gültiger Sollzins
  fixedRateEndedThisYear: boolean;
}
export interface LoanOptions {
  startYear: number;
  years: number;
  handoverDate: string;
  /** Sollzins für eine Anschlussbindung, die im Kalenderjahr `calendarYear` beginnt. */
  followUpRate: (calendarYear: number, trancheId: string) => number;
  followUpFixedRatePeriodYears: number;
  followUpRepaymentRate?: number; // sonst Rate beibehalten
  /** Gewünschte Sondertilgung je Jahr; wird auf das Sondertilgungsrecht und die Restschuld gekappt. */
  specialRepayment?: (calendarYear: number, trancheId: string) => number;
}
export function amortizeTranche(tranche: Tranche, opts: LoanOptions): LoanYear[];
export function amortizeFinancing(
  financing: ScenarioInput['financing'],
  opts: Omit<LoanOptions, 'followUpFixedRatePeriodYears' | 'followUpRepaymentRate'>,
): { byTranche: Record<string, LoanYear[]>; total: LoanYear[] };
```

Monatliche Amortisation, Annuität = Darlehen × (Zins + Anfangstilgung) / 12. Sondertilgung am Jahresende.

### `rent/lease.ts`

```ts
export interface LeaseMarketYear {
  calendarYear: number;
  marketRentPerSqm: number; // Neuvermietungsmiete in diesem Jahr
  localComparativeRentPerSqm: number; // ortsübliche Vergleichsmiete in diesem Jahr
  cpiIndex: number; // VPI-Index, 1.0 = Jahr vor Simulationsstart (für Indexmiete § 557b)
}
export interface LeaseEvents {
  calendarYear: number;
  turnover: boolean; // Mieterwechsel zum 1.7. dieses Jahres
  vacancyMonths: number; // Leerstand bei Wechsel
  rentLossRate: number; // Mietausfall-Quote auf Soll-Miete
}
export interface LeaseYear {
  calendarYear: number;
  grossPotentialRent: number; // Soll-Jahresmiete ohne Leerstand
  vacancyLoss: number;
  rentLoss: number;
  effectiveRent: number;
  monthlyRentEndOfYear: number;
  increases: {
    date: string;
    from: number;
    to: number;
    reason: 'mietspiegel' | 'index' | 'staffel' | 'relet' | 'modernization';
  }[];
  turnover: boolean;
}
export interface LeaseOptions {
  startYear: number;
  handoverDate: string;
  /** Neuvermietung: Abschlag auf die zulässige Miete (Spielmodus „schnell vermieten“). */
  reletDiscount?: number;
  /** Modernisierungen mit Umlage § 559 BGB: Kosten je Einheit und Datum. */
  modernizations?: { date: string; cost: number }[];
  /** Fortgeltung der Mietpreisbremse nach Ablauf der Ermächtigung (Default true). */
  rentControlContinues?: boolean;
}
export function projectLease(
  unit: Unit,
  market: LeaseMarketYear[],
  events: LeaseEvents[],
  opts: LeaseOptions,
): LeaseYear[];
```

Vermieter schöpft Erhöhungen maximal aus (frühestmöglich, so hoch wie zulässig).

### `capex/components.ts`, `capex/classify.ts`, `tax/acquisition.ts`, `tax/afa.ts`

```ts
// tax/acquisition.ts
export interface AcquisitionCosts {
  price: number;
  inventory: number;
  transferTax: number;
  notary: number;
  broker: number;
  total: number;
  realEstatePrice: number; // price − inventory
  landShare: number; // Anteil Boden an Immobilien-AK
  landBasis: number;
  buildingBasis: number; // inkl. anteiliger Nebenkosten
  inventoryBasis: number; // inkl. anteiliger Notar/Makler (keine GrESt)
}
export function computeAcquisitionCosts(input: ScenarioInput): AcquisitionCosts;

// tax/afa.ts
export interface DepreciationYear {
  calendarYear: number;
  building: number;
  inventory: number;
  special7b: number;
  total: number;
  buildingBookValue: number;
}
export function depreciationSchedule(
  input: ScenarioInput,
  acq: AcquisitionCosts,
  additions: { calendarYear: number; amount: number }[], // nachträgliche HK / anschaffungsnahe HK
  years: number,
): DepreciationYear[];

// capex/components.ts
export interface CapexEvent {
  calendarYear: number;
  label: string;
  amount: number;
  kind: 'maintenance' | 'improvement';
  paidFromWegReserve: boolean;
  routine?: boolean;
}
export function componentRenewals(
  input: ScenarioInput,
  costIndex: number[] /* pro Jahr, 1.0 = Startjahr */,
  opts?: { costFactors?: Record<string, number>; renewalYearOverrides?: Record<string, number> },
): CapexEvent[];

// capex/classify.ts
export interface CapexTaxYear {
  calendarYear: number;
  immediatelyDeductible: number;
  capitalized: number;
  distributed: number;
  distributedDeduction: number;
  cashOut: number;
}
export function classifyCapex(
  events: CapexEvent[],
  opts: {
    startYear: number;
    years: number;
    handoverDate: string;
    buildingAcquisitionCost: number;
    distributeLargeMaintenanceYears?: 1 | 2 | 3 | 4 | 5;
    vatRate?: number;
  },
): CapexTaxYear[];
```

### `tax/income.ts`, `tax/sale.ts`

```ts
export function incomeTax(
  zvE: number,
  calendarYear: number,
  assessment: 'single' | 'joint',
): number; // § 32a, abgerundet
export function solidaritySurcharge(
  incomeTax: number,
  calendarYear: number,
  assessment: 'single' | 'joint',
): number;
export function totalTax(p: {
  zvE: number;
  calendarYear: number;
  assessment: 'single' | 'joint';
  churchRate: number | null;
}): { incomeTax: number; soli: number; churchTax: number; total: number };
/** Differenzmethode mit Verlustausgleich/-vortrag (§ 10d EStG). */
export function propertyTaxEffects(
  years: { calendarYear: number; baseZvE: number; propertyIncome: number }[],
  p: { assessment: 'single' | 'joint'; churchRate: number | null },
): {
  calendarYear: number;
  taxWith: number;
  taxWithout: number;
  effect: number;
  lossCarryforward: number;
}[];

export function privateSaleGain(p: {
  purchaseContractDate: string;
  saleContractDate: string;
  salePrice: number;
  saleCosts: number;
  acquisitionCostsRealEstate: number;
  depreciationTaken: number;
  capitalizedImprovements: number;
}): { daysHeld: number; withinSpeculationPeriod: boolean; gain: number; taxableGain: number };
```

### `benchmark/etf.ts`, `metrics/*`

```ts
export interface EtfYear {
  calendarYear: number;
  contribution: number;
  withdrawal: number;
  valueBeforeTax: number;
  vorabpauschale: number;
  taxPaid: number;
  costBasis: number;
}
export function simulateEtf(p: {
  startYear: number;
  initialInvestment: number;
  flows: number[] /* Jahresende: + Einzahlung, − Entnahme */;
  returns: number[] /* Bruttorendite je Jahr vor TER */;
  ter: number;
  partialExemption: number;
  saverAllowance: number;
  baseRate: (calendarYear: number) => number;
  churchRate: number | null;
}): {
  years: EtfYear[];
  liquidationValueAfterTax: number[]; /* je Jahr bei Verkauf am Jahresende */
};

// metrics/irr.ts, metrics/ratios.ts, metrics/exit.ts
export function irr(cashflows: number[]): number | null; // t=0..n, jährlich
export function npv(rate: number, cashflows: number[]): number;
export function equityMultiple(cashflows: number[]): number | null;
export function dscr(noi: number, debtService: number): number | null;
export function ltv(debt: number, value: number): number | null;
export function breakEvenYear(cumulative: number[]): number | null; // erstes Jahr ≥ 0 dauerhaft
```

## Phase 2 – Zufall & Marktprozesse

```ts
// random/rng.ts
export interface Rng {
  next(): number /* [0,1) */;
  normal(): number;
}
export function createRng(seed: number): Rng;
/** Common Random Numbers: unabhängiger, reproduzierbarer Teilstrom je (seed, path, stream). */
export function streamRng(seed: number, path: number, stream: number): Rng;

// math/cholesky.ts
export function cholesky(m: number[][]): number[][]; // wirft bei nicht positiv definit
export function nearestCorrelation(m: number[][]): number[][];

// market/paths.ts — Layout path-major: idx = p * years + t
export interface MarketPaths {
  paths: number;
  years: number;
  interestRate: Float64Array;
  inflation: Float64Array;
  marketRentGrowth: Float64Array;
  priceMultiple: Float64Array;
  cpiIndex: Float64Array;
  rentIndex: Float64Array;
  regime: Uint8Array;
}
export function simulateMarketPaths(
  sim: ScenarioInput['simulation'],
  opts?: { paths?: number },
): MarketPaths;
export function expectedMarketPath(sim: ScenarioInput['simulation']): MarketPaths; // paths = 1, ohne Schocks
```
