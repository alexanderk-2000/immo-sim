import type { ConfigMeta } from '../meta';

/**
 * Umsatzsteuer-Regelsatz, § 12 Abs. 1 UStG. Private landlords (steuerfreie Vermietung, § 4 Nr. 12a UStG)
 * cannot deduct input VAT, so capex amounts are gross; the 15 % test of § 6 Abs. 1 Nr. 1a EStG uses net amounts.
 */
export const VAT_RATE = {
  value: { standard: 0.19, reduced: 0.07 },
  meta: {
    source: '§ 12 Abs. 1 und 2 UStG',
    retrievedAt: '2026-12-14',
    validFrom: '2007-01-01',
    validTo: null,
    status: 'verified',
  },
} as const satisfies { value: object; meta: ConfigMeta };
