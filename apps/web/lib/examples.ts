import {
  berlinEtw2Zi,
  dortmundMfh6We,
  leipzigEtw3Zi,
  type ScenarioInputRaw,
} from '@immo-sim/engine';

export interface ExampleProperty {
  id: string;
  title: string;
  description: string;
  facts: string;
  scenario: ScenarioInputRaw;
}

/** Fictitious example properties for trying out the app. */
export const EXAMPLES: readonly ExampleProperty[] = [
  {
    id: 'berlin-etw-2zi',
    title: 'Berlin-ETW 2 Zimmer',
    description:
      'Altbau-Eigentumswohnung mit Bestandsmieter in Mietpreisbremse-Gebiet, Wertentwicklung über Wachstumsrate.',
    facts: 'ETW · 62 m² · 245.000 € · Baujahr 1910',
    scenario: berlinEtw2Zi,
  },
  {
    id: 'leipzig-etw-3zi',
    title: 'Leipzig-ETW 3 Zimmer',
    description:
      'Gründerzeit-ETW (AfA 2,5 %), Exit über Vervielfältiger – passende Beispielunterlagen für den Datenraum liegen bei.',
    facts: 'ETW · 78 m² · 189.000 € · Baujahr 1912',
    scenario: leipzigEtw3Zi,
  },
  {
    id: 'dortmund-mfh-6we',
    title: 'Dortmund-MFH 6 Einheiten',
    description:
      'Mehrfamilienhaus mit Standard-, Index- und Staffelmiete, einem Altmieter unter Marktmiete und Bauteilen unterschiedlichen Alters.',
    facts: 'MFH · 366 m² · 780.000 € · Baujahr 1965',
    scenario: dortmundMfh6We,
  },
];

export const SAMPLE_DOCS_ZIP = '/beispiel/Beispiel_Datenraum_Leipzig.zip';
