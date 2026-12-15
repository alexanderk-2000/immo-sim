'use client';

import { TRANSFER_TAX_RATES, transferTaxRateFor, type FederalState } from '@immo-sim/engine';
import { formatEur, formatNum, formatPct } from '@/lib/format';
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
import { newTranche, type RawFinancing, type RawTranche } from './defaults';

function grestDefault(state: string): number | null {
  return TRANSFER_TAX_RATES.some((r) => r.state === state)
    ? transferTaxRateFor(state as FederalState).rate
    : null;
}

export function DerivedPurchaseInfo() {
  const { scenario } = useForm();
  const { purchase, property } = scenario;
  const grest = purchase.transferTaxRate ?? grestDefault(property.federalState) ?? 0;
  const price = purchase.price || 0;
  // Inventory is not subject to GrESt (§ 2 Abs. 1 Nr. 1 GrEStG).
  const grestBase = Math.max(0, price - (purchase.inventoryValue ?? 0));
  const grestAmt = grestBase * grest;
  const notary = price * purchase.notaryAndLandRegistryRate;
  const broker = price * purchase.brokerRate;
  const total = grestAmt + notary + broker;
  const annualRent =
    property.units.reduce((a, u) => a + (u.lease.currentMonthlyColdRent || 0), 0) * 12;
  const rows: [string, string][] = [
    [`Grunderwerbsteuer (${formatPct(grest)})`, formatEur(grestAmt)],
    [`Notar & Grundbuch (${formatPct(purchase.notaryAndLandRegistryRate)})`, formatEur(notary)],
    [`Makler (${formatPct(purchase.brokerRate)})`, formatEur(broker)],
    ['Kaufnebenkosten gesamt', `${formatEur(total)} (${formatPct(price ? total / price : 0)})`],
    ['Kaufpreis €/m²', property.livingArea ? formatEur(price / property.livingArea) : '–'],
    ['Kaufpreisfaktor', annualRent ? `${formatNum(price / annualRent)} × Jahreskaltmiete` : '–'],
    ['Nettomietrendite (Kaltmiete / Kaufpreis)', price ? formatPct(annualRent / price) : '–'],
  ];
  return (
    <dl
      aria-label="Abgeleitete Kennzahlen"
      className="grid grid-cols-1 gap-x-8 gap-y-1 rounded-md bg-slate-50 p-4 text-sm sm:grid-cols-2"
    >
      {rows.map(([k, v]) => (
        <div key={k} className="flex justify-between gap-4">
          <dt className="text-slate-600">{k}</dt>
          <dd className="font-medium tabular-nums">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

export function PurchaseSection() {
  const { scenario } = useForm();
  const def = grestDefault(scenario.property.federalState);
  return (
    <Section id="kauf" title="Kauf" description="Preis, Nebenkosten und Sofortmaßnahmen.">
      <Grid>
        <DateField
          path={['purchase', 'contractDate']}
          label="Datum Kaufvertrag"
          help="Maßgeblich für die Spekulationsfrist (§ 23 Abs. 1 Nr. 1 EStG) und die 15 %-Grenze (§ 6 Abs. 1 Nr. 1a EStG)."
        />
        <DateField path={['purchase', 'handoverDate']} label="Übergabe (Nutzen-Lasten-Wechsel)" />
        <NumField path={['purchase', 'price']} label="Kaufpreis" unit="€" />
        <NumField
          optional
          path={['purchase', 'transferTaxRate']}
          label="Grunderwerbsteuer (Überschreibung)"
          unit="%"
          scale={100}
          placeholder={def === null ? '' : `${formatNum(def * 100)} (Default)`}
          hint={
            def === null
              ? undefined
              : `Leer lassen = Landessatz ${formatPct(def)} (${scenario.property.federalState}).`
          }
          help="§ 11 GrEStG i. V. m. Landesgesetz. Bemessungsgrundlage ohne mitverkauftes Inventar (§ 2 Abs. 1 Nr. 1 GrEStG)."
        />
        <NumField
          path={['purchase', 'notaryAndLandRegistryRate']}
          label="Notar & Grundbuch"
          unit="% des Kaufpreises"
          scale={100}
        />
        <NumField
          path={['purchase', 'brokerRate']}
          label="Maklerprovision"
          unit="% des Kaufpreises"
          scale={100}
          help="Seit 12/2020 bei Wohnimmobilien i. d. R. hälftig geteilt (§ 656c BGB)."
        />
        <NumField
          path={['purchase', 'inventoryValue']}
          label="Mitverkauftes Inventar"
          unit="€"
          help="Bewegliche Gegenstände (z. B. Küche), nicht grunderwerbsteuerpflichtig und nicht Teil der Gebäude-AfA."
        />
      </Grid>
      <Measures />
      <DerivedPurchaseInfo />
    </Section>
  );
}

function Measures() {
  const { scenario, set } = useForm();
  const list = scenario.purchase.immediateMeasures ?? [];
  return (
    <fieldset className="space-y-3">
      <legend className="text-sm font-semibold">Sofortmaßnahmen nach Kauf</legend>
      <p className="text-xs text-slate-500">
        Die endgültige Einstufung (Erhaltung vs. anschaffungsnahe Herstellungskosten, 15 %-Grenze §
        6 Abs. 1 Nr. 1a EStG) erfolgt in der Engine.
      </p>
      {list.map((m, i) => (
        <div key={i} className="flex flex-wrap items-end gap-3">
          <TextField path={['purchase', 'immediateMeasures', i, 'label']} label="Bezeichnung" />
          <NumField path={['purchase', 'immediateMeasures', i, 'amount']} label="Betrag" unit="€" />
          <SelectField
            path={['purchase', 'immediateMeasures', i, 'kind']}
            label="Art"
            options={[
              { value: 'maintenance', label: 'Erhaltungsaufwand' },
              { value: 'improvement', label: 'Herstellungsaufwand' },
            ]}
          />
          <SmallButton
            danger
            onClick={() =>
              set(
                ['purchase', 'immediateMeasures'],
                list.filter((_, j) => j !== i),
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
            ['purchase', 'immediateMeasures'],
            [...list, { label: 'Maßnahme', amount: 0, kind: 'maintenance' }],
          )
        }
      >
        + Maßnahme hinzufügen
      </SmallButton>
    </fieldset>
  );
}

export function OperatingSection() {
  return (
    <Section
      id="bewirtschaftung"
      title="Bewirtschaftung"
      description="Nicht umlagefähige Kosten und Rücklagen."
    >
      <Grid>
        <NumField
          path={['operatingCosts', 'nonRecoverableHousingFee']}
          label="Nicht umlagefähiges Hausgeld"
          unit="€/Monat"
          help="Ohne Instandhaltungsrücklage und Verwaltervergütung."
        />
        <NumField
          path={['operatingCosts', 'maintenanceReserveContribution']}
          label="Zuführung Instandhaltungsrücklage"
          unit="€/Monat"
          help="Werbungskosten erst bei Verausgabung durch die WEG (BFH v. 14.01.2025, IX R 19/24)."
        />
        <NumField
          path={['operatingCosts', 'wegManagementFee']}
          label="WEG-Verwaltung"
          unit="€/Monat"
        />
        <NumField
          path={['operatingCosts', 'rentalManagementFee']}
          label="Sondereigentumsverwaltung"
          unit="€/Monat"
        />
        <NumField
          path={['operatingCosts', 'ownMaintenancePerSqmYear']}
          label="Eigenes Instandhaltungsbudget"
          unit="€/m² · Jahr"
        />
        <NumField
          path={['operatingCosts', 'costGrowthRate']}
          label="Kostensteigerung"
          unit="% p. a."
          scale={100}
        />
      </Grid>
    </Section>
  );
}

function TrancheEditor({ index, tranche }: { index: number; tranche: RawTranche }) {
  const { scenario, set } = useForm();
  const tranches = scenario.financing.tranches;
  const base = ['financing', 'tranches', index] as const;
  return (
    <div className="space-y-3 rounded-md border border-slate-200 p-4">
      <div className="flex items-center justify-between">
        <h3 className="font-medium">Tranche {index + 1}</h3>
        <SmallButton
          danger
          disabled={tranches.length <= 1}
          onClick={() =>
            set(
              ['financing', 'tranches'],
              tranches.filter((_, j) => j !== index),
            )
          }
        >
          Entfernen
        </SmallButton>
      </div>
      <Grid>
        <SelectField
          path={[...base, 'type']}
          label="Darlehensart"
          help="Annuität: konstante Rate. Endfällig: Tilgung am Laufzeitende. KfW: tilgungsfreie Anlaufjahre, optional Tilgungszuschuss."
          options={[
            { value: 'annuity', label: 'Annuitätendarlehen' },
            { value: 'bullet', label: 'Endfälliges Darlehen' },
            { value: 'kfw', label: 'KfW-Darlehen' },
          ]}
          onChange={(type) => {
            const fresh = newTranche(index + 1, type);
            // Keep the shared fields the user already entered.
            set(base, {
              ...fresh,
              id: tranche.id,
              label: tranche.label,
              principal: tranche.principal,
              interestRate: tranche.interestRate,
              fixedRatePeriodYears: tranche.fixedRatePeriodYears,
              specialRepaymentRightRate: tranche.specialRepaymentRightRate,
              commitmentFeeRateMonthly: tranche.commitmentFeeRateMonthly,
              commitmentFreeMonths: tranche.commitmentFreeMonths,
            });
          }}
        />
        <TextField path={[...base, 'label']} label="Bezeichnung" />
        <TextField path={[...base, 'id']} label="Kennung (eindeutig)" />
        <NumField path={[...base, 'principal']} label="Darlehensbetrag" unit="€" />
        <NumField path={[...base, 'interestRate']} label="Sollzins" unit="% p. a." scale={100} />
        <NumField path={[...base, 'fixedRatePeriodYears']} label="Zinsbindung" unit="Jahre" />
        {tranche.type === 'annuity' ? (
          <NumField
            path={[...base, 'initialRepaymentRate']}
            label="Anfängliche Tilgung"
            unit="% p. a."
            scale={100}
          />
        ) : null}
        {tranche.type === 'bullet' ? (
          <NumField path={[...base, 'termYears']} label="Laufzeit" unit="Jahre" />
        ) : null}
        {tranche.type === 'kfw' ? (
          <>
            <TextField path={[...base, 'program']} label="Programm" />
            <NumField path={[...base, 'termYears']} label="Laufzeit" unit="Jahre" />
            <NumField
              path={[...base, 'repaymentFreeYears']}
              label="Tilgungsfreie Anlaufjahre"
              unit="Jahre"
            />
            <NumField
              path={[...base, 'repaymentGrantRate']}
              label="Tilgungszuschuss"
              unit="% des Darlehens"
              scale={100}
            />
            <NumField
              path={[...base, 'repaymentGrantAfterMonths']}
              label="Zuschuss nach Verwendungsnachweis"
              unit="Monate"
            />
          </>
        ) : null}
        <NumField
          path={[...base, 'specialRepaymentRightRate']}
          label="Sondertilgungsrecht"
          unit="% p. a. des Darlehens"
          scale={100}
        />
        <NumField
          path={[...base, 'commitmentFeeRateMonthly']}
          label="Bereitstellungszins"
          unit="% pro Monat"
          scale={100}
        />
        <NumField
          path={[...base, 'commitmentFreeMonths']}
          label="Bereitstellungsfreie Zeit"
          unit="Monate"
        />
      </Grid>
    </div>
  );
}

export function FinancingSection() {
  const { scenario, set } = useForm();
  const fin = scenario.financing as RawFinancing;
  const total = fin.tranches.reduce((a, t) => a + (t.principal || 0), 0);
  const price = scenario.purchase.price || 0;
  const followUpMode = fin.followUp.mode;
  return (
    <Section
      id="finanzierung"
      title="Finanzierung"
      description="Mehrere Darlehenstranchen und Anschlussfinanzierung."
    >
      {fin.tranches.map((t, i) => (
        <TrancheEditor key={i} index={i} tranche={t} />
      ))}
      <div className="flex flex-wrap items-center gap-4">
        <SmallButton
          onClick={() =>
            set(['financing', 'tranches'], [...fin.tranches, newTranche(fin.tranches.length + 1)])
          }
        >
          + Tranche hinzufügen
        </SmallButton>
        <p className="text-sm text-slate-600">
          Darlehen gesamt: <strong>{formatEur(total)}</strong>
          {price ? ` (${formatPct(total / price)} des Kaufpreises)` : ''}
        </p>
      </div>
      <fieldset className="space-y-3">
        <legend className="text-sm font-semibold">Anschlussfinanzierung</legend>
        <Grid>
          <SelectField
            path={['financing', 'followUp', 'mode']}
            label="Zinsannahme"
            help="Fest: eigener Zinssatz. Modell: Marktzins der Monte-Carlo-Simulation plus Bankmarge."
            options={[
              { value: 'fixed', label: 'Fester Zinssatz' },
              { value: 'model', label: 'Marktmodell + Marge' },
            ]}
            onChange={(mode) =>
              set(
                ['financing', 'followUp'],
                mode === 'fixed' ? { mode, interestRate: 0.04 } : { mode, bankMargin: 0.01 },
              )
            }
          />
          {followUpMode === 'fixed' ? (
            <NumField
              path={['financing', 'followUp', 'interestRate']}
              label="Anschlusszins"
              unit="% p. a."
              scale={100}
            />
          ) : (
            <NumField
              path={['financing', 'followUp', 'bankMargin']}
              label="Bankmarge"
              unit="% p. a."
              scale={100}
            />
          )}
          <NumField
            path={['financing', 'followUpFixedRatePeriodYears']}
            label="Zinsbindung Anschluss"
            unit="Jahre"
          />
          <NumField
            optional
            path={['financing', 'followUpRepaymentRate']}
            label="Tilgung Anschluss"
            unit="% p. a."
            scale={100}
            placeholder="bisherige Rate beibehalten"
            hint="Leer lassen = bisherige Rate beibehalten."
          />
        </Grid>
      </fieldset>
    </Section>
  );
}

export function InvestorSection() {
  const { scenario, set } = useForm();
  const jumps = scenario.investor.otherTaxableIncome.jumps ?? [];
  const church = scenario.investor.churchTax.enabled;
  return (
    <Section
      id="steuer"
      title="Steuer & Investor"
      description="Die Steuerwirkung wird als Differenz der Einkommensteuer mit und ohne Immobilie berechnet."
    >
      <Grid>
        <NumField
          path={['investor', 'otherTaxableIncome', 'start']}
          label="Zu versteuerndes Einkommen ohne Objekt (Jahr 1)"
          unit="€ p. a."
        />
        <NumField
          path={['investor', 'otherTaxableIncome', 'growthRate']}
          label="Einkommenswachstum"
          unit="% p. a."
          scale={100}
        />
        <SelectField
          path={['investor', 'assessment']}
          label="Veranlagung"
          help="Zusammenveranlagung: Splittingtarif (§ 32a Abs. 5 EStG)."
          options={[
            { value: 'single', label: 'Einzelveranlagung' },
            { value: 'joint', label: 'Zusammenveranlagung' },
          ]}
        />
        <SelectField
          path={['investor', 'depreciation', 'method']}
          label="AfA-Methode"
          help="Linear: § 7 Abs. 4 EStG (2 % / 2,5 % / 3 %). Degressiv: § 7 Abs. 5a EStG (5 % für Neubau-Fertigstellung ab 10/2023)."
          options={[
            { value: 'linear', label: 'Linear (§ 7 Abs. 4 EStG)' },
            { value: 'degressive_7_5a', label: 'Degressiv (§ 7 Abs. 5a EStG)' },
          ]}
        />
        <NumField
          optional
          path={['investor', 'depreciation', 'remainingUsefulLifeReportYears']}
          label="Kürzere Restnutzungsdauer (Gutachten)"
          unit="Jahre"
          placeholder="Regel-AfA"
          help="§ 7 Abs. 4 Satz 2 EStG: Bei nachgewiesener kürzerer tatsächlicher Nutzungsdauer höhere AfA."
        />
        <CheckField
          path={['investor', 'depreciation', 'special7b']}
          label="Sonder-AfA § 7b EStG"
          help="Nur für Neubau im Mietwohnungsbau mit Förderkriterien."
        />
      </Grid>
      <fieldset className="space-y-3">
        <legend className="text-sm font-semibold">Kirchensteuer</legend>
        <Grid>
          <CheckField path={['investor', 'churchTax', 'enabled']} label="Kirchensteuerpflichtig" />
          {church ? (
            <NumField
              optional
              path={['investor', 'churchTax', 'rate']}
              label="Kirchensteuersatz"
              unit="%"
              scale={100}
              placeholder="8 oder 9 (je Bundesland)"
            />
          ) : null}
        </Grid>
      </fieldset>
      <fieldset className="space-y-3">
        <legend className="text-sm font-semibold">Einkommenssprünge</legend>
        {jumps.map((_, i) => (
          <div key={i} className="flex flex-wrap items-end gap-3">
            <NumField
              path={['investor', 'otherTaxableIncome', 'jumps', i, 'year']}
              label="Ab Simulationsjahr"
            />
            <NumField
              path={['investor', 'otherTaxableIncome', 'jumps', i, 'value']}
              label="Neues Einkommen"
              unit="€ p. a."
            />
            <SmallButton
              danger
              onClick={() =>
                set(
                  ['investor', 'otherTaxableIncome', 'jumps'],
                  jumps.filter((_, j) => j !== i),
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
              ['investor', 'otherTaxableIncome', 'jumps'],
              [...jumps, { year: 2030, value: scenario.investor.otherTaxableIncome.start }],
            )
          }
        >
          + Sprung hinzufügen
        </SmallButton>
      </fieldset>
    </Section>
  );
}

export function ExitSection() {
  const { scenario, set } = useForm();
  const hp = scenario.exit.holdingPeriod;
  const mode = scenario.exit.valuation.mode;
  return (
    <Section id="exit" title="Exit" description="Haltedauer, Verkaufskosten und Bewertung.">
      <Grid>
        <SelectField
          path={['exit', 'holdingPeriod']}
          label="Haltedauer"
          help="Verkauf nach mehr als 10 Jahren ist steuerfrei (§ 23 Abs. 1 Nr. 1 EStG). „Optimal“ sucht den besten Zeitpunkt."
          value={hp === 'optimal' ? 'optimal' : 'fixed'}
          onChange={(v) => set(['exit', 'holdingPeriod'], v === 'optimal' ? 'optimal' : 15)}
          options={[
            { value: 'fixed', label: 'Feste Haltedauer' },
            { value: 'optimal', label: 'Optimal (Exit-Matrix)' },
          ]}
        />
        {hp !== 'optimal' ? (
          <NumField path={['exit', 'holdingPeriod']} label="Haltedauer" unit="Jahre" />
        ) : null}
        <NumField
          path={['exit', 'saleCostRate']}
          label="Verkaufskosten"
          unit="% des Verkaufspreises"
          scale={100}
        />
        <SelectField
          path={['exit', 'valuation', 'mode']}
          label="Bewertung beim Verkauf"
          options={[
            { value: 'growth', label: 'Wertsteigerung p. a.' },
            { value: 'multiple', label: 'Vielfaches der Nettokaltmiete' },
          ]}
          onChange={(m) =>
            set(
              ['exit', 'valuation'],
              m === 'growth' ? { mode: m, annualAppreciation: 0.02 } : { mode: m, multiple: 25 },
            )
          }
        />
        {mode === 'growth' ? (
          <>
            <NumField
              path={['exit', 'valuation', 'annualAppreciation']}
              label="Wertsteigerung"
              unit="% p. a."
              scale={100}
            />
            <NumField
              path={['exit', 'valuation', 'initialMarketValue']}
              label="Marktwert bei Kauf (ohne Inventar)"
              unit="€"
              optional
              placeholder="= Kaufpreis − Inventar"
              hint="Leer = Kaufpreis. Abweichender Wert bildet einen Kauf unter/über Marktwert ab."
            />
          </>
        ) : (
          <NumField
            path={['exit', 'valuation', 'multiple']}
            label="Kaufpreisfaktor beim Verkauf"
            unit="× Jahresnettokaltmiete"
          />
        )}
      </Grid>
    </Section>
  );
}

export function BenchmarkSection() {
  return (
    <Section
      id="benchmark"
      title="Benchmark (ETF)"
      description="Vergleich mit einem ETF-Sparplan bei gleichem Kapitaleinsatz."
    >
      <Grid>
        <NumField
          path={['benchmark', 'expectedReturn']}
          label="Erwartete Rendite"
          unit="% p. a."
          scale={100}
        />
        <NumField
          path={['benchmark', 'volatility']}
          label="Volatilität"
          unit="% p. a."
          scale={100}
        />
        <NumField
          path={['benchmark', 'ter']}
          label="Gesamtkostenquote (TER)"
          unit="% p. a."
          scale={100}
        />
        <NumField
          optional
          path={['benchmark', 'partialExemption']}
          label="Teilfreistellung"
          unit="%"
          scale={100}
          placeholder="30 (Aktienfonds)"
          help="§ 20 Abs. 1 InvStG: 30 % bei Aktienfonds. Leer = Wert aus der Konfiguration."
        />
        <NumField
          path={['benchmark', 'baseRateAssumption']}
          label="Basiszins (Annahme)"
          unit="%"
          scale={100}
          help="§ 18 Abs. 4 InvStG: für Jahre ohne amtlichen Wert (Vorabpauschale)."
        />
        <NumField
          optional
          path={['benchmark', 'saverAllowance']}
          label="Sparer-Pauschbetrag"
          unit="€"
          placeholder="Wert aus Konfiguration"
          help="§ 20 Abs. 9 EStG. Leer = Wert aus der Konfiguration."
        />
      </Grid>
    </Section>
  );
}
