'use client';

import { useMemo } from 'react';
import {
  scenarioInputSchema,
  simulateDeterministicDetailed,
  type PathResult,
  type ScenarioInput,
} from '@immo-sim/engine';
import { pathKey } from '@/lib/paths';

export interface OutcomeIssue {
  path: string;
  message: string;
}

export type Outcome =
  | { ok: true; scenario: ScenarioInput; result: PathResult }
  | { ok: false; issues: OutcomeIssue[] };

const cache = new Map<string, Outcome>();
const CACHE_LIMIT = 12;

/** Validates and simulates a raw scenario (JSON string key → memoised across components and renders). */
export function computeOutcome(rawJson: string): Outcome {
  const hit = cache.get(rawJson);
  if (hit) return hit;
  const raw: unknown = JSON.parse(rawJson);
  const parsed = scenarioInputSchema.safeParse(raw);
  let outcome: Outcome;
  if (!parsed.success) {
    outcome = {
      ok: false,
      issues: parsed.error.issues.map((i) => ({
        path: pathKey(i.path as (string | number)[]) || '(Wurzel)',
        message: i.message,
      })),
    };
  } else {
    try {
      outcome = {
        ok: true,
        scenario: parsed.data,
        result: simulateDeterministicDetailed(raw),
      };
    } catch (e) {
      outcome = {
        ok: false,
        issues: [{ path: '(Simulation)', message: e instanceof Error ? e.message : String(e) }],
      };
    }
  }
  if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value as string);
  cache.set(rawJson, outcome);
  return outcome;
}

export function useOutcome(raw: unknown): Outcome {
  const key = JSON.stringify(raw);
  return useMemo(() => computeOutcome(key), [key]);
}
