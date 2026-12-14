# Immobilien-Investitions-Simulator – Projektleitfaden

## Ziel

Simulator für deutsche Privatinvestoren: vermietete ETW oder MFH über die gesamte Haltedauer (bis 40 Jahre) –
deterministisch, stochastisch (Monte Carlo) und interaktiv (Spielmodus, Jahr für Jahr mit Entscheidungen).

Kernfragen:

1. Entwicklung von Cashflow (vor/nach Steuern), Restschuld, Marktwert und Eigenkapital über die Zeit.
2. Streuung der Ergebnisse (P10/P50/P90) und Wahrscheinlichkeit eines Nachschusses.
3. Bester Exit-Zeitpunkt.
4. Schlägt die Immobilie einen ETF-Sparplan mit gleichem Kapitaleinsatz (VOFI-Endvermögensvergleich)?
5. Maximal vertretbarer Kaufpreis für die Zielkriterien.

## Grundsatzentscheidungen (nur nach Rückfrage ändern)

- TypeScript-Monorepo (pnpm workspaces).
  - `packages/engine`: reine TS-Rechenengine, keine UI-Abhängigkeiten, Browser (Web Worker) + Node. Tests: Vitest.
  - `apps/web`: Next.js (App Router) + Tailwind + ECharts. Deployment: Vercel.
  - Persistenz: Phase 1–3 localStorage + JSON-Import/-Export; später optional Supabase.
- Granularität jährlich; Darlehen intern monatlich amortisiert, auf Jahreswerte aggregiert.
- Objektarten ETW und MFH (MFH = mehrere Einheiten mit je eigenem Mietvertrag).
- UI auf Deutsch, Code/Identifier auf Englisch, Zahlenformat de-DE.
- Kommentare nur bei nicht selbsterklärender Fachlogik (Steuer, Mietrecht), mit Paragraph-Referenz.

## Arbeitsweise

- Phasenweise. Am Ende jeder Phase: Tests grün, Zusammenfassung, offene Fragen → auf OK warten.
- Alle Annahmen (Defaults, Steuerparameter) in versionierten Config-Dateien unter
  `packages/engine/src/config/**` mit `ConfigMeta` (Quelle, Abrufdatum, Gültigkeit, Status). Nie hardcoded.
  Unsichere Werte: `status: 'uncertain'` + `note`, nicht raten.
- Jede Rechenfunktion ist pure und bei gegebenem Seed deterministisch.
- Konventionen: Raten als Dezimalbruch (0,035 = 3,5 %), Geld in EUR, Mieten monatlich, Flächen in m².
  In `YearState`: Einnahmen positiv, Ausgaben negativ; Bestände (Restschuld, Marktwert) positiv.
- Korrelationsmatrix-Reihenfolge = `MARKET_FACTORS` (interestRate, inflation, marketRent, priceMultiple).

### Subagenten & Modellwahl

Der Nutzer wünscht Arbeit mit Subagenten und jeweils passendem Modell:

- **opus**: Fachlogik mit Fehlerrisiko (Steuer, Mietrecht, Darlehen, Monte-Carlo-Kern, Solver), Code-Reviews.
- **sonnet**: Recherche (Steuerparameter, Quellen), UI-Seiten/Komponenten, Tests nach klarer Spezifikation.
- **haiku**: mechanische Aufgaben (Umbenennungen, Formatierung, Fixtures abtippen, Doku-Pflege).
  Parallele Subagenten nur auf getrennten Modulen/Dateien; Hauptsession integriert und prüft.

### Zusatzfunktionen (Nutzerwunsch, Welle 3)

- **Datenraum & Exposé** (`/datenraum`): Upload mehrerer Dokumente → Claude API (`claude-opus-5-5`, Files API,
  Structured Outputs) schlägt Eingaben mit Quellenzitat vor; Nutzer prüft und übernimmt. Server-Route nötig
  (API-Key `ANTHROPIC_API_KEY` als Vercel-Env-Variable) – bewusste Ausnahme vom „kein Server-Roundtrip“-Prinzip,
  das nur für die Rechenengine gilt.
- **3D-Zwilling** (`/zwilling`): Grundrisse + Fotos → parametrisches 3D-Modell (Räume, Wände, Öffnungen) mit
  three.js/react-three-fiber; Wohnfläche nach WoFlV und Bauteilzustand können ins Szenario übernommen werden.
  Rekonstruktion aus Plänen, kein Aufmaß/keine Photogrammetrie.

## Qualitätskriterien

- Engine-Testabdeckung ≥ 90 % (in `vitest.config.ts` erzwungen), inkl. Property-Tests (fast-check).
- Jede Steuer-/Mietrechtsfunktion mit Grenzfall-Tests (15 %-Grenze, Verkauf am 10. Jahrestag vs. Folgetag, d. h. Tag 3.652 vs. 3.653 bzw. mit drei Schaltjahren 3.653 vs. 3.654 (§§ 187, 188 BGB),
  Kappungsgrenze nach 36 Monaten).
- Keine stillen Annahmen: jeder Default im UI sichtbar und überschreibbar.

## Phasen

- **Arbeitsmodus:** Phasen werden parallel bearbeitet (Wunsch des Nutzers); Modulverträge in `docs/engine-contracts.md`.
- **Phase 0 – Setup & Datenmodell** ✅: Monorepo, zod-Schema `ScenarioInput`, `YearState`, Fixture
  „Berlin-ETW 2-Zimmer“, Stub `simulateDeterministic`.
- **Phase 1 – Deterministische Engine**: `finance/loan.ts`, `rent/lease.ts`, `capex/components.ts`, `tax/afa.ts`,
  `tax/income.ts` (Differenzmethode), `tax/sale.ts` (§ 23), `benchmark/etf.ts`, `metrics/` (IRR, EM, CoC, DSCR,
  LTV, Break-even, VOFI, Exit-Matrix). Golden Tests (Annuität, AfA linear, § 23 Jahr 9 vs. 11) + Abgleich mit
  Excel-Export des Nutzers (±1 € Jahr 1–10 oder dokumentierte Abweichung).
- **Phase 2 – Monte Carlo**: korrelierte Marktprozesse (Cholesky; Vasicek/AR(1) Zins, AR(1) VPI, Marktmiete,
  mean-reverting Multiple, optional Regime-Switching), idiosynkratische Ereignisse, Float64Array, Web Worker,
  Common Random Numbers, Ziel 10.000 Pfade × 30 Jahre < 1 s. Fächer-Charts, Histogramme, P(Nachschuss),
  P(DSCR < 1), P(Immo > ETF), Tornado. Hinweis Jensen-Ungleichung (IRR-Verteilung nur ergänzend).
- **Phase 3 – Spielmodus & Entscheidungen**: Pfad Jahr für Jahr, Ereignisse mit Verzweigung, Regel-Modus
  (Realoptionen), Pfad-Auswahl (zufällig, P10, P90, historisches Replay).
- **Phase 4 – Max. Kaufpreis (Solver)**: kombinierbare Zielkriterien, Bisektion mit CRN, 500 € Genauigkeit,
  bindendes Kriterium, Sensitivitätstabelle.
- **Phase 5 – UI, Export, Persistenz**: Wizard, Seiten, Szenariovergleich (bis 3), .xlsx (SheetJS), PDF,
  JSON-Import/-Export, optional Supabase (RLS), Disclaimer.

## Befehle

```
pnpm install
pnpm test            # alle Tests
pnpm test:coverage   # Engine mit Coverage-Schwelle 90 %
pnpm typecheck
pnpm lint
pnpm dev             # Web-App
```
