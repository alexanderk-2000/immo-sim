'use client';

import { createContext, useContext } from 'react';
import type { ScenarioInputRaw } from '@immo-sim/engine';
import type { Path } from '@/lib/paths';

export interface FormCtx {
  scenario: ScenarioInputRaw;
  /** Set the value at path (immutable update of the active scenario). `undefined` removes it. */
  set: (path: Path, value: unknown) => void;
  /** Validation messages keyed by dotted path. */
  issues: ReadonlyMap<string, string[]>;
}

export const FormContext = createContext<FormCtx | null>(null);

export function useForm(): FormCtx {
  const ctx = useContext(FormContext);
  if (!ctx) throw new Error('useForm must be used inside <FormContext.Provider>');
  return ctx;
}
