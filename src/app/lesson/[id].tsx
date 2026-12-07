import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { ResourceEmbed } from '@/components/ResourceEmbed';
import { SignDemoPlayer } from '@/components/SignDemoPlayer';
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
  const { lessons } = useApp();
  const [lesson, setLesson] = useState<Lesson | null>(
    () => lessons.find((l) => l.id === id) ?? null,
  );
  const [loading, setLoading] = useState(!lesson);
  const [index, setIndex] = useState(0);
  const [phraseStepIdx, setPhraseStepIdx] = useState(0);
  const [showCamera, setShowCamera] = useState(false);
  const [practicedIds, setPracticedIds] = useState<Record<string, boolean>>({});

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

  if (!lesson || lesson.items.length === 0) {
    return (
      <View style={[styles.center, { backgroundColor: theme.background }]}>
        <Text style={[styles.notFound, { color: theme.text }]}>Lesson not found.</Text>
        <ChunkyButton title="Back to Learn" onPress={() => router.back()} />
      </View>
    );
  }

  const item = lesson.items[index];
  const isLast = index === lesson.items.length - 1;
  const catMeta = CATEGORIES[lesson.category];
  const canCamera = item.recognizable && isSignRecognizable(lesson.language, item.sign_label);
  const practiced = Boolean(practicedIds[item.id]);
  const directVocab = !item.media_url ? findVocabById(lesson.language, item.sign_label) : null;
  const directMediaUrl = directVocab?.previewMediaUrl ?? null;

  // Map multi-word ASL phrase lesson slugs to their verified step-by-step Lifeprint previews
  const PHRASE_SLUG_MAP: Record<string, string> = {
    'whats-your-name': 'what-is-your-name',
    'i-dont-understand': 'i-do-not-understand',
  };
  const phraseSteps: VocabEntry[] = (() => {
    if (item.media_url || directMediaUrl || lesson.language !== 'asl') return [];
    const lookupId = PHRASE_SLUG_MAP[item.sign_label] ?? item.sign_label;
    const match = PHRASES.asl.find((p) => p.id === lookupId);
    if (!match) return [];
    return match.signSequence
      .map((sid) => findVocabById('asl', sid))
      .filter((v): v is VocabEntry => Boolean(v?.previewMediaUrl));
  })();
  const activePhraseStep =
    phraseSteps.length > 0 ? phraseSteps[Math.min(phraseStepIdx, phraseSteps.length - 1)] : null;
  const offlineDemo =
    !item.media_url && !directMediaUrl && !activePhraseStep
      ? getSignDemo(lesson.language, item.sign_label)
      : null;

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
                progress={(index + 1) / lesson.items.length}
                color={catMeta.color}
              />
            </View>
            <Text style={[styles.stepText, { color: theme.textSecondary }]}>
              {index + 1} / {lesson.items.length}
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
                <Text style={[styles.catKicker, { color: catMeta.color }]}>
                  {lesson.language.toUpperCase()} · {catMeta.title}
                </Text>
                <Text style={[styles.meaning, { color: theme.text }]}>{item.meaning}</Text>
                {practiced && (
                  <View style={styles.practicedBadge}>
                    <Ionicons name="checkmark-circle" size={16} color={Palette.green} />
                    <Text style={styles.practicedText}>Signed with camera!</Text>
                  </View>
                )}
              </View>
            </View>

            {item.media_url ? (
              <ResourceEmbed key={item.media_url} url={item.media_url} title={item.meaning} height={240} />
            ) : directMediaUrl ? (
              <ResourceEmbed
                key={directMediaUrl}
                url={directMediaUrl}
                externalUrl={directVocab?.referenceUrl}
                externalLabel={directVocab?.referenceLabel ?? (directVocab?.referenceUrl ? 'Full Lifeprint page' : undefined)}
                title={`${item.meaning} — Lifeprint`}
                height={240}
              />
            ) : activePhraseStep?.previewMediaUrl ? (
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
                <ResourceEmbed
                  key={activePhraseStep.previewMediaUrl}
                  url={activePhraseStep.previewMediaUrl}
                  externalUrl={activePhraseStep.referenceUrl}
                  externalLabel={activePhraseStep.referenceLabel ?? 'Full Lifeprint page'}
                  title={`${activePhraseStep.english} — Lifeprint ASL`}
                  height={240}
                />
              </View>
            ) : offlineDemo ? (
              <SignDemoPlayer
                demo={offlineDemo}
                title={item.meaning}
                size={215}
              />
            ) : null}

            <View style={[styles.instrBox, { backgroundColor: theme.muted }]}>
              <Text style={[styles.instrLabel, { color: theme.textSecondary }]}>HOW TO SIGN</Text>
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
                    allowedLabels={lesson.items.map((it) => it.sign_label)}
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
            {lesson.items.map((it, i) => {
              const active = i === index;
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
            {index > 0 ? (
              <ChunkyButton
                title="Back"
                variant="outline"
                onPress={() => go(index - 1)}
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
                onPress={() => go(index + 1)}
                style={{ flex: 2 }}
              />
            )}
          </View>

          {!isLast && (
            <Pressable
              onPress={() =>
                router.push({ pathname: '/quiz/[id]', params: { id: lesson.id } })
              }
              style={styles.skipQuiz}>
              <Text style={styles.skipQuizText}>Already know these? Skip straight to quiz</Text>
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
    width: 72,
    height: 72,
    borderRadius: Radius.lg,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 6,
  },
  signTileText: { fontSize: 34, fontWeight: '900' },
  catKicker: { fontSize: 12, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.6 },
  meaning: { fontSize: 24, fontWeight: '900', marginTop: 2 },
  practicedBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4 },
  practicedText: { fontSize: 12, fontWeight: '800', color: Palette.greenDark },
  instrBox: { padding: Spacing.md, borderRadius: Radius.md, gap: 4 },
  instrLabel: { fontSize: 11, fontWeight: '800', letterSpacing: 0.7 },
  instrText: { fontSize: 15, lineHeight: 22, fontWeight: '600' },
  cameraSection: { gap: Spacing.sm },
  cameraToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    padding: Spacing.md,
    borderRadius: Radius.md,
    borderWidth: 2,
  },
  cameraToggleText: { flex: 1, fontSize: 14, fontWeight: '800' },
  pillRow: { gap: Spacing.sm },
  pill: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: Radius.pill,
    borderWidth: 2,
  },
  pillText: { fontSize: 13, fontWeight: '800' },
  phraseStepRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs },
  phraseStepPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radius.pill,
    borderWidth: 1.5,
  },
  phraseStepText: { fontSize: 12, fontWeight: '800' },
  navRow: { flexDirection: 'row', gap: Spacing.md },
  skipQuiz: { alignItems: 'center', paddingVertical: Spacing.xs },
  skipQuizText: { fontSize: 13, fontWeight: '700', color: Palette.blue },
});
