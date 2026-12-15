import type { YearState } from '@immo-sim/engine';

export type ColFormat = 'eur' | 'ratio' | 'pct' | 'int';

export type GroupId =
  | 'Zeit'
  | 'Miete'
  | 'Bewirtschaftung'
  | 'Finanzierung'
  | 'CapEx'
  | 'Steuer'
  | 'Cashflow'
  | 'Bilanz'
  | 'Kennzahlen';

export interface YearColumn {
  key: keyof YearState;
  label: string;
  group: GroupId;
  fmt: ColFormat;
  tip: string;
}

const c = (
  key: keyof YearState,
  label: string,
  group: GroupId,
  fmt: ColFormat,
  tip: string,
): YearColumn => ({ key, label, group, fmt, tip });

/** All YearState fields in display order, grouped, with explanations (§ references where relevant). */
export const YEAR_COLUMNS: readonly YearColumn[] = [
  c('year', 'Jahr', 'Zeit', 'int', 'Simulationsjahr (1 = erstes Jahr nach Übergabe).'),
  c('calendarYear', 'Kalenderjahr', 'Zeit', 'int', 'Kalenderjahr des Simulationsjahrs.'),

  c(
    'grossPotentialRent',
    'Soll-Miete',
    'Miete',
    'eur',
    'Potenzielle Nettokaltmiete bei Vollvermietung (Mietentwicklung nach §§ 557 ff. BGB, Kappungsgrenze § 558 Abs. 3 BGB, ggf. Mietpreisbremse § 556d BGB).',
  ),
  c(
    'vacancyLoss',
    'Leerstand',
    'Miete',
    'eur',
    'Erwarteter Mietausfall durch Leerstand bei Mieterwechsel: Wechselwahrscheinlichkeit × Leerstandsmonate / 12 × Soll-Miete.',
  ),
  c(
    'rentLoss',
    'Mietausfall',
    'Miete',
    'eur',
    'Mietausfall durch Zahlungsverzug/-ausfall (Mietausfallquote × Soll-Miete).',
  ),
  c('effectiveRent', 'Effektive Miete', 'Miete', 'eur', 'Soll-Miete − Leerstand − Mietausfall.'),

  c(
    'operatingCosts',
    'Bewirtschaftung',
    'Bewirtschaftung',
    'eur',
    'Nicht umlagefähige Kosten, Verwaltung und Instandhaltung inkl. WEG-Erhaltungsrücklage (Cash-Sicht, negativ).',
  ),
  c(
    'maintenanceReserveContribution',
    'davon Rücklage',
    'Bewirtschaftung',
    'eur',
    'Teil der Bewirtschaftungskosten: Zuführung zur Erhaltungsrücklage der WEG. Bei Zahlung nicht abziehbar; abziehbar erst bei Verwendung (BFH v. 14.01.2025, IX R 19/24).',
  ),
  c(
    'netOperatingIncome',
    'NOI',
    'Bewirtschaftung',
    'eur',
    'Net Operating Income = effektive Miete + Bewirtschaftungskosten, vor Finanzierung und Steuern.',
  ),

  c(
    'interest',
    'Zinsen',
    'Finanzierung',
    'eur',
    'Darlehenszinsen des Jahres (monatlich amortisiert, aufsummiert); als Werbungskosten abziehbar (§ 9 Abs. 1 Nr. 1 EStG).',
  ),
  c(
    'scheduledRepayment',
    'Tilgung',
    'Finanzierung',
    'eur',
    'Planmäßige Tilgung. Nicht steuerlich abziehbar, mindert aber den Cashflow.',
  ),
  c(
    'specialRepayment',
    'Sondertilgung',
    'Finanzierung',
    'eur',
    'Sondertilgung im Rahmen des vertraglichen Sondertilgungsrechts.',
  ),
  c(
    'commitmentFees',
    'Bereitstellungszinsen',
    'Finanzierung',
    'eur',
    'Bereitstellungszinsen für noch nicht ausgezahlte Darlehensteile.',
  ),
  c(
    'repaymentGrant',
    'Tilgungszuschuss',
    'Finanzierung',
    'eur',
    'Tilgungszuschuss (z. B. KfW), positiv, wird mit der Restschuld verrechnet.',
  ),

  c(
    'capexImmediatelyDeductible',
    'CapEx sofort abziehbar',
    'CapEx',
    'eur',
    'Erhaltungsaufwand, im Jahr der Zahlung sofort als Werbungskosten abziehbar (§ 9 Abs. 1 EStG). Anschaffungsnaher Aufwand > 15 % der Gebäudekosten wird aktiviert (§ 6 Abs. 1 Nr. 1a EStG).',
  ),
  c(
    'capexCapitalized',
    'CapEx aktiviert',
    'CapEx',
    'eur',
    'Herstellungs- bzw. anschaffungsnaher Aufwand: erhöht die AfA-Bemessungsgrundlage (§ 7 EStG), nicht sofort abziehbar.',
  ),
  c(
    'capexDistributed',
    'CapEx verteilt',
    'CapEx',
    'eur',
    'Erhaltungsaufwand, der nach § 82b EStDV auf 2–5 Jahre verteilt wird.',
  ),
  c(
    'capexDistributedDeduction',
    'Abzug verteilter CapEx',
    'CapEx',
    'eur',
    'In diesem Jahr abziehbarer Anteil des nach § 82b EStDV verteilten Erhaltungsaufwands.',
  ),
  c(
    'capexCashOut',
    'CapEx Cash-out',
    'CapEx',
    'eur',
    'Vom Investor direkt gezahlter CapEx (rücklagenfinanzierte Maßnahmen und Sofortmaßnahmen bei t = 0 ausgenommen).',
  ),
  c(
    'specialLevies',
    'Sonderumlagen',
    'CapEx',
    'eur',
    'WEG-Sonderumlagen (zufällig oder wegen unzureichender Rücklage). Cash-out; steuerlich bereits bei Maßnahme berücksichtigt (BFH IX R 19/24).',
  ),
  c(
    'wegReserveBalance',
    'WEG-Rücklage (Anteil)',
    'CapEx',
    'eur',
    'Rechnerischer Anteil des Investors an der Erhaltungsrücklage zum Jahresende (Bestand).',
  ),

  c(
    'depreciation',
    'AfA',
    'Steuer',
    'eur',
    'Absetzung für Abnutzung auf das Gebäude (§ 7 Abs. 4 / 5 / 5a EStG, Sonder-AfA § 7b EStG); Grund und Boden ist nicht abschreibbar.',
  ),
  c(
    'rentalIncomeTaxable',
    'V+V-Einkünfte',
    'Steuer',
    'eur',
    'Einkünfte aus Vermietung und Verpachtung nach § 21 EStG: Einnahmen − Werbungskosten (Zinsen, Bewirtschaftung, AfA, abziehbarer CapEx).',
  ),
  c(
    'taxEffect',
    'Steuereffekt',
    'Steuer',
    'eur',
    'Differenzmethode: −(Steuer mit Immobilie − Steuer ohne), inkl. Soli und Kirchensteuer. Positiv = Steuerersparnis/-erstattung, negativ = Mehrsteuer.',
  ),
  c(
    'lossCarryforward',
    'Verlustvortrag',
    'Steuer',
    'eur',
    'Verbleibender Verlustvortrag zum Jahresende (§ 10d EStG).',
  ),
  c(
    'saleTax',
    'Verkaufssteuer',
    'Steuer',
    'eur',
    'Mehrsteuer durch den Verkauf innerhalb der 10-Jahres-Frist (privates Veräußerungsgeschäft, § 23 Abs. 1 Nr. 1 EStG). Nur im Verkaufsjahr, nicht im Cashflow enthalten.',
  ),
  c(
    'netSaleProceedsAfterTax',
    'Nettoverkaufserlös',
    'Steuer',
    'eur',
    'Nur im Verkaufsjahr: Verkaufspreis − Verkaufskosten − getilgte Restschuld − Verkaufssteuer.',
  ),

  c(
    'cashFlowBeforeTax',
    'CF vor Steuern',
    'Cashflow',
    'eur',
    'NOI + Zinsen + Bereitstellungszinsen + Tilgungen + CapEx Cash-out + Sonderumlagen (jeweils mit Vorzeichen).',
  ),
  c(
    'cashFlowAfterTax',
    'CF nach Steuern',
    'Cashflow',
    'eur',
    'CF vor Steuern + Steuereffekt (Differenzmethode).',
  ),
  c(
    'cumulativeLiquidity',
    'Kum. Liquidität',
    'Cashflow',
    'eur',
    'Summe der Cashflows nach Steuern bis zu diesem Jahr (ohne Eigenkapital bei t = 0).',
  ),

  c('outstandingDebt', 'Restschuld', 'Bilanz', 'eur', 'Darlehensrestschuld zum Jahresende.'),
  c(
    'marketValue',
    'Marktwert',
    'Bilanz',
    'eur',
    'Wert der Immobilie zum Jahresende (Wertentwicklung oder Vielfaches der Jahresmiete laut Exit-Annahme).',
  ),
  c(
    'netWorth',
    'Nettovermögen',
    'Bilanz',
    'eur',
    'Marktwert − Restschuld (Eigenkapital in der Immobilie; kumulierte Liquidität nicht enthalten).',
  ),

  c(
    'dscr',
    'DSCR',
    'Kennzahlen',
    'ratio',
    'Debt Service Coverage Ratio = NOI / (Zinsen + planmäßige Tilgung). Unter 1 reicht die Miete nicht für den Kapitaldienst.',
  ),
  c('ltv', 'LTV', 'Kennzahlen', 'pct', 'Loan-to-Value = Restschuld / Marktwert.'),
];

export interface ColumnGroup {
  id: GroupId;
  span: number;
}

export function groupSpans(cols: readonly YearColumn[]): ColumnGroup[] {
  const out: ColumnGroup[] = [];
  for (const col of cols) {
    const last = out[out.length - 1];
    if (last && last.id === col.group) last.span += 1;
    else out.push({ id: col.group, span: 1 });
  }
  return out;
}

/** Columns for the compact report table. */
export const REPORT_COLUMN_KEYS: readonly (keyof YearState)[] = [
  'year',
  'calendarYear',
  'effectiveRent',
  'operatingCosts',
  'interest',
  'scheduledRepayment',
  'cashFlowBeforeTax',
  'taxEffect',
  'cashFlowAfterTax',
  'cumulativeLiquidity',
  'outstandingDebt',
  'marketValue',
  'netWorth',
  'dscr',
];
