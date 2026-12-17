import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { SignPreview } from '@/components/SignPreview';
import { Card, Chip, ChunkyButton, ProgressBar } from '@/components/ui';
import { Palette, Radius, Spacing } from '@/constants/theme';
import { LANGUAGES } from '@/content/curriculum';
import { getSignDemo } from '@/content/sign-demos';
import { getSuggestedPhrases } from '@/content/vocabulary';
import { useApp } from '@/context/AppContext';
import { useTheme } from '@/hooks/use-theme';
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
  const { language, lessons, customSigns, builtInSignSettings, permissions } = useApp();
  const canAttachMedia = permissions.manage_lessons || permissions.manage_builtin_signs;

  const [query, setQuery] = useState('');
  const [submittedQuery, setSubmittedQuery] = useState('Kumusta');
  const [stepIndex, setStepIndex] = useState(0);
  const [autoPlay, setAutoPlay] = useState(false);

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
    void builtInSignSettings;
    return translateEnglishToSign(language, submittedQuery, mediaByLabel);
  }, [language, submittedQuery, mediaByLabel, customSigns, builtInSignSettings]);

  const customExamples = useMemo(
    () =>
      customSigns
        .filter((s) => s.language === language && s.is_published)
        .map((s) => s.english)
        .slice(0, 8),
    [customSigns, language],
  );

  const suggestions = useMemo(() => {
    void builtInSignSettings;
    void customSigns;
    return getSuggestedPhrases(language);
  }, [language, builtInSignSettings, customSigns]);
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

  const handleReplay = () => {
    setStepIndex(0);
    if (result.steps.length > 1) {
      setAutoPlay(true);
    }
  };

  const displayTitle = result.matchedFilipinoTitle ?? result.matchedTitle;
  const secondaryEnglishTitle =
    result.matchedTitle &&
    result.matchedFilipinoTitle &&
    result.matchedTitle.toLowerCase() !== result.matchedFilipinoTitle.toLowerCase()
      ? result.matchedTitle
      : null;

  return (
    <View style={styles.container}>
      {/* Sleek search bar + submit */}
      <View style={styles.searchGroup}>
        <View style={styles.inputRow}>
          <Ionicons
            name="search"
            size={18}
            color={theme.textSecondary}
            style={styles.searchLeadingIcon}
          />
          <TextInput
            value={query}
            onChangeText={setQuery}
            onSubmitEditing={() => runTranslate(query)}
            placeholder="Type a Filipino word or phrase…"
            placeholderTextColor={theme.textSecondary}
            returnKeyType="search"
            style={[
              styles.input,
              { color: theme.text, borderColor: theme.border, backgroundColor: theme.card },
            ]}
          />
          {query.length > 0 && (
            <Pressable
              onPress={() => setQuery('')}
              style={styles.clearIcon}
              hitSlop={8}
              accessibilityLabel="Clear input">
              <Ionicons name="close-circle" size={20} color={theme.textSecondary} />
            </Pressable>
          )}
        </View>
        <ChunkyButton
          title="Show sign"
          icon="hand-left"
          fullWidth
          onPress={() => runTranslate(query)}
        />
      </View>

      {/* Horizontal Filipino example pills */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.exampleStrip}>
        {suggestions.map((ex) => (
          <Chip
            key={ex}
            label={ex}
            active={
              result.status === 'matched' &&
              submittedQuery.trim().toLowerCase() === ex.toLowerCase()
            }
            color={Palette.green}
            onPress={() => runTranslate(ex)}
          />
        ))}
      </ScrollView>

      {customExamples.length > 0 && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.exampleStrip}>
          {customExamples.map((ex) => (
            <Chip
              key={`custom-${ex}`}
              label={ex}
              active={
                result.status === 'matched' &&
                submittedQuery.trim().toLowerCase() === ex.toLowerCase()
              }
              color={Palette.green}
              onPress={() => runTranslate(ex)}
            />
          ))}
        </ScrollView>
      )}

      {/* Single clean Result Card */}
      {result.status === 'matched' && activeStep && (
        <Card style={styles.resultCard}>
          <View>
            <Text style={[styles.resultTitle, { color: theme.text }]}>
              {displayTitle}
            </Text>
            {secondaryEnglishTitle && (
              <Text style={[styles.resultSubTitle, { color: theme.textSecondary }]}>
                {secondaryEnglishTitle}
              </Text>
            )}
          </View>

          {result.steps.length > 1 && (
            <>
              <View style={styles.glossStrip}>
                {result.steps.map((step, idx) => {
                  const isCurrent = idx === safeStepIndex;
                  return (
                    <React.Fragment key={`${step.id}-${idx}`}>
                      <Pressable
                        accessibilityRole="button"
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
              <ProgressBar
                progress={(safeStepIndex + 1) / result.steps.length}
                color={Palette.green}
                height={6}
              />
            </>
          )}

          {/* Sign demonstration */}
          <SignPreview
            demo={activeDemo}
            videoUrl={activeStep.mediaUrl ?? activeStep.previewMediaUrl}
            referenceUrl={activeStep.mediaUrl ? null : activeStep.referenceUrl}
            referenceLabel={activeStep.mediaUrl ? null : activeStep.referenceLabel}
            title={`${activeStep.gloss} · ${activeStep.filipino}`}
            demoSize={210}
            videoHeight={235}
          />

          <View style={styles.stepInfoBlock}>
            <Text style={[styles.stepGloss, { color: theme.text }]}>
              {activeStep.gloss}
            </Text>
            <Text style={[styles.stepMeta, { color: theme.textSecondary }]}>
              {activeStep.hands === 2 ? '2 hands' : '1 hand'} ·{' '}
              {activeStep.motion === 'dynamic' ? 'Movement' : 'Hold steady'}
            </Text>
            <Text style={[styles.instructions, { color: theme.text }]}>
              {activeStep.instructions}
            </Text>
            {result.grammarNote && (
              <Text style={[styles.grammarText, { color: theme.textSecondary }]}>
                {result.grammarNote}
              </Text>
            )}
            {canAttachMedia && activeStep.needsVideoDemo && (
              <Pressable hitSlop={6} onPress={() => router.push('/admin')}>
                <Text style={[styles.adminLink, { color: theme.accentPurple }]}>
                  Attach tutorial video in Admin Studio →
                </Text>
              </Pressable>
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
                style={{ flexGrow: 1, flexBasis: 88 }}
              />
            )}
            <ChunkyButton
              title={
                result.steps.length > 1
                  ? autoPlay
                    ? 'Pause'
                    : 'Replay all'
                  : 'Replay'
              }
              variant="green"
              compact
              icon={autoPlay ? 'pause' : 'refresh'}
              onPress={() => {
                if (autoPlay) setAutoPlay(false);
                else handleReplay();
              }}
              style={{ flexGrow: 1.3, flexBasis: 112 }}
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
                style={{ flexGrow: 1, flexBasis: 88 }}
              />
            )}
          </View>

          {onPracticeSign && isSignRecognizable(language, activeStep.id, customSigns) && (
            <ChunkyButton
              title="Practice on camera"
              variant="outline"
              compact
              fullWidth
              icon="camera"
              onPress={() => onPracticeSign(activeStep.id)}
            />
          )}
        </Card>
      )}

      {/* Unsupported phrase feedback */}
      {result.status === 'unsupported' && (
        <Card
          style={[
            styles.unsupportedCard,
            { borderColor: Palette.orange, backgroundColor: theme.orangeSoft },
          ]}>
          <View style={styles.unsupportedHeader}>
            <Ionicons name="help-circle-outline" size={22} color={theme.accentOrange} />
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
  searchGroup: { gap: Spacing.sm },
  inputRow: { position: 'relative', justifyContent: 'center' },
  searchLeadingIcon: {
    position: 'absolute',
    left: 14,
    zIndex: 1,
    pointerEvents: 'none',
  },
  input: {
    borderWidth: 1,
    borderRadius: Radius.md,
    minHeight: 50,
    paddingLeft: 42,
    paddingRight: 42,
    paddingVertical: 12,
    fontSize: 15,
    fontWeight: '600',
  },
  clearIcon: {
    position: 'absolute',
    right: 6,
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
  },
  exampleStrip: { gap: Spacing.sm, paddingVertical: 2 },
  chipGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  resultCard: { gap: Spacing.md },
  resultTitle: { fontSize: 21, fontWeight: '800', letterSpacing: -0.3 },
  resultSubTitle: { fontSize: 13, fontWeight: '600', marginTop: 2 },
  glossStrip: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: Spacing.xs + 2 },
  glossPill: {
    borderWidth: 1,
    borderRadius: Radius.pill,
    minHeight: 36,
    paddingHorizontal: 12,
    paddingVertical: 6,
    justifyContent: 'center',
  },
  glossPillText: { fontSize: 12, fontWeight: '700' },
  stepInfoBlock: { gap: 4 },
  stepGloss: { fontSize: 17, fontWeight: '800' },
  stepMeta: { fontSize: 12, fontWeight: '600' },
  instructions: { fontSize: 14, lineHeight: 21, marginTop: 4 },
  grammarText: { fontSize: 13, lineHeight: 19, marginTop: 4 },
  adminLink: { fontSize: 13, fontWeight: '700', marginTop: 6 },
  controlsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  unsupportedCard: { gap: Spacing.sm },
  unsupportedHeader: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  unsupportedTitle: { fontSize: 16, fontWeight: '800', flex: 1 },
  unsupportedBody: { fontSize: 13, lineHeight: 19 },
});
