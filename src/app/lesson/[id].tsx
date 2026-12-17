import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { SignPreview } from '@/components/SignPreview';
import {
  Card,
  Centered,
  ChunkyButton,
  LoadingState,
  ProgressBar,
  StatusBadge,
} from '@/components/ui';
import { getCategoryAccent, Palette, Radius, Spacing } from '@/constants/theme';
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
    return <LoadingState label="Loading lesson…" />;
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
  const catAccent = getCategoryAccent(lesson.category, theme.isDark);
  void builtInSignSettings;
  void customSigns;
  const canCamera = item.recognizable && isSignRecognizable(lesson.language, item.sign_label);
  const practiced = Boolean(practicedIds[item.id]);
  const directVocab = findVocabById(lesson.language, item.sign_label, { includeDisabled: true });
  const directMediaUrl = item.media_url ?? directVocab?.previewMediaUrl ?? null;
  const itemDemo = getSignDemo(lesson.language, item.sign_label);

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
          {/* Lesson step progress */}
          <View style={styles.progressRow}>
            <View style={{ flex: 1 }}>
              <ProgressBar
                progress={(safeIndex + 1) / activeItems.length}
                color={catAccent.color}
              />
            </View>
            <Text style={[styles.stepText, { color: theme.textSecondary }]}>
              {safeIndex + 1} / {activeItems.length}
            </Text>
          </View>

          {/* Main instructional card */}
          <Card style={styles.signCard}>
            <View style={styles.cardHeader}>
              <View
                style={[
                  styles.signTile,
                  { backgroundColor: catAccent.soft, borderColor: theme.border },
                ]}>
                <Text
                  style={[styles.signTileText, { color: catAccent.color }]}
                  numberOfLines={1}
                  adjustsFontSizeToFit>
                  {item.sign_label.length <= 3 ? item.sign_label : item.meaning[0]}
                </Text>
              </View>
              <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
                <Text style={[styles.catLabel, { color: catAccent.color }]}>
                  {catMeta.title}
                </Text>
                <Text style={[styles.meaning, { color: theme.text }]}>{item.meaning}</Text>
                {practiced ? (
                  <StatusBadge label="Signed with camera" tone="success" icon="checkmark" />
                ) : null}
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
                            backgroundColor: active ? theme.tint : theme.muted,
                            borderColor: active ? theme.tint : theme.border,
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
              <Text style={[styles.instrHeading, { color: theme.textSecondary }]}>
                Handshape &amp; execution notes
              </Text>
              <Text style={[styles.instrText, { color: theme.text }]}>
                {item.instructions || 'Watch the demonstration and match the handshape carefully.'}
              </Text>
            </View>

            {canCamera && (
              <View style={styles.cameraSection}>
                <Pressable
                  onPress={() => setShowCamera((s) => !s)}
                  style={[
                    styles.cameraToggle,
                    {
                      borderColor: showCamera ? theme.tint : theme.border,
                      backgroundColor: showCamera ? theme.greenSoft : theme.card,
                    },
                  ]}>
                  <Ionicons name="videocam-outline" size={18} color={theme.tint} />
                  <Text style={[styles.cameraToggleText, { color: theme.text }]}>
                    {showCamera ? 'Hide camera practice' : 'Practice with camera'}
                  </Text>
                  <Ionicons
                    name={showCamera ? 'chevron-up' : 'chevron-down'}
                    size={18}
                    color={theme.textSecondary}
                  />
                </Pressable>

                {showCamera && (
                  <View style={[styles.scannerWrap, { borderColor: theme.border }]}>
                    <HandScanner
                      language={lesson.language}
                      mode="practice"
                      targetLabel={item.sign_label}
                      allowedLabels={activeItems.map((it) => it.sign_label)}
                      height={300}
                      onMatch={onMatch}
                    />
                  </View>
                )}
              </View>
            )}
          </Card>

          {/* Quick-jump sign pills */}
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
                      backgroundColor: active ? catAccent.color : theme.card,
                      borderColor: active ? catAccent.color : done ? Palette.primary : theme.border,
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

          {/* Navigation actions */}
          <View style={styles.navRow}>
            {safeIndex > 0 ? (
              <ChunkyButton
                title="Previous"
                variant="outline"
                onPress={() => go(safeIndex - 1)}
                style={{ flexGrow: 1, flexBasis: 110 }}
              />
            ) : null}

            {isLast ? (
              <ChunkyButton
                title="Start Assessment"
                variant="green"
                icon="checkmark-done"
                onPress={() =>
                  router.replace({ pathname: '/quiz/[id]', params: { id: lesson.id } })
                }
                style={{ flexGrow: 2, flexBasis: 160 }}
              />
            ) : (
              <ChunkyButton
                title="Next Sign"
                variant="green"
                icon="arrow-forward"
                onPress={() => go(safeIndex + 1)}
                style={{ flexGrow: 2, flexBasis: 160 }}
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
                Skip ahead to lesson assessment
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
  notFound: { fontSize: 17, fontWeight: '700' },
  scroll: { padding: Spacing.lg, paddingBottom: Spacing.xxl * 2 },
  content: { gap: Spacing.lg },
  progressRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  stepText: { fontSize: 13, fontWeight: '700', fontVariant: ['tabular-nums'] },
  signCard: { gap: Spacing.lg },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  signTile: {
    width: 64,
    height: 64,
    borderRadius: Radius.lg,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 6,
  },
  signTileText: { fontSize: 28, fontWeight: '800' },
  catLabel: { fontSize: 12.5, fontWeight: '700' },
  meaning: { fontSize: 22, fontWeight: '800', letterSpacing: -0.3 },
  instrBox: { padding: Spacing.md, borderRadius: Radius.md, gap: 4 },
  instrHeading: { fontSize: 11.5, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.4 },
  instrText: { fontSize: 14.5, lineHeight: 21, fontWeight: '500' },
  cameraSection: { gap: Spacing.sm },
  cameraToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    minHeight: 46,
    paddingHorizontal: Spacing.md,
    borderRadius: Radius.md,
    borderWidth: 1,
  },
  cameraToggleText: { flex: 1, fontSize: 14, fontWeight: '700' },
  scannerWrap: { borderRadius: Radius.xl, borderWidth: 1, overflow: 'hidden' },
  pillRow: { gap: Spacing.sm, paddingVertical: 2 },
  pill: {
    minHeight: 38,
    justifyContent: 'center',
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: Radius.pill,
    borderWidth: 1,
  },
  pillText: { fontSize: 13, fontWeight: '600' },
  phraseStepRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs + 2 },
  phraseStepPill: {
    minHeight: 36,
    justifyContent: 'center',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: Radius.pill,
    borderWidth: 1,
  },
  phraseStepText: { fontSize: 12, fontWeight: '700' },
  navRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.md },
  skipQuiz: { alignItems: 'center', minHeight: 42, justifyContent: 'center' },
  skipQuizText: { fontSize: 13.5, fontWeight: '600' },
});
