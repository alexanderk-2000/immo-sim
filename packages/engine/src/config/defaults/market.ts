import type { ConfigMeta } from '../meta';

/**
 * Default parameters of the stochastic market processes (Phase 2).
 * These are modelling assumptions, not statutory values: always visible and overridable in the UI.
 */
export const MARKET_FACTORS = ['interestRate', 'inflation', 'marketRent', 'priceMultiple'] as const;
export type MarketFactor = (typeof MARKET_FACTORS)[number];

export const MARKET_PROCESS_DEFAULTS = {
  value: {
    interestRate: {
      model: 'vasicek' as const,
      initial: 0.036,
      longRunMean: 0.035,
      meanReversion: 0.15,
      volatility: 0.008,
      floor: 0,
    },
    inflation: { initial: 0.022, longRunMean: 0.02, persistence: 0.6, volatility: 0.012 },
    marketRent: { realSpread: 0.005, persistence: 0.3, volatility: 0.02 },
    priceMultiple: { longRunMean: 25, meanReversion: 0.1, volatility: 0.06, rateSensitivity: -200 },
    correlation: [
      [1, 0.4, 0.1, -0.5],
      [0.4, 1, 0.5, -0.1],
      [0.1, 0.5, 1, 0.2],
      [-0.5, -0.1, 0.2, 1],
    ],
  },
  meta: {
    source:
      'Modellannahme. Kalibrierung geplant in Phase 2 gegen Bundesbank-Zeitreihen (Effektivzinsen Wohnungsbaukredite), Destatis VPI, Mietindizes.',
    retrievedAt: '2026-12-14',
    validFrom: '2026',
    validTo: null,
    status: 'assumption',
  },
} as const satisfies { value: object; meta: ConfigMeta };
