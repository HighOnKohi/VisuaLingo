import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import React, { useMemo, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { SignGuideModal } from '@/components/SignGuideModal';
import { Card, Chip, ChunkyButton, ProgressBar } from '@/components/ui';
import { Palette, Radius, Spacing } from '@/constants/theme';
import { LANGUAGES } from '@/content/curriculum';
import { getSupportedSignCatalog } from '@/content/sign-demos';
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
    translation: { kind: 'empty', english: '' },
  };
}

const MODE_ORDER: TranslatorMode[] = ['word', 'phrase', 'alphabet'];

export interface SignToEnglishViewProps {
  onPracticeSign?: (label: string) => void;
}

export function SignToEnglishView({ onPracticeSign }: SignToEnglishViewProps) {
  const theme = useTheme();
  const { language, setLanguage, customSigns } = useApp();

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

  const handleLanguageSwitch = async (next: SignLanguage) => {
    if (next === language) return;
    await setLanguage(next);
    setState(getSession(next, recMode).clear());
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
  const isHolding = telemetry.state === 'HAND_DETECTED' && telemetry.holdProgress > 0 && telemetry.holdProgress < 1;

  const statusColor =
    state.status === 'uncertain'
      ? Palette.orangeDark
      : state.status === 'recognized'
        ? Palette.greenDark
        : telemetry.isMoving
          ? Palette.orangeDark
          : isHolding
            ? Palette.blueDark
            : theme.textSecondary;

  const liveStatusText = telemetry.isMoving
    ? 'Collecting sign movement… finish gesture to classify'
    : telemetry.state === 'COOLDOWN'
      ? 'Sign recorded — relax hand before next sign'
      : isHolding && telemetry.liveLabel
        ? `Hold "${telemetry.liveLabel}" steady…`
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

  return (
    <View style={styles.container}>
      {/* Header + Sign Guide shortcut */}
      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <Text style={[styles.title, { color: theme.text }]}>Sign to English</Text>
          <Text style={[styles.subtitle, { color: theme.textSecondary }]}>
            {modeCfg.description}
          </Text>
        </View>
        <Pressable
          onPress={() => openGuide(null)}
          style={[styles.guideBtn, { borderColor: Palette.blue, backgroundColor: 'rgba(28, 176, 246, 0.1)' }]}>
          <Ionicons name="book-outline" size={15} color={Palette.blueDark} />
          <Text style={[styles.guideBtnText, { color: Palette.blueDark }]}>
            Sign Guide ({signCatalog.length})
          </Text>
        </Pressable>
      </View>

      {/* Recognition Mode Selector: Words | Phrases | Alphabet */}
      <View style={styles.modeRow}>
        {MODE_ORDER.map((m) => (
          <Chip
            key={m}
            label={MODE_CONFIGS[m].label}
            active={recMode === m}
            color={m === 'alphabet' ? Palette.blue : m === 'phrase' ? Palette.purple : Palette.green}
            onPress={() => handleModeSwitch(m)}
          />
        ))}
      </View>

      {/* ASL / FSL selector + Pause */}
      <View style={styles.langRow}>
        {(['asl', 'fsl'] as SignLanguage[]).map((lang) => (
          <Chip
            key={lang}
            label={`${LANGUAGES[lang].flag} ${LANGUAGES[lang].short}`}
            active={language === lang}
            color={Palette.green}
            onPress={() => handleLanguageSwitch(lang)}
          />
        ))}
        <View style={{ flex: 1 }} />
        <Pressable
          onPress={() => setPaused((p) => !p)}
          style={[styles.pauseBtn, { borderColor: theme.border, backgroundColor: theme.card }]}>
          <Ionicons
            name={paused ? 'play' : 'pause'}
            size={15}
            color={paused ? Palette.green : theme.text}
          />
          <Text style={[styles.pauseText, { color: theme.text }]}>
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
            backgroundColor: 'rgba(255, 150, 0, 0.08)',
          },
          state.status === 'recognized' && {
            borderColor: Palette.green,
            backgroundColor: 'rgba(88, 204, 2, 0.07)',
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
              size={18}
              color={statusColor}
            />
            <Text style={[styles.statusText, { color: statusColor }]}>{liveStatusText}</Text>
          </View>
          <Text style={[styles.handMeta, { color: theme.textSecondary }]}>
            {telemetry.handCount === 0
              ? 'No hand'
              : telemetry.handCount === 1
                ? '1 hand'
                : '2 hands'}
          </Text>
        </View>
        {isHolding && (
          <ProgressBar progress={telemetry.holdProgress} color={Palette.blue} height={8} />
        )}
        {state.status === 'uncertain' && (
          <Pressable onPress={() => openGuide(null)} style={styles.uncertainGuideLink}>
            <Ionicons name="help-circle-outline" size={14} color={Palette.blueDark} />
            <Text style={[styles.uncertainGuideText, { color: Palette.blueDark }]}>
              Not sure how to sign it? Open Sign Guide ({signCatalog.length} demos) →
            </Text>
          </Pressable>
        )}
      </Card>

      {/* English Translation Output Card */}
      <Card style={styles.outputCard}>
        <View style={styles.outputTop}>
          <Text style={[styles.outputKicker, { color: Palette.blue }]}>{translationBadge}</Text>
          {state.tokens.length > 0 && (
            <View style={styles.outputActions}>
              <Pressable onPress={handleUndo} style={styles.actionLink}>
                <Ionicons name="arrow-undo-outline" size={14} color={Palette.blue} />
                <Text style={styles.actionLinkText}>Undo</Text>
              </Pressable>
              <Pressable onPress={handleClear} style={styles.actionLink}>
                <Ionicons name="trash-outline" size={14} color={Palette.red} />
                <Text style={[styles.actionLinkText, { color: Palette.red }]}>Clear</Text>
              </Pressable>
            </View>
          )}
        </View>

        <Text
          style={[
            styles.translationBig,
            { color: state.translation.english ? theme.text : theme.textSecondary },
          ]}>
          {state.translation.english ||
            (recMode === 'alphabet'
              ? 'Hold a letter handshape to fingerspell…'
              : recMode === 'phrase'
                ? 'Perform a sign sequence (e.g. I + NEED + HELP)…'
                : 'Perform a supported vocabulary sign…')}
        </Text>

        {state.translation.grammarNote && (
          <Text style={[styles.grammarNote, { color: theme.textSecondary }]}>
            {state.translation.grammarNote}
          </Text>
        )}

        {state.translation.nextExpected && state.translation.nextExpected.length > 0 && (
          <View style={styles.nextRow}>
            <Text style={[styles.nextLabel, { color: Palette.purpleDark }]}>Next sign:</Text>
            {state.translation.nextExpected.map((g) => (
              <View key={g} style={styles.nextBadge}>
                <Text style={styles.nextBadgeText}>{g}</Text>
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
                    backgroundColor:
                      tok.kind === 'dynamic'
                        ? 'rgba(206, 130, 255, 0.16)'
                        : 'rgba(88, 204, 2, 0.14)',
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
          <Ionicons
            name={showSupported ? 'chevron-up' : 'chevron-down'}
            size={20}
            color={theme.textSecondary}
          />
        </Pressable>

        {showSupported && (
          <View style={styles.supportedBody}>
            {signCatalog.filter((s) => s.motion === 'dynamic').length > 0 && (
              <View style={styles.groupBlock}>
                <Text style={[styles.groupLabel, { color: Palette.purpleDark }]}>
                  Dynamic signs ({dynSource === 'model' ? 'trained AI model' : 'starter motion'})
                </Text>
                <View style={styles.chipWrap}>
                  {signCatalog
                    .filter((s) => s.motion === 'dynamic')
                    .map((item) => (
                      <Chip
                        key={item.id}
                        label={`${item.english}${item.hands === 2 ? ' (2H)' : ''}`}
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
                <Text style={[styles.groupLabel, { color: Palette.greenDark }]}>
                  Static {recMode === 'alphabet' ? 'letters' : 'word signs'} ({staticRec.source})
                </Text>
                <View style={styles.chipWrap}>
                  {signCatalog
                    .filter((s) => s.motion === 'static')
                    .map((item) => (
                      <Chip
                        key={item.id}
                        label={recMode === 'alphabet' ? item.id : item.english}
                        active={false}
                        color={Palette.green}
                        onPress={() => openGuide(item.id)}
                      />
                    ))}
                </View>
              </View>
            )}

            <Text style={[styles.tapTip, { color: theme.textSecondary }]}>
              Tap any sign above to see its animated hand demo, gloss, and instructions. Mode isolation ensures {recMode === 'alphabet' ? 'words/phrases never interrupt fingerspelling' : 'stray alphabet letters never override words or phrases'}.
            </Text>

            {language === 'fsl' && dynSource === 'none' && recMode !== 'alphabet' && (
              <View style={[styles.fslNotice, { backgroundColor: theme.muted }]}>
                <Ionicons name="information-circle-outline" size={18} color={Palette.blue} />
                <Text style={[styles.fslNoticeText, { color: theme.textSecondary }]}>
                  ASL word motions are never reused for FSL. Train a dedicated FSL dynamic model
                  from FSL-105 or webcam clips with{' '}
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
  headerRow: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.sm },
  guideBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderWidth: 2,
    borderRadius: Radius.pill,
    paddingHorizontal: Spacing.md,
    paddingVertical: 8,
  },
  guideBtnText: { fontSize: 12, fontWeight: '800' },
  uncertainGuideLink: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingTop: 2 },
  uncertainGuideText: { fontSize: 12, fontWeight: '800' },
  title: { fontSize: 22, fontWeight: '900' },
  subtitle: { fontSize: 13, lineHeight: 19, marginTop: 2 },
  modeRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, flexWrap: 'wrap' },
  langRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, flexWrap: 'wrap' },
  pauseBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderWidth: 2,
    borderRadius: Radius.pill,
    paddingHorizontal: Spacing.md,
    paddingVertical: 7,
  },
  pauseText: { fontSize: 12, fontWeight: '800' },
  statusCard: { gap: Spacing.sm, paddingVertical: Spacing.md },
  statusHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.sm },
  statusLeft: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, flex: 1 },
  statusText: { fontSize: 13, fontWeight: '800', flex: 1 },
  handMeta: { fontSize: 12, fontWeight: '700' },
  outputCard: { gap: Spacing.sm },
  outputTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  outputKicker: { fontSize: 11, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.7 },
  outputActions: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  actionLink: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  actionLinkText: { fontSize: 12, fontWeight: '800', color: Palette.blue },
  translationBig: { fontSize: 24, fontWeight: '900', lineHeight: 30 },
  grammarNote: { fontSize: 13, lineHeight: 19 },
  nextRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  nextLabel: { fontSize: 12, fontWeight: '800' },
  nextBadge: {
    backgroundColor: 'rgba(206, 130, 255, 0.16)',
    borderRadius: Radius.pill,
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
  nextBadgeText: { fontSize: 11, fontWeight: '800', color: Palette.purpleDark },
  tokenRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs, marginTop: Spacing.xs },
  tokenChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1.5,
    borderRadius: Radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  tokenGloss: { fontSize: 12, fontWeight: '800' },
  tokenConf: { fontSize: 11, fontWeight: '700' },
  supportedCard: { gap: Spacing.sm },
  supportedHeader: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  sectionTitle: { fontSize: 15, fontWeight: '800' },
  sectionSub: { fontSize: 12, marginTop: 2 },
  supportedBody: { gap: Spacing.md, marginTop: Spacing.xs },
  groupBlock: { gap: Spacing.xs },
  groupLabel: { fontSize: 12, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.5 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs },
  tapTip: { fontSize: 12, lineHeight: 18 },
  fslNotice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm,
    padding: Spacing.md,
    borderRadius: Radius.md,
  },
  fslNoticeText: { flex: 1, fontSize: 12, lineHeight: 18 },
});
