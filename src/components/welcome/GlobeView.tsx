import { useEffect, useMemo, useRef, useState } from 'react';

export interface GlobeMarker {
  label: string;
  color: string;
  lat: number;
  lon: number;
}

interface SubGraphNodeDef {
  id: string;
  title: string;
  angle: number;
  dist: number;
  weight: number;
}

interface SubGraphDef {
  nodes: SubGraphNodeDef[];
  crossLinks: ReadonlyArray<readonly [number, number]>;
}

export const GLOBE_MARKERS: readonly GlobeMarker[] = [
  { label: 'Local-First', color: '#8ad39a', lat: 36, lon: 18 },
  { label: 'Cloud Sync', color: '#f76f53', lat: 16, lon: 68 },
  { label: 'Quick Note', color: '#f7c96e', lat: -8, lon: 28 },
  { label: 'Privacy', color: '#7dd3fc', lat: 20, lon: -56 },
  { label: 'Agenda', color: '#b497ff', lat: -14, lon: 92 },
  { label: 'Markdown', color: '#5eead4', lat: -26, lon: -38 },
  { label: 'Calm Focus', color: '#f472b6', lat: -36, lon: 148 },
];

const MARKER_ORBITS: ReadonlyArray<{
  axis: readonly [number, number, number];
  speed: number;
  precessFreq: number;
  precessAmp: number;
}> = [
  { axis: [0.22, 0.94, 0.26], speed: 0.22, precessFreq: 0.36, precessAmp: 0.22 },
  { axis: [-0.38, 0.78, 0.5], speed: -0.25, precessFreq: 0.44, precessAmp: 0.26 },
  { axis: [0.46, 0.68, -0.57], speed: 0.19, precessFreq: 0.32, precessAmp: 0.2 },
  { axis: [-0.52, 0.82, -0.22], speed: 0.24, precessFreq: 0.42, precessAmp: 0.24 },
  { axis: [0.18, 0.64, -0.75], speed: -0.2, precessFreq: 0.38, precessAmp: 0.22 },
  { axis: [-0.28, 0.88, -0.38], speed: 0.23, precessFreq: 0.46, precessAmp: 0.24 },
  { axis: [0.58, 0.72, 0.38], speed: -0.18, precessFreq: 0.34, precessAmp: 0.18 },
];

const MARKER_GRAPHS: readonly SubGraphDef[] = [
  // 0: Local-First
  {
    nodes: [
      { id: 'instant', title: 'Instant Boot', angle: -2.4, dist: 84, weight: 1.2 },
      { id: 'drafts', title: 'Draft Recovery', angle: -1.15, dist: 96, weight: 1.0 },
      { id: 'offline', title: 'Offline Ready', angle: -0.15, dist: 88, weight: 1.15 },
      { id: 'storage', title: 'Local Cache', angle: 1.05, dist: 92, weight: 0.95 },
      { id: 'speed', title: 'Zero Latency', angle: 2.2, dist: 86, weight: 1.05 },
      { id: 'export', title: 'JSON & .md Export', angle: 3.05, dist: 102, weight: 0.9 },
    ],
    crossLinks: [
      [0, 1],
      [1, 2],
      [2, 3],
      [3, 4],
      [4, 5],
      [5, 0],
    ],
  },
  // 1: Cloud Sync
  {
    nodes: [
      { id: 'supabase', title: 'Supabase Postgres', angle: -2.5, dist: 92, weight: 1.25 },
      { id: 'realtime', title: 'Realtime Push', angle: -1.3, dist: 86, weight: 1.15 },
      { id: 'merge', title: 'Conflict Merge', angle: -0.2, dist: 98, weight: 1.1 },
      { id: 'rls', title: 'Row-Level Auth', angle: 0.9, dist: 88, weight: 1.0 },
      { id: 'tasks', title: 'Tasks & Agenda', angle: 2.0, dist: 94, weight: 0.95 },
      { id: 'devices', title: 'Multi-Device', angle: 2.95, dist: 84, weight: 1.05 },
    ],
    crossLinks: [
      [0, 1],
      [1, 2],
      [0, 3],
      [3, 4],
      [4, 5],
      [2, 5],
    ],
  },
  // 2: Quick Note
  {
    nodes: [
      { id: 'scratch', title: 'Scratch Pad', angle: -2.35, dist: 84, weight: 1.2 },
      { id: 'pins', title: 'Pinned Notes', angle: -1.1, dist: 92, weight: 1.0 },
      { id: 'search', title: '⌘K Search', angle: 0.05, dist: 90, weight: 1.15 },
      { id: 'tags', title: 'Tag Filters', angle: 1.15, dist: 88, weight: 0.95 },
      { id: 'folders', title: 'Nested Folders', angle: 2.3, dist: 96, weight: 1.05 },
    ],
    crossLinks: [
      [0, 1],
      [1, 2],
      [2, 3],
      [3, 4],
      [4, 0],
    ],
  },
  // 3: Privacy
  {
    nodes: [
      { id: 'ownership', title: 'User Ownership', angle: -2.45, dist: 92, weight: 1.2 },
      { id: 'rls', title: 'Scoped Policies', angle: -1.2, dist: 88, weight: 1.1 },
      { id: 'notrack', title: 'Zero Tracking', angle: 0.0, dist: 84, weight: 1.05 },
      { id: 'transit', title: 'Encrypted Sync', angle: 1.25, dist: 96, weight: 1.0 },
      { id: 'portable', title: 'Open Portability', angle: 2.45, dist: 88, weight: 0.95 },
    ],
    crossLinks: [
      [0, 1],
      [1, 3],
      [2, 3],
      [2, 4],
      [0, 4],
    ],
  },
  // 4: Agenda
  {
    nodes: [
      { id: 'blocks', title: 'Time Blocking', angle: -2.55, dist: 90, weight: 1.2 },
      { id: 'wheel', title: 'Kinetic Wheel', angle: -1.3, dist: 94, weight: 1.05 },
      { id: 'priority', title: 'Priority Levels', angle: -0.15, dist: 84, weight: 1.1 },
      { id: 'week', title: 'Week Strip', angle: 1.0, dist: 92, weight: 0.95 },
      { id: 'checklist', title: 'Daily Tasks', angle: 2.2, dist: 88, weight: 1.05 },
    ],
    crossLinks: [
      [0, 1],
      [0, 2],
      [2, 4],
      [3, 4],
      [1, 3],
    ],
  },
  // 5: Markdown
  {
    nodes: [
      { id: 'live', title: 'Live Preview', angle: -2.6, dist: 88, weight: 1.2 },
      { id: 'split', title: 'Split Editor', angle: -1.4, dist: 96, weight: 1.1 },
      { id: 'slash', title: '/Templates', angle: -0.25, dist: 86, weight: 1.15 },
      { id: 'code', title: 'Code & Tables', angle: 0.85, dist: 94, weight: 1.0 },
      { id: 'pairs', title: 'Auto-Pairs', angle: 1.95, dist: 84, weight: 0.95 },
      { id: 'shortcuts', title: 'Key Shortcuts', angle: 2.9, dist: 98, weight: 1.0 },
    ],
    crossLinks: [
      [0, 1],
      [1, 2],
      [2, 3],
      [3, 4],
      [4, 5],
      [5, 0],
      [0, 2],
    ],
  },
  // 6: Calm Focus
  {
    nodes: [
      { id: 'oled', title: 'OLED Theme', angle: -2.4, dist: 88, weight: 1.15 },
      { id: 'zen', title: 'Read Mode', angle: -1.15, dist: 90, weight: 1.1 },
      { id: 'docks', title: 'Custom Docks', angle: 0.05, dist: 96, weight: 1.0 },
      { id: 'overview', title: 'Overview Grid', angle: 1.25, dist: 86, weight: 1.1 },
      { id: 'type', title: 'Clean Hierarchy', angle: 2.45, dist: 92, weight: 0.95 },
    ],
    crossLinks: [
      [0, 1],
      [1, 3],
      [2, 3],
      [3, 4],
      [4, 0],
    ],
  },
];

export const GLOBE_DOT_COUNT = 1050;
export const GLOBE_SIZE = 300;
const CANVAS_PAD = 76;
const TRAIL_MAX_POINTS = 18;

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

interface RippleState {
  origin: Vec3;
  progress: number;
  strength: number;
}

interface DynamicMarkerState {
  pos: Vec3;
  trail: Vec3[];
  speedFactor: number;
}

const ARC_LINKS: ReadonlyArray<readonly [number, number]> = [
  [0, 1],
  [1, 2],
  [2, 5],
  [5, 3],
  [3, 0],
  [1, 4],
  [4, 6],
];

function fibonacciPoints(n: number): Vec3[] {
  const pts: Vec3[] = [];
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) {
    const y = 1 - (i / (n - 1)) * 2;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = golden * i;
    pts.push({ x: Math.cos(theta) * r, y, z: Math.sin(theta) * r });
  }
  return pts;
}

function latLonToVec(lat: number, lon: number): Vec3 {
  const la = (lat * Math.PI) / 180;
  const lo = (lon * Math.PI) / 180;
  return { x: Math.cos(la) * Math.sin(lo), y: Math.sin(la), z: Math.cos(la) * Math.cos(lo) };
}

function vecToLatLon(v: Vec3): { lat: number; lon: number } {
  const lat = (Math.asin(clamp(v.y, -1, 1)) * 180) / Math.PI;
  const lon = (Math.atan2(v.x, v.z) * 180) / Math.PI;
  return { lat, lon };
}

function rotatePoint(p: Vec3, lonDeg: number, tiltDeg: number): Vec3 {
  const lo = (lonDeg * Math.PI) / 180;
  const ti = (tiltDeg * Math.PI) / 180;
  const cosLo = Math.cos(lo);
  const sinLo = Math.sin(lo);
  const cosTi = Math.cos(ti);
  const sinTi = Math.sin(ti);
  const x1 = p.x * cosLo + p.z * sinLo;
  const z1 = -p.x * sinLo + p.z * cosLo;
  const y2 = p.y * cosTi - z1 * sinTi;
  const z2 = p.y * sinTi + z1 * cosTi;
  return { x: x1, y: y2, z: z2 };
}

function normalizeVec(v: Vec3): Vec3 {
  const len = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

/** Rodrigues' rotation around an arbitrary unit axis. */
function rotateAroundAxis(v: Vec3, axis: Vec3, angleRad: number): Vec3 {
  const cosA = Math.cos(angleRad);
  const sinA = Math.sin(angleRad);
  const dot = axis.x * v.x + axis.y * v.y + axis.z * v.z;
  const cx = axis.y * v.z - axis.z * v.y;
  const cy = axis.z * v.x - axis.x * v.z;
  const cz = axis.x * v.y - axis.y * v.x;
  return normalizeVec({
    x: v.x * cosA + cx * sinA + axis.x * dot * (1 - cosA),
    y: v.y * cosA + cy * sinA + axis.y * dot * (1 - cosA),
    z: v.z * cosA + cz * sinA + axis.z * dot * (1 - cosA),
  });
}

function slerpPoints(a: Vec3, b: Vec3, steps: number, maxLift: number): Vec3[] {
  const dot = Math.max(-1, Math.min(1, a.x * b.x + a.y * b.y + a.z * b.z));
  const omega = Math.acos(dot);
  const out: Vec3[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    let pt: Vec3;
    if (omega < 0.001) {
      pt = normalizeVec({
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
        z: a.z + (b.z - a.z) * t,
      });
    } else {
      const sinO = Math.sin(omega);
      const wa = Math.sin((1 - t) * omega) / sinO;
      const wb = Math.sin(t * omega) / sinO;
      pt = {
        x: a.x * wa + b.x * wb,
        y: a.y * wa + b.y * wb,
        z: a.z * wa + b.z * wb,
      };
    }
    const lift = 1 + maxLift * Math.sin(Math.PI * t);
    out.push({ x: pt.x * lift, y: pt.y * lift, z: pt.z * lift });
  }
  return out;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const n = parseInt(clean.length === 3 ? clean.replace(/(.)/g, '$1$1') : clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function easeOutCubic(t: number): number {
  const x = clamp(t, 0, 1);
  return 1 - Math.pow(1 - x, 3);
}

function dampAlpha(ratePerSec: number, dt: number): number {
  return 1 - Math.exp(-ratePerSec * dt);
}

export function GlobeView({
  size = GLOBE_SIZE,
  variant = 'editorial',
}: {
  size?: number;
  variant?: 'dark' | 'editorial';
}) {
  const isEditorial = variant === 'editorial';
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const markerRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const [draggingUi, setDraggingUi] = useState(false);
  const [activeGraphMarker, setActiveGraphMarker] = useState<number | null>(null);

  const sizeScale = size / 244;
  const canvasPad = Math.round(CANVAS_PAD * sizeScale);
  const graphRadius = Math.round(175 * sizeScale);

  const lonRef = useRef(-18);
  const tiltRef = useRef(16);
  const velLonRef = useRef(0);
  const velTiltRef = useRef(0);
  const targetLonRef = useRef<number | null>(null);
  const targetTiltRef = useRef<number | null>(null);

  const activeGraphIdxRef = useRef<number | null>(null);
  const renderingGraphIdxRef = useRef<number | null>(null);
  const graphBlendRef = useRef(0);
  const zoomRef = useRef(1);
  const camOffsetRef = useRef({ x: 0, y: 0 });
  const hoveredSubNodeRef = useRef<number | null>(null);
  const pointerCanvasPosRef = useRef<{ x: number; y: number } | null>(null);
  const graphOpenedAtRef = useRef(0);
  const graphHubPosRef = useRef<{ x: number; y: number; r: number }>({
    x: size / 2 + canvasPad,
    y: size / 2 + canvasPad,
    r: graphRadius,
  });

  const whizBoostRef = useRef(1);
  const rippleRef = useRef<RippleState | null>(null);
  const burstRef = useRef(0);
  const burstVelRef = useRef(0);

  const dragRef = useRef({
    active: false,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
    lastTime: 0,
    moved: false,
  });

  const radius = size / 2;
  const canvasCssSize = size + canvasPad * 2;
  const center = canvasCssSize / 2;

  const baseDots = useMemo(() => fibonacciPoints(GLOBE_DOT_COUNT), []);
  const initialMarkerVecs = useMemo(
    () => GLOBE_MARKERS.map((m) => latLonToVec(m.lat, m.lon)),
    []
  );
  const orbitAxes = useMemo(
    () => MARKER_ORBITS.map((o) => normalizeVec({ x: o.axis[0], y: o.axis[1], z: o.axis[2] })),
    []
  );
  const markerStatesRef = useRef<DynamicMarkerState[]>(
    initialMarkerVecs.map((pos) => ({
      pos: { ...pos },
      trail: [{ ...pos }],
      speedFactor: 1,
    }))
  );

  const graticule = useMemo(() => {
    const rings: Vec3[][] = [];
    for (const lat of [-36, 0, 36]) {
      const la = (lat * Math.PI) / 180;
      const cosLa = Math.cos(la);
      const sinLa = Math.sin(la);
      const pts: Vec3[] = [];
      for (let step = 0; step <= 64; step++) {
        const lo = (step / 64) * Math.PI * 2;
        pts.push({ x: cosLa * Math.sin(lo), y: sinLa, z: cosLa * Math.cos(lo) });
      }
      rings.push(pts);
    }
    for (let m = 0; m < 6; m++) {
      const lo = (m / 6) * Math.PI;
      const sinLo = Math.sin(lo);
      const cosLo = Math.cos(lo);
      const pts: Vec3[] = [];
      for (let step = 0; step <= 64; step++) {
        const la = (step / 64) * Math.PI * 2;
        pts.push({
          x: Math.cos(la) * sinLo,
          y: Math.sin(la),
          z: Math.cos(la) * cosLo,
        });
      }
      rings.push(pts);
    }
    return rings;
  }, []);

  const orbitalRing = useMemo(() => {
    const pts: Vec3[] = [];
    const inc = (24 * Math.PI) / 180;
    const roll = (-14 * Math.PI) / 180;
    const cosInc = Math.cos(inc);
    const sinInc = Math.sin(inc);
    const cosRoll = Math.cos(roll);
    const sinRoll = Math.sin(roll);
    for (let i = 0; i <= 96; i++) {
      const a = (i / 96) * Math.PI * 2;
      const x0 = Math.cos(a) * 1.18;
      const z0 = Math.sin(a) * 1.18;
      const y1 = -z0 * sinInc;
      const z1 = z0 * cosInc;
      const x2 = x0 * cosRoll - y1 * sinRoll;
      const y2 = x0 * sinRoll + y1 * cosRoll;
      pts.push({ x: x2, y: y2, z: z1 });
    }
    return pts;
  }, []);

  const activateGraphForMarker = (idx: number) => {
    if (dragRef.current.active) return;
    if (activeGraphIdxRef.current !== idx) {
      activeGraphIdxRef.current = idx;
      renderingGraphIdxRef.current = idx;
      graphOpenedAtRef.current = performance.now();

      const livePos = markerStatesRef.current[idx]?.pos ?? initialMarkerVecs[idx]!;
      const qCur = rotatePoint(livePos, lonRef.current, tiltRef.current);
      const effR = radius * (1 + burstRef.current) * zoomRef.current;
      const cxCur = center + camOffsetRef.current.x;
      const cyCur = center + camOffsetRef.current.y;
      graphHubPosRef.current = {
        x: cxCur + qCur.x * effR,
        y: cyCur - qCur.y * effR,
        r: graphRadius,
      };

      setActiveGraphMarker(idx);
      const { lat, lon } = vecToLatLon(livePos);
      targetLonRef.current = -lon;
      targetTiltRef.current = clamp(lat * 0.72, -32, 32);
      velLonRef.current = 0;
      velTiltRef.current = 0;
      triggerRipple(livePos, 0.05, 1.0);
    }
  };

  const clearActiveGraph = () => {
    if (activeGraphIdxRef.current !== null) {
      activeGraphIdxRef.current = null;
      hoveredSubNodeRef.current = null;
      targetLonRef.current = null;
      targetTiltRef.current = null;
      setActiveGraphMarker(null);
    }
  };

  const triggerRipple = (origin: Vec3, impulse = 0.065, boost = 1.85) => {
    rippleRef.current = { origin: normalizeVec(origin), progress: 0, strength: 1 };
    burstVelRef.current += impulse;
    whizBoostRef.current = Math.max(whizBoostRef.current, boost);
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && activeGraphIdxRef.current !== null) {
        clearActiveGraph();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let raf = 0;
    let lastTs = performance.now();
    let elapsed = 0;
    let trailSampleAccum = 0;

    const syncCanvasDpr = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      const targetW = Math.round(canvasCssSize * dpr);
      const targetH = Math.round(canvasCssSize * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const drawFrame = (now: number) => {
      raf = requestAnimationFrame(drawFrame);
      const rawDt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;
      const frameScale = rawDt * 60;
      if (!reducedMotion) {
        elapsed += rawDt;
      }

      const activeIdx = activeGraphIdxRef.current;
      const targetBlend = activeIdx !== null ? 1 : 0;
      const blendRate = activeIdx !== null ? 4.2 : 3.4;
      graphBlendRef.current +=
        (targetBlend - graphBlendRef.current) * dampAlpha(blendRate, rawDt);
      if (Math.abs(targetBlend - graphBlendRef.current) < 0.0015) {
        graphBlendRef.current = targetBlend;
        if (targetBlend === 0) {
          renderingGraphIdxRef.current = null;
        }
      }
      const gBlend = graphBlendRef.current;
      const renderGraphIdx = activeIdx ?? renderingGraphIdxRef.current;

      // Whiz energy boost decays gently back to cruising speed 1.0
      whizBoostRef.current += (1 - whizBoostRef.current) * dampAlpha(1.4, rawDt);

      // Integrate main points gliding across the spherical surface
      if (!reducedMotion) {
        trailSampleAccum += rawDt;
        const shouldSampleTrail = trailSampleAccum >= 0.024;
        if (shouldSampleTrail) trailSampleAccum = 0;

        for (let i = 0; i < markerStatesRef.current.length; i++) {
          const st = markerStatesRef.current[i]!;
          const orbit = MARKER_ORBITS[i]!;
          const axis = orbitAxes[i]!;
          const targetSpeed = activeIdx === i ? 0 : activeIdx !== null ? 0.24 : 1.0;
          const speedRate = activeIdx === i ? 3.8 : 2.6;
          st.speedFactor += (targetSpeed - st.speedFactor) * dampAlpha(speedRate, rawDt);

          if (st.speedFactor > 0.004) {
            // Gentle harmonic axis precession so each point carves smooth arcs across latitudes
            const wobble = Math.sin(elapsed * orbit.precessFreq + i * 1.4) * orbit.precessAmp;
            const liveAxis = normalizeVec({
              x: axis.x + wobble * 0.45,
              y: axis.y,
              z: axis.z - wobble * 0.45,
            });
            const angleStep = orbit.speed * st.speedFactor * whizBoostRef.current * rawDt;
            st.pos = rotateAroundAxis(st.pos, liveAxis, angleStep);

            if (shouldSampleTrail) {
              st.trail.push({ ...st.pos });
              if (st.trail.length > TRAIL_MAX_POINTS) {
                st.trail.shift();
              }
            }
          } else if (shouldSampleTrail && st.trail.length > 1) {
            // Gently retract tail when hovered point locks into graph
            st.trail.shift();
          }
        }
      }

      // Smooth camera zoom & focus pan
      const targetZoom = activeIdx !== null ? 1.36 : 1.0;
      const zoomRate = activeIdx !== null ? 4.0 : 3.4;
      zoomRef.current += (targetZoom - zoomRef.current) * dampAlpha(zoomRate, rawDt);
      const zoom = zoomRef.current;

      // Globe rotation physics
      if (!dragRef.current.active) {
        if (targetLonRef.current !== null && targetTiltRef.current !== null) {
          const dLon = ((targetLonRef.current - lonRef.current + 540) % 360) - 180;
          const dTilt = targetTiltRef.current - tiltRef.current;
          const camTurnAlpha = dampAlpha(3.8, rawDt);
          lonRef.current += dLon * camTurnAlpha;
          tiltRef.current += dTilt * camTurnAlpha;
          if (activeIdx === null && Math.abs(dLon) < 0.25 && Math.abs(dTilt) < 0.25) {
            targetLonRef.current = null;
            targetTiltRef.current = null;
          }
        } else {
          lonRef.current += velLonRef.current * frameScale;
          tiltRef.current = clamp(tiltRef.current + velTiltRef.current * frameScale, -44, 44);
          const damping = Math.pow(0.94, frameScale);
          velLonRef.current *= damping;
          velTiltRef.current *= damping;

          if (!reducedMotion) {
            lonRef.current += 0.085 * frameScale;
          }
        }
      }

      // Harmonic radial spring for click burst
      const springForce = -0.11 * burstRef.current;
      burstVelRef.current =
        (burstVelRef.current + springForce * frameScale) * Math.pow(0.86, frameScale);
      burstRef.current += burstVelRef.current * frameScale;
      if (Math.abs(burstRef.current) < 0.0005 && Math.abs(burstVelRef.current) < 0.0005) {
        burstRef.current = 0;
        burstVelRef.current = 0;
      }

      if (rippleRef.current) {
        rippleRef.current.progress += rawDt * 1.65;
        rippleRef.current.strength = Math.max(0, 1 - rippleRef.current.progress / Math.PI);
        if (rippleRef.current.progress >= Math.PI) {
          rippleRef.current = null;
        }
      }

      const lon = lonRef.current;
      const tilt = tiltRef.current;
      const burstScale = 1 + burstRef.current;
      const effRadius = radius * burstScale * zoom;

      let desiredCamX = 0;
      let desiredCamY = 0;
      if (activeIdx !== null) {
        const focusPos = markerStatesRef.current[activeIdx]!.pos;
        const qFocus = rotatePoint(focusPos, lon, tilt);
        desiredCamX = -qFocus.x * effRadius * 0.42;
        desiredCamY = qFocus.y * effRadius * 0.42;
      }
      const panAlpha = dampAlpha(4.4, rawDt);
      camOffsetRef.current.x += (desiredCamX - camOffsetRef.current.x) * panAlpha;
      camOffsetRef.current.y += (desiredCamY - camOffsetRef.current.y) * panAlpha;

      const cx = center + camOffsetRef.current.x;
      const cy = center + camOffsetRef.current.y;

      syncCanvasDpr();
      ctx.clearRect(0, 0, canvasCssSize, canvasCssSize);

      const sphereFade = 1 - gBlend * 0.62;
      const inkRgb = isEditorial ? '26, 26, 26' : '255, 255, 255';

      // 1. Subtle outer atmosphere glow
      const outerHalo = ctx.createRadialGradient(
        cx - effRadius * 0.28,
        cy - effRadius * 0.28,
        effRadius * 0.35,
        cx,
        cy,
        effRadius * 1.24
      );
      outerHalo.addColorStop(
        0,
        `rgba(${inkRgb}, ${((isEditorial ? 0.03 : 0.045) * sphereFade).toFixed(3)})`
      );
      outerHalo.addColorStop(
        0.68,
        `rgba(247, 111, 83, ${((isEditorial ? 0.055 : 0.035) * sphereFade).toFixed(3)})`
      );
      outerHalo.addColorStop(
        0.88,
        `rgba(${inkRgb}, ${((isEditorial ? 0.015 : 0.02) * sphereFade).toFixed(3)})`
      );
      outerHalo.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = outerHalo;
      ctx.beginPath();
      ctx.arc(cx, cy, effRadius * 1.24, 0, Math.PI * 2);
      ctx.fill();

      // 2. Sphere volume + rim
      const sphereBody = ctx.createRadialGradient(
        cx - effRadius * 0.34,
        cy - effRadius * 0.34,
        effRadius * 0.08,
        cx,
        cy,
        effRadius
      );
      if (isEditorial) {
        sphereBody.addColorStop(0, `rgba(255, 255, 255, ${(0.72 * sphereFade).toFixed(3)})`);
        sphereBody.addColorStop(0.58, `rgba(248, 247, 244, ${(0.55 * sphereFade).toFixed(3)})`);
        sphereBody.addColorStop(0.92, `rgba(26, 26, 26, ${(0.04 * sphereFade).toFixed(3)})`);
        sphereBody.addColorStop(1, `rgba(26, 26, 26, ${(0.12 * sphereFade).toFixed(3)})`);
      } else {
        sphereBody.addColorStop(0, `rgba(255, 255, 255, ${(0.06 * sphereFade).toFixed(3)})`);
        sphereBody.addColorStop(0.55, `rgba(18, 18, 22, ${(0.35 * sphereFade).toFixed(3)})`);
        sphereBody.addColorStop(0.9, `rgba(255, 255, 255, ${(0.03 * sphereFade).toFixed(3)})`);
        sphereBody.addColorStop(1, `rgba(255, 255, 255, ${(0.14 * sphereFade).toFixed(3)})`);
      }
      ctx.fillStyle = sphereBody;
      ctx.beginPath();
      ctx.arc(cx, cy, effRadius, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = isEditorial
        ? `rgba(26, 26, 26, ${(0.65 * sphereFade).toFixed(3)})`
        : `rgba(255, 255, 255, ${(0.14 * sphereFade).toFixed(3)})`;
      ctx.lineWidth = isEditorial ? 1.35 : 1;
      ctx.beginPath();
      ctx.arc(cx, cy, effRadius, 0, Math.PI * 2);
      ctx.stroke();

      // 3. Back half of external tilted orbital ring
      const ringRotated = orbitalRing.map((p) => {
        const r = rotatePoint(p, lon * 0.25, tilt * 0.65);
        return { x: cx + r.x * effRadius, y: cy - r.y * effRadius, z: r.z };
      });
      ctx.lineWidth = 0.85;
      for (let i = 0; i < ringRotated.length - 1; i++) {
        const a = ringRotated[i]!;
        const b = ringRotated[i + 1]!;
        if (a.z < 0 && b.z < 0) {
          ctx.strokeStyle = `rgba(${inkRgb}, ${((isEditorial ? 0.14 : 0.065) * sphereFade).toFixed(3)})`;
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();
        }
      }

      // 4. Delicate wireframe graticule
      ctx.lineWidth = 0.7;
      for (const ring of graticule) {
        for (let i = 0; i < ring.length - 1; i++) {
          const p1 = rotatePoint(ring[i]!, lon, tilt);
          const p2 = rotatePoint(ring[i + 1]!, lon, tilt);
          const avgZ = (p1.z + p2.z) * 0.5;
          const alpha =
            (avgZ > 0
              ? (isEditorial ? 0.07 : 0.03) + avgZ * (isEditorial ? 0.11 : 0.055)
              : isEditorial
                ? 0.035
                : 0.015) * sphereFade;
          ctx.strokeStyle = `rgba(${inkRgb}, ${alpha.toFixed(3)})`;
          ctx.beginPath();
          ctx.moveTo(cx + p1.x * effRadius, cy - p1.y * effRadius);
          ctx.lineTo(cx + p2.x * effRadius, cy - p2.y * effRadius);
          ctx.stroke();
        }
      }

      // 5. Dynamic geodesic arcs connecting the whizzing main points in real time
      ARC_LINKS.forEach(([ai, bi], arcIdx) => {
        const posA = markerStatesRef.current[ai]!.pos;
        const posB = markerStatesRef.current[bi]!.pos;
        const curve = slerpPoints(posA, posB, 18, 0.075);
        const isHighlighted =
          renderGraphIdx !== null && (ai === renderGraphIdx || bi === renderGraphIdx);
        const pulseT = (elapsed * 0.22 + arcIdx * 0.21) % 1;

        for (let i = 0; i < curve.length - 1; i++) {
          const p1 = rotatePoint(curve[i]!, lon, tilt);
          const p2 = rotatePoint(curve[i + 1]!, lon, tilt);
          const avgZ = (p1.z + p2.z) * 0.5;
          if (avgZ < -0.15 && !isHighlighted) continue;
          const vis = clamp((avgZ + 0.15) / 1.15, 0, 1);
          const segT = i / (curve.length - 1);
          const pulseDist = Math.abs(segT - pulseT);
          const pulseGlow = pulseDist < 0.14 ? (1 - pulseDist / 0.14) * 0.42 : 0;

          const baseAlpha = isHighlighted ? 0.42 : isEditorial ? 0.18 : 0.13;
          const alpha = clamp(
            vis * (baseAlpha + pulseGlow) * (1 - gBlend * 0.55),
            0.02,
            0.72
          );
          ctx.strokeStyle =
            isHighlighted || pulseGlow > 0.15
              ? `rgba(247, 111, 83, ${alpha.toFixed(3)})`
              : `rgba(${inkRgb}, ${alpha.toFixed(3)})`;
          ctx.lineWidth = isHighlighted ? 1.25 : 0.85;
          ctx.beginPath();
          ctx.moveTo(cx + p1.x * effRadius, cy - p1.y * effRadius);
          ctx.lineTo(cx + p2.x * effRadius, cy - p2.y * effRadius);
          ctx.stroke();
        }
      });

      // 6. Dual-hemisphere Fibonacci dot lattice (spreads smoothly away from hovered graph node)
      const ripple = rippleRef.current;
      const spreadOrigin =
        renderGraphIdx !== null && gBlend > 0.005
          ? markerStatesRef.current[renderGraphIdx]!.pos
          : null;
      const backDots: Array<{ x: number; y: number; r: number; a: number }> = [];
      const frontDots: Array<{
        x: number;
        y: number;
        r: number;
        a: number;
        warm: number;
      }> = [];

      const lx = -0.45;
      const ly = 0.52;
      const lz = 0.72;

      for (let i = 0; i < baseDots.length; i++) {
        let bp = baseDots[i]!;
        let scale = 1;
        let warm = 0;

        if (spreadOrigin && gBlend > 0.005) {
          const dotSpread = clamp(
            bp.x * spreadOrigin.x + bp.y * spreadOrigin.y + bp.z * spreadOrigin.z,
            -1,
            1
          );
          const ang = Math.acos(dotSpread);
          if (ang < 1.08) {
            const push = (1 - ang / 1.08) * gBlend * 0.38;
            bp = normalizeVec({
              x: bp.x + (bp.x - spreadOrigin.x) * push,
              y: bp.y + (bp.y - spreadOrigin.y) * push,
              z: bp.z + (bp.z - spreadOrigin.z) * push,
            });
            scale += push * 0.28;
          }
        }

        if (ripple) {
          const dot = clamp(
            bp.x * ripple.origin.x + bp.y * ripple.origin.y + bp.z * ripple.origin.z,
            -1,
            1
          );
          const ang = Math.acos(dot);
          const waveDist = Math.abs(ang - ripple.progress);
          if (waveDist < 0.42) {
            const intensity = (1 - waveDist / 0.42) * ripple.strength;
            scale += intensity * 0.075;
            warm = intensity;
          }
        }

        const q = rotatePoint(bp, lon, tilt);
        const px = cx + q.x * effRadius * scale;
        const py = cy - q.y * effRadius * scale;

        if (q.z <= 0) {
          const backAlpha = (0.04 + (q.z + 1) * 0.085) * sphereFade;
          backDots.push({ x: px, y: py, r: 0.78, a: backAlpha });
        } else {
          const keyDot = clamp(q.x * lx + q.y * ly + q.z * lz, 0, 1);
          const alpha =
            clamp(0.16 + q.z * 0.56 + keyDot * 0.26 + warm * 0.25, 0.14, 0.98) *
            (1 - gBlend * 0.58);
          const dotR = 0.85 + q.z * 0.65 + warm * 0.45;
          frontDots.push({ x: px, y: py, r: dotR, a: alpha, warm });
        }
      }

      for (let i = 0; i < backDots.length; i++) {
        const d = backDots[i]!;
        ctx.fillStyle = isEditorial
          ? `rgba(26, 26, 26, ${(d.a * 0.95).toFixed(3)})`
          : `rgba(195, 202, 214, ${d.a.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
        ctx.fill();
      }

      for (let i = 0; i < frontDots.length; i++) {
        const d = frontDots[i]!;
        if (d.warm > 0.08) {
          const w = clamp(d.warm, 0, 1);
          if (isEditorial) {
            const rCol = Math.round(26 + (247 - 26) * w);
            const gCol = Math.round(26 + (111 - 26) * w);
            const bCol = Math.round(26 + (83 - 26) * w);
            ctx.fillStyle = `rgba(${rCol}, ${gCol}, ${bCol}, ${d.a.toFixed(3)})`;
          } else {
            const rCol = Math.round(238 + (247 - 238) * w);
            const gCol = Math.round(238 + (111 - 238) * w);
            const bCol = Math.round(240 + (83 - 240) * w);
            ctx.fillStyle = `rgba(${rCol}, ${gCol}, ${bCol}, ${d.a.toFixed(3)})`;
          }
        } else {
          ctx.fillStyle = isEditorial
            ? `rgba(26, 26, 26, ${(d.a * 0.78).toFixed(3)})`
            : `rgba(242, 242, 244, ${d.a.toFixed(3)})`;
        }
        ctx.beginPath();
        ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // 7. Front half of external orbital ring + traveling spark
      for (let i = 0; i < ringRotated.length - 1; i++) {
        const a = ringRotated[i]!;
        const b = ringRotated[i + 1]!;
        if (a.z >= 0 || b.z >= 0) {
          const vis = clamp((a.z + b.z) * 0.5 + 0.15, 0, 1);
          ctx.strokeStyle = `rgba(${inkRgb}, ${(((isEditorial ? 0.16 : 0.08) + vis * (isEditorial ? 0.24 : 0.14)) * sphereFade).toFixed(3)})`;
          ctx.lineWidth = 0.9;
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();
        }
      }

      const sparkPosFloat = ((elapsed * 0.08) % 1) * (ringRotated.length - 1);
      const sparkIdx = Math.floor(sparkPosFloat);
      const sparkFrac = sparkPosFloat - sparkIdx;
      const sa = ringRotated[sparkIdx]!;
      const sb = ringRotated[sparkIdx + 1] ?? ringRotated[0]!;
      const sx = sa.x + (sb.x - sa.x) * sparkFrac;
      const sy = sa.y + (sb.y - sa.y) * sparkFrac;
      const sz = sa.z + (sb.z - sa.z) * sparkFrac;
      if (sz > -0.2 && sphereFade > 0.1) {
        const sparkAlpha = clamp((sz + 0.2) * 0.85, 0.15, 0.9) * sphereFade;
        const grad = ctx.createRadialGradient(sx, sy, 0, sx, sy, 6);
        grad.addColorStop(0, `rgba(247, 111, 83, ${sparkAlpha.toFixed(3)})`);
        grad.addColorStop(1, 'rgba(247, 111, 83, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(sx, sy, 6, 0, Math.PI * 2);
        ctx.fill();
      }

      // 8. Whizzing comet trails & outer marker labels
      for (let i = 0; i < markerStatesRef.current.length; i++) {
        const st = markerStatesRef.current[i]!;
        const [cr, cg, cb] = hexToRgb(GLOBE_MARKERS[i]!.color);

        // Draw curved comet trail along the globe surface
        if (st.trail.length > 1 && sphereFade > 0.12) {
          for (let tIdx = 0; tIdx < st.trail.length - 1; tIdx++) {
            const pA = rotatePoint(st.trail[tIdx]!, lon, tilt);
            const pB = rotatePoint(st.trail[tIdx + 1]!, lon, tilt);
            const avgZ = (pA.z + pB.z) * 0.5;
            if (avgZ < -0.1) continue;
            const prog = (tIdx + 1) / st.trail.length;
            const depthVis = clamp((avgZ + 0.1) / 1.1, 0, 1);
            const trailAlpha = prog * prog * 0.55 * depthVis * sphereFade;
            ctx.strokeStyle = `rgba(${cr}, ${cg}, ${cb}, ${trailAlpha.toFixed(3)})`;
            ctx.lineWidth = 0.7 + prog * 1.4;
            ctx.beginPath();
            ctx.moveTo(cx + pA.x * effRadius, cy - pA.y * effRadius);
            ctx.lineTo(cx + pB.x * effRadius, cy - pB.y * effRadius);
            ctx.stroke();
          }
        }

        const q = rotatePoint(st.pos, lon, tilt);
        const canvasX = cx + q.x * effRadius;
        const canvasY = cy - q.y * effRadius;
        const domX = canvasX - canvasPad;
        const domY = canvasY - canvasPad;

        const horizonOpacity = clamp((q.z + 0.08) / 0.34, 0, 1);
        const isGraphOwner = renderGraphIdx === i && gBlend > 0.01;
        const labelVisibility =
          horizonOpacity * (isGraphOwner ? 1 - gBlend : 1 - gBlend * 0.92);
        const scale = 0.86 + 0.14 * horizonOpacity;

        if (horizonOpacity > 0.05 && (!isGraphOwner || gBlend < 0.85)) {
          const haloR = 10;
          const halo = ctx.createRadialGradient(canvasX, canvasY, 0, canvasX, canvasY, haloR);
          halo.addColorStop(
            0,
            `rgba(${cr}, ${cg}, ${cb}, ${(0.38 * horizonOpacity * (1 - gBlend * 0.7)).toFixed(3)})`
          );
          halo.addColorStop(1, `rgba(${cr}, ${cg}, ${cb}, 0)`);
          ctx.fillStyle = halo;
          ctx.beginPath();
          ctx.arc(canvasX, canvasY, haloR, 0, Math.PI * 2);
          ctx.fill();
        }

        const btn = markerRefs.current[i];
        if (btn) {
          btn.style.opacity = clamp(labelVisibility, 0, 1).toFixed(3);
          btn.style.pointerEvents = labelVisibility > 0.22 ? 'auto' : 'none';
          btn.style.transform = `translate3d(${domX.toFixed(2)}px, ${domY.toFixed(2)}px, 0) translate(-50%, -50%) scale(${scale.toFixed(3)})`;
        }
      }

      // 9. Obsidian-style Knowledge Graph bloom when a whizzing point is caught/hovered
      if (renderGraphIdx !== null && gBlend > 0.005) {
        const marker = GLOBE_MARKERS[renderGraphIdx]!;
        const graphDef = MARKER_GRAPHS[renderGraphIdx]!;
        const [mr, mg, mb] = hexToRgb(marker.color);
        const liveHubPos = markerStatesRef.current[renderGraphIdx]!.pos;
        const qHub = rotatePoint(liveHubPos, lon, tilt);
        const hubX = cx + qHub.x * effRadius;
        const hubY = cy - qHub.y * effRadius;
        graphHubPosRef.current = { x: hubX, y: hubY, r: graphRadius };

        const spreadProgress = easeOutCubic(gBlend);
        const backdropR = Math.round(185 * sizeScale);

        const backdrop = ctx.createRadialGradient(hubX, hubY, 16 * sizeScale, hubX, hubY, backdropR);
        if (isEditorial) {
          backdrop.addColorStop(0, `rgba(255, 255, 255, ${(0.94 * gBlend).toFixed(3)})`);
          backdrop.addColorStop(0.7, `rgba(248, 247, 244, ${(0.76 * gBlend).toFixed(3)})`);
          backdrop.addColorStop(1, 'rgba(255, 255, 255, 0)');
        } else {
          backdrop.addColorStop(0, `rgba(4, 4, 8, ${(0.72 * gBlend).toFixed(3)})`);
          backdrop.addColorStop(0.7, `rgba(4, 4, 8, ${(0.46 * gBlend).toFixed(3)})`);
          backdrop.addColorStop(1, 'rgba(0, 0, 0, 0)');
        }
        ctx.fillStyle = backdrop;
        ctx.beginPath();
        ctx.arc(hubX, hubY, backdropR, 0, Math.PI * 2);
        ctx.fill();

        const leafPositions = graphDef.nodes.map((node, ni) => {
          const sway = reducedMotion ? 0 : Math.sin(elapsed * 1.15 + ni * 1.7) * 2.8 * sizeScale;
          const ang = node.angle + (reducedMotion ? 0 : Math.sin(elapsed * 0.65 + ni) * 0.045);
          const d = (node.dist * sizeScale + sway) * spreadProgress;
          return {
            x: hubX + Math.cos(ang) * d,
            y: hubY + Math.sin(ang) * d,
            ang,
            node,
          };
        });

        let hoveredSub: number | null = null;
        const ptr = pointerCanvasPosRef.current;
        if (ptr && gBlend > 0.45) {
          let bestDist = 26;
          for (let ni = 0; ni < leafPositions.length; ni++) {
            const lp = leafPositions[ni]!;
            const dist = Math.hypot(ptr.x - lp.x, ptr.y - lp.y);
            if (dist < bestDist) {
              bestDist = dist;
              hoveredSub = ni;
            }
          }
          if (hoveredSub === null && Math.hypot(ptr.x - hubX, ptr.y - hubY) < 26) {
            hoveredSub = -1;
          }
        }
        hoveredSubNodeRef.current = hoveredSub;

        const isNodeConnected = (a: number, b: number) =>
          hoveredSub === null || hoveredSub === -1 || hoveredSub === a || hoveredSub === b;

        graphDef.crossLinks.forEach(([ai, bi], ci) => {
          const a = leafPositions[ai]!;
          const b = leafPositions[bi]!;
          const connected = hoveredSub === null || hoveredSub === ai || hoveredSub === bi;
          const alpha = (connected ? (hoveredSub !== null ? 0.55 : 0.24) : 0.08) * gBlend;
          ctx.strokeStyle =
            connected && hoveredSub !== null
              ? `rgba(${mr}, ${mg}, ${mb}, ${alpha.toFixed(3)})`
              : isEditorial
                ? `rgba(26, 26, 26, ${alpha.toFixed(3)})`
                : `rgba(212, 212, 224, ${alpha.toFixed(3)})`;
          ctx.lineWidth = connected && hoveredSub !== null ? 1.2 : 0.85;
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();

          if (!reducedMotion && connected) {
            const t = (elapsed * 0.42 + ci * 0.29) % 1;
            const px = a.x + (b.x - a.x) * t;
            const py = a.y + (b.y - a.y) * t;
            ctx.fillStyle = `rgba(${mr}, ${mg}, ${mb}, ${(0.65 * gBlend).toFixed(3)})`;
            ctx.beginPath();
            ctx.arc(px, py, 1.4, 0, Math.PI * 2);
            ctx.fill();
          }
        });

        leafPositions.forEach((lp, ni) => {
          const connected = isNodeConnected(ni, ni);
          const isLeafHovered = hoveredSub === ni;
          const alpha = (isLeafHovered ? 0.85 : connected ? 0.36 : 0.1) * gBlend;
          ctx.strokeStyle = isLeafHovered
            ? `rgba(${mr}, ${mg}, ${mb}, ${alpha.toFixed(3)})`
            : isEditorial
              ? `rgba(26, 26, 26, ${alpha.toFixed(3)})`
              : `rgba(235, 235, 245, ${alpha.toFixed(3)})`;
          ctx.lineWidth = isLeafHovered ? 1.5 : 1.0;
          ctx.beginPath();
          ctx.moveTo(hubX, hubY);
          ctx.lineTo(lp.x, lp.y);
          ctx.stroke();

          if (!reducedMotion && connected) {
            const t = (elapsed * 0.55 + ni * 0.19) % 1;
            const px = hubX + (lp.x - hubX) * t;
            const py = hubY + (lp.y - hubY) * t;
            ctx.fillStyle = `rgba(${mr}, ${mg}, ${mb}, ${(0.75 * gBlend).toFixed(3)})`;
            ctx.beginPath();
            ctx.arc(px, py, 1.6, 0, Math.PI * 2);
            ctx.fill();
          }
        });

        ctx.textBaseline = 'middle';
        leafPositions.forEach((lp, ni) => {
          const isLeafHovered = hoveredSub === ni;
          const isNeighborOfHovered =
            hoveredSub !== null &&
            hoveredSub >= 0 &&
            graphDef.crossLinks.some(
              ([a, b]) => (a === hoveredSub && b === ni) || (b === hoveredSub && a === ni)
            );
          const dimFactor =
            hoveredSub === null || hoveredSub === -1 || isLeafHovered || isNeighborOfHovered
              ? 1
              : 0.35;

          const baseR = 4.2 * lp.node.weight;
          const nodeR = (baseR + (isLeafHovered ? 2.2 : 0)) * easeOutCubic(gBlend);

          if (isLeafHovered || isNeighborOfHovered) {
            const nGlow = ctx.createRadialGradient(lp.x, lp.y, 0, lp.x, lp.y, nodeR * 3.1);
            nGlow.addColorStop(
              0,
              `rgba(${mr}, ${mg}, ${mb}, ${(0.35 * gBlend * dimFactor).toFixed(3)})`
            );
            nGlow.addColorStop(1, `rgba(${mr}, ${mg}, ${mb}, 0)`);
            ctx.fillStyle = nGlow;
            ctx.beginPath();
            ctx.arc(lp.x, lp.y, nodeR * 3.1, 0, Math.PI * 2);
            ctx.fill();
          }

          ctx.fillStyle = isLeafHovered
            ? `rgba(${mr}, ${mg}, ${mb}, ${gBlend.toFixed(3)})`
            : isEditorial
              ? `rgba(248, 247, 244, ${(0.98 * gBlend).toFixed(3)})`
              : `rgba(20, 20, 26, ${(0.95 * gBlend).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(lp.x, lp.y, nodeR, 0, Math.PI * 2);
          ctx.fill();

          ctx.strokeStyle = isLeafHovered
            ? isEditorial
              ? `rgba(26, 26, 26, ${gBlend.toFixed(3)})`
              : `rgba(255, 255, 255, ${gBlend.toFixed(3)})`
            : isNeighborOfHovered
              ? `rgba(${mr}, ${mg}, ${mb}, ${(0.95 * gBlend).toFixed(3)})`
              : isEditorial
                ? `rgba(26, 26, 26, ${(0.72 * gBlend * dimFactor).toFixed(3)})`
                : `rgba(220, 224, 232, ${(0.65 * gBlend * dimFactor).toFixed(3)})`;
          ctx.lineWidth = isLeafHovered ? 1.5 : 1.15;
          ctx.stroke();

          const labelAlpha = (isLeafHovered ? 1 : 0.88 * dimFactor) * gBlend;
          if (labelAlpha > 0.05) {
            const cosA = Math.cos(lp.ang);
            const sinA = Math.sin(lp.ang);
            const labelOffset = nodeR + 7;
            const lxPos = clamp(lp.x + cosA * labelOffset, 24, canvasCssSize - 24);
            const lyPos = clamp(lp.y + sinA * labelOffset, 14, canvasCssSize - 14);

            ctx.font = `${isLeafHovered ? 600 : 500} 11px Inter, -apple-system, BlinkMacSystemFont, sans-serif`;
            if (Math.abs(cosA) < 0.35) {
              ctx.textAlign = 'center';
            } else {
              ctx.textAlign = cosA >= 0 ? 'left' : 'right';
            }
            ctx.fillStyle = isEditorial
              ? isLeafHovered
                ? `rgba(26, 26, 26, ${labelAlpha.toFixed(3)})`
                : `rgba(26, 26, 26, ${(labelAlpha * 0.82).toFixed(3)})`
              : isLeafHovered
                ? `rgba(255, 255, 255, ${labelAlpha.toFixed(3)})`
                : `rgba(226, 228, 234, ${labelAlpha.toFixed(3)})`;
            ctx.fillText(lp.node.title, lxPos, lyPos);
          }
        });

        const hubGlow = ctx.createRadialGradient(hubX, hubY, 0, hubX, hubY, 28);
        hubGlow.addColorStop(0, `rgba(${mr}, ${mg}, ${mb}, ${(0.42 * gBlend).toFixed(3)})`);
        hubGlow.addColorStop(1, `rgba(${mr}, ${mg}, ${mb}, 0)`);
        ctx.fillStyle = hubGlow;
        ctx.beginPath();
        ctx.arc(hubX, hubY, 28, 0, Math.PI * 2);
        ctx.fill();

        const hubR = (hoveredSub === -1 ? 10 : 8.2) * (0.35 + 0.65 * easeOutCubic(gBlend));
        ctx.fillStyle = `rgba(${mr}, ${mg}, ${mb}, ${gBlend.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(hubX, hubY, hubR, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = isEditorial
          ? `rgba(26, 26, 26, ${(0.85 * gBlend).toFixed(3)})`
          : `rgba(255, 255, 255, ${(0.88 * gBlend).toFixed(3)})`;
        ctx.lineWidth = 1.6;
        ctx.stroke();

        ctx.font = '600 12.5px Inter, -apple-system, BlinkMacSystemFont, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = isEditorial
          ? `rgba(26, 26, 26, ${gBlend.toFixed(3)})`
          : `rgba(255, 255, 255, ${gBlend.toFixed(3)})`;
        ctx.fillText(marker.label, hubX, hubY + hubR + 13);
      }
    };

    raf = requestAnimationFrame(drawFrame);
    return () => cancelAnimationFrame(raf);
  }, [baseDots, initialMarkerVecs, orbitAxes, graticule, orbitalRing, radius, center, canvasCssSize, canvasPad, graphRadius, sizeScale, isEditorial]);

  return (
    <div
      ref={containerRef}
      role="img"
      aria-label="Interactive 3D globe with orbiting Simplicity feature nodes. Hover any point to zoom into its notes graph, drag to rotate, or click to boost orbital speed."
      onPointerDown={(e) => {
        targetLonRef.current = null;
        targetTiltRef.current = null;
        velLonRef.current = 0;
        velTiltRef.current = 0;
        dragRef.current = {
          active: true,
          startX: e.clientX,
          startY: e.clientY,
          lastX: e.clientX,
          lastY: e.clientY,
          lastTime: performance.now(),
          moved: false,
        };
        setDraggingUi(true);
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        const canvasX = e.clientX - rect.left + canvasPad;
        const canvasY = e.clientY - rect.top + canvasPad;
        pointerCanvasPosRef.current = { x: canvasX, y: canvasY };

        if (dragRef.current.active) {
          const now = performance.now();
          const dt = Math.max(4, now - dragRef.current.lastTime);
          const stepDx = e.clientX - dragRef.current.lastX;
          const stepDy = e.clientY - dragRef.current.lastY;

          if (
            Math.abs(e.clientX - dragRef.current.startX) > 4 ||
            Math.abs(e.clientY - dragRef.current.startY) > 4
          ) {
            dragRef.current.moved = true;
            clearActiveGraph();
          }

          const dLon = stepDx * 0.36;
          const dTilt = -stepDy * 0.24;
          lonRef.current = (lonRef.current + dLon) % 360;
          tiltRef.current = clamp(tiltRef.current + dTilt, -44, 44);

          const norm = 16.67 / dt;
          velLonRef.current = velLonRef.current * 0.45 + dLon * norm * 0.55;
          velTiltRef.current = velTiltRef.current * 0.45 + dTilt * norm * 0.55;

          dragRef.current.lastX = e.clientX;
          dragRef.current.lastY = e.clientY;
          dragRef.current.lastTime = now;
          return;
        }

        if (activeGraphIdxRef.current !== null) {
          if (performance.now() - graphOpenedAtRef.current < 380) {
            return;
          }
          const hub = graphHubPosRef.current;
          const distFromHub = Math.hypot(canvasX - hub.x, canvasY - hub.y);
          if (distFromHub > hub.r) {
            clearActiveGraph();
          } else {
            return;
          }
        }

        const cx = center + camOffsetRef.current.x;
        const cy = center + camOffsetRef.current.y;
        const effRadius = radius * (1 + burstRef.current) * zoomRef.current;
        for (let i = 0; i < markerStatesRef.current.length; i++) {
          const q = rotatePoint(markerStatesRef.current[i]!.pos, lonRef.current, tiltRef.current);
          if (q.z <= 0.08) continue;
          const mx = cx + q.x * effRadius;
          const my = cy - q.y * effRadius;
          if (Math.hypot(canvasX - mx, canvasY - my) <= 22) {
            activateGraphForMarker(i);
            break;
          }
        }
      }}
      onPointerLeave={() => {
        pointerCanvasPosRef.current = null;
        if (!dragRef.current.active) {
          clearActiveGraph();
        }
      }}
      onPointerUp={(e) => {
        if (!dragRef.current.active) return;
        const wasMoved = dragRef.current.moved;
        dragRef.current.active = false;
        setDraggingUi(false);

        if (!wasMoved) {
          velLonRef.current = 0;
          velTiltRef.current = 0;
          const rect = e.currentTarget.getBoundingClientRect();
          const cx = center + camOffsetRef.current.x;
          const cy = center + camOffsetRef.current.y;
          const effRadius = radius * zoomRef.current;
          const canvasX = e.clientX - rect.left + canvasPad;
          const canvasY = e.clientY - rect.top + canvasPad;
          const nx = clamp((canvasX - cx) / effRadius, -0.9, 0.9);
          const ny = clamp(-(canvasY - cy) / effRadius, -0.9, 0.9);
          const nz = Math.sqrt(Math.max(0.05, 1 - nx * nx - ny * ny));

          const viewVec = { x: nx, y: ny, z: nz };
          const ti = (-tiltRef.current * Math.PI) / 180;
          const lo = (-lonRef.current * Math.PI) / 180;
          const y1 = viewVec.y * Math.cos(ti) - viewVec.z * Math.sin(ti);
          const z1 = viewVec.y * Math.sin(ti) + viewVec.z * Math.cos(ti);
          const x2 = viewVec.x * Math.cos(lo) + z1 * Math.sin(lo);
          const z2 = -viewVec.x * Math.sin(lo) + z1 * Math.cos(lo);
          triggerRipple({ x: x2, y: y1, z: z2 }, 0.065, 1.85);
        }
      }}
      onPointerCancel={() => {
        dragRef.current.active = false;
        setDraggingUi(false);
      }}
      style={{
        position: 'relative',
        width: size,
        height: size,
        margin: '0 auto',
        cursor: draggingUi ? 'grabbing' : activeGraphMarker !== null ? 'default' : 'grab',
        userSelect: 'none',
        touchAction: 'none',
      }}
    >
      <canvas
        ref={canvasRef}
        style={{
          position: 'absolute',
          left: -canvasPad,
          top: -canvasPad,
          width: canvasCssSize,
          height: canvasCssSize,
          pointerEvents: 'none',
        }}
      />

      {GLOBE_MARKERS.map((m, idx) => {
        const isActive = activeGraphMarker === idx;
        return (
          <button
            key={m.label}
            ref={(el) => {
              markerRefs.current[idx] = el;
            }}
            type="button"
            aria-label={m.label}
            onPointerDown={(e) => e.stopPropagation()}
            onMouseEnter={() => activateGraphForMarker(idx)}
            onFocus={() => activateGraphForMarker(idx)}
            onBlur={() => {
              if (activeGraphIdxRef.current === idx) {
                clearActiveGraph();
              }
            }}
            onClick={(e) => {
              e.stopPropagation();
              activateGraphForMarker(idx);
              const livePos = markerStatesRef.current[idx]?.pos ?? initialMarkerVecs[idx]!;
              triggerRipple(livePos, 0.07, 1.0);
            }}
            style={{
              position: 'absolute',
              left: 0,
              top: 0,
              width: 22,
              height: 22,
              padding: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: '9999px',
              border: 'none',
              backgroundColor: 'transparent',
              cursor: 'pointer',
              opacity: 0,
              willChange: 'transform, opacity',
            }}
          >
            <span
              aria-hidden="true"
              style={{
                width: isActive ? 10 : 8,
                height: isActive ? 10 : 8,
                borderRadius: '9999px',
                backgroundColor: m.color,
                border: isEditorial
                  ? '1.5px solid rgba(26, 26, 26, 0.72)'
                  : '1px solid rgba(255, 255, 255, 0.55)',
                boxShadow: `0 0 8px ${m.color}`,
                transition: 'width 200ms cubic-bezier(0.22, 1, 0.36, 1), height 200ms cubic-bezier(0.22, 1, 0.36, 1)',
              }}
            />
          </button>
        );
      })}
    </div>
  );
}
