import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { SignPreview } from '@/components/SignPreview';
import { Card, Centered, ChunkyButton, ProgressBar } from '@/components/ui';
import { Palette, Radius, Spacing } from '@/constants/theme';
import { CATEGORIES } from '@/content/curriculum';
import { getSignDemo } from '@/content/sign-demos';
import { findVocabById, PHRASES, type VocabEntry } from '@/content/vocabulary';
import { useApp } from '@/context/AppContext';
import { useTheme } from '@/hooks/use-theme';
import { fetchLesson } from '@/lib/api';
import type { Lesson } from '@/lib/types';
import { HandScanner } from '@/recognition/HandScanner';
import { isSignRecognizable } from '@/recognition/models';

export default function LessonScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const theme = useTheme();
  const { lessons, builtInSignSettings, customSigns } = useApp();
  const [lesson, setLesson] = useState<Lesson | null>(
    () => lessons.find((l) => l.id === id) ?? null,
  );
  const [loading, setLoading] = useState(!lesson);
  const [index, setIndex] = useState(0);
  const [phraseStepIdx, setPhraseStepIdx] = useState(0);
  const [showCamera, setShowCamera] = useState(false);
  const [practicedIds, setPracticedIds] = useState<Record<string, boolean>>({});

  const activeItems = useMemo(
    () => (lesson?.items ?? []).filter((it) => it.is_published !== false),
    [lesson],
  );

  useEffect(() => {
    if (!id) return;
    let active = true;
    fetchLesson(id)
      .then((res) => {
        if (active && res) setLesson(res);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [id]);

  if (loading) {
    return (
      <View style={[styles.center, { backgroundColor: theme.background }]}>
        <ActivityIndicator size="large" color={Palette.green} />
      </View>
    );
  }

  if (!lesson || activeItems.length === 0) {
    return (
      <View style={[styles.center, { backgroundColor: theme.background }]}>
        <Text style={[styles.notFound, { color: theme.text }]}>
          {lesson ? 'No active signs in this lesson.' : 'Lesson not found.'}
        </Text>
        <ChunkyButton title="Back to Learn" onPress={() => router.back()} />
      </View>
    );
  }

  const safeIndex = Math.min(index, activeItems.length - 1);
  const item = activeItems[safeIndex];
  const isLast = safeIndex === activeItems.length - 1;
  const catMeta = CATEGORIES[lesson.category];
  void builtInSignSettings;
  void customSigns;
  const canCamera = item.recognizable && isSignRecognizable(lesson.language, item.sign_label);
  const practiced = Boolean(practicedIds[item.id]);
  const directVocab = findVocabById(lesson.language, item.sign_label, { includeDisabled: true });
  const directMediaUrl = item.media_url ?? directVocab?.previewMediaUrl ?? null;
  const itemDemo = getSignDemo(lesson.language, item.sign_label);

  // Map multi-word FSL phrase lesson slugs to their step-by-step previews when no direct demo exists
  const PHRASE_SLUG_MAP: Record<string, string> = {
    'whats-your-name': 'what-is-your-name',
    'i-dont-understand': 'i-do-not-understand',
    'dont-understand': 'i-do-not-understand',
  };
  const phraseSteps: VocabEntry[] = (() => {
    if (directMediaUrl || itemDemo) return [];
    const lookupId = PHRASE_SLUG_MAP[item.sign_label] ?? item.sign_label;
    const match = PHRASES.fsl.find((p) => p.id === lookupId);
    if (!match) return [];
    return match.signSequence
      .map((sid) => findVocabById('fsl', sid))
      .filter((v): v is VocabEntry => Boolean(v?.previewMediaUrl || getSignDemo('fsl', v?.id ?? '')));
  })();
  const activePhraseStep =
    phraseSteps.length > 0 ? phraseSteps[Math.min(phraseStepIdx, phraseSteps.length - 1)] : null;

  const go = (next: number) => {
    setIndex(next);
    setPhraseStepIdx(0);
    setShowCamera(false);
  };

  const onMatch = () => {
    setPracticedIds((prev) => ({ ...prev, [item.id]: true }));
    if (Platform.OS !== 'web') {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    }
  };

  return (
    <View style={[styles.root, { backgroundColor: theme.background }]}>
      <Stack.Screen options={{ title: lesson.title }} />

      <ScrollView contentContainerStyle={styles.scroll}>
        <Centered style={styles.content}>
          {/* Lesson step bar */}
          <View style={styles.progressRow}>
            <View style={{ flex: 1 }}>
              <ProgressBar
                progress={(safeIndex + 1) / activeItems.length}
                color={catMeta.color}
              />
            </View>
            <Text style={[styles.stepText, { color: theme.textSecondary }]}>
              {safeIndex + 1} / {activeItems.length}
            </Text>
          </View>

          {/* Main sign card */}
          <Card style={styles.signCard}>
            <View style={styles.cardHeader}>
              <View style={[styles.signTile, { backgroundColor: `${catMeta.color}1F`, borderColor: catMeta.color }]}>
                <Text style={[styles.signTileText, { color: catMeta.color }]} numberOfLines={1} adjustsFontSizeToFit>
                  {item.sign_label.length <= 3 ? item.sign_label : item.meaning[0]}
                </Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.catLabel, { color: catMeta.color }]}>
                  {catMeta.title}
                </Text>
                <Text style={[styles.meaning, { color: theme.text }]}>{item.meaning}</Text>
                {practiced && (
                  <View style={styles.practicedBadge}>
                    <Ionicons name="checkmark-circle" size={16} color={theme.accentGreen} />
                    <Text style={[styles.practicedText, { color: theme.accentGreen }]}>
                      Signed with camera!
                    </Text>
                  </View>
                )}
              </View>
            </View>

            {activePhraseStep ? (
              <View style={{ gap: Spacing.sm }}>
                <View style={styles.phraseStepRow}>
                  {phraseSteps.map((st, sIdx) => {
                    const active = sIdx === Math.min(phraseStepIdx, phraseSteps.length - 1);
                    return (
                      <Pressable
                        key={`${st.id}-${sIdx}`}
                        onPress={() => setPhraseStepIdx(sIdx)}
                        style={[
                          styles.phraseStepPill,
                          {
                            backgroundColor: active ? Palette.purple : theme.muted,
                            borderColor: active ? Palette.purpleDark : theme.border,
                          },
                        ]}>
                        <Text
                          style={[
                            styles.phraseStepText,
                            { color: active ? '#FFFFFF' : theme.text },
                          ]}>
                          {sIdx + 1}. {st.gloss}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
                <SignPreview
                  demo={getSignDemo('fsl', activePhraseStep.id)}
                  videoUrl={activePhraseStep.previewMediaUrl}
                  referenceUrl={activePhraseStep.referenceUrl}
                  referenceLabel={activePhraseStep.referenceLabel}
                  title={`${activePhraseStep.gloss} · ${activePhraseStep.filipino}`}
                  demoSize={215}
                  videoHeight={240}
                />
              </View>
            ) : (
              <SignPreview
                demo={itemDemo}
                videoUrl={directMediaUrl}
                referenceUrl={item.media_url ? null : directVocab?.referenceUrl}
                referenceLabel={item.media_url ? null : directVocab?.referenceLabel}
                title={item.meaning}
                demoSize={215}
                videoHeight={240}
              />
            )}

            <View style={[styles.instrBox, { backgroundColor: theme.muted }]}>
              <Text style={[styles.instrText, { color: theme.text }]}>
                {item.instructions || 'Watch the demonstration and copy the handshape.'}
              </Text>
            </View>

            {canCamera && (
              <View style={styles.cameraSection}>
                <Pressable
                  onPress={() => setShowCamera((s) => !s)}
                  style={[
                    styles.cameraToggle,
                    { borderColor: showCamera ? Palette.blue : theme.border, backgroundColor: theme.card },
                  ]}>
                  <Ionicons name="camera" size={18} color={Palette.blue} />
                  <Text style={[styles.cameraToggleText, { color: theme.text }]}>
                    {showCamera ? 'Hide camera practice' : 'Try signing with camera'}
                  </Text>
                  <Ionicons
                    name={showCamera ? 'chevron-up' : 'chevron-down'}
                    size={18}
                    color={theme.textSecondary}
                  />
                </Pressable>

                {showCamera && (
                  <HandScanner
                    language={lesson.language}
                    targetLabel={item.sign_label}
                    allowedLabels={activeItems.map((it) => it.sign_label)}
                    height={300}
                    onMatch={onMatch}
                  />
                )}
              </View>
            )}
          </Card>

          {/* Sign pills strip for quick jump */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.pillRow}>
            {activeItems.map((it, i) => {
              const active = i === safeIndex;
              const done = practicedIds[it.id];
              return (
                <Pressable
                  key={it.id}
                  onPress={() => go(i)}
                  style={[
                    styles.pill,
                    {
                      backgroundColor: active ? catMeta.color : theme.card,
                      borderColor: active ? catMeta.color : done ? Palette.green : theme.border,
                    },
                  ]}>
                  <Text
                    style={[
                      styles.pillText,
                      { color: active ? '#FFFFFF' : theme.text },
                    ]}>
                    {it.sign_label.length <= 3 ? it.sign_label : it.meaning}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>

          {/* Navigation buttons */}
          <View style={styles.navRow}>
            {safeIndex > 0 ? (
              <ChunkyButton
                title="Back"
                variant="outline"
                onPress={() => go(safeIndex - 1)}
                style={{ flex: 1 }}
              />
            ) : null}

            {isLast ? (
              <ChunkyButton
                title="Take Lesson Quiz"
                variant="green"
                icon="trophy"
                onPress={() =>
                  router.replace({ pathname: '/quiz/[id]', params: { id: lesson.id } })
                }
                style={{ flex: 2 }}
              />
            ) : (
              <ChunkyButton
                title="Next Sign"
                variant="green"
                icon="arrow-forward"
                onPress={() => go(safeIndex + 1)}
                style={{ flex: 2 }}
              />
            )}
          </View>

          {!isLast && (
            <Pressable
              onPress={() =>
                router.push({ pathname: '/quiz/[id]', params: { id: lesson.id } })
              }
              hitSlop={6}
              style={styles.skipQuiz}>
              <Text style={[styles.skipQuizText, { color: theme.accentBlue }]}>
                Already know these? Skip straight to quiz
              </Text>
            </Pressable>
          )}
        </Centered>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: Spacing.md, padding: Spacing.xl },
  notFound: { fontSize: 18, fontWeight: '800' },
  scroll: { padding: Spacing.lg, paddingBottom: Spacing.xxl * 2 },
  content: { gap: Spacing.lg },
  progressRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  stepText: { fontSize: 13, fontWeight: '800' },
  signCard: { gap: Spacing.lg },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  signTile: {
    width: 68,
    height: 68,
    borderRadius: Radius.lg,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 6,
  },
  signTileText: { fontSize: 32, fontWeight: '900' },
  catLabel: { fontSize: 13, fontWeight: '700' },
  meaning: { fontSize: 23, fontWeight: '900', marginTop: 2, letterSpacing: -0.3 },
  practicedBadge: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 4 },
  practicedText: { fontSize: 13, fontWeight: '800' },
  instrBox: { padding: Spacing.md, borderRadius: Radius.md },
  instrText: { fontSize: 15, lineHeight: 22, fontWeight: '600' },
  cameraSection: { gap: Spacing.sm },
  cameraToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    minHeight: 48,
    padding: Spacing.md,
    borderRadius: Radius.md,
    borderWidth: 1,
  },
  cameraToggleText: { flex: 1, fontSize: 14, fontWeight: '700' },
  pillRow: { gap: Spacing.sm, paddingVertical: 2 },
  pill: {
    minHeight: 40,
    justifyContent: 'center',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: Radius.pill,
    borderWidth: 1,
  },
  pillText: { fontSize: 13, fontWeight: '700' },
  phraseStepRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs + 2 },
  phraseStepPill: {
    minHeight: 38,
    justifyContent: 'center',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: Radius.pill,
    borderWidth: 1,
  },
  phraseStepText: { fontSize: 12, fontWeight: '800' },
  navRow: { flexDirection: 'row', gap: Spacing.md },
  skipQuiz: { alignItems: 'center', minHeight: 44, justifyContent: 'center' },
  skipQuizText: { fontSize: 14, fontWeight: '700' },
});
