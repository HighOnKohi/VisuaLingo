import * as Haptics from 'expo-haptics';
import React, { useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { RecognitionPerfPanel } from '@/components/RecognitionPerfPanel';
import { SignGuideModal } from '@/components/SignGuideModal';
import {
  ChunkyButton,
  IconButton,
  ModeSelector,
  StatusBadge,
  type ModeOption,
} from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { findVocabById } from '@/content/vocabulary';
import { useApp } from '@/context/AppContext';
import { useTheme } from '@/hooks/use-theme';
import type { SignLanguage } from '@/lib/types';
import {
  HandScanner,
  type EngineTelemetryPayload,
  type RecognitionEvent,
} from '@/recognition/HandScanner';
import { MODE_CONFIGS, type PrimaryRecognitionMode } from '@/recognition/modes';
import {
  SignTranslationSession,
  type SessionUpdate,
} from '@/translation/sign-to-english';

function makeEmptyUpdate(mode: PrimaryRecognitionMode): SessionUpdate {
  return {
    mode,
    committed: null,
    status: 'idle',
    statusMessage: 'Show a supported FSL sign to begin.',
    holdProgress: 0,
    tokens: [],
    translation: { kind: 'empty', filipino: '', english: '' },
  };
}

const MODE_OPTIONS: ModeOption<PrimaryRecognitionMode>[] = [
  {
    id: 'mixed',
    label: MODE_CONFIGS.mixed.shortLabel,
    description: MODE_CONFIGS.mixed.description,
    icon: 'layers-outline',
  },
  {
    id: 'static',
    label: MODE_CONFIGS.static.shortLabel,
    description: MODE_CONFIGS.static.description,
    icon: 'hand-left-outline',
  },
  {
    id: 'dynamic',
    label: MODE_CONFIGS.dynamic.shortLabel,
    description: MODE_CONFIGS.dynamic.description,
    icon: 'pulse-outline',
  },
];

export interface SignToEnglishViewProps {
  onPracticeSign?: (label: string) => void;
}

export function SignToEnglishView({ onPracticeSign }: SignToEnglishViewProps) {
  const theme = useTheme();
  const { height: windowHeight } = useWindowDimensions();
  const { language, settings } = useApp();

  // Mixed is always the default mode for a fresh Camera session.
  const [recMode, setRecMode] = useState<PrimaryRecognitionMode>('mixed');
  const sessionRef = useRef<SignTranslationSession | null>(null);
  const [state, setState] = useState<SessionUpdate>(() => makeEmptyUpdate('mixed'));
  const [telemetry, setTelemetry] = useState<EngineTelemetryPayload>({
    state: 'IDLE',
    mode: 'mixed',
    handCount: 0,
    isMoving: false,
    holdProgress: 0,
    liveLabel: null,
    confidence: 0,
    fps: 0,
    cameraFps: 0,
    inferMs: 0,
    avgInferMs: 0,
    droppedFrames: 0,
    bufferFrames: 0,
    motionSpeed: 0,
  });
  const [paused, setPaused] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [guideInitialId, setGuideInitialId] = useState<string | null>(null);

  const openGuide = (signId: string | null = null) => {
    setGuideInitialId(signId);
    setGuideOpen(true);
  };

  const getSession = (lang: SignLanguage, mode: PrimaryRecognitionMode): SignTranslationSession => {
    if (!sessionRef.current) {
      sessionRef.current = new SignTranslationSession(lang, { mode });
    } else {
      if (sessionRef.current.getLanguage() !== lang) sessionRef.current.setLanguage(lang);
      if (sessionRef.current.getMode() !== mode) sessionRef.current.setMode(mode);
    }
    return sessionRef.current;
  };

  const triggerHaptic = () => {
    if (Platform.OS !== 'web') {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    }
  };

  const handleModeSwitch = (next: PrimaryRecognitionMode) => {
    if (next === recMode) return;
    setRecMode(next);
    setState(getSession(language, next).setMode(next));
  };

  const handleEngineState = (next: EngineTelemetryPayload) => {
    setTelemetry(next);
  };

  const handleRecognitionEvent = (event: RecognitionEvent) => {
    const next = getSession(language, recMode).pushEvent(event);
    if (next.committed) triggerHaptic();
    setState(next);
  };

  const handleUndo = () => {
    setState(getSession(language, recMode).undo());
  };

  const handleClear = () => {
    setState(getSession(language, recMode).clear());
  };

  const handleAppendManual = (label: string) => {
    setState(getSession(language, recMode).appendManual(label));
  };

  const isHolding =
    telemetry.state === 'HAND_DETECTED' && telemetry.holdProgress > 0 && telemetry.holdProgress < 1;

  const liveVocabName = telemetry.liveLabel
    ? findVocabById(language, telemetry.liveLabel)?.filipino ?? telemetry.liveLabel
    : null;

  const primaryOutput = state.translation.filipino || state.translation.english;
  const secondaryGloss =
    state.translation.english &&
    state.translation.filipino &&
    state.translation.english.toLowerCase() !== state.translation.filipino.toLowerCase() &&
    state.translation.kind !== 'fingerspell'
      ? state.translation.english
      : null;

  const lastToken = state.tokens[state.tokens.length - 1] ?? null;

  let overlayMain = '';
  let overlaySub: string | null = null;
  let overlayAccent = '#F3F6F8';

  if (paused) {
    overlayMain = 'Recognition paused';
    overlayAccent = '#94A3B8';
  } else if (isHolding && liveVocabName) {
    overlayMain = `Hold "${liveVocabName}" steady…`;
    overlayAccent = '#2DD4BF';
  } else if (telemetry.isMoving) {
    overlayMain = recMode === 'static' ? 'Hand moving — hold still to classify' : 'Tracking movement…';
    overlayAccent = '#FBBF24';
  } else if (state.status === 'uncertain') {
    overlayMain = 'Sign not recognized — try again';
    overlayAccent = '#FBBF24';
  } else if (primaryOutput) {
    overlayMain = primaryOutput;
    overlaySub = secondaryGloss;
    overlayAccent = '#FFFFFF';
  } else {
    overlayMain =
      recMode === 'static'
        ? 'Hold a handshape steady'
        : recMode === 'dynamic'
          ? 'Perform a movement sign'
          : 'Hold a shape or sign a movement';
    overlayAccent = '#CBD5E1';
  }

  const cameraHeight = Math.min(430, Math.max(310, Math.round(windowHeight * 0.45)));

  return (
    <View style={styles.container}>
      {/* 1. Prominent 3-mode selector: Mixed (Default) | Static | Dynamic */}
      <ModeSelector
        options={MODE_OPTIONS}
        value={recMode}
        onChange={handleModeSwitch}
        showDescription
      />

      {/* 2. Spacious camera preview stage + live status overlay */}
      <View style={[styles.cameraStage, { borderColor: theme.border }]}>
        <HandScanner
          language={language}
          mode={recMode}
          paused={paused || guideOpen}
          compactHud
          enableDynamic={recMode !== 'static'}
          height={cameraHeight}
          onRecognitionEvent={handleRecognitionEvent}
          onEngineState={handleEngineState}
        />

        <View pointerEvents="none" style={styles.floatingCaption}>
          <Text style={[styles.floatingMain, { color: overlayAccent }]} numberOfLines={2}>
            {overlayMain}
          </Text>
          {overlaySub ? (
            <Text style={styles.floatingSub} numberOfLines={1}>
              {overlaySub}
            </Text>
          ) : null}
        </View>
      </View>

      {/* 3. Workspace action strip */}
      <View style={styles.actionRow}>
        <StatusBadge
          label={
            paused
              ? 'Paused'
              : telemetry.handCount === 0
                ? 'No hand'
                : telemetry.isMoving
                  ? 'Motion active'
                  : 'Ready'
          }
          tone={
            paused
              ? 'neutral'
              : telemetry.handCount === 0
                ? 'neutral'
                : telemetry.isMoving
                  ? 'warning'
                  : 'primary'
          }
        />
        <View style={styles.actionBtns}>
          <IconButton
            icon={paused ? 'play' : 'pause'}
            label={paused ? 'Resume camera' : 'Pause camera'}
            tone={paused ? 'primary' : 'neutral'}
            onPress={() => setPaused((p) => !p)}
          />
          <ChunkyButton
            title="Sign guide"
            variant="outline"
            compact
            icon="book-outline"
            onPress={() => openGuide(null)}
          />
        </View>
      </View>

      {/* 4. Recognition Output & History */}
      {(state.tokens.length > 0 || state.status === 'uncertain' || Boolean(state.translation.grammarNote)) && (
        <View
          style={[
            styles.outputStrip,
            { backgroundColor: theme.card, borderColor: theme.border },
          ]}>
          {state.tokens.length > 0 && (
            <View style={styles.outputHeader}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={[styles.outputText, { color: theme.text }]}>
                  {primaryOutput}
                </Text>
                {secondaryGloss ? (
                  <Text style={[styles.outputSecondary, { color: theme.textSecondary }]}>
                    {secondaryGloss}
                  </Text>
                ) : null}
                {lastToken ? (
                  <Text style={[styles.confLine, { color: theme.textSecondary }]}>
                    Confidence {Math.round(lastToken.confidence * 100)}% · {lastToken.kind}
                  </Text>
                ) : null}
              </View>
              <View style={styles.outputActions}>
                <IconButton
                  icon="arrow-undo-outline"
                  label="Undo last sign"
                  onPress={handleUndo}
                />
                <IconButton
                  icon="trash-outline"
                  label="Clear recognition history"
                  tone="danger"
                  onPress={handleClear}
                />
              </View>
            </View>
          )}

          {state.translation.nextExpected && state.translation.nextExpected.length > 0 && (
            <Text style={[styles.nextHint, { color: theme.accentGreen }]}>
              Next sign: {state.translation.nextExpected.join(' / ')}
            </Text>
          )}

          {state.tokens.length > 1 && (
            <View style={styles.glossRow}>
              {state.tokens.map((tok, i) => (
                <View
                  key={`${tok.id}-${tok.at}-${i}`}
                  style={[styles.glossPill, { backgroundColor: theme.muted }]}>
                  <Text style={[styles.glossText, { color: theme.textSecondary }]}>
                    {tok.gloss}
                  </Text>
                </View>
              ))}
            </View>
          )}

          {state.translation.grammarNote && (
            <Text style={[styles.grammarNote, { color: theme.textSecondary }]}>
              {state.translation.grammarNote}
            </Text>
          )}

          {state.status === 'uncertain' && (
            <Pressable
              accessibilityRole="button"
              onPress={() => openGuide(null)}
              hitSlop={6}
              style={styles.guideHintRow}>
              <Text style={[styles.guideHintText, { color: theme.tint }]}>
                Check handshape &amp; motion in Sign guide →
              </Text>
            </Pressable>
          )}
        </View>
      )}

      {/* 5. Optional Developer Performance Monitor (off by default in Profile settings) */}
      <RecognitionPerfPanel telemetry={telemetry} visible={settings.show_perf_panel} />

      <SignGuideModal
        visible={guideOpen}
        onClose={() => setGuideOpen(false)}
        language={language}
        mode={recMode}
        initialSignId={guideInitialId}
        onPracticeSign={onPracticeSign}
        onTestDecode={handleAppendManual}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: Spacing.md },
  cameraStage: {
    position: 'relative',
    borderRadius: Radius.xl,
    borderWidth: 1,
    overflow: 'hidden',
  },
  floatingCaption: {
    position: 'absolute',
    bottom: 20,
    left: 12,
    right: 12,
    backgroundColor: 'rgba(14, 19, 24, 0.86)',
    borderRadius: Radius.md,
    paddingHorizontal: 14,
    paddingVertical: 10,
    alignItems: 'center',
    gap: 2,
  },
  floatingMain: {
    fontSize: 17,
    fontWeight: '700',
    textAlign: 'center',
    lineHeight: 22,
  },
  floatingSub: {
    color: '#94A3B8',
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
  },
  actionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  actionBtns: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: Spacing.sm,
    maxWidth: '100%',
    flexShrink: 1,
  },
  outputStrip: {
    borderWidth: 1,
    borderRadius: Radius.lg,
    padding: Spacing.md + 2,
    gap: Spacing.sm,
  },
  outputHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  outputText: { fontSize: 19, fontWeight: '800', lineHeight: 25 },
  outputSecondary: { fontSize: 13, fontWeight: '600', marginTop: 2 },
  confLine: { fontSize: 11.5, fontWeight: '600', marginTop: 3 },
  outputActions: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs },
  nextHint: { fontSize: 13, fontWeight: '700' },
  glossRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs },
  glossPill: {
    borderRadius: Radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  glossText: { fontSize: 12, fontWeight: '700' },
  grammarNote: { fontSize: 12.5, lineHeight: 18 },
  guideHintRow: { minHeight: 34, justifyContent: 'center' },
  guideHintText: { fontSize: 13, fontWeight: '700' },
});
