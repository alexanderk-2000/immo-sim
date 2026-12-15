import type { FloorPlanModel, Point, Room, UploadedFileRef } from './model';

const rect = (x0: number, y0: number, x1: number, y1: number): Point[] => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
];

/**
 * Canned 2-room apartment (Wohnen, Schlafen, Küche, Bad, Flur, Balkon) for TWIN_MOCK=1.
 * Wohnfläche ≈ 62 m² with the balcony at 25 % (matches the Berlin fixture).
 * Footprint 9,2 × 6,6 m (y 1,6–8,2), balcony 4,0 × 1,6 m on the south side.
 */
export function mockFloorPlan(files: UploadedFileRef[]): FloorPlanModel {
  const H = 3.1;
  const room = (
    id: string,
    name: string,
    type: Room['type'],
    polygon: Point[],
    annotatedArea?: number,
  ): Room => ({
    id,
    name,
    type,
    levelId: 'L0',
    polygon,
    area: 0,
    annotatedArea,
    ceilingHeight: type === 'Balkon' ? 2.6 : 3.0,
  });
  const ext = 0.36;
  const int = 0.12;
  const photos = files.filter((f) => f.role === 'photo');
  const photoRooms = ['wohnen', 'kueche', 'bad', 'schlafen', 'flur', 'balkon'];
  return {
    version: 1,
    unit: 'm',
    scale: { method: 'dimension_chains', notes: 'Mock-Modus: feste Beispielgeometrie.' },
    levels: [{ id: 'L0', name: '2. OG', elevation: 0, height: H }],
    rooms: [
      room('wohnen', 'Wohnzimmer', 'Wohnen', rect(0, 1.6, 5.2, 5.6), 20.8),
      room('schlafen', 'Schlafzimmer', 'Schlafen', rect(5.2, 1.6, 9.2, 5.6), 16.0),
      room('kueche', 'Küche', 'Küche', rect(0, 5.6, 3.2, 8.2), 8.32),
      room('flur', 'Flur', 'Flur', rect(3.2, 5.6, 6.4, 8.2), 8.32),
      room('bad', 'Bad', 'Bad', rect(6.4, 5.6, 9.2, 8.2), 7.28),
      room('balkon', 'Balkon', 'Balkon', rect(0.6, 0, 4.6, 1.6), 6.4),
    ],
    walls: [
      { id: 'w-s', levelId: 'L0', from: [0, 1.6], to: [9.2, 1.6], thickness: ext, exterior: true },
      {
        id: 'w-e',
        levelId: 'L0',
        from: [9.2, 1.6],
        to: [9.2, 8.2],
        thickness: ext,
        exterior: true,
      },
      { id: 'w-n', levelId: 'L0', from: [9.2, 8.2], to: [0, 8.2], thickness: ext, exterior: true },
      { id: 'w-w', levelId: 'L0', from: [0, 8.2], to: [0, 1.6], thickness: ext, exterior: true },
      {
        id: 'w-1',
        levelId: 'L0',
        from: [5.2, 1.6],
        to: [5.2, 5.6],
        thickness: int,
        exterior: false,
      },
      { id: 'w-2', levelId: 'L0', from: [0, 5.6], to: [9.2, 5.6], thickness: int, exterior: false },
      {
        id: 'w-3',
        levelId: 'L0',
        from: [3.2, 5.6],
        to: [3.2, 8.2],
        thickness: int,
        exterior: false,
      },
      {
        id: 'w-4',
        levelId: 'L0',
        from: [6.4, 5.6],
        to: [6.4, 8.2],
        thickness: int,
        exterior: false,
      },
    ],
    openings: [
      {
        id: 'd-entry',
        wallId: 'w-n',
        type: 'door',
        offset: 3.8,
        width: 1.0,
        height: 2.1,
        sillHeight: 0,
      },
      {
        id: 'd-balkon',
        wallId: 'w-s',
        type: 'door',
        offset: 3.0,
        width: 1.0,
        height: 2.2,
        sillHeight: 0,
      },
      {
        id: 'd-wohnen',
        wallId: 'w-2',
        type: 'door',
        offset: 3.6,
        width: 0.9,
        height: 2.0,
        sillHeight: 0,
      },
      {
        id: 'd-schlafen',
        wallId: 'w-2',
        type: 'door',
        offset: 5.4,
        width: 0.8,
        height: 2.0,
        sillHeight: 0,
      },
      {
        id: 'd-kueche',
        wallId: 'w-3',
        type: 'door',
        offset: 1.4,
        width: 0.85,
        height: 2.0,
        sillHeight: 0,
      },
      {
        id: 'd-bad',
        wallId: 'w-4',
        type: 'door',
        offset: 1.4,
        width: 0.8,
        height: 2.0,
        sillHeight: 0,
      },
      {
        id: 'f-wohnen-s',
        wallId: 'w-s',
        type: 'window',
        offset: 0.9,
        width: 1.4,
        height: 1.6,
        sillHeight: 0.85,
      },
      {
        id: 'f-schlafen-s',
        wallId: 'w-s',
        type: 'window',
        offset: 6.4,
        width: 1.4,
        height: 1.6,
        sillHeight: 0.85,
      },
      {
        id: 'f-wohnen-w',
        wallId: 'w-w',
        type: 'window',
        offset: 3.9,
        width: 1.4,
        height: 1.6,
        sillHeight: 0.85,
      },
      {
        id: 'f-schlafen-e',
        wallId: 'w-e',
        type: 'window',
        offset: 1.3,
        width: 1.4,
        height: 1.6,
        sillHeight: 0.85,
      },
      {
        id: 'f-kueche',
        wallId: 'w-n',
        type: 'window',
        offset: 7.0,
        width: 1.2,
        height: 1.3,
        sillHeight: 1.0,
      },
      {
        id: 'f-bad',
        wallId: 'w-e',
        type: 'window',
        offset: 4.9,
        width: 0.8,
        height: 0.9,
        sillHeight: 1.4,
      },
    ],
    photos: photos.map((f, i) => ({
      id: f.id,
      fileName: f.fileName,
      roomId: photoRooms[i % photoRooms.length],
      caption: 'Beispielzuordnung (Mock-Modus, Bildinhalt nicht ausgewertet)',
    })),
    components: [
      {
        type: 'windows',
        condition: 'mittel',
        estimatedAgeYears: 28,
        evidence: { note: 'Mock: Kunststofffenster mit Isolierverglasung, Dichtungen gealtert.' },
      },
      {
        type: 'bathrooms',
        condition: 'schlecht',
        estimatedAgeYears: 22,
        evidence: { note: 'Mock: Fliesen und Sanitärobjekte sichtbar abgenutzt.' },
      },
      {
        type: 'heating',
        condition: 'mittel',
        evidence: { note: 'Mock: Gas-Etagenheizung, Typenschild nicht lesbar.' },
      },
    ],
    meta: {
      source: 'mock',
      model: 'mock',
      createdAt: new Date().toISOString(),
      confidence: 'medium',
      warnings: [
        'Mock-Modus (TWIN_MOCK=1): Es wurde keine KI-Analyse durchgeführt; die Geometrie ist ein festes Beispiel.',
      ],
    },
  };
}
