'use client';

import { useEffect, useId, useState } from 'react';
import { MARKET_FACTORS } from '@immo-sim/engine';
import { getIn, pathKey } from '@/lib/paths';
import { CheckField, Grid, NumField, Section, SelectField, parseDe } from '../form/fields';
import { useForm } from '../form/form-context';

const FACTOR_LABELS: Record<string, string> = {
  interestRate: 'Zins',
  inflation: 'Inflation',
  marketRent: 'Marktmiete',
  priceMultiple: 'Preisfaktor',
};

function CorrelationMatrix() {
  const { scenario, set, issues } = useForm();
  const id = useId();
  const m = (scenario.simulation.correlation ?? []) as number[][];
  const n = MARKET_FACTORS.length;
  const setCell = (i: number, j: number, v: number) => {
    // Keep the matrix symmetric by writing both cells.
    set(['simulation', 'correlation', i, j], v);
    if (i !== j) set(['simulation', 'correlation', j, i], v);
  };
  const matrixIssues = [...issues.entries()].filter(([k]) =>
    k.startsWith('simulation.correlation'),
  );
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-semibold">Korrelationsmatrix der Marktschocks</legend>
      <p id={id} className="text-xs text-slate-500">
        Symmetrisch, Diagonale = 1. Werte zwischen −1 und 1. Änderungen oberhalb der Diagonalen
        werden gespiegelt.
      </p>
      <div
        role="group"
        aria-describedby={id}
        className="inline-grid gap-1"
        style={{ gridTemplateColumns: `6rem repeat(${n}, 5rem)` }}
      >
        <span />
        {MARKET_FACTORS.map((f) => (
          <span key={f} className="px-1 text-center text-xs font-medium text-slate-600">
            {FACTOR_LABELS[f]}
          </span>
        ))}
        {MARKET_FACTORS.map((rowF, i) => (
          <MatrixRow key={rowF} label={FACTOR_LABELS[rowF]!}>
            {MARKET_FACTORS.map((colF, j) => (
              <CorrCell
                key={colF}
                label={`Korrelation ${FACTOR_LABELS[rowF]} zu ${FACTOR_LABELS[colF]}`}
                value={m[i]?.[j]}
                readOnly={i === j}
                invalid={issues.has(pathKey(['simulation', 'correlation', i, j]))}
                onValue={(v) => setCell(i, j, v)}
              />
            ))}
          </MatrixRow>
        ))}
      </div>
      {matrixIssues.map(([k, v]) => (
        <p key={k} role="alert" className="text-xs text-red-700">
          {k}: {v.join(' · ')}
        </p>
      ))}
    </fieldset>
  );
}

function CorrCell({
  label,
  value,
  readOnly,
  invalid,
  onValue,
}: {
  label: string;
  value: number | undefined;
  readOnly: boolean;
  invalid: boolean;
  onValue: (v: number) => void;
}) {
  const external = value === undefined ? '' : String(value).replace('.', ',');
  const [text, setText] = useState(external);
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    if (!focused) setText(external);
  }, [external, focused]);
  return (
    <input
      type="text"
      inputMode="decimal"
      aria-label={label}
      value={text}
      readOnly={readOnly}
      aria-invalid={invalid || undefined}
      className="w-full rounded-md border border-slate-300 px-2 py-1 text-center text-sm tabular-nums read-only:bg-slate-100 aria-[invalid=true]:border-red-500"
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onChange={(e) => {
        setText(e.target.value);
        const n = parseDe(e.target.value.replace(/\./g, ','));
        if (n !== null) onValue(n);
      }}
    />
  );
}

function MatrixRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <span className="self-center text-xs font-medium text-slate-600">{label}</span>
      {children}
    </>
  );
}

export function SimulationSection() {
  const { scenario, set } = useForm();
  const regime = getIn(scenario, ['simulation', 'processes', 'regimeSwitching']) as
    { enabled?: boolean } | undefined;
  return (
    <Section
      id="simulation"
      title="Simulation"
      description="Horizont und Monte-Carlo-Einstellungen. Die Prozessparameter sind Modellannahmen (nicht gesetzlich) und stehen im Expertenbereich."
    >
      <Grid>
        <NumField path={['simulation', 'horizonYears']} label="Horizont" unit="Jahre" />
        <NumField path={['simulation', 'startYear']} label="Startjahr" />
        <NumField
          path={['simulation', 'paths']}
          label="Anzahl Pfade"
          help="Mehr Pfade = stabilere Perzentile, längere Rechenzeit."
        />
        <NumField
          path={['simulation', 'seed']}
          label="Seed"
          help="Gleicher Seed = reproduzierbare Ergebnisse."
        />
      </Grid>

      <details className="rounded-md border border-slate-200 p-4">
        <summary className="cursor-pointer text-sm font-semibold focus-visible:outline-2 focus-visible:outline-sky-600">
          Experten: Prozessparameter &amp; Korrelation
        </summary>
        <div className="mt-4 space-y-6">
          <fieldset className="space-y-3">
            <legend className="text-sm font-semibold">Zins</legend>
            <Grid>
              <SelectField
                path={['simulation', 'processes', 'interestRate', 'model']}
                label="Modell"
                options={[
                  { value: 'vasicek', label: 'Vasicek' },
                  { value: 'ar1', label: 'AR(1)' },
                ]}
              />
              <NumField
                path={['simulation', 'processes', 'interestRate', 'initial']}
                label="Startwert"
                unit="%"
                scale={100}
              />
              <NumField
                path={['simulation', 'processes', 'interestRate', 'longRunMean']}
                label="Langfristiger Mittelwert"
                unit="%"
                scale={100}
              />
              <NumField
                path={['simulation', 'processes', 'interestRate', 'meanReversion']}
                label="Mean-Reversion"
                unit="Anteil p. a."
              />
              <NumField
                path={['simulation', 'processes', 'interestRate', 'volatility']}
                label="Volatilität"
                unit="%-Pkt."
                scale={100}
              />
              <NumField
                path={['simulation', 'processes', 'interestRate', 'floor']}
                label="Untergrenze"
                unit="%"
                scale={100}
              />
            </Grid>
          </fieldset>
          <fieldset className="space-y-3">
            <legend className="text-sm font-semibold">Inflation</legend>
            <Grid>
              <NumField
                path={['simulation', 'processes', 'inflation', 'initial']}
                label="Startwert"
                unit="%"
                scale={100}
              />
              <NumField
                path={['simulation', 'processes', 'inflation', 'longRunMean']}
                label="Langfristiger Mittelwert"
                unit="%"
                scale={100}
              />
              <NumField
                path={['simulation', 'processes', 'inflation', 'persistence']}
                label="Persistenz (AR-1-Koeffizient)"
              />
              <NumField
                path={['simulation', 'processes', 'inflation', 'volatility']}
                label="Volatilität"
                unit="%-Pkt."
                scale={100}
              />
            </Grid>
          </fieldset>
          <fieldset className="space-y-3">
            <legend className="text-sm font-semibold">Marktmiete</legend>
            <Grid>
              <NumField
                path={['simulation', 'processes', 'marketRent', 'realSpread']}
                label="Realer Aufschlag zur Inflation"
                unit="% p. a."
                scale={100}
              />
              <NumField
                path={['simulation', 'processes', 'marketRent', 'persistence']}
                label="Persistenz"
              />
              <NumField
                path={['simulation', 'processes', 'marketRent', 'volatility']}
                label="Volatilität"
                unit="%-Pkt."
                scale={100}
              />
            </Grid>
          </fieldset>
          <fieldset className="space-y-3">
            <legend className="text-sm font-semibold">Preisfaktor (Kaufpreis / Jahresmiete)</legend>
            <Grid>
              <NumField
                path={['simulation', 'processes', 'priceMultiple', 'longRunMean']}
                label="Langfristiger Mittelwert"
                unit="×"
              />
              <NumField
                path={['simulation', 'processes', 'priceMultiple', 'meanReversion']}
                label="Mean-Reversion"
                unit="Anteil p. a."
              />
              <NumField
                path={['simulation', 'processes', 'priceMultiple', 'volatility']}
                label="Volatilität"
                unit="%"
                scale={100}
              />
              <NumField
                path={['simulation', 'processes', 'priceMultiple', 'rateSensitivity']}
                label="Zinssensitivität"
                unit="Δ Faktor je 100 %-Pkt. Zins"
                help="Negativ: steigende Zinsen senken den Preisfaktor."
              />
            </Grid>
          </fieldset>
          <fieldset className="space-y-3">
            <legend className="text-sm font-semibold">Regimewechsel (Krise)</legend>
            <CheckField
              path={['simulation', 'processes', 'regimeSwitching', 'enabled']}
              label="Regimewechsel aktivieren"
              onChange={(enabled) =>
                set(['simulation', 'processes', 'regimeSwitching'], {
                  enabled,
                  pNormalToCrisis: 0.05,
                  pCrisisToNormal: 0.3,
                  crisisVolatilityMultiplier: 2,
                  crisisMultipleShock: -0.1,
                })
              }
              hint={regime ? undefined : 'Beim Aktivieren werden Standardwerte gesetzt.'}
            />
            {regime?.enabled ? (
              <Grid>
                <NumField
                  path={['simulation', 'processes', 'regimeSwitching', 'pNormalToCrisis']}
                  label="P(Normal → Krise)"
                  unit="% p. a."
                  scale={100}
                />
                <NumField
                  path={['simulation', 'processes', 'regimeSwitching', 'pCrisisToNormal']}
                  label="P(Krise → Normal)"
                  unit="% p. a."
                  scale={100}
                />
                <NumField
                  path={[
                    'simulation',
                    'processes',
                    'regimeSwitching',
                    'crisisVolatilityMultiplier',
                  ]}
                  label="Volatilitätsfaktor Krise"
                  unit="×"
                />
                <NumField
                  path={['simulation', 'processes', 'regimeSwitching', 'crisisMultipleShock']}
                  label="Preisfaktor-Schock Krise"
                  unit="%"
                  scale={100}
                />
              </Grid>
            ) : null}
          </fieldset>
          <fieldset className="space-y-3">
            <legend className="text-sm font-semibold">Objektspezifische Ereignisse</legend>
            <Grid>
              <NumField
                path={['simulation', 'idiosyncratic', 'componentCostLogSd']}
                label="Streuung Bauteilkosten (Log-SD)"
              />
              <NumField
                path={['simulation', 'idiosyncratic', 'componentFailureWeibullShape']}
                label="Weibull-Formparameter Bauteilausfall"
              />
              <NumField
                path={['simulation', 'idiosyncratic', 'specialLevyProbability']}
                label="Wahrscheinlichkeit Sonderumlage"
                unit="% p. a."
                scale={100}
              />
              <NumField
                path={['simulation', 'idiosyncratic', 'specialLevyPerSqm']}
                label="Höhe Sonderumlage"
                unit="€/m²"
              />
            </Grid>
          </fieldset>
          <CorrelationMatrix />
        </div>
      </details>
    </Section>
  );
}
