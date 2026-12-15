'use client';

import { useMemo } from 'react';
import { boundingBox, polygonCentroid, wallLength, wallSegments } from '@/lib/twin/geometry';
import { ROOM_COLORS, type FloorPlanModel } from '@/lib/twin/model';
import { formatNum } from '@/lib/format';

export interface TwinPlan2DProps {
  model: FloorPlanModel;
  levelId: string;
  selectedRoomId: string | null;
  onSelectRoom: (id: string | null) => void;
  height?: number;
}

/** Architectural 2D plan (SVG): rooms, walls with openings, door swings, windows, labels. */
export function TwinPlan2D({
  model,
  levelId,
  selectedRoomId,
  onSelectRoom,
  height = 560,
}: TwinPlan2DProps) {
  const bb = useMemo(() => boundingBox(model), [model]);
  const pad = 0.8;
  const vbW = bb.width + 2 * pad;
  const vbH = bb.depth + 2 * pad;
  // Plan y points up; SVG y points down.
  const X = (x: number) => x - bb.minX + pad;
  const Y = (y: number) => bb.maxY - y + pad;
  const levelHeight = model.levels.find((l) => l.id === levelId)?.height ?? 2.75;

  const rooms = model.rooms.filter((r) => r.levelId === levelId);
  const walls = model.walls.filter((w) => w.levelId === levelId);

  const wallShapes = useMemo(
    () =>
      walls.flatMap((w) => {
        const L = wallLength(w);
        if (L < 1e-3) return [];
        const ux = (w.to[0] - w.from[0]) / L;
        const uy = (w.to[1] - w.from[1]) / L;
        const openings = model.openings.filter((o) => o.wallId === w.id);
        // Only full-height pieces are drawn as solid wall in plan.
        const solid = wallSegments(w, openings, levelHeight).filter(
          (s) => s.bottom === 0 && s.top >= levelHeight - 1e-6,
        );
        const pt = (s: number) => [w.from[0] + ux * s, w.from[1] + uy * s] as const;
        const segs = solid.map((s, i) => {
          const s0 = s.start === 0 ? -w.thickness / 2 : s.start;
          const s1 = Math.abs(s.end - L) < 1e-6 ? L + w.thickness / 2 : s.end;
          const a = pt(s0);
          const b = pt(s1);
          return { key: `${w.id}-${i}`, a, b, t: w.thickness, exterior: w.exterior };
        });
        const opens = openings.map((o) => {
          const a = pt(o.offset);
          const b = pt(o.offset + o.width);
          return { key: o.id, type: o.type, a, b, width: o.width, t: w.thickness, nx: -uy, ny: ux };
        });
        return [{ id: w.id, segs, opens }];
      }),
    [walls, model.openings, levelHeight],
  );

  return (
    <div className="overflow-hidden rounded-lg border border-slate-200 bg-white" style={{ height }}>
      <svg
        viewBox={`0 0 ${vbW} ${vbH}`}
        className="h-full w-full"
        role="img"
        aria-label="2D-Grundriss"
        onClick={() => onSelectRoom(null)}
      >
        <defs>
          <pattern id="twin-grid" width="1" height="1" patternUnits="userSpaceOnUse">
            <path d="M 1 0 L 0 0 0 1" fill="none" stroke="#e2e8f0" strokeWidth={0.01} />
          </pattern>
        </defs>
        <rect x={0} y={0} width={vbW} height={vbH} fill="url(#twin-grid)" />
        {rooms.map((r) => (
          <polygon
            key={r.id}
            points={r.polygon.map(([x, y]) => `${X(x)},${Y(y)}`).join(' ')}
            fill={ROOM_COLORS[r.type]}
            stroke={r.id === selectedRoomId ? '#0369a1' : '#94a3b8'}
            strokeWidth={r.id === selectedRoomId ? 0.08 : 0.02}
            strokeDasharray={r.type === 'Balkon' ? '0.15 0.08' : undefined}
            className="cursor-pointer"
            onClick={(e) => {
              e.stopPropagation();
              onSelectRoom(r.id);
            }}
          />
        ))}
        {wallShapes.map((w) => (
          <g key={w.id}>
            {w.segs.map((s) => (
              <line
                key={s.key}
                x1={X(s.a[0])}
                y1={Y(s.a[1])}
                x2={X(s.b[0])}
                y2={Y(s.b[1])}
                stroke={s.exterior ? '#1e293b' : '#475569'}
                strokeWidth={s.t}
              />
            ))}
            {w.opens.map((o) =>
              o.type === 'window' ? (
                <g key={o.key}>
                  {[-1, 0, 1].map((k) => (
                    <line
                      key={k}
                      x1={X(o.a[0] + (o.nx * o.t * k) / 2)}
                      y1={Y(o.a[1] + (o.ny * o.t * k) / 2)}
                      x2={X(o.b[0] + (o.nx * o.t * k) / 2)}
                      y2={Y(o.b[1] + (o.ny * o.t * k) / 2)}
                      stroke="#0284c7"
                      strokeWidth={k === 0 ? 0.03 : 0.02}
                    />
                  ))}
                </g>
              ) : (
                <DoorSwing key={o.key} o={o} X={X} Y={Y} />
              ),
            )}
          </g>
        ))}
        {rooms.map((r) => {
          const [cx, cy] = polygonCentroid(r.polygon);
          const fs = Math.min(0.32, Math.max(0.18, Math.sqrt(r.area) * 0.09));
          return (
            <g key={`l-${r.id}`} pointerEvents="none">
              <text
                x={X(cx)}
                y={Y(cy) - fs * 0.15}
                textAnchor="middle"
                fontSize={fs}
                fill="#0f172a"
                fontWeight={600}
              >
                {r.name}
              </text>
              <text
                x={X(cx)}
                y={Y(cy) + fs * 1.05}
                textAnchor="middle"
                fontSize={fs * 0.85}
                fill="#334155"
              >
                {formatNum(r.area)} m²
              </text>
            </g>
          );
        })}
        <ScaleBar x={pad} y={vbH - pad / 2.5} />
        <NorthArrow x={vbW - pad / 1.6} y={pad / 1.6} />
      </svg>
    </div>
  );
}

function DoorSwing({
  o,
  X,
  Y,
}: {
  o: {
    a: readonly [number, number];
    b: readonly [number, number];
    width: number;
    nx: number;
    ny: number;
  };
  X: (x: number) => number;
  Y: (y: number) => number;
}) {
  // Leaf hinged at `a`, opened 90° towards the wall normal; quarter-circle swing to `b`.
  const tip = [o.a[0] + o.nx * o.width, o.a[1] + o.ny * o.width] as const;
  const r = o.width;
  return (
    <g fill="none" stroke="#64748b" strokeWidth={0.02}>
      <line x1={X(o.a[0])} y1={Y(o.a[1])} x2={X(tip[0])} y2={Y(tip[1])} strokeWidth={0.035} />
      <path
        d={`M ${X(tip[0])} ${Y(tip[1])} A ${r} ${r} 0 0 ${sweep(o)} ${X(o.b[0])} ${Y(o.b[1])}`}
        strokeDasharray="0.06 0.04"
      />
    </g>
  );
}

/** SVG arc sweep flag for the door swing (depends on the mirrored y axis). */
function sweep(o: {
  a: readonly [number, number];
  b: readonly [number, number];
  nx: number;
  ny: number;
}) {
  const ux = o.b[0] - o.a[0];
  const uy = o.b[1] - o.a[1];
  // cross(n, u) in plan coordinates; y flip in SVG inverts the orientation
  return o.nx * uy - o.ny * ux > 0 ? 1 : 0;
}

function ScaleBar({ x, y }: { x: number; y: number }) {
  return (
    <g>
      <rect x={x} y={y - 0.06} width={1} height={0.06} fill="#0f172a" />
      <rect
        x={x + 1}
        y={y - 0.06}
        width={1}
        height={0.06}
        fill="#fff"
        stroke="#0f172a"
        strokeWidth={0.01}
      />
      <text x={x} y={y - 0.12} fontSize={0.18} fill="#334155">
        0
      </text>
      <text x={x + 2} y={y - 0.12} fontSize={0.18} fill="#334155" textAnchor="middle">
        2 m
      </text>
    </g>
  );
}

function NorthArrow({ x, y }: { x: number; y: number }) {
  return (
    <g>
      <path
        d={`M ${x} ${y - 0.3} L ${x + 0.12} ${y + 0.1} L ${x} ${y} L ${x - 0.12} ${y + 0.1} Z`}
        fill="#334155"
      />
      <text x={x} y={y + 0.3} fontSize={0.13} textAnchor="middle" fill="#334155">
        Plan-Oben
      </text>
    </g>
  );
}
