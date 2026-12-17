import React from 'react';
import { StyleSheet, View } from 'react-native';

import {
  computeHandGeometry,
  type CapsulePart,
  type HandPalette,
  type MotionTrailGeometry,
  PRIMARY_HAND_PALETTE,
  SECONDARY_HAND_PALETTE,
} from '@/components/hand-overlay-geometry';

export interface HandOverlayStageProps {
  size: number;
  frameA: [number, number][];
  frameB?: [number, number][];
  scaleA: number;
  scaleB: number;
  trail?: MotionTrailGeometry | null;
}

function CapsuleView({
  seg,
  inflate,
  color,
}: {
  seg: CapsulePart;
  inflate: number;
  color: string;
}) {
  const diameter = seg.avgDiameter + inflate;
  const totalLen = seg.len + diameter;
  return (
    <View
      style={{
        position: 'absolute',
        left: seg.midX - totalLen * 0.5,
        top: seg.midY - diameter * 0.5,
        width: totalLen,
        height: diameter,
        borderRadius: diameter * 0.5,
        backgroundColor: color,
        transform: [{ rotate: `${seg.angle}rad` }],
      }}
    />
  );
}

function NativeHandLayer({
  points,
  size,
  handScale,
  palette,
}: {
  points: [number, number][];
  size: number;
  handScale: number;
  palette: HandPalette;
}) {
  const geom = computeHandGeometry(points, size, handScale);
  const pad = geom.strokeWidth * 2;
  const trimThickness = Math.max(1.5, geom.strokeWidth * 1.1);

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      {/* Wrist cuff + subtle teal/slate trim */}
      <View
        style={{
          position: 'absolute',
          left: geom.cuff.cx - geom.cuff.width * 0.5 - geom.strokeWidth,
          top: geom.cuff.cy - geom.cuff.height * 0.5 - geom.strokeWidth,
          width: geom.cuff.width + pad,
          height: geom.cuff.height + pad,
          borderRadius: 4,
          backgroundColor: palette.outline,
          transform: [{ rotate: `${geom.cuff.angle}rad` }],
        }}
      />
      <View
        style={{
          position: 'absolute',
          left: geom.cuff.cx - geom.cuff.width * 0.5,
          top: geom.cuff.cy - geom.cuff.height * 0.5,
          width: geom.cuff.width,
          height: geom.cuff.height,
          borderRadius: 3,
          backgroundColor: palette.cuffFill,
          transform: [{ rotate: `${geom.cuff.angle}rad` }],
        }}
      />
      <View
        style={{
          position: 'absolute',
          left: geom.cuff.trimCx - geom.cuff.width * 0.48,
          top: geom.cuff.trimCy - trimThickness * 0.5,
          width: geom.cuff.width * 0.96,
          height: trimThickness,
          borderRadius: trimThickness * 0.5,
          backgroundColor: palette.cuffTrim,
          transform: [{ rotate: `${geom.cuff.angle}rad` }],
        }}
      />

      {/* Palm Pass 1: Outer contour union */}
      <View
        style={{
          position: 'absolute',
          left: geom.palmCoreOval.cx - (geom.palmCoreOval.width + pad) * 0.5,
          top: geom.palmCoreOval.cy - (geom.palmCoreOval.height + pad) * 0.5,
          width: geom.palmCoreOval.width + pad,
          height: geom.palmCoreOval.height + pad,
          borderRadius: (geom.palmCoreOval.width + pad) * 0.45,
          backgroundColor: palette.outline,
          transform: [{ rotate: `${geom.palmCoreOval.angle}rad` }],
        }}
      />
      <View
        style={{
          position: 'absolute',
          left: geom.thenarOval.cx - (geom.thenarOval.width + pad) * 0.5,
          top: geom.thenarOval.cy - (geom.thenarOval.height + pad) * 0.5,
          width: geom.thenarOval.width + pad,
          height: geom.thenarOval.height + pad,
          borderRadius: (geom.thenarOval.height + pad) * 0.5,
          backgroundColor: palette.outline,
          transform: [{ rotate: `${geom.thenarOval.angle}rad` }],
        }}
      />
      {geom.palmCapsules.map((seg, i) => (
        <CapsuleView key={`po-${i}`} seg={seg} inflate={pad} color={palette.outline} />
      ))}

      {/* Palm Pass 2: Seamless inner fill */}
      <View
        style={{
          position: 'absolute',
          left: geom.palmCoreOval.cx - geom.palmCoreOval.width * 0.5,
          top: geom.palmCoreOval.cy - geom.palmCoreOval.height * 0.5,
          width: geom.palmCoreOval.width,
          height: geom.palmCoreOval.height,
          borderRadius: geom.palmCoreOval.width * 0.45,
          backgroundColor: palette.palmFill,
          transform: [{ rotate: `${geom.palmCoreOval.angle}rad` }],
        }}
      />
      <View
        style={{
          position: 'absolute',
          left: geom.thenarOval.cx - geom.thenarOval.width * 0.5,
          top: geom.thenarOval.cy - geom.thenarOval.height * 0.5,
          width: geom.thenarOval.width,
          height: geom.thenarOval.height,
          borderRadius: geom.thenarOval.height * 0.5,
          backgroundColor: palette.palmTop,
          transform: [{ rotate: `${geom.thenarOval.angle}rad` }],
        }}
      />
      {geom.palmCapsules.map((seg, i) => (
        <CapsuleView key={`pf-${i}`} seg={seg} inflate={0} color={palette.palmFill} />
      ))}

      {/* Subtle palmar crease */}
      {geom.palmCrease.length > 4 && (
        <View
          style={{
            position: 'absolute',
            left: geom.palmCrease.cx - geom.palmCrease.length * 0.5,
            top: geom.palmCrease.cy - 0.65,
            width: geom.palmCrease.length,
            height: 1.3,
            borderRadius: 1,
            backgroundColor: palette.crease,
            transform: [{ rotate: `${geom.palmCrease.angle}rad` }],
          }}
        />
      )}

      {/* Fingers rendered back-to-front with 2-pass silhouette + crease/nail detail */}
      {geom.fingers.map((finger) => {
        const fill = finger.isThumb ? palette.thumbFill : palette.fingerFill;
        const nailW = finger.nail.rx * 2;
        const nailH = finger.nail.ry * 2;
        return (
          <React.Fragment key={finger.name}>
            {finger.segments.map((seg, si) => (
              <CapsuleView
                key={`fo-${finger.name}-${si}`}
                seg={seg}
                inflate={pad}
                color={palette.outline}
              />
            ))}
            {finger.segments.map((seg, si) => (
              <CapsuleView
                key={`ff-${finger.name}-${si}`}
                seg={seg}
                inflate={0}
                color={fill}
              />
            ))}
            {finger.creases.map((cr, ci) => (
              <View
                key={`fc-${finger.name}-${ci}`}
                style={{
                  position: 'absolute',
                  left: cr.cx - cr.length * 0.5,
                  top: cr.cy - 0.6,
                  width: cr.length,
                  height: 1.2,
                  borderRadius: 1,
                  backgroundColor: palette.crease,
                  transform: [{ rotate: `${cr.angle}rad` }],
                }}
              />
            ))}
            <View
              style={{
                position: 'absolute',
                left: finger.nail.cx - nailW * 0.5,
                top: finger.nail.cy - nailH * 0.5,
                width: nailW,
                height: nailH,
                borderRadius: nailH * 0.5,
                backgroundColor: palette.nail,
                borderWidth: 0.75,
                borderColor: palette.nailRim,
                transform: [{ rotate: `${finger.nail.angle}rad` }],
              }}
            />
          </React.Fragment>
        );
      })}
    </View>
  );
}

function MotionTrailOverlay({ trail }: { trail: MotionTrailGeometry }) {
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      {trail.pointsB.map((pt, idx) => (
        <View
          key={`tb-${idx}`}
          style={{
            position: 'absolute',
            left: pt.x - 2,
            top: pt.y - 2,
            width: 4,
            height: 4,
            borderRadius: 2,
            backgroundColor: 'rgba(148, 163, 184, 0.42)',
          }}
        />
      ))}
      {trail.pointsA.map((pt, idx) => {
        const isStart = idx === 0;
        const isEnd = idx === trail.pointsA.length - 1;
        const r = isStart || isEnd ? 4.5 : 2;
        return (
          <View
            key={`ta-${idx}`}
            style={{
              position: 'absolute',
              left: pt.x - r,
              top: pt.y - r,
              width: r * 2,
              height: r * 2,
              borderRadius: r,
              backgroundColor: isStart
                ? '#14B8A6'
                : isEnd
                  ? '#F59E0B'
                  : 'rgba(20, 184, 166, 0.42)',
              borderWidth: isStart || isEnd ? 1 : 0,
              borderColor: '#0B1117',
            }}
          />
        );
      })}
    </View>
  );
}

function HandOverlayStageInner({
  size,
  frameA,
  frameB,
  scaleA,
  scaleB,
  trail,
}: HandOverlayStageProps) {
  return (
    <View style={[styles.container, { width: size, height: size }]} pointerEvents="none">
      <View style={styles.crosshairH} />
      <View style={styles.crosshairV} />
      {trail ? <MotionTrailOverlay trail={trail} /> : null}
      {frameB ? (
        <NativeHandLayer
          points={frameB}
          size={size}
          handScale={scaleB}
          palette={SECONDARY_HAND_PALETTE}
        />
      ) : null}
      <NativeHandLayer
        points={frameA}
        size={size}
        handScale={scaleA}
        palette={PRIMARY_HAND_PALETTE}
      />
    </View>
  );
}

export const HandOverlayStage = React.memo(HandOverlayStageInner);

const styles = StyleSheet.create({
  container: {
    position: 'relative',
    overflow: 'hidden',
  },
  crosshairH: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: '50%',
    height: 1,
    backgroundColor: 'rgba(148, 163, 184, 0.08)',
  },
  crosshairV: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: '50%',
    width: 1,
    backgroundColor: 'rgba(148, 163, 184, 0.08)',
  },
});
