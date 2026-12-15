import type { ConfigMeta, Versioned } from '../config/meta';

export type FixedTerm = 5 | 10 | 15;
export type LoanTerm = FixedTerm | 'variable';

export interface GameAssumptions {
  /**
   * Rate premium of a fixed-rate period vs. the model's market rate (which represents a 10-year fixing);
   * `variable` is the short-rate proxy (market rate + premium, floored at 0) re-fixed every year.
   */
  termPremium: Record<LoanTerm, number>;
  /** Bank margin on top of the market rate when the scenario's follow-up rule is 'fixed' (no margin given). */
  defaultBankMargin: number;
  /** A variable loan asks for a new decision every year. */
  variableReviewYears: number;
  /** "Schnell vermieten": allowed discount range on the permitted rent and vacancy as share of the path's vacancy. */
  quickRelet: {
    minDiscount: number;
    maxDiscount: number;
    defaultDiscount: number;
    vacancyFactor: number;
  };
  /** Deferring a due component: probability per deferred year that consequential damage occurs. */
  deferral: {
    maxYears: number;
    damageProbabilityPerYear: number;
    /** Cost multiplier of the renewal once damage occurred. */
    damageCostFactor: number;
    /** Extra rent loss (share of rent, § 536 BGB Mietminderung) in each year from the damage until renewal. */
    damageRentLossRate: number;
  };
  /** Energetic / value-adding modernization: total cost as multiple of the like-for-like renewal cost. */
  modernizationCostFactor: number;
  /** Components for which a § 559 BGB modernization is offered (§ 555b Nr. 1 / Nr. 4 BGB). */
  modernizableComponents: readonly string[];
  /** Initial repayment rate of a cash-out tranche (Nachbeleihung). */
  cashOutRepaymentRate: number;
  /** Target LTV offered by default for a cash-out refinancing. */
  defaultTargetLtv: number;
}

export const GAME_ASSUMPTIONS: Versioned<GameAssumptions> = {
  value: {
    termPremium: { variable: -0.005, 5: -0.003, 10: 0, 15: 0.003 },
    defaultBankMargin: 0.008,
    variableReviewYears: 1,
    quickRelet: { minDiscount: 0.05, maxDiscount: 0.1, defaultDiscount: 0.05, vacancyFactor: 0.25 },
    deferral: {
      maxYears: 3,
      damageProbabilityPerYear: 0.15,
      damageCostFactor: 1.3,
      damageRentLossRate: 0.1,
    },
    modernizationCostFactor: 1.5,
    modernizableComponents: ['roof', 'heating', 'windows', 'facade', 'bathrooms'],
    cashOutRepaymentRate: 0.02,
    defaultTargetLtv: 0.6,
  },
  meta: {
    source:
      'Modellannahmen Spielmodus. Zinsstruktur: normale (steigende) Zinskurve, Abstände grob an ' +
      'Konditionsübersichten für 5/10/15 Jahre Zinsbindung orientiert; Mietminderung § 536 BGB; ' +
      'Modernisierungsumlage § 559 BGB (Erhaltungsanteil nach § 559 Abs. 2 BGB herausgerechnet).',
    retrievedAt: '2026-12-15',
    validFrom: '2026',
    validTo: null,
    status: 'assumption',
    note:
      'Bei inverser Zinskurve (z. B. 2023) sind variable Darlehen teurer als 10-jährige Bindungen – hier nicht ' +
      'abgebildet. Wahrscheinlichkeit/Höhe von Folgeschäden sind Spielannahmen ohne empirische Kalibrierung.',
  } satisfies ConfigMeta,
};
