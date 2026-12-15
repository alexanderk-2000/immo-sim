'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  advance,
  createGame,
  decide,
  undo,
  view,
  type GameChoice,
  type GameSource,
  type GameState,
  type GameView,
  type ScenarioInput,
} from '@immo-sim/engine';

const KEY_PREFIX = 'immo-sim:game:v1:';

interface Stored {
  /** JSON of the parsed scenario the game was started with (a changed scenario invalidates the game). */
  scenarioKey: string;
  state: GameState;
}

function load(scenarioId: string, scenarioKey: string): GameState | null {
  try {
    const raw = window.localStorage.getItem(KEY_PREFIX + scenarioId);
    if (!raw) return null;
    const s = JSON.parse(raw) as Stored;
    if (s.scenarioKey !== scenarioKey || s.state?.version !== 1) return null;
    return s.state;
  } catch {
    return null;
  }
}

function save(scenarioId: string, scenarioKey: string, state: GameState | null): void {
  try {
    if (state === null) window.localStorage.removeItem(KEY_PREFIX + scenarioId);
    else
      window.localStorage.setItem(
        KEY_PREFIX + scenarioId,
        JSON.stringify({ scenarioKey, state } satisfies Stored),
      );
  } catch {
    // Storage full or disabled: keep the game in memory.
  }
}

export interface GameApi {
  state: GameState | null;
  view: GameView | null;
  error: string | null;
  start: (source: GameSource) => void;
  next: (years: number) => void;
  back: () => void;
  choose: (eventId: string, choice: GameChoice) => void;
  reset: () => void;
}

/** Game state per scenario, persisted in localStorage (`immo-sim:game:v1:<scenarioId>`). */
export function useGame(scenarioId: string, scenario: ScenarioInput | null): GameApi {
  const scenarioKey = useMemo(() => (scenario ? JSON.stringify(scenario) : ''), [scenario]);
  const [state, setState] = useState<GameState | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // Hydrate from localStorage after mount (not during SSR).
    setState(scenario ? load(scenarioId, scenarioKey) : null);
    setError(null);
  }, [scenarioId, scenarioKey]);

  const update = (f: (s: GameState) => GameState) => {
    if (!state) return;
    try {
      const next = f(state);
      save(scenarioId, scenarioKey, next);
      setState(next);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const start = useCallback(
    (source: GameSource) => {
      if (!scenario) return;
      try {
        const s = createGame(scenario, { source });
        save(scenarioId, scenarioKey, s);
        setState(s);
        setError(null);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
    },
    [scenario, scenarioId, scenarioKey],
  );

  const v = useMemo(() => (state ? view(state) : null), [state]);

  return {
    state,
    view: v,
    error,
    start,
    next: (years) => update((s) => advance(s, years)),
    back: () => update(undo),
    choose: (eventId, choice) => update((s) => decide(s, eventId, choice)),
    reset: () => {
      save(scenarioId, scenarioKey, null);
      setState(null);
    },
  };
}
