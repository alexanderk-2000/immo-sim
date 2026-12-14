import type { Versioned } from '../meta';

export interface LoanModelAssumptions {
  /**
   * Minimum initial repayment rate of a follow-up fixed-rate period when the previous instalment is kept:
   * if the old instalment would not cover interest plus this repayment, it is raised to
   * balance × (newRate + minFollowUpRepaymentRate) / 12.
   */
  minFollowUpRepaymentRate: number;
}

export const LOAN_MODEL_ASSUMPTIONS: Versioned<LoanModelAssumptions> = {
  value: { minFollowUpRepaymentRate: 0.01 },
  meta: {
    source: 'Modellannahme (übliche Mindesttilgung bei Anschlussfinanzierungen deutscher Banken)',
    retrievedAt: '2026-12-14',
    validFrom: '2000',
    validTo: null,
    status: 'assumption',
    note: 'Keine Rechtsgrundlage; bankindividuell. Im UI überschreibbar machen.',
  },
};
