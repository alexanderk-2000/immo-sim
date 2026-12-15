'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useState,
  type ReactNode,
} from 'react';
import { berlinEtw2Zi, scenarioInputSchema, type ScenarioInputRaw } from '@immo-sim/engine';
import { pathKey } from './paths';

export const STORAGE_KEY = 'immo-sim:scenarios:v1';
export const MAX_SCENARIOS = 3;

export interface StoredScenario {
  id: string;
  scenario: ScenarioInputRaw;
}

export interface ScenarioState {
  scenarios: StoredScenario[];
  activeId: string;
}

type Action =
  | { type: 'hydrate'; state: ScenarioState }
  | { type: 'setActive'; id: string }
  | { type: 'update'; id: string; scenario: ScenarioInputRaw }
  | { type: 'add'; entry: StoredScenario }
  | { type: 'remove'; id: string };

export interface ImportIssue {
  path: string;
  message: string;
}
export type ImportResult = { ok: true; id: string } | { ok: false; issues: ImportIssue[] };

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const newId = () => `sc-${Math.random().toString(36).slice(2, 9)}`;

function initialState(): ScenarioState {
  const id = 'sc-default';
  return { scenarios: [{ id, scenario: clone(berlinEtw2Zi) }], activeId: id };
}

function reducer(state: ScenarioState, action: Action): ScenarioState {
  switch (action.type) {
    case 'hydrate':
      return action.state;
    case 'setActive':
      return state.scenarios.some((s) => s.id === action.id)
        ? { ...state, activeId: action.id }
        : state;
    case 'update':
      return {
        ...state,
        scenarios: state.scenarios.map((s) =>
          s.id === action.id ? { ...s, scenario: action.scenario } : s,
        ),
      };
    case 'add':
      if (state.scenarios.length >= MAX_SCENARIOS) return state;
      return {
        scenarios: [...state.scenarios, action.entry],
        activeId: action.entry.id,
      };
    case 'remove': {
      if (state.scenarios.length <= 1) return state;
      const scenarios = state.scenarios.filter((s) => s.id !== action.id);
      const activeId = state.activeId === action.id ? scenarios[0]!.id : state.activeId;
      return { scenarios, activeId };
    }
  }
}

/** Lenient parse of persisted state: only checks the shape, not schema validity (drafts may be invalid). */
function parseStored(raw: string | null): ScenarioState | null {
  if (!raw) return null;
  try {
    const data = JSON.parse(raw) as Partial<ScenarioState>;
    if (!Array.isArray(data.scenarios) || data.scenarios.length === 0) return null;
    const scenarios = data.scenarios
      .filter((s) => s && typeof s.id === 'string' && s.scenario && typeof s.scenario === 'object')
      .slice(0, MAX_SCENARIOS);
    if (scenarios.length === 0) return null;
    const activeId = scenarios.some((s) => s.id === data.activeId)
      ? (data.activeId as string)
      : scenarios[0]!.id;
    return { scenarios, activeId };
  } catch {
    return null;
  }
}

export interface ScenarioStore {
  /** False until localStorage was read (avoid hydration mismatch). */
  hydrated: boolean;
  scenarios: StoredScenario[];
  activeId: string;
  active: StoredScenario;
  canAdd: boolean;
  setActive: (id: string) => void;
  /** Replace the scenario with the given id (default: active). */
  updateScenario: (scenario: ScenarioInputRaw, id?: string) => void;
  /** Add a copy of the active scenario (or the Berlin fixture when `fromFixture`). */
  addScenario: (opts?: { fromFixture?: boolean }) => string | null;
  /** Add an example as a new scenario and activate it; replaces the active scenario when all slots are used. */
  loadExample: (scenario: ScenarioInputRaw) => { id: string; replaced: boolean };
  removeScenario: (id: string) => void;
  resetActive: () => void;
  exportJson: (id?: string) => void;
  importJson: (text: string) => ImportResult;
}

const Ctx = createContext<ScenarioStore | null>(null);

export function ScenarioProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, undefined, initialState);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    const stored = parseStored(window.localStorage.getItem(STORAGE_KEY));
    if (stored) dispatch({ type: 'hydrate', state: stored });
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Quota exceeded or storage disabled: keep working in memory.
    }
  }, [hydrated, state]);

  const active = state.scenarios.find((s) => s.id === state.activeId) ?? state.scenarios[0]!;

  const setActive = useCallback((id: string) => dispatch({ type: 'setActive', id }), []);
  const updateScenario = useCallback(
    (scenario: ScenarioInputRaw, id?: string) =>
      dispatch({ type: 'update', id: id ?? active.id, scenario }),
    [active.id],
  );
  const addScenario = useCallback(
    (opts?: { fromFixture?: boolean }) => {
      if (state.scenarios.length >= MAX_SCENARIOS) return null;
      const id = newId();
      const base = clone(opts?.fromFixture ? berlinEtw2Zi : active.scenario);
      base.name = `${base.name} (Kopie)`;
      dispatch({ type: 'add', entry: { id, scenario: base } });
      return id;
    },
    [state.scenarios.length, active.scenario],
  );
  const loadExample = useCallback(
    (scenario: ScenarioInputRaw) => {
      const copy = clone(scenario);
      if (state.scenarios.length >= MAX_SCENARIOS) {
        dispatch({ type: 'update', id: active.id, scenario: copy });
        return { id: active.id, replaced: true };
      }
      const id = newId();
      dispatch({ type: 'add', entry: { id, scenario: copy } });
      return { id, replaced: false };
    },
    [state.scenarios.length, active.id],
  );
  const removeScenario = useCallback((id: string) => dispatch({ type: 'remove', id }), []);
  const resetActive = useCallback(
    () => dispatch({ type: 'update', id: active.id, scenario: clone(berlinEtw2Zi) }),
    [active.id],
  );

  const exportJson = useCallback(
    (id?: string) => {
      const entry = state.scenarios.find((s) => s.id === (id ?? active.id)) ?? active;
      const blob = new Blob([JSON.stringify(entry.scenario, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const slug = (entry.scenario.name || 'szenario').toLowerCase().replace(/[^a-z0-9]+/g, '-');
      a.href = url;
      a.download = `immo-sim-${slug}.json`;
      a.click();
      URL.revokeObjectURL(url);
    },
    [state.scenarios, active],
  );

  const importJson = useCallback(
    (text: string): ImportResult => {
      let data: unknown;
      try {
        data = JSON.parse(text);
      } catch {
        return { ok: false, issues: [{ path: '(Datei)', message: 'Kein gültiges JSON.' }] };
      }
      const parsed = scenarioInputSchema.safeParse(data);
      if (!parsed.success) {
        return {
          ok: false,
          issues: parsed.error.issues.map((i) => ({
            path: pathKey(i.path as (string | number)[]) || '(Wurzel)',
            message: i.message,
          })),
        };
      }
      const scenario = data as ScenarioInputRaw;
      if (state.scenarios.length >= MAX_SCENARIOS) {
        // Replace the active scenario when the slots are full.
        dispatch({ type: 'update', id: active.id, scenario });
        return { ok: true, id: active.id };
      }
      const id = newId();
      dispatch({ type: 'add', entry: { id, scenario } });
      return { ok: true, id };
    },
    [state.scenarios.length, active.id],
  );

  const value = useMemo<ScenarioStore>(
    () => ({
      hydrated,
      scenarios: state.scenarios,
      activeId: state.activeId,
      active,
      canAdd: state.scenarios.length < MAX_SCENARIOS,
      setActive,
      updateScenario,
      addScenario,
      loadExample,
      removeScenario,
      resetActive,
      exportJson,
      importJson,
    }),
    [
      hydrated,
      state,
      active,
      setActive,
      updateScenario,
      addScenario,
      loadExample,
      removeScenario,
      resetActive,
      exportJson,
      importJson,
    ],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useScenarios(): ScenarioStore {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useScenarios must be used inside <ScenarioProvider>');
  return ctx;
}
