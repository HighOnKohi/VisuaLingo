import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import React, { useMemo, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { SignGuideModal } from '@/components/SignGuideModal';
import { Card, Chip, ChunkyButton, ProgressBar } from '@/components/ui';
import { Palette, Radius, Spacing } from '@/constants/theme';
import { LANGUAGES } from '@/content/curriculum';
import { getSupportedSignCatalog } from '@/content/sign-demos';
import { findVocabById } from '@/content/vocabulary';
import { useApp } from '@/context/AppContext';
import { useTheme } from '@/hooks/use-theme';
import type { SignLanguage } from '@/lib/types';
import {
  HandScanner,
  type EngineTelemetryPayload,
  type RecognitionEvent,
} from '@/recognition/HandScanner';
import { getDynamicLabels, getDynamicSource, getRecognizer } from '@/recognition/models';
import {
  filterStaticLabelsForMode,
  MODE_CONFIGS,
} from '@/recognition/modes';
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

const MODE_ORDER: TranslatorMode[] = ['word', 'phrase', 'alphabet'];

export interface SignToEnglishViewProps {
  onPracticeSign?: (label: string) => void;
}

export function SignToEnglishView({ onPracticeSign }: SignToEnglishViewProps) {
  const theme = useTheme();
  const { language, customSigns } = useApp();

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
  const [showSupported, setShowSupported] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [guideInitialId, setGuideInitialId] = useState<string | null>(null);

  const staticRec = useMemo(
    () => getRecognizer(language, customSigns),
    [language, customSigns],
  );
  const dynSource = useMemo(
    () => getDynamicSource(language, customSigns),
    [language, customSigns],
  );
  const dynamicLabels = useMemo(
    () => (recMode === 'alphabet' ? [] : getDynamicLabels(language, customSigns)),
    [language, recMode, customSigns],
  );
  const staticLabels = useMemo(
    () => filterStaticLabelsForMode(recMode, staticRec.labels).sort(),
    [recMode, staticRec],
  );
  const signCatalog = useMemo(() => {
    void customSigns;
    return getSupportedSignCatalog(language, recMode);
  }, [language, recMode, customSigns]);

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

  const modeCfg = MODE_CONFIGS[recMode];
  const isHolding =
    telemetry.state === 'HAND_DETECTED' && telemetry.holdProgress > 0 && telemetry.holdProgress < 1;

  const liveVocabName = telemetry.liveLabel
    ? findVocabById(language, telemetry.liveLabel)?.filipino ?? telemetry.liveLabel
    : null;

  const statusColor =
    state.status === 'uncertain'
      ? theme.accentOrange
      : state.status === 'recognized'
        ? theme.accentGreen
        : telemetry.isMoving
          ? theme.accentOrange
          : isHolding
            ? theme.accentBlue
            : theme.textSecondary;

  const liveStatusText = telemetry.isMoving
    ? 'Collecting sign movement… finish gesture to classify'
    : telemetry.state === 'COOLDOWN'
      ? 'Sign recorded — relax hand before next sign'
      : isHolding && liveVocabName
        ? `Hold "${liveVocabName}" steady…`
        : state.statusMessage;

  const translationBadge =
    state.translation.kind === 'phrase'
      ? 'Phrase Translation'
      : state.translation.kind === 'phrase-in-progress'
        ? 'Building Phrase'
        : state.translation.kind === 'fingerspell'
          ? 'Fingerspelling'
          : state.translation.kind === 'single'
            ? 'Recognized Sign'
            : state.translation.kind === 'gloss-sequence'
              ? 'Sign Sequence'
              : `${modeCfg.label} Mode`;

  const primaryOutput = state.translation.filipino || state.translation.english;
  const secondaryGloss =
    state.translation.english &&
    state.translation.filipino &&
    state.translation.english.toLowerCase() !== state.translation.filipino.toLowerCase() &&
    state.translation.kind !== 'fingerspell'
      ? state.translation.english
      : null;

  return (
    <View style={styles.container}>
      {/* Header + Sign Guide shortcut */}
      <View style={styles.headerRow}>
        <View style={{ flex: 1, minWidth: 200 }}>
          <Text style={[styles.title, { color: theme.text }]}>Sign to Filipino</Text>
          <Text style={[styles.subtitle, { color: theme.textSecondary }]}>
            {modeCfg.description}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          onPress={() => openGuide(null)}
          style={({ pressed }) => [
            styles.guideBtn,
            {
              borderColor: theme.accentBlue,
              backgroundColor: theme.blueSoft,
              opacity: pressed ? 0.85 : 1,
            },
          ]}>
          <Ionicons name="book-outline" size={16} color={theme.accentBlue} />
          <Text style={[styles.guideBtnText, { color: theme.accentBlue }]}>
            Sign Guide ({signCatalog.length})
          </Text>
        </Pressable>
      </View>

      {/* Recognition Mode Selector: Words | Phrases | Alphabet + Pause */}
      <View style={styles.modeRow}>
        <View style={styles.modeChipsWrap}>
          {MODE_ORDER.map((m) => (
            <Chip
              key={m}
              label={MODE_CONFIGS[m].label}
              active={recMode === m}
              color={
                m === 'alphabet' ? Palette.blue : m === 'phrase' ? Palette.purple : Palette.green
              }
              onPress={() => handleModeSwitch(m)}
            />
          ))}
        </View>
        <Pressable
          accessibilityRole="button"
          onPress={() => setPaused((p) => !p)}
          style={({ pressed }) => [
            styles.pauseBtn,
            {
              borderColor: paused ? Palette.green : theme.border,
              backgroundColor: paused ? theme.greenSoft : theme.card,
              opacity: pressed ? 0.85 : 1,
            },
          ]}>
          <Ionicons
            name={paused ? 'play' : 'pause'}
            size={16}
            color={paused ? theme.accentGreen : theme.text}
          />
          <Text style={[styles.pauseText, { color: paused ? theme.accentGreen : theme.text }]}>
            {paused ? 'Resume' : 'Pause'}
          </Text>
        </Pressable>
      </View>

      {/* Live 2-hand temporal camera scanner */}
      <HandScanner
        language={language}
        mode={recMode}
        paused={paused || guideOpen}
        enableDynamic={recMode !== 'alphabet'}
        height={330}
        onRecognitionEvent={handleRecognitionEvent}
        onEngineState={handleEngineState}
      />

      {/* Temporal engine status & hold stability bar */}
      <Card
        style={[
          styles.statusCard,
          state.status === 'uncertain' && {
            borderColor: Palette.orange,
            backgroundColor: theme.orangeSoft,
          },
          state.status === 'recognized' && {
            borderColor: Palette.green,
            backgroundColor: theme.greenSoft,
          },
        ]}>
        <View style={styles.statusHeader}>
          <View style={styles.statusLeft}>
            <Ionicons
              name={
                state.status === 'uncertain'
                  ? 'alert-circle'
                  : state.status === 'recognized'
                    ? 'checkmark-circle'
                    : telemetry.isMoving
                      ? 'pulse'
                      : telemetry.state === 'COOLDOWN'
                        ? 'time-outline'
                        : 'hand-left-outline'
              }
              size={19}
              color={statusColor}
            />
            <Text style={[styles.statusText, { color: statusColor }]}>{liveStatusText}</Text>
          </View>
          <View style={[styles.handPill, { backgroundColor: theme.muted }]}>
            <Text style={[styles.handMeta, { color: theme.textSecondary }]}>
              {telemetry.handCount === 0
                ? 'No hand'
                : telemetry.handCount === 1
                  ? '1 hand'
                  : '2 hands'}
            </Text>
          </View>
        </View>
        {isHolding && (
          <ProgressBar progress={telemetry.holdProgress} color={Palette.blue} height={8} />
        )}
        {state.status === 'uncertain' && (
          <Pressable
            onPress={() => openGuide(null)}
            style={styles.uncertainGuideLink}
            hitSlop={6}>
            <Ionicons name="help-circle-outline" size={15} color={theme.accentBlue} />
            <Text style={[styles.uncertainGuideText, { color: theme.accentBlue }]}>
              Not sure how to sign it? Open Sign Guide ({signCatalog.length} demos) →
            </Text>
          </Pressable>
        )}
      </Card>

      {/* Filipino Translation Output Card */}
      <Card style={styles.outputCard}>
        <View style={styles.outputTop}>
          <Text style={[styles.outputKicker, { color: theme.accentBlue }]}>{translationBadge}</Text>
          {state.tokens.length > 0 && (
            <View style={styles.outputActions}>
              <Pressable
                accessibilityRole="button"
                onPress={handleUndo}
                style={({ pressed }) => [
                  styles.actionPill,
                  { backgroundColor: theme.blueSoft, opacity: pressed ? 0.8 : 1 },
                ]}>
                <Ionicons name="arrow-undo-outline" size={15} color={theme.accentBlue} />
                <Text style={[styles.actionLinkText, { color: theme.accentBlue }]}>Undo</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={handleClear}
                style={({ pressed }) => [
                  styles.actionPill,
                  { backgroundColor: theme.redSoft, opacity: pressed ? 0.8 : 1 },
                ]}>
                <Ionicons name="trash-outline" size={15} color={theme.accentRed} />
                <Text style={[styles.actionLinkText, { color: theme.accentRed }]}>Clear</Text>
              </Pressable>
            </View>
          )}
        </View>

        <Text
          style={[
            styles.translationBig,
            { color: primaryOutput ? theme.text : theme.textSecondary },
          ]}>
          {primaryOutput ||
            (recMode === 'alphabet'
              ? 'Hold a letter handshape to fingerspell…'
              : recMode === 'phrase'
                ? 'Perform a sign sequence (e.g. MAGANDANG UMAGA)…'
                : 'Perform a supported FSL vocabulary sign…')}
        </Text>

        {secondaryGloss && (
          <Text style={[styles.secondaryGloss, { color: theme.textSecondary }]}>
            {secondaryGloss}
          </Text>
        )}

        {state.translation.grammarNote && (
          <Text style={[styles.grammarNote, { color: theme.textSecondary }]}>
            {state.translation.grammarNote}
          </Text>
        )}

        {state.translation.nextExpected && state.translation.nextExpected.length > 0 && (
          <View style={styles.nextRow}>
            <Text style={[styles.nextLabel, { color: theme.accentPurple }]}>Next sign:</Text>
            {state.translation.nextExpected.map((g) => (
              <View key={g} style={[styles.nextBadge, { backgroundColor: theme.purpleSoft }]}>
                <Text style={[styles.nextBadgeText, { color: theme.accentPurple }]}>{g}</Text>
              </View>
            ))}
          </View>
        )}

        {/* Recognized gloss chips */}
        {state.tokens.length > 0 && (
          <View style={styles.tokenRow}>
            {state.tokens.map((tok, i) => (
              <View
                key={`${tok.id}-${tok.at}-${i}`}
                style={[
                  styles.tokenChip,
                  {
                    backgroundColor: tok.kind === 'dynamic' ? theme.purpleSoft : theme.greenSoft,
                    borderColor: tok.kind === 'dynamic' ? Palette.purple : Palette.green,
                  },
                ]}>
                <Text style={[styles.tokenGloss, { color: theme.text }]}>{tok.gloss}</Text>
                <Text style={[styles.tokenConf, { color: theme.textSecondary }]}>
                  {Math.round(tok.confidence * 100)}%
                </Text>
              </View>
            ))}
          </View>
        )}
      </Card>

      {/* Supported vocabulary & model status for active mode */}
      <Card style={styles.supportedCard}>
        <Pressable
          accessibilityRole="button"
          onPress={() => setShowSupported((s) => !s)}
          style={styles.supportedHeader}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.sectionTitle, { color: theme.text }]}>
              Active {LANGUAGES[language].short} {modeCfg.label} Signs
            </Text>
            <Text style={[styles.sectionSub, { color: theme.textSecondary }]}>
              {staticLabels.length} static ({staticRec.source}) · {dynamicLabels.length} dynamic (
              {recMode === 'alphabet'
                ? 'disabled in Alphabet mode'
                : dynSource === 'none'
                  ? 'train FSL model'
                  : dynSource}
              )
            </Text>
          </View>
          <View style={[styles.chevronWrap, { backgroundColor: theme.muted }]}>
            <Ionicons
              name={showSupported ? 'chevron-up' : 'chevron-down'}
              size={20}
              color={theme.text}
            />
          </View>
        </Pressable>

        {showSupported && (
          <View style={styles.supportedBody}>
            {signCatalog.filter((s) => s.motion === 'dynamic').length > 0 && (
              <View style={styles.groupBlock}>
                <Text style={[styles.groupLabel, { color: theme.accentPurple }]}>
                  Dynamic signs ({dynSource === 'model' ? 'trained AI model' : 'starter motion'})
                </Text>
                <View style={styles.chipWrap}>
                  {signCatalog
                    .filter((s) => s.motion === 'dynamic')
                    .map((item) => (
                      <Chip
                        key={item.id}
                        label={`${item.filipino}${item.hands === 2 ? ' (2H)' : ''}`}
                        active={false}
                        color={Palette.purple}
                        onPress={() => openGuide(item.id)}
                      />
                    ))}
                </View>
              </View>
            )}

            {signCatalog.filter((s) => s.motion === 'static').length > 0 && (
              <View style={styles.groupBlock}>
                <Text style={[styles.groupLabel, { color: theme.accentGreen }]}>
                  Static {recMode === 'alphabet' ? 'letters' : 'word signs'} ({staticRec.source})
                </Text>
                <View style={styles.chipWrap}>
                  {signCatalog
                    .filter((s) => s.motion === 'static')
                    .map((item) => (
                      <Chip
                        key={item.id}
                        label={recMode === 'alphabet' ? item.id : item.filipino}
                        active={false}
                        color={Palette.green}
                        onPress={() => openGuide(item.id)}
                      />
                    ))}
                </View>
              </View>
            )}

            <Text style={[styles.tapTip, { color: theme.textSecondary }]}>
              Tap any sign above to see its animated hand demo, gloss, and instructions. Mode isolation ensures{' '}
              {recMode === 'alphabet'
                ? 'words/phrases never interrupt fingerspelling'
                : 'stray alphabet letters never override words or phrases'}
              .
            </Text>

            {dynSource === 'none' && recMode !== 'alphabet' && (
              <View style={[styles.fslNotice, { backgroundColor: theme.muted }]}>
                <Ionicons name="information-circle-outline" size={18} color={theme.accentBlue} />
                <Text style={[styles.fslNoticeText, { color: theme.textSecondary }]}>
                  Train or update the FSL dynamic model from FSL-105 or webcam clips with{' '}
                  <Text style={{ fontWeight: '700', color: theme.text }}>
                    ml/train_sequences.py --language fsl --group-by-source --install
                  </Text>
                  .
                </Text>
              </View>
            )}

            {state.tokens.length > 0 && (
              <ChunkyButton
                title="Clear Translation"
                variant="outline"
                compact
                icon="refresh"
                onPress={handleClear}
              />
            )}
          </View>
        )}
      </Card>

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
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  guideBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 44,
    borderWidth: 1.5,
    borderRadius: Radius.pill,
    paddingHorizontal: Spacing.md + 2,
    paddingVertical: 10,
  },
  guideBtnText: { fontSize: 13, fontWeight: '800' },
  uncertainGuideLink: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingTop: 4 },
  uncertainGuideText: { fontSize: 13, fontWeight: '800', flex: 1 },
  title: { fontSize: 24, fontWeight: '900', letterSpacing: -0.3 },
  subtitle: { fontSize: 14, lineHeight: 20, marginTop: 3 },
  modeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  modeChipsWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  pauseBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 42,
    borderWidth: 1.5,
    borderRadius: Radius.pill,
    paddingHorizontal: Spacing.md + 2,
    paddingVertical: 9,
  },
  pauseText: { fontSize: 13, fontWeight: '800' },
  statusCard: { gap: Spacing.sm, paddingVertical: Spacing.md },
  statusHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  statusLeft: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, flex: 1 },
  statusText: { fontSize: 14, fontWeight: '800', flex: 1, lineHeight: 20 },
  handPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radius.pill,
  },
  handMeta: { fontSize: 12, fontWeight: '700' },
  outputCard: { gap: Spacing.sm },
  outputTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  outputKicker: { fontSize: 12, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.7 },
  outputActions: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  actionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    minHeight: 38,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: Radius.pill,
  },
  actionLinkText: { fontSize: 13, fontWeight: '800' },
  translationBig: { fontSize: 25, fontWeight: '900', lineHeight: 32, letterSpacing: -0.3 },
  secondaryGloss: { fontSize: 14, fontWeight: '600', marginTop: -2 },
  grammarNote: { fontSize: 13, lineHeight: 20 },
  nextRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  nextLabel: { fontSize: 12, fontWeight: '800' },
  nextBadge: {
    borderRadius: Radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  nextBadgeText: { fontSize: 12, fontWeight: '800' },
  tokenRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs + 2, marginTop: Spacing.xs },
  tokenChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1.5,
    borderRadius: Radius.pill,
    paddingHorizontal: 11,
    paddingVertical: 5,
  },
  tokenGloss: { fontSize: 12, fontWeight: '800' },
  tokenConf: { fontSize: 11, fontWeight: '700', fontVariant: ['tabular-nums'] },
  supportedCard: { gap: Spacing.sm },
  supportedHeader: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, minHeight: 44 },
  chevronWrap: {
    width: 36,
    height: 36,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionTitle: { fontSize: 16, fontWeight: '800' },
  sectionSub: { fontSize: 12, marginTop: 2 },
  supportedBody: { gap: Spacing.md, marginTop: Spacing.xs },
  groupBlock: { gap: Spacing.sm },
  groupLabel: { fontSize: 12, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.6 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  tapTip: { fontSize: 13, lineHeight: 19 },
  fslNotice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm,
    padding: Spacing.md,
    borderRadius: Radius.md,
  },
  fslNoticeText: { flex: 1, fontSize: 12, lineHeight: 18 },
});
