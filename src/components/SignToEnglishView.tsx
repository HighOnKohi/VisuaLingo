import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import React, { useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { SignGuideModal } from '@/components/SignGuideModal';
import { Chip, ChunkyButton } from '@/components/ui';
import { Palette, Radius, Spacing } from '@/constants/theme';
import { findVocabById } from '@/content/vocabulary';
import { useApp } from '@/context/AppContext';
import { useTheme } from '@/hooks/use-theme';
import type { SignLanguage } from '@/lib/types';
import {
  HandScanner,
  type EngineTelemetryPayload,
  type RecognitionEvent,
} from '@/recognition/HandScanner';
import { MODE_CONFIGS } from '@/recognition/modes';
import {
  SignTranslationSession,
  type SessionUpdate,
  type TranslatorMode,
} from '@/translation/sign-to-english';

function makeEmptyUpdate(mode: TranslatorMode): SessionUpdate {
  return {
    mode,
    committed: null,
    status: 'idle',
    statusMessage: 'Show a supported sign to begin.',
    holdProgress: 0,
    tokens: [],
    translation: { kind: 'empty', filipino: '', english: '' },
  };
}

const MODE_ORDER: { id: TranslatorMode; label: string }[] = [
  { id: 'word', label: 'Words' },
  { id: 'phrase', label: 'Phrases' },
  { id: 'alphabet', label: 'A–Z' },
];

export interface SignToEnglishViewProps {
  onPracticeSign?: (label: string) => void;
}

export function SignToEnglishView({ onPracticeSign }: SignToEnglishViewProps) {
  const theme = useTheme();
  const { height: windowHeight } = useWindowDimensions();
  const { language } = useApp();

  const [recMode, setRecMode] = useState<TranslatorMode>('word');
  const sessionRef = useRef<SignTranslationSession | null>(null);
  const [state, setState] = useState<SessionUpdate>(() => makeEmptyUpdate('word'));
  const [telemetry, setTelemetry] = useState<EngineTelemetryPayload>({
    state: 'IDLE',
    handCount: 0,
    isMoving: false,
    holdProgress: 0,
    liveLabel: null,
    fps: 0,
    inferMs: 0,
  });
  const [paused, setPaused] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [guideInitialId, setGuideInitialId] = useState<string | null>(null);

  const openGuide = (signId: string | null = null) => {
    setGuideInitialId(signId);
    setGuideOpen(true);
  };

  const getSession = (lang: SignLanguage, mode: TranslatorMode): SignTranslationSession => {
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

  const handleModeSwitch = (next: TranslatorMode) => {
    if (next === recMode) return;
    setRecMode(next);
    setState(getSession(language, next).setMode(next));
  };

  const handleEngineState = (next: EngineTelemetryPayload) => {
    setTelemetry((prev) => {
      if (
        prev.state === next.state &&
        prev.handCount === next.handCount &&
        prev.isMoving === next.isMoving &&
        prev.liveLabel === next.liveLabel &&
        Math.round(prev.holdProgress * 5) === Math.round(next.holdProgress * 5)
      ) {
        return prev;
      }
      return next;
    });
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

  // Determine floating caption overlay content
  let overlayMain = '';
  let overlaySub: string | null = null;
  let overlayAccent = '#F2F7FA';

  if (paused) {
    overlayMain = 'Camera paused';
    overlayAccent = '#94A8B7';
  } else if (isHolding && liveVocabName) {
    overlayMain = `Hold "${liveVocabName}" steady…`;
    overlayAccent = '#56C7FF';
  } else if (telemetry.isMoving) {
    overlayMain = 'Signing…';
    overlayAccent = '#FFB647';
  } else if (state.status === 'uncertain') {
    overlayMain = 'Not recognized — try again';
    overlayAccent = '#FFB647';
  } else if (primaryOutput) {
    overlayMain = primaryOutput;
    overlaySub = secondaryGloss;
    overlayAccent = '#FFFFFF';
  } else {
    overlayMain =
      recMode === 'alphabet'
        ? 'Hold a letter A–Z'
        : recMode === 'phrase'
          ? 'Sign a phrase'
          : 'Show a sign to translate';
    overlayAccent = '#CBD7E0';
  }

  const cameraHeight = Math.min(420, Math.max(320, Math.round(windowHeight * 0.46)));

  return (
    <View style={styles.container}>
      {/* 1. Immersive camera stage with floating translation caption */}
      <View style={styles.cameraStage}>
        <HandScanner
          language={language}
          mode={recMode}
          paused={paused || guideOpen}
          compactHud
          enableDynamic={recMode !== 'alphabet'}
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

      {/* 2. Compact mode switcher + Pause toggle */}
      <View style={styles.controlStrip}>
        <View style={styles.modeChipsWrap}>
          {MODE_ORDER.map((m) => (
            <Chip
              key={m.id}
              label={m.label}
              active={recMode === m.id}
              color={Palette.green}
              onPress={() => handleModeSwitch(m.id)}
            />
          ))}
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={paused ? 'Resume camera' : 'Pause camera'}
          hitSlop={6}
          onPress={() => setPaused((p) => !p)}
          style={({ pressed }) => [
            styles.pauseBtn,
            {
              borderColor: paused ? Palette.green : theme.border,
              backgroundColor: paused ? theme.greenSoft : theme.card,
              opacity: pressed ? 0.8 : 1,
            },
          ]}>
          <Ionicons
            name={paused ? 'play' : 'pause'}
            size={18}
            color={paused ? theme.accentGreen : theme.text}
          />
        </Pressable>
      </View>

      {/* 3. Clean translation output & history strip */}
      {(state.tokens.length > 0 || state.status === 'uncertain' || Boolean(state.translation.grammarNote)) && (
        <View
          style={[
            styles.outputStrip,
            { backgroundColor: theme.card, borderColor: theme.border },
          ]}>
          {state.tokens.length > 0 && (
            <View style={styles.outputHeader}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.outputText, { color: theme.text }]}>
                  {primaryOutput}
                </Text>
                {secondaryGloss ? (
                  <Text style={[styles.outputSecondary, { color: theme.textSecondary }]}>
                    {secondaryGloss}
                  </Text>
                ) : null}
              </View>
              <View style={styles.outputActions}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Undo last sign"
                  hitSlop={6}
                  onPress={handleUndo}
                  style={({ pressed }) => [
                    styles.iconAction,
                    { backgroundColor: theme.muted, opacity: pressed ? 0.75 : 1 },
                  ]}>
                  <Ionicons name="arrow-undo-outline" size={18} color={theme.text} />
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Clear translation"
                  hitSlop={6}
                  onPress={handleClear}
                  style={({ pressed }) => [
                    styles.iconAction,
                    { backgroundColor: theme.redSoft, opacity: pressed ? 0.75 : 1 },
                  ]}>
                  <Ionicons name="trash-outline" size={18} color={theme.accentRed} />
                </Pressable>
              </View>
            </View>
          )}

          {state.translation.nextExpected && state.translation.nextExpected.length > 0 && (
            <Text style={[styles.nextHint, { color: theme.accentGreen }]}>
              Next: {state.translation.nextExpected.join(' / ')}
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
              <Text style={[styles.guideHintText, { color: theme.accentGreen }]}>
                Unsure how to sign it? Open sign guide →
              </Text>
            </Pressable>
          )}
        </View>
      )}

      {/* Quiet subtitle for active mode if nothing decoded yet */}
      {state.tokens.length === 0 && state.status !== 'uncertain' && (
        <Text style={[styles.modeHint, { color: theme.textSecondary }]}>
          {MODE_CONFIGS[recMode].description}
        </Text>
      )}

      {/* 4. Bottom Sign guide button */}
      <ChunkyButton
        title="Sign guide"
        variant="outline"
        compact
        icon="book-outline"
        fullWidth
        onPress={() => openGuide(null)}
      />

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
    overflow: 'hidden',
  },
  floatingCaption: {
    position: 'absolute',
    bottom: 22,
    left: 12,
    right: 12,
    backgroundColor: 'rgba(13, 21, 27, 0.84)',
    borderRadius: Radius.lg,
    paddingHorizontal: 14,
    paddingVertical: 10,
    alignItems: 'center',
    gap: 2,
  },
  floatingMain: {
    fontSize: 18,
    fontWeight: '800',
    textAlign: 'center',
    lineHeight: 23,
  },
  floatingSub: {
    color: '#A9BAC6',
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
  },
  controlStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.xs,
  },
  modeChipsWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: Spacing.xs + 2,
  },
  pauseBtn: {
    width: 44,
    height: 40,
    borderWidth: 1,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  outputStrip: {
    borderWidth: 1,
    borderRadius: Radius.lg,
    padding: Spacing.md,
    gap: Spacing.sm,
  },
  outputHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  outputText: { fontSize: 20, fontWeight: '800', lineHeight: 26 },
  outputSecondary: { fontSize: 13, fontWeight: '600', marginTop: 2 },
  outputActions: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs },
  iconAction: {
    width: 40,
    height: 40,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nextHint: { fontSize: 13, fontWeight: '700' },
  glossRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs },
  glossPill: {
    borderRadius: Radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  glossText: { fontSize: 12, fontWeight: '700' },
  grammarNote: { fontSize: 13, lineHeight: 19 },
  guideHintRow: { minHeight: 36, justifyContent: 'center' },
  guideHintText: { fontSize: 13, fontWeight: '700' },
  modeHint: { fontSize: 13, lineHeight: 19, paddingHorizontal: 2 },
});
