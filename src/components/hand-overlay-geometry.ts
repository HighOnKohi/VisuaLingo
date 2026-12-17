import type { SignDemoFrame } from '@/content/sign-demos';

export interface Vec2 {
  x: number;
  y: number;
}

export interface HandPalette {
  palmTop: string;
  palmBottom: string;
  palmFill: string;
  fingerFill: string;
  thumbFill: string;
  outline: string;
  crease: string;
  nail: string;
  nailRim: string;
  cuffFill: string;
  cuffTrim: string;
  shadow: string;
}

/** Primary hand: warm anatomical cream-sand fill with brown-slate contour and Deep Teal wrist cuff. */
export const PRIMARY_HAND_PALETTE: HandPalette = {
  palmTop: '#F4D7C0',
  palmBottom: '#E0B596',
  palmFill: '#ECC8AE',
  fingerFill: '#F7DEC9',
  thumbFill: '#FBE7D6',
  outline: '#6B4431',
  crease: 'rgba(107, 68, 49, 0.42)',
  nail: '#FFF6EE',
  nailRim: 'rgba(155, 108, 82, 0.45)',
  cuffFill: '#0F766E',
  cuffTrim: '#2DD4BF',
  shadow: 'rgba(7, 11, 16, 0.45)',
};

/** Secondary support hand (2-hand signs): cool slate-porcelain palette for immediate separation. */
export const SECONDARY_HAND_PALETTE: HandPalette = {
  palmTop: '#D3DCE6',
  palmBottom: '#A6B6C7',
  palmFill: '#BFCBD8',
  fingerFill: '#DDE5EE',
  thumbFill: '#E8EEF5',
  outline: '#334155',
  crease: 'rgba(51, 65, 85, 0.42)',
  nail: '#F8FAFC',
  nailRim: 'rgba(71, 85, 105, 0.45)',
  cuffFill: '#334155',
  cuffTrim: '#94A3B8',
  shadow: 'rgba(7, 11, 16, 0.35)',
};

export type FingerName = 'pinky' | 'ring' | 'middle' | 'index' | 'thumb';

export interface CapsulePart {
  p1: Vec2;
  p2: Vec2;
  r1: number;
  r2: number;
  len: number;
  angle: number;
  midX: number;
  midY: number;
  avgDiameter: number;
  svgPath: string;
}

export interface JointCrease {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  cx: number;
  cy: number;
  length: number;
  angle: number;
}

export interface NailHighlight {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  angle: number;
}

export interface FingerGeometry {
  name: FingerName;
  isThumb: boolean;
  segments: CapsulePart[];
  creases: JointCrease[];
  nail: NailHighlight;
}

export interface CuffGeometry {
  svgPolygon: string;
  trimLine: { x1: number; y1: number; x2: number; y2: number };
  cx: number;
  cy: number;
  width: number;
  height: number;
  angle: number;
  trimCx: number;
  trimCy: number;
}

export interface PalmCreaseGeometry {
  svgPath: string;
  cx: number;
  cy: number;
  length: number;
  angle: number;
}

export interface HandGeometry {
  scalePx: number;
  baseFingerRadius: number;
  strokeWidth: number;
  palmSvgPath: string;
  palmGradStart: Vec2;
  palmGradEnd: Vec2;
  palmCoreOval: { cx: number; cy: number; width: number; height: number; angle: number };
  thenarOval: { cx: number; cy: number; width: number; height: number; angle: number };
  palmCapsules: CapsulePart[];
  palmCrease: PalmCreaseGeometry;
  cuff: CuffGeometry;
  fingers: FingerGeometry[];
}

export interface MotionTrailGeometry {
  pathA: string;
  pathB: string;
  pointsA: Vec2[];
  pointsB: Vec2[];
  startA: Vec2;
  endA: Vec2;
  endAngleA: number;
  hasArrowA: boolean;
  startB: Vec2 | null;
  endB: Vec2 | null;
}

interface FingerSpec {
  name: FingerName;
  indices: readonly [number, number, number, number];
  widthMul: number;
  tapers: readonly [readonly [number, number], readonly [number, number], readonly [number, number]];
}

/** Back-to-front draw order so thumb sits naturally in front of folded fingers on palm views. */
const FINGER_SPECS: readonly FingerSpec[] = [
  {
    name: 'pinky',
    indices: [17, 18, 19, 20],
    widthMul: 0.82,
    tapers: [
      [1.0, 0.9],
      [0.9, 0.8],
      [0.8, 0.68],
    ],
  },
  {
    name: 'ring',
    indices: [13, 14, 15, 16],
    widthMul: 0.93,
    tapers: [
      [1.0, 0.9],
      [0.9, 0.8],
      [0.8, 0.68],
    ],
  },
  {
    name: 'middle',
    indices: [9, 10, 11, 12],
    widthMul: 0.99,
    tapers: [
      [1.0, 0.9],
      [0.9, 0.8],
      [0.8, 0.68],
    ],
  },
  {
    name: 'index',
    indices: [5, 6, 7, 8],
    widthMul: 0.97,
    tapers: [
      [1.0, 0.9],
      [0.9, 0.8],
      [0.8, 0.68],
    ],
  },
  {
    name: 'thumb',
    indices: [1, 2, 3, 4],
    widthMul: 1.14,
    tapers: [
      [1.08, 0.96],
      [0.96, 0.86],
      [0.86, 0.74],
    ],
  },
];

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function fmt(n: number): string {
  return Number.isFinite(n) ? n.toFixed(2) : '0';
}

function dist(a: Vec2, b: Vec2): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

function mid(a: Vec2, b: Vec2): Vec2 {
  return { x: (a.x + b.x) * 0.5, y: (a.y + b.y) * 0.5 };
}

function lerpPt(a: Vec2, b: Vec2, t: number): Vec2 {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

function normalizeVec(v: Vec2, fallback: Vec2): Vec2 {
  const len = Math.hypot(v.x, v.y);
  if (len < 1e-5) return fallback;
  return { x: v.x / len, y: v.y / len };
}

function clampToStage(pt: Vec2, size: number, pad = 2): Vec2 {
  return {
    x: clamp(pt.x, pad, Math.max(pad, size - pad)),
    y: clamp(pt.y, pad, Math.max(pad, size - pad)),
  };
}

/**
 * Compute a sequence-stable anatomical hand scale in [0.085, 0.62] normalized stage units.
 * Using 75th-percentile across frames avoids thickness flicker when a hand turns edge-on.
 */
export function computeHandScale(frames: SignDemoFrame[], which: 'a' | 'b'): number {
  const scales: number[] = [];
  for (const frame of frames) {
    const pts = which === 'a' ? frame.a : frame.b;
    if (!pts || pts.length < 18) continue;
    const d = (i: number, j: number) =>
      Math.hypot(pts[i][0] - pts[j][0], pts[i][1] - pts[j][1]);
    const palmLen = Math.max(d(0, 5), d(0, 9), d(0, 13), d(0, 17));
    const knuckle = d(5, 17);
    const s = Math.max(palmLen, knuckle * 1.2);
    if (Number.isFinite(s) && s > 0) scales.push(s);
  }
  if (scales.length === 0) return 0.34;
  scales.sort((a, b) => a - b);
  const idx =
    scales.length <= 2
      ? Math.floor(scales.length / 2)
      : Math.min(scales.length - 1, Math.floor(scales.length * 0.75));
  return clamp(scales[idx], 0.085, 0.62);
}

/**
 * Compute a closed SVG path for the convex hull of two circles (a tapered rounded capsule).
 * Handles degenerate nested/coincident circles gracefully as a clean closed circle.
 */
export function taperedCapsuleSvgPath(p1: Vec2, p2: Vec2, r1Input: number, r2Input: number): string {
  const r1 = Math.max(0.5, r1Input);
  const r2 = Math.max(0.5, r2Input);
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const d = Math.hypot(dx, dy);

  if (d <= Math.abs(r1 - r2) + 0.05) {
    const c = r1 >= r2 ? p1 : p2;
    const r = Math.max(r1, r2);
    return `M ${fmt(c.x - r)} ${fmt(c.y)} A ${fmt(r)} ${fmt(r)} 0 1 0 ${fmt(c.x + r)} ${fmt(c.y)} A ${fmt(r)} ${fmt(r)} 0 1 0 ${fmt(c.x - r)} ${fmt(c.y)} Z`;
  }

  const base = Math.atan2(dy, dx);
  const spread = Math.acos(clamp((r1 - r2) / d, -1, 1));

  // Clockwise arc around p1 sweeps the outer semicircular endcap away from p2
  const a1Start = base + spread;
  const a1End = base - spread;
  const p1Start = { x: p1.x + r1 * Math.cos(a1Start), y: p1.y + r1 * Math.sin(a1Start) };
  const p1End = { x: p1.x + r1 * Math.cos(a1End), y: p1.y + r1 * Math.sin(a1End) };
  const p2Start = { x: p2.x + r2 * Math.cos(a1End), y: p2.y + r2 * Math.sin(a1End) };
  const p2End = { x: p2.x + r2 * Math.cos(a1Start), y: p2.y + r2 * Math.sin(a1Start) };

  const largeArc1 = spread < Math.PI * 0.5 ? 1 : 0;
  const largeArc2 = spread > Math.PI * 0.5 ? 1 : 0;

  return [
    `M ${fmt(p1Start.x)} ${fmt(p1Start.y)}`,
    `A ${fmt(r1)} ${fmt(r1)} 0 ${largeArc1} 1 ${fmt(p1End.x)} ${fmt(p1End.y)}`,
    `L ${fmt(p2Start.x)} ${fmt(p2Start.y)}`,
    `A ${fmt(r2)} ${fmt(r2)} 0 ${largeArc2} 1 ${fmt(p2End.x)} ${fmt(p2End.y)}`,
    'Z',
  ].join(' ');
}

function buildCapsulePart(p1: Vec2, p2: Vec2, r1: number, r2: number): CapsulePart {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  return {
    p1,
    p2,
    r1,
    r2,
    len: Math.hypot(dx, dy),
    angle: Math.atan2(dy, dx),
    midX: (p1.x + p2.x) * 0.5,
    midY: (p1.y + p2.y) * 0.5,
    avgDiameter: r1 + r2,
    svgPath: taperedCapsuleSvgPath(p1, p2, r1, r2),
  };
}

/**
 * Compute smooth quadratic SVG path and start/end markers for wrist/palm-center motion.
 */
export function computeMotionTrail(
  frames: SignDemoFrame[],
  size: number,
): MotionTrailGeometry | null {
  if (frames.length <= 1) return null;

  const pointsA: Vec2[] = [];
  const pointsB: Vec2[] = [];

  for (const frame of frames) {
    if (frame.a.length >= 10) {
      const m = {
        x: ((frame.a[0][0] + frame.a[9][0]) * 0.5) * size,
        y: ((frame.a[0][1] + frame.a[9][1]) * 0.5) * size,
      };
      pointsA.push(m);
    }
    if (frame.b && frame.b.length >= 10) {
      const m = {
        x: ((frame.b[0][0] + frame.b[9][0]) * 0.5) * size,
        y: ((frame.b[0][1] + frame.b[9][1]) * 0.5) * size,
      };
      pointsB.push(m);
    }
  }

  if (pointsA.length < 2) return null;

  const toSmoothPath = (pts: Vec2[]): string => {
    if (pts.length === 0) return '';
    if (pts.length === 1) return `M ${fmt(pts[0].x)} ${fmt(pts[0].y)}`;
    if (pts.length === 2) {
      return `M ${fmt(pts[0].x)} ${fmt(pts[0].y)} L ${fmt(pts[1].x)} ${fmt(pts[1].y)}`;
    }
    const parts: string[] = [`M ${fmt(pts[0].x)} ${fmt(pts[0].y)}`];
    for (let i = 1; i < pts.length - 1; i++) {
      const m = mid(pts[i], pts[i + 1]);
      parts.push(`Q ${fmt(pts[i].x)} ${fmt(pts[i].y)} ${fmt(m.x)} ${fmt(m.y)}`);
    }
    const last = pts[pts.length - 1];
    parts.push(`L ${fmt(last.x)} ${fmt(last.y)}`);
    return parts.join(' ');
  };

  const startA = pointsA[0];
  const endA = pointsA[pointsA.length - 1];
  const prevA = pointsA[pointsA.length - 2];
  const endVec = { x: endA.x - prevA.x, y: endA.y - prevA.y };
  const netDisp = dist(startA, endA);
  const segDisp = Math.hypot(endVec.x, endVec.y);
  const hasArrowA = segDisp > 3 || netDisp > 6;
  const endAngleA = Math.atan2(
    segDisp > 0.5 ? endVec.y : endA.y - startA.y,
    segDisp > 0.5 ? endVec.x : endA.x - startA.x,
  );

  return {
    pathA: toSmoothPath(pointsA),
    pathB: toSmoothPath(pointsB),
    pointsA,
    pointsB,
    startA,
    endA,
    endAngleA,
    hasArrowA,
    startB: pointsB.length > 1 ? pointsB[0] : null,
    endB: pointsB.length > 1 ? pointsB[pointsB.length - 1] : null,
  };
}

/**
 * Compute full anatomical hand geometry for one frame (palm silhouette, cuff,
 * back-to-front tapered fingers, joint creases, and fingertip highlights).
 */
export function computeHandGeometry(
  rawPoints: [number, number][],
  size: number,
  handScale: number,
): HandGeometry {
  const safePts: Vec2[] = Array.from({ length: 21 }, (_, idx) => {
    const raw = rawPoints[idx] ?? rawPoints[0] ?? [0.5, 0.5];
    const x = Number.isFinite(raw[0]) ? raw[0] * size : size * 0.5;
    const y = Number.isFinite(raw[1]) ? raw[1] * size : size * 0.5;
    return { x, y };
  });

  const scalePx = clamp(handScale, 0.085, 0.62) * size;
  const baseFingerRadius = clamp(scalePx * 0.095, 2.6, size * 0.052);
  const strokeWidth = clamp(baseFingerRadius * 0.28, 1.1, 2.2);

  const p0 = safePts[0];
  const p1 = safePts[1];
  const p2 = safePts[2];
  const p5 = safePts[5];
  const p9 = safePts[9];
  const p13 = safePts[13];
  const p17 = safePts[17];

  const knuckleMid = mid(p5, p13);
  const axis = normalizeVec(
    { x: knuckleMid.x - p0.x, y: knuckleMid.y - p0.y },
    { x: 0, y: -1 },
  );

  // Align perpendicular axis consistently toward the pinky side across left & right hands
  let perp: Vec2 = { x: -axis.y, y: axis.x };
  const sideRef =
    dist(p1, p17) > 2
      ? { x: p17.x - p1.x, y: p17.y - p1.y }
      : { x: p17.x - p5.x, y: p17.y - p5.y };
  if (perp.x * sideRef.x + perp.y * sideRef.y < 0) {
    perp = { x: -perp.x, y: -perp.y };
  }

  const knuckleSpanPx = dist(p5, p17);
  const flatRatio = clamp(knuckleSpanPx / Math.max(scalePx, 1), 0.36, 1.0);
  const wristHalfW = clamp(
    scalePx * 0.24 * flatRatio,
    baseFingerRadius * 0.95,
    scalePx * 0.27,
  );

  const wristThumbSide = {
    x: p0.x - perp.x * wristHalfW,
    y: p0.y - perp.y * wristHalfW,
  };
  const wristPinkySide = {
    x: p0.x + perp.x * wristHalfW,
    y: p0.y + perp.y * wristHalfW,
  };

  // Wrist cuff anchored behind landmark 0 along -axis
  const cuffLen = clamp(scalePx * 0.16, 4, size * 0.075);
  const cuffHalfW = wristHalfW * 1.04;
  const cTopL = clampToStage(
    { x: p0.x - perp.x * cuffHalfW, y: p0.y - perp.y * cuffHalfW },
    size,
  );
  const cTopR = clampToStage(
    { x: p0.x + perp.x * cuffHalfW, y: p0.y + perp.y * cuffHalfW },
    size,
  );
  const cBotCenter = { x: p0.x - axis.x * cuffLen, y: p0.y - axis.y * cuffLen };
  const cBotL = clampToStage(
    { x: cBotCenter.x - perp.x * cuffHalfW * 0.92, y: cBotCenter.y - perp.y * cuffHalfW * 0.92 },
    size,
  );
  const cBotR = clampToStage(
    { x: cBotCenter.x + perp.x * cuffHalfW * 0.92, y: cBotCenter.y + perp.y * cuffHalfW * 0.92 },
    size,
  );
  const cTrimL = lerpPt(cTopL, cBotL, 0.22);
  const cTrimR = lerpPt(cTopR, cBotR, 0.22);
  const cuffMid = mid(mid(cTopL, cTopR), mid(cBotL, cBotR));
  const trimMid = mid(cTrimL, cTrimR);

  const cuff: CuffGeometry = {
    svgPolygon: `${fmt(cTopL.x)},${fmt(cTopL.y)} ${fmt(cTopR.x)},${fmt(cTopR.y)} ${fmt(cBotR.x)},${fmt(cBotR.y)} ${fmt(cBotL.x)},${fmt(cBotL.y)}`,
    trimLine: { x1: cTrimL.x, y1: cTrimL.y, x2: cTrimR.x, y2: cTrimR.y },
    cx: cuffMid.x,
    cy: cuffMid.y,
    width: Math.max(4, dist(cTopL, cTopR)),
    height: Math.max(3, cuffLen),
    angle: Math.atan2(perp.y, perp.x),
    trimCx: trimMid.x,
    trimCy: trimMid.y,
  };

  // Smooth anatomical palm polygon with curved thumb-index purlicue web
  const palmCenter: Vec2 = {
    x: (p0.x + p5.x + p9.x + p13.x + p17.x) / 5,
    y: (p0.y + p5.y + p9.y + p13.y + p17.y) / 5,
  };
  const webCtrl = lerpPt(mid(p2, p5), palmCenter, 0.35);

  const palmPerimeter = [wristThumbSide, p1, p2, p5, p9, p13, p17, wristPinkySide];
  const mStart = mid(wristPinkySide, wristThumbSide);
  const mThumbBase = mid(wristThumbSide, p1);
  const mThumbMcp = mid(p1, p2);
  const mKnuckIM = mid(p5, p9);
  const mKnuckMR = mid(p9, p13);
  const mKnuckRP = mid(p13, p17);
  const mPinkySide = mid(p17, wristPinkySide);

  const palmSvgPath = [
    `M ${fmt(mStart.x)} ${fmt(mStart.y)}`,
    `Q ${fmt(wristThumbSide.x)} ${fmt(wristThumbSide.y)} ${fmt(mThumbBase.x)} ${fmt(mThumbBase.y)}`,
    `Q ${fmt(p1.x)} ${fmt(p1.y)} ${fmt(mThumbMcp.x)} ${fmt(mThumbMcp.y)}`,
    `L ${fmt(p2.x)} ${fmt(p2.y)}`,
    `Q ${fmt(webCtrl.x)} ${fmt(webCtrl.y)} ${fmt(p5.x)} ${fmt(p5.y)}`,
    `Q ${fmt(p5.x)} ${fmt(p5.y)} ${fmt(mKnuckIM.x)} ${fmt(mKnuckIM.y)}`,
    `Q ${fmt(p9.x)} ${fmt(p9.y)} ${fmt(mKnuckMR.x)} ${fmt(mKnuckMR.y)}`,
    `Q ${fmt(p13.x)} ${fmt(p13.y)} ${fmt(mKnuckRP.x)} ${fmt(mKnuckRP.y)}`,
    `Q ${fmt(p17.x)} ${fmt(p17.y)} ${fmt(mPinkySide.x)} ${fmt(mPinkySide.y)}`,
    `Q ${fmt(wristPinkySide.x)} ${fmt(wristPinkySide.y)} ${fmt(mStart.x)} ${fmt(mStart.y)}`,
    'Z',
  ].join(' ');

  // Keep palm gradient aligned roughly wrist -> knuckles
  const palmGradStart = lerpPt(p0, knuckleMid, 1.05);
  const palmGradEnd = p0;

  // Palmar crease line across mid-palm
  const creaseStart = lerpPt(p5, p0, 0.3);
  const creaseEnd = lerpPt(p17, p0, 0.4);
  const creaseCtrl = lerpPt(mid(creaseStart, creaseEnd), p0, 0.12);
  const creaseMidPt = mid(creaseStart, creaseEnd);
  const palmCrease: PalmCreaseGeometry = {
    svgPath: `M ${fmt(creaseStart.x)} ${fmt(creaseStart.y)} Q ${fmt(creaseCtrl.x)} ${fmt(creaseCtrl.y)} ${fmt(creaseEnd.x)} ${fmt(creaseEnd.y)}`,
    cx: creaseMidPt.x,
    cy: creaseMidPt.y,
    length: dist(creaseStart, creaseEnd),
    angle: Math.atan2(creaseEnd.y - creaseStart.y, creaseEnd.x - creaseStart.x),
  };

  // Native seamless palm capsule union (plus core palm + thenar pad)
  const coreCenter = mid(p0, knuckleMid);
  const palmCoreOval = {
    cx: coreCenter.x,
    cy: coreCenter.y,
    width: Math.max(baseFingerRadius * 2.2, knuckleSpanPx * 0.92),
    height: Math.max(baseFingerRadius * 2.4, dist(p0, knuckleMid) * 0.96),
    angle: Math.atan2(perp.y, perp.x),
  };

  const thenarCenter: Vec2 = {
    x: (p0.x + p1.x + p2.x + p5.x) * 0.25,
    y: (p0.y + p1.y + p2.y + p5.y) * 0.25,
  };
  const thumbWebVec = { x: p2.x - p0.x, y: p2.y - p0.y };
  const thenarOval = {
    cx: thenarCenter.x,
    cy: thenarCenter.y,
    width: Math.max(baseFingerRadius * 1.9, Math.hypot(thumbWebVec.x, thumbWebVec.y) * 0.72),
    height: Math.max(baseFingerRadius * 1.7, dist(p1, p5) * 0.45),
    angle: Math.atan2(thumbWebVec.y, thumbWebVec.x),
  };

  const palmR = baseFingerRadius * 0.92;
  const wristR = baseFingerRadius * 0.88;
  const palmCapsules: CapsulePart[] = [
    buildCapsulePart(wristThumbSide, p1, wristR, palmR),
    buildCapsulePart(p1, p2, palmR, baseFingerRadius * 0.98),
    buildCapsulePart(p2, p5, baseFingerRadius * 0.9, baseFingerRadius * 0.92),
    buildCapsulePart(p5, p9, baseFingerRadius * 0.95, baseFingerRadius * 0.95),
    buildCapsulePart(p9, p13, baseFingerRadius * 0.94, baseFingerRadius * 0.92),
    buildCapsulePart(p13, p17, baseFingerRadius * 0.9, baseFingerRadius * 0.85),
    buildCapsulePart(p17, wristPinkySide, baseFingerRadius * 0.84, wristR),
    buildCapsulePart(wristThumbSide, wristPinkySide, wristR, wristR),
    buildCapsulePart(p0, p5, wristR, palmR),
    buildCapsulePart(p0, p9, wristR, palmR),
    buildCapsulePart(p0, p17, wristR, baseFingerRadius * 0.82),
  ];

  // Finger phalanges, joint creases, and fingertip nails in back-to-front draw order
  const fingers: FingerGeometry[] = FINGER_SPECS.map((spec) => {
    const [i0, i1, i2, i3] = spec.indices;
    const jPts = [safePts[i0], safePts[i1], safePts[i2], safePts[i3]];
    const isThumb = spec.name === 'thumb';
    const baseR = baseFingerRadius * spec.widthMul;

    const segments: CapsulePart[] = [
      buildCapsulePart(jPts[0], jPts[1], baseR * spec.tapers[0][0], baseR * spec.tapers[0][1]),
      buildCapsulePart(jPts[1], jPts[2], baseR * spec.tapers[1][0], baseR * spec.tapers[1][1]),
      buildCapsulePart(jPts[2], jPts[3], baseR * spec.tapers[2][0], baseR * spec.tapers[2][1]),
    ];

    const creases: JointCrease[] = [];
    for (const ji of [1, 2] as const) {
      const prev = jPts[ji - 1];
      const curr = jPts[ji];
      const next = jPts[ji + 1];
      const segVec = {
        x: next.x - prev.x,
        y: next.y - prev.y,
      };
      if (Math.hypot(segVec.x, segVec.y) < 3) continue;
      const dir = normalizeVec(segVec, axis);
      const cNormal = { x: -dir.y, y: dir.x };
      const jointR = baseR * spec.tapers[ji - 1][1];
      const halfCrease = jointR * 0.48;
      if (halfCrease < 1) continue;
      creases.push({
        x1: curr.x - cNormal.x * halfCrease,
        y1: curr.y - cNormal.y * halfCrease,
        x2: curr.x + cNormal.x * halfCrease,
        y2: curr.y + cNormal.y * halfCrease,
        cx: curr.x,
        cy: curr.y,
        length: halfCrease * 2,
        angle: Math.atan2(cNormal.y, cNormal.x),
      });
    }

    const distalVec =
      dist(jPts[2], jPts[3]) > 2
        ? { x: jPts[3].x - jPts[2].x, y: jPts[3].y - jPts[2].y }
        : { x: jPts[3].x - jPts[0].x, y: jPts[3].y - jPts[0].y };
    const distalDir = normalizeVec(distalVec, axis);
    const tipR = baseR * spec.tapers[2][1];
    const nail: NailHighlight = {
      cx: jPts[3].x + distalDir.x * (tipR * 0.08),
      cy: jPts[3].y + distalDir.y * (tipR * 0.08),
      rx: Math.max(1.4, tipR * 0.56),
      ry: Math.max(1.1, tipR * 0.43),
      angle: Math.atan2(distalDir.y, distalDir.x),
    };

    return {
      name: spec.name,
      isThumb,
      segments,
      creases,
      nail,
    };
  });

  // Unused guard lint-safety: palmPerimeter used for readability/verification if extended later
  void palmPerimeter;

  return {
    scalePx,
    baseFingerRadius,
    strokeWidth,
    palmSvgPath,
    palmGradStart,
    palmGradEnd,
    palmCoreOval,
    thenarOval,
    palmCapsules,
    palmCrease,
    cuff,
    fingers,
  };
}
