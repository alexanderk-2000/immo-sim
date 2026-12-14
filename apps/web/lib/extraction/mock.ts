import type { DocumentType, Extraction, SourceRef } from './schema';

const GUESS: [RegExp, DocumentType][] = [
  [/expos/i, 'expose'],
  [/teilung/i, 'teilungserklaerung'],
  [/protokoll|etv|versammlung/i, 'weg_protokoll'],
  [/wirtschaftsplan/i, 'wirtschaftsplan'],
  [/abrechnung|hausgeld/i, 'hausgeldabrechnung'],
  [/energie/i, 'energieausweis'],
  [/miet/i, 'mietvertrag'],
  [/grundbuch/i, 'grundbuchauszug'],
  [/grundriss/i, 'grundriss'],
  [/\.(jpe?g|png|webp)$/i, 'foto'],
];

const guessType = (name: string): DocumentType =>
  GUESS.find(([re]) => re.test(name))?.[1] ?? 'sonstiges';

/**
 * Canned demo result for the Berlin fixture (DATAROOM_MOCK=1). Values deliberately differ a little
 * from the fixture so that "übernehmen" is visible in the wizard. Sources point at the uploaded files.
 */
export function mockExtraction(fileNames: string[]): Extraction {
  const names = fileNames.length > 0 ? fileNames : ['Demo-Expose.pdf'];
  const pick = (t: DocumentType) => names.find((n) => guessType(n) === t) ?? names[0]!;
  const src = (t: DocumentType, page: number, quote: string): SourceRef => ({
    fileName: pick(t),
    page,
    quote,
  });

  return {
    documents: names.map((n) => ({
      fileName: n,
      detectedType: guessType(n) === 'sonstiges' ? 'expose' : guessType(n),
      summary: 'Demo: simulierte Analyse – keine echte Auswertung des Dokuments.',
    })),
    proposals: [
      {
        path: 'purchase.price',
        value: 239_000,
        unit: '€',
        confidence: 'hoch',
        source: src('expose', 1, 'Kaufpreis: 239.000 € (Demo)'),
      },
      {
        path: 'purchase.brokerRate',
        value: 0.0357,
        unit: 'Dezimalbruch',
        confidence: 'hoch',
        source: src('expose', 1, 'Käuferprovision 3,57 % inkl. MwSt. (Demo)'),
      },
      {
        path: 'property.livingArea',
        value: 62.4,
        unit: 'm²',
        confidence: 'mittel',
        source: src('expose', 2, 'Wohnfläche ca. 62,4 m² (Demo)'),
        note: 'Exposé-Angabe „ca.“, Teilungserklärung nennt 62 m²',
      },
      {
        path: 'property.units.0.livingArea',
        value: 62.4,
        unit: 'm²',
        confidence: 'mittel',
        source: src('expose', 2, 'Wohnfläche ca. 62,4 m² (Demo)'),
      },
      {
        path: 'property.constructionYear',
        value: 1910,
        confidence: 'hoch',
        source: src('energieausweis', 1, 'Baujahr Gebäude: 1910 (Demo)'),
      },
      {
        path: 'property.units.0.lease.currentMonthlyColdRent',
        value: 640,
        unit: '€/Monat',
        confidence: 'hoch',
        source: src('mietvertrag', 3, 'Nettokaltmiete monatlich 640,00 € (Demo)'),
      },
      {
        path: 'property.units.0.lease.lastIncreaseDate',
        value: '2025-06-01',
        confidence: 'mittel',
        source: src('mietvertrag', 7, 'Mieterhöhung zum 01.06.2025 (Demo)'),
      },
      {
        path: 'property.units.0.lease.localComparativeRentPerSqm',
        value: 11.2,
        unit: '€/m² mtl.',
        confidence: 'niedrig',
        source: src('expose', 3, 'Mietspiegel 2026 Mittelwert 11,20 €/m² (Demo)'),
        note: 'Nur im Exposé genannt, nicht geprüft',
      },
      {
        path: 'property.land.ownershipShare',
        value: 0.0284,
        unit: 'Dezimalbruch',
        confidence: 'hoch',
        source: src('teilungserklaerung', 4, '28,4/1.000 Miteigentumsanteil (Demo)'),
      },
      {
        path: 'operatingCosts.nonRecoverableHousingFee',
        value: 38.5,
        unit: '€/Monat',
        confidence: 'mittel',
        source: src('wirtschaftsplan', 2, 'nicht umlagefähig 1.506,00 € p. a. (Demo)'),
        note: '(1.506 € − 744 € Rücklage − 300 € Verwaltung) ÷ 12',
      },
      {
        path: 'operatingCosts.maintenanceReserveContribution',
        value: 62,
        unit: '€/Monat',
        confidence: 'hoch',
        source: src('wirtschaftsplan', 2, 'Zuführung Erhaltungsrücklage 744,00 € p. a. (Demo)'),
        note: '744 € ÷ 12',
      },
      {
        path: 'operatingCosts.wegManagementFee',
        value: 25,
        unit: '€/Monat',
        confidence: 'hoch',
        source: src('wirtschaftsplan', 2, 'Verwaltervergütung 25,00 € je WE und Monat (Demo)'),
      },
      {
        path: 'property.components.heating.ageYears',
        value: 19,
        unit: 'Jahre',
        confidence: 'mittel',
        source: src('energieausweis', 2, 'Baujahr Wärmeerzeuger: 2008 (Demo)'),
        note: '2027 − 2008',
      },
      {
        path: 'property.components.roof.ageYears',
        value: 12,
        unit: 'Jahre',
        confidence: 'niedrig',
        source: src('weg_protokoll', 5, 'Dachsanierung 2015 abgeschlossen (Demo)'),
        note: '2027 − 2015',
      },
    ],
    components: [
      {
        type: 'heating',
        label: 'Gas-Zentralheizung',
        lastRenewalYear: 2008,
        condition: 'Erneuerung laut Protokoll ab 2028 geplant',
        source: src('energieausweis', 2, 'Baujahr Wärmeerzeuger: 2008 (Demo)'),
      },
      {
        type: 'roof',
        label: 'Dach',
        lastRenewalYear: 2015,
        source: src('weg_protokoll', 5, 'Dachsanierung 2015 abgeschlossen (Demo)'),
      },
      {
        type: 'facade',
        label: 'Straßenfassade',
        condition: 'Putzschäden, Sanierung beschlossen',
        source: src('weg_protokoll', 6, 'TOP 7: Fassadensanierung 2027 (Demo)'),
      },
    ],
    wegFigures: [
      {
        key: 'hausgeld_gesamt',
        value: 285,
        period: 'Wirtschaftsplan 2026',
        source: src('wirtschaftsplan', 1, 'Hausgeld monatlich 285,00 € (Demo)'),
      },
      {
        key: 'hausgeld_umlagefaehig',
        value: 159.5,
        period: 'Wirtschaftsplan 2026',
        source: src('wirtschaftsplan', 2, 'umlagefähig 1.914,00 € p. a. (Demo)'),
      },
      {
        key: 'hausgeld_nicht_umlagefaehig',
        value: 125.5,
        period: 'Wirtschaftsplan 2026',
        source: src('wirtschaftsplan', 2, 'nicht umlagefähig 1.506,00 € p. a. (Demo)'),
      },
      {
        key: 'ruecklage_stand',
        value: 48_300,
        period: 'Stand 31.12.2025',
        source: src('hausgeldabrechnung', 4, 'Erhaltungsrücklage per 31.12.2025: 48.300 € (Demo)'),
      },
      {
        key: 'ruecklage_zufuehrung',
        value: 62,
        period: 'Wirtschaftsplan 2026',
        source: src('wirtschaftsplan', 2, 'Zuführung 744,00 € p. a. (Demo)'),
      },
      {
        key: 'miteigentumsanteil',
        value: 0.0284,
        source: src('teilungserklaerung', 4, '28,4/1.000 (Demo)'),
      },
      {
        key: 'sonderumlage',
        value: 1_278,
        period: 'fällig 2027',
        source: src('weg_protokoll', 6, 'Sonderumlage 45.000 € nach MEA (Demo)'),
      },
    ],
    risks: [
      {
        title: 'Sonderumlage Fassade beschlossen',
        detail:
          'Die WEG hat eine Sonderumlage von 45.000 € beschlossen (Anteil WE ca. 1.278 €, fällig 2027). Im Kaufvertrag regeln, wer sie trägt.',
        severity: 'hoch',
        source: src('weg_protokoll', 6, 'Sonderumlage 45.000 € nach MEA (Demo)'),
      },
      {
        title: 'Heizungstausch absehbar (GEG)',
        detail:
          'Gas-Zentralheizung von 2008; Erneuerung ab 2028 diskutiert. Rücklage reicht voraussichtlich nicht vollständig.',
        severity: 'mittel',
        source: src('weg_protokoll', 5, 'Heizungserneuerung ab 2028 prüfen (Demo)'),
      },
      {
        title: 'Energieeffizienzklasse F',
        detail: 'Endenergiebedarf 182 kWh/(m²·a).',
        severity: 'niedrig',
        source: src('energieausweis', 1, 'Effizienzklasse F (Demo)'),
      },
    ],
    missing: ['Bodenrichtwert', 'Darlehenskonditionen', 'Grundbuchauszug Abt. II/III'],
  };
}
