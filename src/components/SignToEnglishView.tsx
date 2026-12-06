import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import React, { useMemo, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { Card, Chip, ChunkyButton, ProgressBar } from '@/components/ui';
import { Palette, Radius, Spacing } from '@/constants/theme';
import { LANGUAGES } from '@/content/curriculum';
import { useApp } from '@/context/AppContext';
import { useTheme } from '@/hooks/use-theme';
import type { SignLanguage } from '@/lib/types';
import {
  HandScanner,
  type DynamicResultPayload,
  type HandStatePayload,
} from '@/recognition/HandScanner';
import { getDynamicLabels, getDynamicSource, getRecognizer } from '@/recognition/models';
import {
  SignTranslationSession,
  type SessionUpdate,
} from '@/translation/sign-to-english';

function makeEmptyUpdate(): SessionUpdate {
  return {
    committed: null,
    status: 'idle',
    statusMessage: 'Show a supported sign to begin.',
    holdProgress: 0,
    tokens: [],
    translation: { kind: 'empty', english: '' },
  };
}

export function SignToEnglishView() {
  const theme = useTheme();
  const { language, setLanguage } = useApp();

  const sessionRef = useRef<SignTranslationSession | null>(null);
  const [state, setState] = useState<SessionUpdate>(() => makeEmptyUpdate());
  const [handState, setHandState] = useState<HandStatePayload>({ handCount: 0, isMoving: false });
  const [paused, setPaused] = useState(false);
  const [showSupported, setShowSupported] = useState(false);

  const staticRec = getRecognizer(language);
  const dynSource = getDynamicSource(language);
  const dynamicLabels = useMemo(() => getDynamicLabels(language), [language]);
  const staticLabels = useMemo(() => Array.from(staticRec.labels).sort(), [staticRec]);

  const getSession = (lang: SignLanguage): SignTranslationSession => {
    if (!sessionRef.current) {
      sessionRef.current = new SignTranslationSession(lang);
    } else if (sessionRef.current.getLanguage() !== lang) {
      sessionRef.current.setLanguage(lang);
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
    const updated = getSession(next).clear();
    setState(updated);
  };

  const handleStaticPrediction = (
    label: string | null,
    confidence: number,
    source: 'model' | 'starter',
  ) => {
    const next = getSession(language).pushStatic(label, confidence, source);
    if (next.committed) triggerHaptic();
    setState(next);
  };

  const handleDynamicResult = (result: DynamicResultPayload) => {
    const next = getSession(language).pushDynamic(result);
    if (next.committed) triggerHaptic();
    setState(next);
  };

  const handleUndo = () => {
    setState(getSession(language).undo());
  };

  const handleClear = () => {
    setState(getSession(language).clear());
  };

  const handleAppendManual = (label: string) => {
    const next = getSession(language).appendManual(label);
    setState(next);
  };

  const statusColor =
    state.status === 'uncertain'
      ? Palette.orangeDark
      : state.status === 'recognized'
        ? Palette.greenDark
        : state.status === 'holding'
          ? Palette.blueDark
          : theme.textSecondary;

  const translationBadge =
    state.translation.kind === 'phrase'
      ? 'Phrase Translation'
      : state.translation.kind === 'fingerspell'
        ? 'Fingerspelling'
        : state.translation.kind === 'single'
          ? 'Recognized Sign'
          : state.translation.kind === 'gloss-sequence'
            ? 'Sign Sequence'
            : 'Ready';

  return (
    <View style={styles.container}>
      {/* Header + ASL / FSL toggle */}
      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <Text style={[styles.title, { color: theme.text }]}>Sign to English</Text>
          <Text style={[styles.subtitle, { color: theme.textSecondary }]}>
            Perform a supported {LANGUAGES[language].short} sign on-device. No video leaves your device.
          </Text>
        </View>
      </View>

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

      {/* Live 2-hand camera scanner */}
      <HandScanner
        language={language}
        paused={paused}
        enableDynamic
        height={330}
        onPrediction={handleStaticPrediction}
        onDynamicResult={handleDynamicResult}
        onHandState={setHandState}
      />

      {/* Recognition status & hold stability bar */}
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
                    : handState.isMoving
                      ? 'pulse'
                      : 'hand-left-outline'
              }
              size={18}
              color={statusColor}
            />
            <Text style={[styles.statusText, { color: statusColor }]}>
              {handState.isMoving && dynSource !== 'none'
                ? 'Detecting sign movement…'
                : state.statusMessage}
            </Text>
          </View>
          <Text style={[styles.handMeta, { color: theme.textSecondary }]}>
            {handState.handCount === 0
              ? 'No hand'
              : handState.handCount === 1
                ? '1 hand'
                : '2 hands'}
          </Text>
        </View>
        {state.status === 'holding' && (
          <ProgressBar progress={state.holdProgress} color={Palette.blue} height={8} />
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
          {state.translation.english || 'Waiting for a supported sign…'}
        </Text>

        {state.translation.grammarNote && (
          <Text style={[styles.grammarNote, { color: theme.textSecondary }]}>
            {state.translation.grammarNote}
          </Text>
        )}

        {/* Recognized gloss sequence chips */}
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

      {/* Supported vocabulary & model status */}
      <Card style={styles.supportedCard}>
        <Pressable
          onPress={() => setShowSupported((s) => !s)}
          style={styles.supportedHeader}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.sectionTitle, { color: theme.text }]}>
              Supported {LANGUAGES[language].short} Camera Signs
            </Text>
            <Text style={[styles.sectionSub, { color: theme.textSecondary }]}>
              {staticLabels.length} static ({staticRec.source}) · {dynamicLabels.length} dynamic (
              {dynSource === 'none' ? 'train FSL model' : dynSource})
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
            {dynamicLabels.length > 0 && (
              <View style={styles.groupBlock}>
                <Text style={[styles.groupLabel, { color: Palette.purpleDark }]}>
                  Dynamic signs ({dynSource === 'model' ? 'trained model' : 'starter motion'})
                </Text>
                <View style={styles.chipWrap}>
                  {dynamicLabels.map((lbl) => (
                    <Chip
                      key={lbl}
                      label={lbl}
                      active={false}
                      color={Palette.purple}
                      onPress={() => handleAppendManual(lbl)}
                    />
                  ))}
                </View>
              </View>
            )}

            <View style={styles.groupBlock}>
              <Text style={[styles.groupLabel, { color: Palette.greenDark }]}>
                Static handshapes ({staticRec.source === 'model' ? 'trained model' : 'starter'})
              </Text>
              <View style={styles.chipWrap}>
                {staticLabels.map((lbl) => (
                  <Chip
                    key={lbl}
                    label={lbl}
                    active={false}
                    color={Palette.green}
                    onPress={() => handleAppendManual(lbl)}
                  />
                ))}
              </View>
            </View>

            <Text style={[styles.tapTip, { color: theme.textSecondary }]}>
              Tip: tap any chip above to test controlled phrase mapping (e.g. yes + please), or hold
              the sign in front of the camera.
            </Text>

            {language === 'fsl' && dynSource === 'none' && (
              <View style={[styles.fslNotice, { backgroundColor: theme.muted }]}>
                <Ionicons name="information-circle-outline" size={18} color={Palette.blue} />
                <Text style={[styles.fslNoticeText, { color: theme.textSecondary }]}>
                  ASL word motions are intentionally not reused for FSL. Train a dedicated FSL
                  dynamic model from FSL-105 or webcam clips with{' '}
                  <Text style={{ fontWeight: '700', color: theme.text }}>
                    ml/train_sequences.py --language fsl --install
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
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: Spacing.md },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  title: { fontSize: 22, fontWeight: '900' },
  subtitle: { fontSize: 13, lineHeight: 19, marginTop: 2 },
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
