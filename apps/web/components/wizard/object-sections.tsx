'use client';

import { FEDERAL_STATE_NAMES, FEDERAL_STATES_LIST } from './constants';
import { getIn } from '@/lib/paths';
import {
  CheckField,
  DateField,
  Grid,
  NumField,
  Section,
  SelectField,
  SmallButton,
  TextField,
} from '../form/fields';
import { useForm } from '../form/form-context';
import {
  COMPONENT_LABELS,
  newComponent,
  newUnit,
  type ComponentType,
  type RawProperty,
} from './defaults';

const CONDITIONS = [
  { value: 'new', label: 'Neubau / neuwertig' },
  { value: 'good', label: 'Gut' },
  { value: 'average', label: 'Durchschnittlich' },
  { value: 'poor', label: 'Sanierungsbedürftig' },
] as const;

export function PropertySection() {
  const { scenario, set } = useForm();
  const property = scenario.property as RawProperty;
  const landMode = property.land.mode;
  return (
    <Section id="objekt" title="Objekt" description="Stammdaten, Grundstücksanteil und Bauteile.">
      <Grid>
        <SelectField
          path={['property', 'kind']}
          label="Objektart"
          help="ETW: genau eine Einheit. MFH: mehrere Einheiten mit je eigenem Mietvertrag."
          options={[
            { value: 'ETW', label: 'Eigentumswohnung (ETW)' },
            { value: 'MFH', label: 'Mehrfamilienhaus (MFH)' },
          ]}
          onChange={(kind) => {
            set(['property', 'kind'], kind);
            if (kind === 'ETW' && property.units.length > 1) {
              set(['property', 'units'], property.units.slice(0, 1));
              set(['property', 'livingArea'], property.units[0]!.livingArea);
            }
          }}
        />
        <SelectField
          path={['property', 'federalState']}
          label="Bundesland"
          help="Bestimmt den Default der Grunderwerbsteuer (§ 11 GrEStG i. V. m. Landesgesetz)."
          options={FEDERAL_STATES_LIST.map((s) => ({ value: s, label: FEDERAL_STATE_NAMES[s] }))}
        />
        <TextField path={['property', 'municipality']} label="Gemeinde / Stadt" />
        <NumField path={['property', 'constructionYear']} label="Baujahr" />
        <NumField
          path={['property', 'completionYear']}
          label="Fertigstellungsjahr"
          help="Maßgeblich für den AfA-Satz (§ 7 Abs. 4 EStG: 2 % bei Fertigstellung ab 1925, 2,5 % davor, 3 % ab 2023)."
        />
        <NumField path={['property', 'livingArea']} label="Wohnfläche gesamt" unit="m²" />
        <SelectField
          path={['property', 'condition']}
          label="Zustand"
          options={CONDITIONS as unknown as { value: string; label: string }[]}
        />
      </Grid>

      <fieldset className="space-y-3">
        <legend className="text-sm font-semibold">Grund und Boden (nicht abschreibbar)</legend>
        <p className="text-xs text-slate-500">
          Nur der Gebäudeanteil wird abgeschrieben (§ 7 Abs. 4 EStG). Aufteilung per Anteil oder
          über den Bodenrichtwert.
        </p>
        <Grid>
          <SelectField
            path={['property', 'land', 'mode']}
            label="Ermittlung des Bodenanteils"
            options={[
              { value: 'share', label: 'Pauschaler Bodenanteil' },
              { value: 'standardLandValue', label: 'Bodenrichtwert' },
            ]}
            onChange={(mode) =>
              set(
                ['property', 'land'],
                mode === 'share'
                  ? { mode, landValueShare: 0.2 }
                  : { mode, standardLandValuePerSqm: 0, plotArea: 500, ownershipShare: 1 },
              )
            }
          />
          {landMode === 'share' ? (
            <NumField
              path={['property', 'land', 'landValueShare']}
              label="Bodenwertanteil"
              unit="%"
              scale={100}
            />
          ) : (
            <>
              <NumField
                path={['property', 'land', 'standardLandValuePerSqm']}
                label="Bodenrichtwert"
                unit="€/m²"
              />
              <NumField
                path={['property', 'land', 'plotArea']}
                label="Grundstücksfläche"
                unit="m²"
              />
              <NumField
                path={['property', 'land', 'ownershipShare']}
                label="Miteigentumsanteil"
                help="ETW: z. B. 0,028 = 28/1000. MFH: 1."
              />
            </>
          )}
        </Grid>
      </fieldset>

      <fieldset className="space-y-3">
        <legend className="text-sm font-semibold">Bauteile (Instandhaltungsplanung)</legend>
        {property.components.length === 0 ? (
          <p className="text-sm text-slate-500">Keine Bauteile erfasst.</p>
        ) : null}
        {property.components.map((c, i) => (
          <div key={i} className="rounded-md border border-slate-200 p-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-sm font-medium">
                {COMPONENT_LABELS[c.type as ComponentType]}
              </span>
              <SmallButton
                danger
                onClick={() =>
                  set(
                    ['property', 'components'],
                    property.components.filter((_, j) => j !== i),
                  )
                }
              >
                Entfernen
              </SmallButton>
            </div>
            <Grid cols={4}>
              <SelectField
                path={['property', 'components', i, 'type']}
                label="Bauteil"
                options={Object.entries(COMPONENT_LABELS).map(([value, label]) => ({
                  value,
                  label,
                }))}
              />
              <NumField
                path={['property', 'components', i, 'ageYears']}
                label="Alter"
                unit="Jahre"
              />
              <NumField
                path={['property', 'components', i, 'remainingLifeYears']}
                label="Restlebensdauer"
                unit="Jahre"
              />
              <NumField
                path={['property', 'components', i, 'renewalCostPerSqm']}
                label="Erneuerungskosten"
                unit="€/m²"
              />
              <NumField
                path={['property', 'components', i, 'costShare']}
                label="Kostenanteil"
                unit="%"
                scale={100}
                help="ETW Gemeinschaftseigentum: Miteigentumsanteil; Sondereigentum: 100 %."
              />
              <CheckField
                path={['property', 'components', i, 'paidFromWegReserve']}
                label="Aus WEG-Rücklage bezahlt"
                help="Nur ETW: Kosten belasten dich nicht direkt, sondern die Instandhaltungsrücklage."
              />
            </Grid>
          </div>
        ))}
        <SmallButton
          onClick={() => set(['property', 'components'], [...property.components, newComponent()])}
        >
          + Bauteil hinzufügen
        </SmallButton>
      </fieldset>
    </Section>
  );
}

export function UnitsSection() {
  const { scenario, set } = useForm();
  const property = scenario.property as RawProperty;
  const isEtw = property.kind === 'ETW';
  const sum = property.units.reduce((a, u) => a + (u.livingArea || 0), 0);
  return (
    <Section
      id="einheiten"
      title="Einheiten & Mieten"
      description="Je Einheit ein Mietvertrag mit Kappungsgrenze, Mietpreisbremse und Fluktuation."
    >
      {property.units.map((u, i) => {
        const base = ['property', 'units', i] as const;
        const contract = getIn(scenario, [...base, 'lease', 'contract']) as
          { type: string; steps?: { from: string; monthlyColdRent: number }[] } | undefined;
        const rentControl = getIn(scenario, [...base, 'lease', 'rentControlArea']) === true;
        return (
          <div key={i} className="space-y-4 rounded-md border border-slate-200 p-4">
            <div className="flex items-center justify-between">
              <h3 className="font-medium">Einheit {i + 1}</h3>
              {!isEtw && property.units.length > 1 ? (
                <SmallButton
                  danger
                  onClick={() =>
                    set(
                      ['property', 'units'],
                      property.units.filter((_, j) => j !== i),
                    )
                  }
                >
                  Einheit entfernen
                </SmallButton>
              ) : null}
            </div>
            <Grid>
              <TextField path={[...base, 'label']} label="Bezeichnung" />
              <TextField path={[...base, 'id']} label="Kennung (eindeutig)" />
              <NumField path={[...base, 'livingArea']} label="Wohnfläche" unit="m²" />
              <NumField
                path={[...base, 'lease', 'currentMonthlyColdRent']}
                label="Aktuelle Kaltmiete"
                unit="€/Monat"
              />
              <NumField
                path={[...base, 'lease', 'marketRentPerSqm']}
                label="Marktmiete bei Neuvermietung"
                unit="€/m² · Monat"
              />
              <NumField
                path={[...base, 'lease', 'localComparativeRentPerSqm']}
                label="Ortsübliche Vergleichsmiete"
                unit="€/m² · Monat"
                help="Mietspiegel-Wert, Grundlage für Kappungsgrenze (§ 558 BGB) und Mietpreisbremse (§ 556d BGB: max. 10 % darüber)."
              />
              <SelectField
                path={[...base, 'lease', 'contract', 'type']}
                label="Mietvertragsart"
                help="Staffelmiete: § 557a BGB. Indexmiete: § 557b BGB."
                value={(contract?.type ?? 'standard') as string}
                options={[
                  { value: 'standard', label: 'Standard (Mieterhöhung § 558 BGB)' },
                  { value: 'index', label: 'Indexmiete (§ 557b BGB)' },
                  { value: 'graduated', label: 'Staffelmiete (§ 557a BGB)' },
                ]}
                onChange={(type) =>
                  set(
                    [...base, 'lease', 'contract'],
                    type === 'graduated'
                      ? { type, steps: [{ from: '2027-01-01', monthlyColdRent: 0 }] }
                      : { type },
                  )
                }
              />
              <DateField path={[...base, 'lease', 'tenancyStart']} label="Mietbeginn" />
              <DateField
                optional
                path={[...base, 'lease', 'lastIncreaseDate']}
                label="Letzte Mieterhöhung"
                help="Wartefrist 15 Monate seit letzter Erhöhung; Jahresfrist nach § 558 Abs. 1 BGB."
              />
              <SelectField
                path={[...base, 'lease', 'cappingLimit']}
                label="Kappungsgrenze"
                help="§ 558 Abs. 3 BGB: Erhöhung innerhalb von 3 Jahren max. 20 %, in Gebieten mit angespanntem Wohnungsmarkt 15 %."
                parse={Number}
                options={[
                  { value: 0.15, label: '15 % (angespannter Markt)' },
                  { value: 0.2, label: '20 % (Standard)' },
                ]}
              />
              <NumField
                path={[...base, 'lease', 'turnoverProbability']}
                label="Fluktuation pro Jahr"
                unit="%"
                scale={100}
              />
              <NumField
                path={[...base, 'lease', 'vacancyMonthsOnTurnover']}
                label="Leerstand bei Mieterwechsel"
                unit="Monate"
              />
              <NumField
                path={[...base, 'lease', 'rentLossRate']}
                label="Mietausfallwagnis"
                unit="% der Miete"
                scale={100}
              />
            </Grid>

            {contract?.type === 'graduated' ? (
              <div className="space-y-2">
                <h4 className="text-sm font-semibold">Mietstaffeln</h4>
                {(contract.steps ?? []).map((_, k) => (
                  <div key={k} className="flex flex-wrap items-end gap-3">
                    <DateField
                      path={[...base, 'lease', 'contract', 'steps', k, 'from']}
                      label="Ab"
                    />
                    <NumField
                      path={[...base, 'lease', 'contract', 'steps', k, 'monthlyColdRent']}
                      label="Kaltmiete"
                      unit="€/Monat"
                    />
                    <SmallButton
                      danger
                      disabled={(contract.steps ?? []).length <= 1}
                      onClick={() =>
                        set(
                          [...base, 'lease', 'contract', 'steps'],
                          (contract.steps ?? []).filter((_, j) => j !== k),
                        )
                      }
                    >
                      Entfernen
                    </SmallButton>
                  </div>
                ))}
                <SmallButton
                  onClick={() =>
                    set(
                      [...base, 'lease', 'contract', 'steps'],
                      [...(contract.steps ?? []), { from: '2028-01-01', monthlyColdRent: 0 }],
                    )
                  }
                >
                  + Staffel hinzufügen
                </SmallButton>
              </div>
            ) : null}

            <fieldset className="space-y-3">
              <legend className="text-sm font-semibold">Mietpreisbremse</legend>
              <CheckField
                path={[...base, 'lease', 'rentControlArea']}
                label="Gebiet mit Mietpreisbremse"
                help="§ 556d BGB: Bei Wiedervermietung max. ortsübliche Vergleichsmiete + 10 %."
              />
              {rentControl ? (
                <Grid>
                  <NumField
                    optional
                    path={[...base, 'lease', 'rentControlExemptions', 'previousRentPerSqm']}
                    label="Vormiete (Bestandsschutz)"
                    unit="€/m² · Monat"
                    help="§ 556e Abs. 1 BGB: Eine höhere Vormiete darf weiter verlangt werden."
                  />
                  <CheckField
                    path={[...base, 'lease', 'rentControlExemptions', 'newBuild']}
                    label="Neubau (erstmals nach 1.10.2014 genutzt)"
                    help="§ 556f Satz 1 BGB: Ausnahme von der Mietpreisbremse."
                  />
                  <CheckField
                    path={[...base, 'lease', 'rentControlExemptions', 'comprehensiveModernization']}
                    label="Umfassende Modernisierung"
                    help="§ 556f Satz 2 BGB: Ausnahme bei umfassender Modernisierung der ersten Vermietung."
                  />
                </Grid>
              ) : null}
            </fieldset>
          </div>
        );
      })}
      {!isEtw ? (
        <SmallButton
          onClick={() =>
            set(['property', 'units'], [...property.units, newUnit(property.units.length + 1)])
          }
        >
          + Einheit hinzufügen
        </SmallButton>
      ) : null}
      {Math.abs(sum - property.livingArea) > 0.5 ? (
        <p className="text-sm text-amber-700">
          Summe der Einheitenflächen ({sum} m²) weicht von der Wohnfläche ({property.livingArea} m²)
          ab.{' '}
          <SmallButton onClick={() => set(['property', 'livingArea'], sum)}>
            Wohnfläche übernehmen
          </SmallButton>
        </p>
      ) : null}
    </Section>
  );
}
