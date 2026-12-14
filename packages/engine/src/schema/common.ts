import { z } from 'zod';
import { FEDERAL_STATES } from '../config/tax/real-estate-transfer-tax';

/** Convention: all rates are decimal fractions (0.035 = 3.5 %), money in EUR, areas in m², rents monthly. */
export const rate = z.number().min(-1).max(1);
export const unitRate = z.number().min(0).max(1);
export const money = z.number().finite();
export const nonNegMoney = z.number().finite().nonnegative();
export const positive = z.number().finite().positive();
export const year = z.number().int().min(1800).max(2200);
export const isoDate = z.iso.date();
export const federalState = z.enum(FEDERAL_STATES);
