import type { ConfigMeta } from '../meta';

/** Privates Veräußerungsgeschäft, § 23 Abs. 1 Satz 1 Nr. 1, Abs. 3 EStG. */
export const PRIVATE_SALE_RULES = {
  value: {
    /** Steuerpflichtig, wenn zwischen Anschaffung und Veräußerung (jeweils obligatorischer Vertrag) nicht mehr als 10 Jahre liegen. */
    speculationPeriodYears: 10,
    /** Freigrenze für die Summe der Gewinne aus privaten Veräußerungsgeschäften (§ 23 Abs. 3 Satz 5 EStG). */
    exemptionLimit: 1_000,
    /** Bei Selbstnutzung im Jahr der Veräußerung und den beiden Vorjahren steuerfrei (§ 23 Abs. 1 Satz 1 Nr. 1 Satz 3). */
    ownUseExemption: true,
    /** In Anspruch genommene AfA mindert die Anschaffungskosten (§ 23 Abs. 3 Satz 4 EStG). */
    depreciationReducesBasis: true,
  },
  meta: {
    source: '§ 23 EStG; Freigrenze 1.000 € ab VZ 2024 (Wachstumschancengesetz)',
    retrievedAt: '2026-12-14',
    validFrom: '2024',
    validTo: null,
    status: 'verified',
  },
} as const satisfies { value: object; meta: ConfigMeta };
