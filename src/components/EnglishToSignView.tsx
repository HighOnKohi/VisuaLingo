import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { ResourceEmbed } from '@/components/ResourceEmbed';
import { SignDemoPlayer } from '@/components/SignDemoPlayer';
import { Card, Chip, ChunkyButton, ProgressBar } from '@/components/ui';
import { Palette, Radius, Spacing } from '@/constants/theme';
import { LANGUAGES } from '@/content/curriculum';
import { getSignDemo } from '@/content/sign-demos';
import { getSuggestedPhrases } from '@/content/vocabulary';
import { useApp } from '@/context/AppContext';
import { useTheme } from '@/hooks/use-theme';
import type { SignLanguage } from '@/lib/types';
import { isSignRecognizable } from '@/recognition/models';
import {
  translateEnglishToSign,
  type EnglishToSignResult,
} from '@/translation/english-to-sign';

interface EnglishToSignViewProps {
  onPracticeSign?: (label: string) => void;
}

const AUTOPLAY_INTERVAL_MS = 2800;

export function EnglishToSignView({ onPracticeSign }: EnglishToSignViewProps) {
  const theme = useTheme();
  const { language, setLanguage, lessons, customSigns, isAdmin } = useApp();

  const [query, setQuery] = useState('');
  const [submittedQuery, setSubmittedQuery] = useState('Hello');
  const [stepIndex, setStepIndex] = useState(0);
  const [autoPlay, setAutoPlay] = useState(false);
  const [showPreview, setShowPreview] = useState(true);

  // Collect admin-attached media_url per sign_label from the active language's lessons.
  const mediaByLabel = useMemo(() => {
    const map: Record<string, string | null> = {};
    for (const lesson of lessons) {
      if (lesson.language !== language) continue;
      for (const item of lesson.items) {
        if (item.media_url && !map[item.sign_label]) {
          map[item.sign_label] = item.media_url;
        }
      }
    }
    return map;
  }, [lessons, language]);

  const result: EnglishToSignResult = useMemo(() => {
    void customSigns;
    return translateEnglishToSign(language, submittedQuery, mediaByLabel);
  }, [language, submittedQuery, mediaByLabel, customSigns]);

  const customExamples = useMemo(
    () =>
      customSigns
        .filter((s) => s.language === language && s.is_published)
        .map((s) => s.english)
        .slice(0, 8),
    [customSigns, language],
  );

  const suggestions = useMemo(() => getSuggestedPhrases(language), [language]);
  const safeStepIndex =
    result.steps.length > 0 ? Math.min(stepIndex, result.steps.length - 1) : 0;
  const activeStep = result.steps[safeStepIndex] ?? null;
  const activeDemo = useMemo(() => {
    void customSigns;
    return activeStep ? getSignDemo(language, activeStep.id) : null;
  }, [activeStep, language, customSigns]);

  // Step-by-step auto-play timer for multi-sign sequences.
  useEffect(() => {
    if (!autoPlay || result.steps.length <= 1) return;
    const timer = setInterval(() => {
      setStepIndex((prev) => {
        if (prev + 1 >= result.steps.length) {
          setAutoPlay(false);
          return prev;
        }
        return prev + 1;
      });
    }, AUTOPLAY_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [autoPlay, result.steps.length]);

  const runTranslate = (text: string) => {
    setQuery(text);
    setSubmittedQuery(text);
    setStepIndex(0);
    setAutoPlay(false);
  };

  const handleLanguageSwitch = async (next: SignLanguage) => {
    if (next === language) return;
    setAutoPlay(false);
    setStepIndex(0);
    await setLanguage(next);
  };

  const handleReplay = () => {
    setStepIndex(0);
    if (result.steps.length > 1) {
      setAutoPlay(true);
    }
  };

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={[styles.title, { color: theme.text }]}>English to Sign</Text>
        <Text style={[styles.subtitle, { color: theme.textSecondary }]}>
          Enter a supported English word or phrase to view verified {LANGUAGES[language].short}{' '}
          demonstrations and step-by-step signing instructions.
        </Text>
      </View>

      {/* ASL / FSL selector */}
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
      </View>

      {/* Input box */}
      <Card style={styles.inputCard}>
        <Text style={[styles.inputLabel, { color: theme.textSecondary }]}>
          ENGLISH WORD OR PHRASE
        </Text>
        <View style={styles.inputRow}>
          <TextInput
            value={query}
            onChangeText={setQuery}
            onSubmitEditing={() => runTranslate(query)}
            placeholder="e.g. Where is the bathroom?"
            placeholderTextColor={theme.textSecondary}
            returnKeyType="search"
            style={[
              styles.input,
              { color: theme.text, borderColor: theme.border, backgroundColor: theme.muted },
            ]}
          />
          {query.length > 0 && (
            <Pressable
              onPress={() => setQuery('')}
              style={styles.clearIcon}
              accessibilityLabel="Clear input">
              <Ionicons name="close-circle" size={20} color={theme.textSecondary} />
            </Pressable>
          )}
        </View>
        <ChunkyButton
          title={`Show ${LANGUAGES[language].short} Sign`}
          icon="hand-left"
          onPress={() => runTranslate(query)}
        />
      </Card>

      {/* Quick beginner examples */}
      <View style={styles.examplesBlock}>
        <Text style={[styles.examplesLabel, { color: theme.textSecondary }]}>
          TRY AN EXAMPLE
        </Text>
        <View style={styles.chipGrid}>
          {suggestions.map((ex) => (
            <Chip
              key={ex}
              label={ex}
              active={
                result.status === 'matched' &&
                submittedQuery.trim().toLowerCase() === ex.toLowerCase()
              }
              color={Palette.blue}
              onPress={() => runTranslate(ex)}
            />
          ))}
        </View>
      </View>

      {customExamples.length > 0 && (
        <View style={styles.examplesBlock}>
          <Text style={[styles.examplesLabel, { color: Palette.purpleDark }]}>
            ADMIN-TRAINED {LANGUAGES[language].short} SIGNS
          </Text>
          <View style={styles.chipGrid}>
            {customExamples.map((ex) => (
              <Chip
                key={`custom-${ex}`}
                label={ex}
                active={
                  result.status === 'matched' &&
                  submittedQuery.trim().toLowerCase() === ex.toLowerCase()
                }
                color={Palette.purple}
                onPress={() => runTranslate(ex)}
              />
            ))}
          </View>
        </View>
      )}

      {/* Matched translation result */}
      {result.status === 'matched' && activeStep && (
        <Card style={styles.resultCard}>
          <View style={styles.resultTop}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.resultKicker, { color: Palette.green }]}>
                {LANGUAGES[language].short} DEMONSTRATION · {result.steps.length}{' '}
                {result.steps.length === 1 ? 'SIGN' : 'SIGNS'}
              </Text>
              <Text style={[styles.resultTitle, { color: theme.text }]}>
                {result.matchedTitle}
              </Text>
            </View>
          </View>

          {/* Gloss sequence pills */}
          <View style={styles.glossStrip}>
            {result.steps.map((step, idx) => {
              const isCurrent = idx === safeStepIndex;
              return (
                <React.Fragment key={`${step.id}-${idx}`}>
                  <Pressable
                    onPress={() => {
                      setAutoPlay(false);
                      setStepIndex(idx);
                    }}
                    style={[
                      styles.glossPill,
                      {
                        backgroundColor: isCurrent ? Palette.green : theme.muted,
                        borderColor: isCurrent ? Palette.greenDark : theme.border,
                      },
                    ]}>
                    <Text
                      style={[
                        styles.glossPillText,
                        { color: isCurrent ? '#FFFFFF' : theme.text },
                      ]}>
                      {idx + 1}. {step.gloss}
                    </Text>
                  </Pressable>
                  {idx < result.steps.length - 1 && (
                    <Ionicons name="arrow-forward" size={14} color={theme.textSecondary} />
                  )}
                </React.Fragment>
              );
            })}
          </View>

          {/* Grammar note */}
          {result.grammarNote && (
            <View style={[styles.grammarBox, { backgroundColor: theme.muted }]}>
              <Ionicons name="school-outline" size={16} color={Palette.blue} />
              <Text style={[styles.grammarText, { color: theme.textSecondary }]}>
                {result.grammarNote}
              </Text>
            </View>
          )}

          {/* Step progress */}
          {result.steps.length > 1 && (
            <ProgressBar
              progress={(safeStepIndex + 1) / result.steps.length}
              color={Palette.green}
              height={8}
            />
          )}

          {/* Active sign demonstration panel */}
          <View
            style={[
              styles.stepPanel,
              { borderColor: theme.border, backgroundColor: theme.background },
            ]}>
            <View style={styles.stepHeader}>
              <View style={styles.stepTile}>
                <Text style={styles.stepTileText} numberOfLines={1} adjustsFontSizeToFit>
                  {activeStep.id.length <= 2 ? activeStep.id : activeStep.gloss.slice(0, 3)}
                </Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.stepMeta, { color: Palette.purpleDark }]}>
                  STEP {safeStepIndex + 1} OF {result.steps.length} ·{' '}
                  {activeStep.motion === 'dynamic' ? 'MOVEMENT' : 'STATIC'} ·{' '}
                  {activeStep.hands === 2 ? '2 HANDS' : '1 HAND'}
                </Text>
                <Text style={[styles.stepGloss, { color: theme.text }]}>
                  {activeStep.gloss}
                </Text>
                <Text style={[styles.stepEnglish, { color: theme.textSecondary }]}>
                  {activeStep.english}
                </Text>
              </View>
            </View>

            {/* Inline demonstration media: admin-attached media first, else direct Lifeprint ASL video/GIF */}
            {activeStep.mediaUrl ? (
              <ResourceEmbed
                key={activeStep.mediaUrl}
                url={activeStep.mediaUrl}
                title={activeStep.english}
                height={240}
              />
            ) : activeStep.previewMediaUrl || activeStep.referenceUrl ? (
              <View style={styles.previewWrap}>
                <Pressable
                  onPress={() => setShowPreview((p) => !p)}
                  style={styles.previewHeader}>
                  <View style={styles.previewHeaderLeft}>
                    <Ionicons name="videocam" size={16} color={Palette.blue} />
                    <Text style={[styles.previewTitle, { color: theme.text }]}>
                      {activeStep.referenceUrl?.includes('lifeprint.com')
                        ? 'ASL Video Demo (Lifeprint)'
                        : `${LANGUAGES[language].short} Video Demo`}
                    </Text>
                  </View>
                  <Text style={styles.previewToggle}>
                    {showPreview ? 'Hide' : 'Show'}
                  </Text>
                </Pressable>
                {showPreview && (
                  <ResourceEmbed
                    key={activeStep.previewMediaUrl ?? activeStep.referenceUrl!}
                    url={activeStep.previewMediaUrl ?? activeStep.referenceUrl!}
                    externalUrl={activeStep.referenceUrl ?? undefined}
                    externalLabel={activeStep.referenceUrl ? 'Full Lifeprint page' : undefined}
                    title={`${activeStep.english} — Lifeprint ASL`}
                    height={activeStep.previewMediaUrl ? 240 : 340}
                  />
                )}
              </View>
            ) : activeDemo ? (
              <SignDemoPlayer
                demo={activeDemo}
                title={`${activeStep.gloss} → ${activeStep.english}`}
                size={215}
              />
            ) : null}

            <Text style={[styles.instructions, { color: theme.text }]}>
              {activeStep.instructions}
            </Text>

            {/* Honest notice for FSL signs without admin video yet */}
            {activeStep.needsVideoDemo && (
              <View style={[styles.fslNote, { backgroundColor: theme.muted }]}>
                <Ionicons name="film-outline" size={16} color={Palette.orangeDark} />
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={[styles.fslNoteText, { color: theme.textSecondary }]}>
                    {activeDemo
                      ? `Showing offline FSL landmark animation. Admins can also attach a human FSL video in ${isAdmin ? 'Admin Studio → Lesson Media' : 'Resources'}.`
                      : `No FSL video clip is attached to this sign yet. Add an authentic FSL video in ${isAdmin ? 'Admin Studio → Lesson Media' : 'Resources'}.`}
                  </Text>
                  <Pressable
                    onPress={() =>
                      router.push(isAdmin ? '/admin' : '/(tabs)/resources')
                    }>
                    <Text style={styles.fslLink}>
                      {isAdmin ? 'Open Admin Studio →' : 'Browse Resources →'}
                    </Text>
                  </Pressable>
                </View>
              </View>
            )}

            {/* Practice with camera shortcut if recognizable */}
            {onPracticeSign && isSignRecognizable(language, activeStep.id, customSigns) && (
              <ChunkyButton
                title={`Practice “${activeStep.gloss}” with Camera`}
                variant="blue"
                compact
                icon="camera"
                onPress={() => onPracticeSign(activeStep.id)}
              />
            )}
          </View>

          {/* Playback controls */}
          <View style={styles.controlsRow}>
            {result.steps.length > 1 && (
              <ChunkyButton
                title="Prev"
                variant="outline"
                compact
                icon="chevron-back"
                disabled={safeStepIndex === 0}
                onPress={() => {
                  setAutoPlay(false);
                  setStepIndex((i) => Math.max(0, i - 1));
                }}
                style={{ flex: 1 }}
              />
            )}
            <ChunkyButton
              title={
                result.steps.length > 1
                  ? autoPlay
                    ? 'Pause'
                    : 'Replay All'
                  : 'Replay'
              }
              variant="green"
              compact
              icon={autoPlay ? 'pause' : 'refresh'}
              onPress={() => {
                if (autoPlay) setAutoPlay(false);
                else handleReplay();
              }}
              style={{ flex: 1.3 }}
            />
            {result.steps.length > 1 && (
              <ChunkyButton
                title="Next"
                variant="outline"
                compact
                icon="chevron-forward"
                disabled={safeStepIndex >= result.steps.length - 1}
                onPress={() => {
                  setAutoPlay(false);
                  setStepIndex((i) => Math.min(result.steps.length - 1, i + 1));
                }}
                style={{ flex: 1 }}
              />
            )}
          </View>
        </Card>
      )}

      {/* Unsupported phrase feedback */}
      {result.status === 'unsupported' && (
        <Card style={[styles.unsupportedCard, { borderColor: Palette.orange }]}>
          <View style={styles.unsupportedHeader}>
            <Ionicons name="help-circle-outline" size={24} color={Palette.orangeDark} />
            <Text style={[styles.unsupportedTitle, { color: theme.text }]}>
              Not yet in the {LANGUAGES[language].short} library
            </Text>
          </View>
          <Text style={[styles.unsupportedBody, { color: theme.textSecondary }]}>
            {result.message}
          </Text>
          <View style={styles.chipGrid}>
            {result.suggestions.slice(0, 6).map((s) => (
              <Chip
                key={s}
                label={s}
                active={false}
                color={Palette.orange}
                onPress={() => runTranslate(s)}
              />
            ))}
          </View>
        </Card>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: Spacing.md },
  header: { gap: 4 },
  title: { fontSize: 22, fontWeight: '900' },
  subtitle: { fontSize: 13, lineHeight: 19 },
  langRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, flexWrap: 'wrap' },
  inputCard: { gap: Spacing.sm },
  inputLabel: { fontSize: 11, fontWeight: '800', letterSpacing: 0.7 },
  inputRow: { position: 'relative', justifyContent: 'center' },
  input: {
    borderWidth: 2,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    paddingRight: 38,
    paddingVertical: 12,
    fontSize: 15,
    fontWeight: '600',
  },
  clearIcon: { position: 'absolute', right: 10, padding: 4 },
  examplesBlock: { gap: Spacing.xs },
  examplesLabel: { fontSize: 11, fontWeight: '800', letterSpacing: 0.7 },
  chipGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs },
  resultCard: { gap: Spacing.md },
  resultTop: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  resultKicker: { fontSize: 11, fontWeight: '800', letterSpacing: 0.7 },
  resultTitle: { fontSize: 22, fontWeight: '900', marginTop: 2 },
  glossStrip: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  glossPill: {
    borderWidth: 1.5,
    borderRadius: Radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  glossPillText: { fontSize: 12, fontWeight: '800' },
  grammarBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm,
    padding: Spacing.md,
    borderRadius: Radius.md,
  },
  grammarText: { flex: 1, fontSize: 12, lineHeight: 18 },
  stepPanel: {
    borderWidth: 2,
    borderRadius: Radius.lg,
    padding: Spacing.md,
    gap: Spacing.md,
  },
  stepHeader: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  stepTile: {
    width: 56,
    height: 56,
    borderRadius: Radius.md,
    backgroundColor: 'rgba(88, 204, 2, 0.14)',
    borderWidth: 2,
    borderColor: Palette.green,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 4,
  },
  stepTileText: { fontSize: 18, fontWeight: '900', color: Palette.greenDark },
  stepMeta: { fontSize: 11, fontWeight: '800', letterSpacing: 0.6 },
  stepGloss: { fontSize: 20, fontWeight: '900', marginTop: 2 },
  stepEnglish: { fontSize: 13, fontWeight: '600' },
  instructions: { fontSize: 14, lineHeight: 21 },
  previewWrap: { gap: Spacing.xs },
  previewHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  previewHeaderLeft: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  previewTitle: { fontSize: 13, fontWeight: '800' },
  previewToggle: { fontSize: 12, fontWeight: '800', color: Palette.blue },
  fslNote: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm,
    padding: Spacing.md,
    borderRadius: Radius.md,
  },
  fslNoteText: { fontSize: 12, lineHeight: 18 },
  fslLink: { fontSize: 12, fontWeight: '800', color: Palette.blue },
  controlsRow: { flexDirection: 'row', gap: Spacing.sm },
  unsupportedCard: { gap: Spacing.sm, backgroundColor: 'rgba(255, 150, 0, 0.06)' },
  unsupportedHeader: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  unsupportedTitle: { fontSize: 16, fontWeight: '800' },
  unsupportedBody: { fontSize: 13, lineHeight: 19 },
});
