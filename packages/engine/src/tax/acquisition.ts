import { transferTaxRateFor } from '../config/tax/real-estate-transfer-tax';
import type { ScenarioInput } from '../schema/input';

export interface AcquisitionCosts {
  price: number;
  inventory: number;
  transferTax: number;
  notary: number;
  broker: number;
  total: number;
  /** price − inventory */
  realEstatePrice: number;
  /** Share of land in the real-estate acquisition cost. */
  landShare: number;
  /** Including pro-rata incidental costs. */
  landBasis: number;
  buildingBasis: number;
  /** Including pro-rata notary/broker (no transfer tax). */
  inventoryBasis: number;
}

/**
 * Land share of the real-estate price. Mode 'standardLandValue' uses the residual method
 * (see LAND_VALUE_SPLIT in config/defaults/tax-simplifications.ts): SIMPLIFICATION of the BMF Arbeitshilfe.
 */
export function landShareOf(
  land: ScenarioInput['property']['land'],
  realEstatePrice: number,
): number {
  if (land.mode === 'share') return land.landValueShare;
  const landValue = land.standardLandValuePerSqm * land.plotArea * land.ownershipShare;
  if (realEstatePrice <= 0) return landValue > 0 ? 1 : 0;
  return Math.min(1, landValue / realEstatePrice);
}

export function computeAcquisitionCosts(input: ScenarioInput): AcquisitionCosts {
  const { purchase, property } = input;
  const price = purchase.price;
  const inventory = purchase.inventoryValue;
  const realEstatePrice = price - inventory;

  // § 1 Abs. 1 Nr. 1, § 8 Abs. 1, § 9 Abs. 1 Nr. 1 GrEStG: the consideration for the land (incl. building) is
  // taxed; movable inventory is not a Grundstück (§ 2 Abs. 1 Satz 2 Nr. 1 GrEStG).
  const transferTaxRate =
    purchase.transferTaxRate ?? transferTaxRateFor(property.federalState).rate;
  const transferTax = realEstatePrice * transferTaxRate;
  const notary = price * purchase.notaryAndLandRegistryRate;
  const broker = price * purchase.brokerRate;
  const total = price + transferTax + notary + broker;

  // Incidental costs are Anschaffungsnebenkosten (§ 255 Abs. 1 Satz 2 HGB) and follow the price split.
  const sharedIncidentals = notary + broker;
  const inventoryBasis = inventory + sharedIncidentals * (inventory / price);
  const realEstateBasis = total - inventoryBasis;
  const landShare = landShareOf(property.land, realEstatePrice);
  const landBasis = realEstateBasis * landShare;
  const buildingBasis = realEstateBasis - landBasis;

  return {
    price,
    inventory,
    transferTax,
    notary,
    broker,
    total,
    realEstatePrice,
    landShare,
    landBasis,
    buildingBasis,
    inventoryBasis,
  };
}
