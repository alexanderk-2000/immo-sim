'use client';

import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { Grid, OrbitControls, PointerLockControls } from '@react-three/drei';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  boundingBox,
  edgeCoveredByWall,
  polygonCentroid,
  wallLength,
  wallSegments,
} from '@/lib/twin/geometry';
import { ROOM_COLORS, type FloorPlanModel, type Point, type Room } from '@/lib/twin/model';
import { formatNum } from '@/lib/format';

export type ViewerMode = 'orbit' | 'walk';

export interface TwinViewerProps {
  model: FloorPlanModel;
  selectedRoomId: string | null;
  onSelectRoom: (id: string | null) => void;
  mode: ViewerMode;
  /** Cut walls at this height (m) for a dollhouse view; null = full height. */
  cutHeight: number | null;
  showLabels: boolean;
  height?: number;
}

/** Plan (x, y) in metres → world (x, z) with y up; the model is centred on the origin. */
type ToWorld = (p: Point) => [number, number];

const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1);
const EYE_HEIGHT = 1.6;

export default function TwinViewer({
  model,
  selectedRoomId,
  onSelectRoom,
  mode,
  cutHeight,
  showLabels,
  height = 560,
}: TwinViewerProps) {
  const bb = useMemo(() => boundingBox(model), [model]);
  const toWorld = useMemo<ToWorld>(
    () => (p) => [p[0] - bb.center[0], -(p[1] - bb.center[1])],
    [bb],
  );
  const span = Math.max(bb.width, bb.depth, 4);
  const levelElevation = useMemo(
    () => new Map(model.levels.map((l) => [l.id, l.elevation])),
    [model.levels],
  );

  return (
    <div
      className="relative overflow-hidden rounded-lg border border-slate-200 bg-gradient-to-b from-sky-50 to-slate-100"
      style={{ height }}
    >
      <Canvas
        shadows
        dpr={[1, 2]}
        camera={{ fov: 50, near: 0.05, far: 500, position: [span * 0.7, span, span * 1.0] }}
        onPointerMissed={() => mode === 'orbit' && onSelectRoom(null)}
        aria-label="3D-Ansicht der Wohnung"
      >
        <hemisphereLight args={['#ffffff', '#d6cfc4', 0.9]} />
        <ambientLight intensity={0.25} />
        <directionalLight
          castShadow
          position={[span * 0.6, span * 1.4, span * 0.8]}
          intensity={1.6}
          shadow-mapSize={[2048, 2048]}
          shadow-camera-left={-span}
          shadow-camera-right={span}
          shadow-camera-top={span}
          shadow-camera-bottom={-span}
          shadow-camera-near={0.5}
          shadow-camera-far={span * 5}
          shadow-bias={-0.0005}
        />
        <Grid
          position={[0, -0.02, 0]}
          args={[span * 4, span * 4]}
          cellSize={0.5}
          cellThickness={0.5}
          cellColor="#cbd5e1"
          sectionSize={5}
          sectionThickness={1}
          sectionColor="#94a3b8"
          fadeDistance={span * 4}
          infiniteGrid
        />
        <mesh rotation-x={-Math.PI / 2} position={[0, -0.03, 0]} receiveShadow>
          <planeGeometry args={[span * 6, span * 6]} />
          <shadowMaterial opacity={0.18} />
        </mesh>

        {model.rooms.map((room) => (
          <RoomFloor
            key={room.id}
            room={room}
            toWorld={toWorld}
            elevation={levelElevation.get(room.levelId) ?? 0}
            selected={room.id === selectedRoomId}
            onSelect={mode === 'orbit' ? onSelectRoom : undefined}
            showLabel={showLabels && mode === 'orbit'}
          />
        ))}
        <Walls
          model={model}
          toWorld={toWorld}
          cutHeight={cutHeight}
          levelElevation={levelElevation}
        />
        <Railings model={model} toWorld={toWorld} levelElevation={levelElevation} />

        {mode === 'orbit' ? (
          <OrbitRig span={span} />
        ) : (
          <WalkRig model={model} toWorld={toWorld} bounds={bb} />
        )}
      </Canvas>
      {mode === 'walk' && (
        <div className="absolute bottom-3 left-1/2 flex -translate-x-1/2 flex-col items-center gap-2">
          <button
            id="twin-walk-start"
            type="button"
            className="rounded-md bg-sky-700 px-3 py-1.5 text-sm font-medium text-white shadow hover:bg-sky-800"
          >
            Rundgang starten
          </button>
          <p className="pointer-events-none rounded bg-slate-900/70 px-3 py-1.5 text-xs text-white">
            W/A/S/D bzw. Pfeiltasten zum Gehen, Maus zum Umsehen, Esc zum Beenden
          </p>
        </div>
      )}
    </div>
  );
}

// ---------- Floors & labels ----------

function RoomFloor({
  room,
  toWorld,
  elevation,
  selected,
  onSelect,
  showLabel,
}: {
  room: Room;
  toWorld: ToWorld;
  elevation: number;
  selected: boolean;
  onSelect?: (id: string) => void;
  showLabel: boolean;
}) {
  const geometry = useMemo(() => {
    // Shape lives in the XY plane; after rotating -90° about X, shape y becomes world -z.
    const shape = new THREE.Shape(
      room.polygon.map((p) => {
        const [x, z] = toWorld(p);
        return new THREE.Vector2(x, -z);
      }),
    );
    const g = new THREE.ExtrudeGeometry(shape, { depth: 0.06, bevelEnabled: false });
    return g;
  }, [room.polygon, toWorld]);
  useEffect(() => () => geometry.dispose(), [geometry]);

  const color = useMemo(() => {
    const c = new THREE.Color(ROOM_COLORS[room.type]);
    return selected ? c.clone().lerp(new THREE.Color('#0ea5e9'), 0.45) : c;
  }, [room.type, selected]);
  const [cx, cz] = toWorld(polygonCentroid(room.polygon));
  const [hovered, setHovered] = useState(false);

  return (
    <group position={[0, elevation, 0]}>
      <mesh
        geometry={geometry}
        rotation-x={-Math.PI / 2}
        receiveShadow
        onClick={
          onSelect
            ? (e: ThreeEvent<MouseEvent>) => {
                e.stopPropagation();
                onSelect(room.id);
              }
            : undefined
        }
        onPointerOver={(e) => {
          if (!onSelect) return;
          e.stopPropagation();
          setHovered(true);
        }}
        onPointerOut={() => setHovered(false)}
      >
        <meshStandardMaterial
          color={color}
          roughness={0.85}
          emissive={selected || hovered ? '#0ea5e9' : '#000000'}
          emissiveIntensity={selected ? 0.18 : hovered ? 0.08 : 0}
        />
      </mesh>
      {showLabel && (
        <RoomLabel
          position={[cx, 1.4, cz]}
          title={room.name}
          subtitle={`${formatNum(room.area)} m²`}
          selected={selected}
        />
      )}
    </group>
  );
}

/**
 * Room label as a canvas-texture sprite (no DOM overlay: avoids extra React roots and keeps
 * labels inside the WebGL scene). Drawn on top of walls so labels stay readable.
 */
function RoomLabel({
  position,
  title,
  subtitle,
  selected,
}: {
  position: [number, number, number];
  title: string;
  subtitle: string;
  selected: boolean;
}) {
  const { texture, aspect } = useMemo(() => {
    const scale = 2;
    const font = `600 ${15 * scale}px system-ui, sans-serif`;
    const font2 = `${13 * scale}px system-ui, sans-serif`;
    const measure = document.createElement('canvas').getContext('2d')!;
    measure.font = font;
    const w1 = measure.measureText(title).width;
    measure.font = font2;
    const w2 = measure.measureText(subtitle).width;
    const w = Math.ceil(Math.max(w1, w2) + 16 * scale);
    const h = 44 * scale;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = selected ? 'rgba(3,105,161,0.95)' : 'rgba(255,255,255,0.9)';
    ctx.beginPath();
    ctx.roundRect(0, 0, w, h, 6 * scale);
    ctx.fill();
    ctx.fillStyle = selected ? '#ffffff' : '#0f172a';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = font;
    ctx.fillText(title, w / 2, h * 0.33);
    ctx.font = font2;
    ctx.fillStyle = selected ? '#e0f2fe' : '#334155';
    ctx.fillText(subtitle, w / 2, h * 0.72);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    return { texture, aspect: w / h };
  }, [title, subtitle, selected]);
  useEffect(() => () => texture.dispose(), [texture]);
  const height = 0.75;
  return (
    <sprite position={position} scale={[height * aspect, height, 1]} renderOrder={10}>
      <spriteMaterial
        map={texture}
        depthTest={false}
        depthWrite={false}
        transparent
        toneMapped={false}
      />
    </sprite>
  );
}

// ---------- Walls, openings, glass ----------

interface BoxSpec {
  key: string;
  position: [number, number, number];
  rotationY: number;
  scale: [number, number, number];
}

function Walls({
  model,
  toWorld,
  cutHeight,
  levelElevation,
}: {
  model: FloorPlanModel;
  toWorld: ToWorld;
  cutHeight: number | null;
  levelElevation: Map<string, number>;
}) {
  const { solids, glass, frames } = useMemo(() => {
    const solids: (BoxSpec & { exterior: boolean })[] = [];
    const glass: BoxSpec[] = [];
    const frames: BoxSpec[] = [];
    const levelHeight = new Map(model.levels.map((l) => [l.id, l.height]));
    for (const wall of model.walls) {
      const L = wallLength(wall);
      if (L < 1e-3) continue;
      const elev = levelElevation.get(wall.levelId) ?? 0;
      const H = levelHeight.get(wall.levelId) ?? 2.75;
      const top = cutHeight === null ? H : Math.min(H, cutHeight);
      const [fx, fz] = toWorld(wall.from);
      const [tx, tz] = toWorld(wall.to);
      const ux = (tx - fx) / L;
      const uz = (tz - fz) / L;
      // rotation about +Y that maps local +X onto (ux, 0, uz)
      const rot = Math.atan2(-uz, ux);
      const t = wall.thickness;
      const at = (s: number): [number, number] => [fx + ux * s, fz + uz * s];
      const openings = model.openings.filter((o) => o.wallId === wall.id);
      for (const [i, seg] of wallSegments(wall, openings, H).entries()) {
        const bottom = seg.bottom;
        const segTop = Math.min(seg.top, top);
        if (segTop - bottom < 1e-3) continue;
        // extend wall ends by t/2 so corners close
        const s0 = seg.start === 0 ? -t / 2 : seg.start;
        const s1 = Math.abs(seg.end - L) < 1e-6 ? L + t / 2 : seg.end;
        const [mx, mz] = at((s0 + s1) / 2);
        solids.push({
          key: `${wall.id}-${i}`,
          position: [mx, elev + (bottom + segTop) / 2, mz],
          rotationY: rot,
          scale: [s1 - s0, segTop - bottom, t],
          exterior: wall.exterior,
        });
      }
      for (const o of openings) {
        const [mx, mz] = at(o.offset + o.width / 2);
        if (o.type === 'window') {
          const gTop = Math.min(o.sillHeight + o.height, top);
          if (gTop > o.sillHeight) {
            glass.push({
              key: o.id,
              position: [mx, elev + (o.sillHeight + gTop) / 2, mz],
              rotationY: rot,
              scale: [o.width, gTop - o.sillHeight, 0.03],
            });
            frames.push({
              key: `${o.id}-sill`,
              position: [mx, elev + o.sillHeight + 0.02, mz],
              rotationY: rot,
              scale: [o.width + 0.06, 0.04, t + 0.06],
            });
          }
        } else {
          // threshold strip marks door positions on the floor
          frames.push({
            key: `${o.id}-thr`,
            position: [mx, elev + 0.065, mz],
            rotationY: rot,
            scale: [o.width, 0.01, t],
          });
        }
      }
    }
    return { solids, glass, frames };
  }, [model, toWorld, cutHeight, levelElevation]);

  return (
    <group>
      {solids.map((b) => (
        <mesh
          key={b.key}
          geometry={UNIT_BOX}
          position={b.position}
          rotation-y={b.rotationY}
          scale={b.scale}
          castShadow
          receiveShadow
        >
          <meshStandardMaterial color={b.exterior ? '#f1ede6' : '#fbfaf8'} roughness={0.9} />
        </mesh>
      ))}
      {glass.map((b) => (
        <mesh
          key={b.key}
          geometry={UNIT_BOX}
          position={b.position}
          rotation-y={b.rotationY}
          scale={b.scale}
        >
          <meshPhysicalMaterial
            color="#9fd3f0"
            transparent
            opacity={0.35}
            roughness={0.05}
            metalness={0}
            depthWrite={false}
          />
        </mesh>
      ))}
      {frames.map((b) => (
        <mesh
          key={b.key}
          geometry={UNIT_BOX}
          position={b.position}
          rotation-y={b.rotationY}
          scale={b.scale}
        >
          <meshStandardMaterial color="#8b8178" roughness={0.6} />
        </mesh>
      ))}
    </group>
  );
}

// ---------- Balcony railings ----------

function Railings({
  model,
  toWorld,
  levelElevation,
}: {
  model: FloorPlanModel;
  toWorld: ToWorld;
  levelElevation: Map<string, number>;
}) {
  const parts = useMemo(() => {
    const out: (BoxSpec & { kind: 'rail' | 'post' | 'panel' })[] = [];
    for (const room of model.rooms.filter((r) => r.type === 'Balkon')) {
      const elev = levelElevation.get(room.levelId) ?? 0;
      const walls = model.walls.filter((w) => w.levelId === room.levelId);
      room.polygon.forEach((a, i) => {
        const b = room.polygon[(i + 1) % room.polygon.length]!;
        if (edgeCoveredByWall(a, b, walls)) return;
        const [ax, az] = toWorld(a);
        const [bx, bz] = toWorld(b);
        const len = Math.hypot(bx - ax, bz - az);
        if (len < 0.05) return;
        const rot = Math.atan2(-(bz - az), bx - ax);
        const mid: [number, number] = [(ax + bx) / 2, (az + bz) / 2];
        const key = `${room.id}-${i}`;
        out.push({
          key: `${key}-rail`,
          kind: 'rail',
          position: [mid[0], elev + 1.0, mid[1]],
          rotationY: rot,
          scale: [len, 0.05, 0.06],
        });
        out.push({
          key: `${key}-panel`,
          kind: 'panel',
          position: [mid[0], elev + 0.55, mid[1]],
          rotationY: rot,
          scale: [len, 0.8, 0.02],
        });
        const n = Math.max(1, Math.round(len / 1.2));
        for (let k = 0; k <= n; k++) {
          const f = k / n;
          out.push({
            key: `${key}-p${k}`,
            kind: 'post',
            position: [ax + (bx - ax) * f, elev + 0.5, az + (bz - az) * f],
            rotationY: rot,
            scale: [0.05, 1.0, 0.05],
          });
        }
      });
    }
    return out;
  }, [model, toWorld, levelElevation]);

  return (
    <group>
      {parts.map((p) => (
        <mesh
          key={p.key}
          geometry={UNIT_BOX}
          position={p.position}
          rotation-y={p.rotationY}
          scale={p.scale}
          castShadow={p.kind !== 'panel'}
        >
          {p.kind === 'panel' ? (
            <meshPhysicalMaterial color="#b9dcef" transparent opacity={0.3} depthWrite={false} />
          ) : (
            <meshStandardMaterial color="#475569" metalness={0.4} roughness={0.4} />
          )}
        </mesh>
      ))}
    </group>
  );
}

// ---------- Camera rigs ----------

function OrbitRig({ span }: { span: number }) {
  const camera = useThree((s) => s.camera);
  useEffect(() => {
    camera.position.set(span * 0.3, span * 1.25, span * 0.85);
    camera.lookAt(0, 0, 0);
  }, [camera, span]);
  return (
    <OrbitControls
      makeDefault
      target={[0, 0, 0]}
      enableDamping
      maxPolarAngle={Math.PI / 2 - 0.05}
      minDistance={2}
      maxDistance={span * 4}
    />
  );
}

function WalkRig({
  model,
  toWorld,
  bounds,
}: {
  model: FloorPlanModel;
  toWorld: ToWorld;
  bounds: ReturnType<typeof boundingBox>;
}) {
  const camera = useThree((s) => s.camera);
  const keys = useRef(new Set<string>());

  useEffect(() => {
    const start =
      model.rooms.find((r) => r.type === 'Flur') ??
      model.rooms.find((r) => r.type !== 'Balkon') ??
      model.rooms[0];
    const [x, z] = start ? toWorld(polygonCentroid(start.polygon)) : [0, 0];
    const elev = model.levels.find((l) => l.id === start?.levelId)?.elevation ?? 0;
    camera.position.set(x, elev + EYE_HEIGHT, z);
    camera.lookAt(x, elev + EYE_HEIGHT - 0.2, z + 1);
  }, [camera, model, toWorld]);

  useEffect(() => {
    const down = (e: KeyboardEvent) => keys.current.add(e.code);
    const up = (e: KeyboardEvent) => keys.current.delete(e.code);
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, []);

  const fwd = useMemo(() => new THREE.Vector3(), []);
  const right = useMemo(() => new THREE.Vector3(), []);
  useFrame((_, dt) => {
    const k = keys.current;
    const f =
      (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    const r =
      (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) -
      (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    if (!f && !r) return;
    camera.getWorldDirection(fwd);
    fwd.y = 0;
    fwd.normalize();
    right.crossVectors(fwd, camera.up).normalize();
    const speed = 1.6 * Math.min(dt, 0.1);
    camera.position.addScaledVector(fwd, f * speed).addScaledVector(right, r * speed);
    const hx = bounds.width / 2 + 1;
    const hz = bounds.depth / 2 + 1;
    camera.position.x = Math.max(-hx, Math.min(hx, camera.position.x));
    camera.position.z = Math.max(-hz, Math.min(hz, camera.position.z));
  });

  return <PointerLockControls makeDefault selector="#twin-walk-start" />;
}
