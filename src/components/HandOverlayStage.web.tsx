import React, { useId } from 'react';

import {
  computeHandGeometry,
  type HandPalette,
  type MotionTrailGeometry,
  PRIMARY_HAND_PALETTE,
  SECONDARY_HAND_PALETTE,
} from '@/components/hand-overlay-geometry';
import type { HandOverlayStageProps } from '@/components/HandOverlayStage';

function SvgHandLayer({
  points,
  size,
  handScale,
  palette,
  gradId,
  hasShadow,
}: {
  points: [number, number][];
  size: number;
  handScale: number;
  palette: HandPalette;
  gradId: string;
  hasShadow: boolean;
}) {
  const geom = computeHandGeometry(points, size, handScale);
  const outerStroke = geom.strokeWidth * 2;
  const trimStroke = Math.max(1.4, geom.strokeWidth * 1.15);

  const renderCore = (shadowPass: boolean) => {
    const fillPalm = shadowPass ? palette.shadow : `url(#${gradId})`;
    const fillOutline = shadowPass ? palette.shadow : palette.outline;
    const fillCuff = shadowPass ? palette.shadow : palette.cuffFill;

    return (
      <g
        transform={shadowPass ? 'translate(2.5 3.5)' : undefined}
        opacity={shadowPass ? 0.55 : 1}>
        {/* Wrist cuff */}
        <polygon
          points={geom.cuff.svgPolygon}
          fill={fillCuff}
          stroke={fillOutline}
          strokeWidth={geom.strokeWidth}
          strokeLinejoin="round"
        />
        {!shadowPass && (
          <line
            x1={geom.cuff.trimLine.x1}
            y1={geom.cuff.trimLine.y1}
            x2={geom.cuff.trimLine.x2}
            y2={geom.cuff.trimLine.y2}
            stroke={palette.cuffTrim}
            strokeWidth={trimStroke}
            strokeLinecap="round"
          />
        )}

        {/* Palm 2-pass silhouette (outer contour behind smooth gradient fill) */}
        <path
          d={geom.palmSvgPath}
          fill={fillOutline}
          stroke={fillOutline}
          strokeWidth={outerStroke}
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        <path d={geom.palmSvgPath} fill={fillPalm} stroke="none" />

        {!shadowPass && (
          <path
            d={geom.palmCrease.svgPath}
            fill="none"
            stroke={palette.crease}
            strokeWidth={Math.max(1, geom.strokeWidth * 0.7)}
            strokeLinecap="round"
          />
        )}

        {/* Fingers rendered back-to-front (pinky -> ring -> middle -> index -> thumb) */}
        {geom.fingers.map((finger) => {
          const fingerFill = shadowPass
            ? palette.shadow
            : finger.isThumb
              ? palette.thumbFill
              : palette.fingerFill;

          return (
            <g key={finger.name}>
              {finger.segments.map((seg, si) => (
                <path
                  key={`o-${si}`}
                  d={seg.svgPath}
                  fill={fillOutline}
                  stroke={fillOutline}
                  strokeWidth={outerStroke}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              ))}
              {finger.segments.map((seg, si) => (
                <path key={`f-${si}`} d={seg.svgPath} fill={fingerFill} stroke="none" />
              ))}
              {!shadowPass && (
                <>
                  {finger.creases.map((cr, ci) => (
                    <line
                      key={`c-${ci}`}
                      x1={cr.x1}
                      y1={cr.y1}
                      x2={cr.x2}
                      y2={cr.y2}
                      stroke={palette.crease}
                      strokeWidth={Math.max(0.9, geom.strokeWidth * 0.68)}
                      strokeLinecap="round"
                    />
                  ))}
                  <ellipse
                    cx={finger.nail.cx}
                    cy={finger.nail.cy}
                    rx={finger.nail.rx}
                    ry={finger.nail.ry}
                    fill={palette.nail}
                    stroke={palette.nailRim}
                    strokeWidth={0.75}
                    transform={`rotate(${(finger.nail.angle * 180) / Math.PI} ${finger.nail.cx} ${finger.nail.cy})`}
                  />
                </>
              )}
            </g>
          );
        })}
      </g>
    );
  };

  return (
    <g>
      <defs>
        <linearGradient
          id={gradId}
          gradientUnits="userSpaceOnUse"
          x1={geom.palmGradStart.x}
          y1={geom.palmGradStart.y}
          x2={geom.palmGradEnd.x}
          y2={geom.palmGradEnd.y}>
          <stop offset="0%" stopColor={palette.palmTop} />
          <stop offset="100%" stopColor={palette.palmBottom} />
        </linearGradient>
      </defs>
      {hasShadow ? renderCore(true) : null}
      {renderCore(false)}
    </g>
  );
}

function SvgMotionTrail({ trail }: { trail: MotionTrailGeometry }) {
  const arrowSize = 6.5;
  const deg = (trail.endAngleA * 180) / Math.PI;

  return (
    <g>
      {trail.pathB ? (
        <path
          d={trail.pathB}
          fill="none"
          stroke="rgba(148, 163, 184, 0.42)"
          strokeWidth={2}
          strokeDasharray="4 4"
          strokeLinecap="round"
        />
      ) : null}
      {trail.startB ? (
        <circle
          cx={trail.startB.x}
          cy={trail.startB.y}
          r={3.2}
          fill="#94A3B8"
          stroke="#0B1117"
          strokeWidth={1.2}
        />
      ) : null}

      <path
        d={trail.pathA}
        fill="none"
        stroke="rgba(20, 184, 166, 0.62)"
        strokeWidth={2.5}
        strokeDasharray="5 4"
        strokeLinecap="round"
      />
      <circle
        cx={trail.startA.x}
        cy={trail.startA.y}
        r={4.5}
        fill="#14B8A6"
        stroke="#0B1117"
        strokeWidth={1.5}
      />
      {trail.hasArrowA ? (
        <g transform={`translate(${trail.endA.x} ${trail.endA.y}) rotate(${deg})`}>
          <path
            d={`M ${-arrowSize} ${-arrowSize * 0.68} L 1.5 0 L ${-arrowSize} ${arrowSize * 0.68}`}
            fill="none"
            stroke="#F59E0B"
            strokeWidth={2.4}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      ) : (
        <circle
          cx={trail.endA.x}
          cy={trail.endA.y}
          r={4.5}
          fill="#F59E0B"
          stroke="#0B1117"
          strokeWidth={1.5}
        />
      )}
    </g>
  );
}

function HandOverlayStageWebInner({
  size,
  frameA,
  frameB,
  scaleA,
  scaleB,
  trail,
}: HandOverlayStageProps) {
  const rawUid = useId();
  const uid = rawUid.replace(/[^a-zA-Z0-9_-]/g, '');
  const bgId = `stage-bg-${uid}`;
  const gradA = `palm-a-${uid}`;
  const gradB = `palm-b-${uid}`;

  const pad = 10;
  const tick = 8;

  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      style={{ display: 'block', userSelect: 'none' }}
      aria-hidden="true">
      <defs>
        <radialGradient id={bgId} cx="50%" cy="46%" r="60%">
          <stop offset="0%" stopColor="#17232E" />
          <stop offset="100%" stopColor="#0B1117" />
        </radialGradient>
      </defs>

      {/* Studio backdrop */}
      <rect x={0} y={0} width={size} height={size} fill={`url(#${bgId})`} />

      {/* Subtle crosshair & corner framing ticks */}
      <line
        x1={0}
        y1={size * 0.5}
        x2={size}
        y2={size * 0.5}
        stroke="rgba(148, 163, 184, 0.08)"
        strokeWidth={1}
      />
      <line
        x1={size * 0.5}
        y1={0}
        x2={size * 0.5}
        y2={size}
        stroke="rgba(148, 163, 184, 0.08)"
        strokeWidth={1}
      />
      <path
        d={[
          `M ${pad} ${pad + tick} L ${pad} ${pad} L ${pad + tick} ${pad}`,
          `M ${size - pad - tick} ${pad} L ${size - pad} ${pad} L ${size - pad} ${pad + tick}`,
          `M ${pad} ${size - pad - tick} L ${pad} ${size - pad} L ${pad + tick} ${size - pad}`,
          `M ${size - pad - tick} ${size - pad} L ${size - pad} ${size - pad} L ${size - pad} ${size - pad - tick}`,
        ].join(' ')}
        fill="none"
        stroke="rgba(45, 212, 191, 0.18)"
        strokeWidth={1.25}
        strokeLinecap="round"
      />

      {/* Dynamic motion trail behind hands */}
      {trail ? <SvgMotionTrail trail={trail} /> : null}

      {/* Secondary support hand first */}
      {frameB ? (
        <SvgHandLayer
          points={frameB}
          size={size}
          handScale={scaleB}
          palette={SECONDARY_HAND_PALETTE}
          gradId={gradB}
          hasShadow={false}
        />
      ) : null}

      {/* Primary hand on top */}
      <SvgHandLayer
        points={frameA}
        size={size}
        handScale={scaleA}
        palette={PRIMARY_HAND_PALETTE}
        gradId={gradA}
        hasShadow={Boolean(frameB)}
      />
    </svg>
  );
}

export const HandOverlayStage = React.memo(HandOverlayStageWebInner);
