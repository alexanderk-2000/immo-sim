'use client';

import { useMemo, useRef } from 'react';
import { scenarioInputSchema, type ScenarioInputRaw } from '@immo-sim/engine';
import { pathKey, setIn, type Path } from '@/lib/paths';
import { useScenarios } from '@/lib/scenario-store';
import { Grid, Section, TextField } from '../form/fields';
import { FormContext } from '../form/form-context';
import { PropertySection, UnitsSection } from './object-sections';
import {
  BenchmarkSection,
  ExitSection,
  FinancingSection,
  InvestorSection,
  OperatingSection,
  PurchaseSection,
} from './finance-sections';
import { SimulationSection } from './simulation-section';
import { ScenarioBar } from './scenario-bar';

const SECTIONS = [
  ['objekt', 'Objekt'],
  ['einheiten', 'Einheiten & Mieten'],
  ['kauf', 'Kauf'],
  ['bewirtschaftung', 'Bewirtschaftung'],
  ['finanzierung', 'Finanzierung'],
  ['steuer', 'Steuer & Investor'],
  ['exit', 'Exit'],
  ['benchmark', 'Benchmark'],
  ['simulation', 'Simulation'],
] as const;

export function Wizard() {
  const { active, updateScenario, hydrated } = useScenarios();
  const scenario = active.scenario;
  // Several set() calls in one event handler must build on each other, not on the stale render value.
  const latest = useRef(scenario);
  latest.current = scenario;

  const issues = useMemo(() => {
    const map = new Map<string, string[]>();
    const res = scenarioInputSchema.safeParse(scenario);
    if (!res.success) {
      for (const i of res.error.issues) {
        const key = pathKey(i.path as (string | number)[]);
        map.set(key, [...(map.get(key) ?? []), i.message]);
      }
    }
    return map;
  }, [scenario]);

  const ctx = useMemo(
    () => ({
      scenario,
      issues,
      set: (path: Path, value: unknown) => {
        latest.current = setIn<ScenarioInputRaw>(latest.current, path, value);
        updateScenario(latest.current);
      },
    }),
    [scenario, issues, updateScenario],
  );

  if (!hydrated) return <p className="text-slate-500">Lade Szenarien …</p>;

  return (
    <FormContext.Provider value={ctx}>
      <div className="space-y-6">
        <header>
          <p className="text-sm font-medium text-slate-500">Szenario erfassen</p>
          <h1 className="mt-1 text-3xl font-semibold">Eingabe</h1>
          <p className="mt-2 max-w-3xl text-slate-600">
            Alle Defaults sind sichtbar und überschreibbar. Prozentwerte gibst du in Prozent ein;
            gespeichert werden sie als Dezimalbruch. Änderungen werden automatisch im Browser
            gespeichert.
          </p>
        </header>
        <ScenarioBar />
        <div className="grid gap-6 lg:grid-cols-[13rem_1fr]">
          <nav aria-label="Abschnitte" className="lg:sticky lg:top-4 lg:self-start">
            <ul className="flex flex-wrap gap-1 text-sm lg:flex-col">
              {SECTIONS.map(([id, label]) => (
                <li key={id}>
                  <a
                    href={`#${id}`}
                    className="block rounded-md px-3 py-1.5 text-slate-700 hover:bg-slate-200 focus-visible:outline-2 focus-visible:outline-sky-600"
                  >
                    {label}
                  </a>
                </li>
              ))}
            </ul>
            <p
              role="status"
              className={`mt-3 rounded-md px-3 py-2 text-xs ${
                issues.size === 0 ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-800'
              }`}
            >
              {issues.size === 0
                ? 'Szenario gültig'
                : `${issues.size} Feld${issues.size === 1 ? '' : 'er'} mit Fehlern`}
            </p>
          </nav>
          <div className="min-w-0 space-y-6">
            {issues.size > 0 ? <IssueSummary issues={issues} /> : null}
            <Section id="szenario" title="Szenario">
              <Grid cols={2}>
                <TextField path={['name']} label="Name" />
                <TextField path={['description']} label="Beschreibung" />
              </Grid>
            </Section>
            <PropertySection />
            <UnitsSection />
            <PurchaseSection />
            <OperatingSection />
            <FinancingSection />
            <InvestorSection />
            <ExitSection />
            <BenchmarkSection />
            <SimulationSection />
          </div>
        </div>
      </div>
    </FormContext.Provider>
  );
}

function IssueSummary({ issues }: { issues: ReadonlyMap<string, string[]> }) {
  return (
    <details className="rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-900">
      <summary className="cursor-pointer font-medium">
        Validierungsfehler ({issues.size}) – Details anzeigen
      </summary>
      <ul className="mt-2 list-disc space-y-0.5 pl-5">
        {[...issues.entries()].map(([path, msgs]) => (
          <li key={path}>
            <code className="rounded bg-red-100 px-1">{path || '(Wurzel)'}</code>:{' '}
            {msgs.join(' · ')}
          </li>
        ))}
      </ul>
    </details>
  );
}
