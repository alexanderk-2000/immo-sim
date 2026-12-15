import { describe, expect, it } from 'vitest';
import { applyAssessments, mapConditionToLife } from './components-map';
import { resizedSize } from './image-resize';

describe('mapConditionToLife', () => {
  it('uses the band default without estimates', () => {
    expect(
      mapConditionToLife({ type: 'heating', condition: 'mittel', evidence: { note: '' } }),
    ).toMatchObject({
      remainingLifeYears: 7,
      ageYears: 13,
    });
  });
  it('derives remaining life from age, clamped to the condition band', () => {
    // windows: 30 y; schlecht band 0–6 y; 10 y old would give 20 → clamped to 6
    expect(
      mapConditionToLife({
        type: 'windows',
        condition: 'schlecht',
        estimatedAgeYears: 10,
        evidence: { note: '' },
      }),
    ).toMatchObject({ remainingLifeYears: 6, ageYears: 10 });
  });
  it('clamps an explicit estimate into the band', () => {
    expect(
      mapConditionToLife({
        type: 'roof',
        condition: 'gut',
        estimatedRemainingLifeYears: 5,
        evidence: { note: '' },
      }).remainingLifeYears,
    ).toBe(20);
  });
});

describe('applyAssessments', () => {
  const existing = [
    {
      type: 'windows' as const,
      ageYears: 1,
      remainingLifeYears: 29,
      renewalCostPerSqm: 90,
      costShare: 1,
    },
  ];
  it('updates existing entries, keeps costs and appends missing types; worst condition wins', () => {
    const out = applyAssessments(existing, [
      { type: 'windows', condition: 'gut', evidence: { note: '' } },
      { type: 'windows', condition: 'schlecht', evidence: { note: '' } },
      { type: 'bathrooms', condition: 'mittel', evidence: { note: '' } },
    ]);
    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({ type: 'windows', renewalCostPerSqm: 90, remainingLifeYears: 3 });
    expect(out[1]).toMatchObject({ type: 'bathrooms', renewalCostPerSqm: 250, costShare: 1 });
  });
});

describe('resizedSize (vision limits)', () => {
  it('keeps small images', () => {
    expect(resizedSize(1000, 800)).toEqual([1000, 800]);
  });
  it('matches the documented standard-tier examples', () => {
    expect(resizedSize(1920, 1080, 1568, 1568)).toEqual([1456, 819]);
    expect(resizedSize(1075, 1520, 1568, 1568)).toEqual([924, 1307]);
  });
  it('fits the high-resolution tier', () => {
    const [w, h] = resizedSize(6000, 4000);
    expect(Math.ceil(w / 28) * Math.ceil(h / 28)).toBeLessThanOrEqual(4784);
    expect(Math.max(w, h)).toBeLessThanOrEqual(2576);
  });
});
