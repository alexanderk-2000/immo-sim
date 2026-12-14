import type { ConfigMeta } from '../meta';

/** Lineare Gebäude-AfA nach Fertigstellungsjahr, § 7 Abs. 4 Satz 1 Nr. 2 EStG (Wohngebäude im Privatvermögen). */
export interface LinearAfaRule {
  /** Inclusive range of completion (Fertigstellung) years. */
  completedFrom: number | null;
  completedTo: number | null;
  rate: number;
  usefulLifeYears: number;
  meta: ConfigMeta;
}

export const LINEAR_AFA_RULES: readonly LinearAfaRule[] = [
  {
    completedFrom: null,
    completedTo: 1924,
    rate: 0.025,
    usefulLifeYears: 40,
    meta: {
      source: '§ 7 Abs. 4 Satz 1 Nr. 2 Buchst. b EStG',
      retrievedAt: '2026-12-14',
      validFrom: '1925',
      validTo: null,
      status: 'verified',
    },
  },
  {
    completedFrom: 1925,
    completedTo: 2022,
    rate: 0.02,
    usefulLifeYears: 50,
    meta: {
      source: '§ 7 Abs. 4 Satz 1 Nr. 2 Buchst. a EStG',
      retrievedAt: '2026-12-14',
      validFrom: '1925',
      validTo: null,
      status: 'verified',
    },
  },
  {
    completedFrom: 2023,
    completedTo: null,
    rate: 0.03,
    usefulLifeYears: 33.33,
    meta: {
      source:
        '§ 7 Abs. 4 Satz 1 Nr. 2 Buchst. a EStG i. d. F. JStG 2022 (Fertigstellung nach 31.12.2022)',
      retrievedAt: '2026-12-14',
      validFrom: '2023',
      validTo: null,
      status: 'verified',
    },
  },
];

/** Degressive AfA für Wohngebäude, § 7 Abs. 5a EStG (Wachstumschancengesetz). */
export const DEGRESSIVE_AFA_5A = {
  value: {
    rate: 0.05,
    /** Baubeginn (bzw. obligatorischer Kaufvertrag bei Erwerb bis Ende des Fertigstellungsjahres) im Zeitraum: */
    constructionStartFrom: '2023-10-01',
    constructionStartTo: '2029-09-30',
    /** Wechsel zur linearen AfA zulässig (§ 7 Abs. 5a Satz 7 EStG). */
    switchToLinearAllowed: true,
  },
  meta: {
    source: '§ 7 Abs. 5a EStG i. d. F. Wachstumschancengesetz v. 27.03.2024 (BGBl. 2024 I Nr. 108)',
    retrievedAt: '2026-12-14',
    validFrom: '2023-10-01',
    validTo: '2029-09-30',
    status: 'uncertain',
    note:
      '5 % für 6 Jahre; Baubeginn 01.10.2023–30.09.2029 bzw. wirksamer Kaufvertrag in diesem Zeitraum und Erwerb bis ' +
      'Ende des Fertigstellungsjahres. Laut Sekundärquelle (Haufe) bestätigt; Gesetzeswortlaut noch direkt prüfen.',
  },
} as const satisfies { value: object; meta: ConfigMeta };

/** Sonder-AfA Mietwohnungsneubau, § 7b EStG. */
export const SPECIAL_AFA_7B = {
  value: {
    rate: 0.05,
    years: 4,
    /** Bauantrag/Bauanzeige im Zeitraum: */
    buildingApplicationFrom: '2023-01-01',
    buildingApplicationTo: '2029-09-30',
    /** Baukostenobergrenze je m² Wohnfläche (Anschaffungs-/Herstellungskosten). */
    maxCostPerSqm: 5_200,
    /** Bemessungsgrundlage höchstens je m² Wohnfläche. */
    maxBasisPerSqm: 4_000,
    requiresEfficiencyHouse40: true,
    /** Qualitätssiegel Nachhaltiges Gebäude (QNG) erforderlich. */
    requiresQngSeal: true,
    /** Wohnung muss im Jahr der Anschaffung/Herstellung und in den folgenden 9 Jahren entgeltlich zu Wohnzwecken vermietet werden. */
    rentalCommitmentYears: 10,
  },
  meta: {
    source:
      '§ 7b EStG i. d. F. Wachstumschancengesetz v. 27.03.2024 (gesetze-im-internet.de/estg/__7b.html)',
    retrievedAt: '2026-12-14',
    validFrom: '2023-01-01',
    validTo: '2029-09-30',
    status: 'verified',
    note: 'Fenster 2 (Bauantrag 01.01.2023–30.09.2029). Fenster 1 (01.09.2018–31.12.2021) nicht modelliert.',
  },
} as const satisfies { value: object; meta: ConfigMeta };

/** Erhaltungsaufwand vs. anschaffungsnahe Herstellungskosten, § 6 Abs. 1 Nr. 1a EStG; Verteilung § 82b EStDV. */
export const MAINTENANCE_TAX_RULES = {
  value: {
    /** Netto-Instandsetzungskosten > 15 % der Gebäude-AK innerhalb von 3 Jahren nach Anschaffung → Herstellungskosten. */
    acquisitionRelatedThreshold: 0.15,
    acquisitionRelatedWindowYears: 3,
    /** Jährlich übliche Erhaltungsarbeiten zählen nicht zur 15 %-Grenze (§ 6 Abs. 1 Nr. 1a Satz 2 EStG). */
    excludesAnnualRoutineMaintenance: true,
    /** Verteilung größeren Erhaltungsaufwands auf 2–5 Jahre (§ 82b EStDV). */
    distributionMinYears: 2,
    distributionMaxYears: 5,
  },
  meta: {
    source: '§ 6 Abs. 1 Nr. 1a EStG; § 82b EStDV',
    retrievedAt: '2026-12-14',
    validFrom: '2004',
    validTo: null,
    status: 'verified',
  },
} as const satisfies { value: object; meta: ConfigMeta };
