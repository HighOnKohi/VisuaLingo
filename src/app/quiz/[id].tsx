import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { ResourceEmbed } from '@/components/ResourceEmbed';
import { Card, Centered, ChunkyButton, ProgressBar } from '@/components/ui';
import { Palette, Radius, Spacing } from '@/constants/theme';
import { useApp } from '@/context/AppContext';
import { useTheme } from '@/hooks/use-theme';
import { fetchAllItems, fetchLesson } from '@/lib/api';
import { buildQuiz, type QuizQuestion } from '@/lib/quiz-engine';
import type { Lesson, QuizResult } from '@/lib/types';
import { HandScanner } from '@/recognition/HandScanner';

export default function QuizScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const theme = useTheme();
  const { lessons, settings, completeQuiz } = useApp();

  const [lesson, setLesson] = useState<Lesson | null>(
    () => lessons.find((l) => l.id === id) ?? null,
  );
  const [questions, setQuestions] = useState<QuizQuestion[]>([]);
  const [loading, setLoading] = useState(true);
  const [qIndex, setQIndex] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [status, setStatus] = useState<'answering' | 'correct' | 'wrong'>('answering');
  const [useFallbackMc, setUseFallbackMc] = useState(false);
  const [score, setScore] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<QuizResult | null>(null);

  const initQuiz = async (targetLesson: Lesson) => {
    const allItems = await fetchAllItems(targetLesson.language);
    const qs = buildQuiz(targetLesson, allItems, { cameraEnabled: settings.camera_enabled });
    setQuestions(qs);
    setQIndex(0);
    setSelected(null);
    setStatus('answering');
    setUseFallbackMc(false);
    setScore(0);
    setResult(null);
  };

  useEffect(() => {
    if (!id) return;
    let active = true;
    (async () => {
      try {
        const l = (await fetchLesson(id)) ?? lessons.find((x) => x.id === id) ?? null;
        if (!active) return;
        setLesson(l);
        if (l) await initQuiz(l);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  if (loading) {
    return (
      <View style={[styles.center, { backgroundColor: theme.background }]}>
        <ActivityIndicator size="large" color={Palette.green} />
      </View>
    );
  }

  if (!lesson || questions.length === 0) {
    return (
      <View style={[styles.center, { backgroundColor: theme.background }]}>
        <Text style={[styles.heading, { color: theme.text }]}>Quiz unavailable.</Text>
        <ChunkyButton title="Go back" onPress={() => router.back()} />
      </View>
    );
  }

  // Completion summary screen
  if (result) {
    return (
      <View style={[styles.root, { backgroundColor: theme.background }]}>
        <Stack.Screen options={{ title: 'Quiz Complete' }} />
        <ScrollView contentContainerStyle={styles.scroll}>
          <Centered style={styles.summaryWrap}>
            <View
              style={[
                styles.trophyCircle,
                { backgroundColor: result.passed ? 'rgba(88, 204, 2, 0.16)' : 'rgba(255, 150, 0, 0.16)' },
              ]}>
              <Ionicons
                name={result.passed ? 'trophy' : 'refresh-circle'}
                size={64}
                color={result.passed ? Palette.yellow : Palette.orange}
              />
            </View>

            <Text style={[styles.summaryTitle, { color: theme.text }]}>
              {result.passed ? 'Lesson complete!' : 'Keep practicing!'}
            </Text>
            <Text style={[styles.summarySub, { color: theme.textSecondary }]}>
              {result.passed
                ? `You nailed ${lesson.title} and earned XP toward your daily goal.`
                : `You need ${lesson.pass_percent}% to complete this lesson. Try again!`}
            </Text>

            <View style={styles.summaryStats}>
              <Card style={styles.summaryStatCard}>
                <Text style={[styles.summaryStatVal, { color: theme.accentGreen }]}>
                  {result.percent}%
                </Text>
                <Text style={[styles.summaryStatLbl, { color: theme.textSecondary }]}>
                  Score ({score}/{questions.length})
                </Text>
              </Card>
              <Card style={styles.summaryStatCard}>
                <Text style={[styles.summaryStatVal, { color: theme.accentOrange }]}>
                  +{result.xpEarned}
                </Text>
                <Text style={[styles.summaryStatLbl, { color: theme.textSecondary }]}>XP earned</Text>
              </Card>
              <Card style={styles.summaryStatCard}>
                <Text style={[styles.summaryStatVal, { color: theme.accentOrange }]}>
                  {result.stats.current_streak}
                </Text>
                <Text style={[styles.summaryStatLbl, { color: theme.textSecondary }]}>
                  {result.streakExtended ? 'Streak extended!' : 'Day streak'}
                </Text>
              </Card>
            </View>

            <View style={styles.summaryActions}>
              <ChunkyButton
                title="Back to Learn"
                variant="green"
                onPress={() => router.replace('/(tabs)')}
              />
              <ChunkyButton
                title="Practice Again"
                variant="outline"
                onPress={() => initQuiz(lesson)}
              />
            </View>
          </Centered>
        </ScrollView>
      </View>
    );
  }

  const q = questions[qIndex];
  const isCameraQ = q.type === 'sign_it' && !useFallbackMc;
  const activePrompt = isCameraQ ? q.prompt : q.type === 'sign_it' && q.fallbackMc ? q.fallbackMc.prompt : q.prompt;
  const activeOptions = isCameraQ ? [] : q.type === 'sign_it' && q.fallbackMc ? q.fallbackMc.options : q.options;
  const activeAnswer = isCameraQ ? q.answer : q.type === 'sign_it' && q.fallbackMc ? q.fallbackMc.answer : q.answer;

  const haptic = (ok: boolean) => {
    if (Platform.OS === 'web') return;
    Haptics.notificationAsync(
      ok ? Haptics.NotificationFeedbackType.Success : Haptics.NotificationFeedbackType.Error,
    ).catch(() => {});
  };

  const checkMultipleChoice = () => {
    if (!selected || status !== 'answering') return;
    const ok = selected === activeAnswer;
    setStatus(ok ? 'correct' : 'wrong');
    if (ok) setScore((s) => s + 1);
    haptic(ok);
  };

  const handleCameraMatch = () => {
    if (status !== 'answering') return;
    setStatus('correct');
    setScore((s) => s + 1);
    haptic(true);
  };

  const handleNext = async () => {
    const isFinal = qIndex === questions.length - 1;
    if (!isFinal) {
      setQIndex((i) => i + 1);
      setSelected(null);
      setStatus('answering');
      setUseFallbackMc(false);
      return;
    }
    setSubmitting(true);
    try {
      const res = await completeQuiz(lesson, score, questions.length);
      setResult(res);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <View style={[styles.root, { backgroundColor: theme.background }]}>
      <Stack.Screen options={{ title: `${lesson.title} Quiz` }} />

      <ScrollView contentContainerStyle={styles.scroll}>
        <Centered style={styles.content}>
          {/* Top progress bar */}
          <View style={styles.progressRow}>
            <View style={{ flex: 1 }}>
              <ProgressBar
                progress={(qIndex + (status !== 'answering' ? 1 : 0)) / questions.length}
                color={Palette.green}
              />
            </View>
            <Text style={[styles.stepText, { color: theme.textSecondary }]}>
              {qIndex + 1}/{questions.length}
            </Text>
          </View>

          {/* Question card */}
          <Card style={styles.qCard}>
            <View style={styles.typeRow}>
              <Ionicons
                name={isCameraQ ? 'camera' : 'help-circle'}
                size={16}
                color={isCameraQ ? theme.accentPurple : theme.accentBlue}
              />
              <Text style={[styles.typeLabel, { color: isCameraQ ? theme.accentPurple : theme.accentBlue }]}>
                {isCameraQ ? 'Camera challenge' : 'Multiple choice'}
              </Text>
            </View>

            <Text style={[styles.prompt, { color: theme.text }]}>{activePrompt}</Text>
            {isCameraQ && q.subtitle ? (
              <Text style={[styles.hint, { color: theme.textSecondary }]}>Hint: {q.subtitle}</Text>
            ) : null}

            {q.media_url ? <ResourceEmbed url={q.media_url} height={200} /> : null}

            {isCameraQ ? (
              <View style={styles.cameraWrap}>
                <HandScanner
                  language={lesson.language}
                  targetLabel={q.answer}
                  allowedLabels={lesson.items
                    .filter((it) => it.is_published !== false)
                    .map((it) => it.sign_label)}
                  paused={status !== 'answering'}
                  height={320}
                  onMatch={handleCameraMatch}
                />
                {status === 'answering' && q.fallbackMc && (
                  <Pressable onPress={() => setUseFallbackMc(true)} style={styles.fallbackLink}>
                    <Text style={[styles.fallbackLinkText, { color: theme.accentBlue }]}>
                      Can’t use camera right now? Switch to multiple choice
                    </Text>
                  </Pressable>
                )}
              </View>
            ) : (
              <View style={styles.options}>
                {activeOptions.map((opt) => {
                  const isPicked = selected === opt;
                  const showRight = status !== 'answering' && opt === activeAnswer;
                  const showWrong = status === 'wrong' && isPicked;
                  const borderColor = showRight
                    ? Palette.green
                    : showWrong
                      ? Palette.red
                      : isPicked
                        ? Palette.blue
                        : theme.border;
                  const bgColor = showRight
                    ? 'rgba(88, 204, 2, 0.12)'
                    : showWrong
                      ? 'rgba(255, 75, 75, 0.12)'
                      : isPicked
                        ? 'rgba(28, 176, 246, 0.12)'
                        : theme.card;

                  return (
                    <Pressable
                      key={opt}
                      disabled={status !== 'answering'}
                      onPress={() => setSelected(opt)}
                      style={[styles.optionBtn, { borderColor, backgroundColor: bgColor }]}>
                      <Text style={[styles.optionText, { color: theme.text }]}>{opt}</Text>
                      {showRight && <Ionicons name="checkmark-circle" size={20} color={Palette.green} />}
                      {showWrong && <Ionicons name="close-circle" size={20} color={Palette.red} />}
                    </Pressable>
                  );
                })}
              </View>
            )}
          </Card>

          {/* Feedback banner & CTA */}
          {status !== 'answering' && (
            <Card
              style={[
                styles.feedbackCard,
                {
                  borderColor: status === 'correct' ? Palette.green : Palette.red,
                  backgroundColor: status === 'correct' ? theme.greenSoft : theme.redSoft,
                },
              ]}>
              <Ionicons
                name={status === 'correct' ? 'checkmark-circle' : 'close-circle'}
                size={28}
                color={status === 'correct' ? theme.accentGreen : theme.accentRed}
              />
              <View style={{ flex: 1 }}>
                <Text
                  style={[
                    styles.feedbackTitle,
                    { color: status === 'correct' ? theme.accentGreen : theme.accentRed },
                  ]}>
                  {status === 'correct' ? 'Awesome!' : 'Not quite!'}
                </Text>
                {status === 'wrong' && (
                  <Text style={[styles.feedbackSub, { color: theme.text }]}>
                    Correct answer: {activeAnswer}
                  </Text>
                )}
              </View>
            </Card>
          )}

          {status === 'answering' ? (
            !isCameraQ ? (
              <ChunkyButton
                title="Check Answer"
                variant="green"
                disabled={!selected}
                onPress={checkMultipleChoice}
              />
            ) : (
              <ChunkyButton
                title="Skip Sign"
                variant="outline"
                compact
                onPress={() => {
                  setStatus('wrong');
                  haptic(false);
                }}
              />
            )
          ) : (
            <ChunkyButton
              title={
                submitting
                  ? 'Saving…'
                  : qIndex === questions.length - 1
                    ? 'Finish Quiz'
                    : 'Continue'
              }
              variant={status === 'correct' ? 'green' : 'red'}
              disabled={submitting}
              onPress={handleNext}
            />
          )}
        </Centered>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: Spacing.md, padding: Spacing.xl },
  heading: { fontSize: 20, fontWeight: '800' },
  scroll: { padding: Spacing.lg, paddingBottom: Spacing.xxl * 2 },
  content: { gap: Spacing.lg },
  progressRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  stepText: { fontSize: 13, fontWeight: '800' },
  qCard: { gap: Spacing.md },
  typeRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  typeLabel: { fontSize: 13, fontWeight: '700' },
  prompt: { fontSize: 19, fontWeight: '800', lineHeight: 26 },
  hint: { fontSize: 13, lineHeight: 19 },
  cameraWrap: { gap: Spacing.sm },
  fallbackLink: { alignItems: 'center', minHeight: 44, justifyContent: 'center' },
  fallbackLinkText: { fontSize: 14, fontWeight: '700' },
  options: { gap: Spacing.sm, marginTop: Spacing.xs },
  optionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.md,
    minHeight: 54,
    borderWidth: 1,
    borderBottomWidth: 3,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md + 2,
    paddingVertical: Spacing.md,
  },
  optionText: { flex: 1, fontSize: 15, fontWeight: '700', lineHeight: 21 },
  feedbackCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
  },
  feedbackTitle: { fontSize: 16, fontWeight: '900' },
  feedbackSub: { fontSize: 13, fontWeight: '600', marginTop: 2 },
  summaryWrap: { alignItems: 'center', gap: Spacing.lg, paddingTop: Spacing.xl },
  trophyCircle: {
    width: 116,
    height: 116,
    borderRadius: 58,
    alignItems: 'center',
    justifyContent: 'center',
  },
  summaryTitle: { fontSize: 28, fontWeight: '900', textAlign: 'center', letterSpacing: -0.4 },
  summarySub: { fontSize: 15, textAlign: 'center', lineHeight: 22, maxWidth: 380 },
  summaryStats: { flexDirection: 'row', gap: Spacing.sm, width: '100%' },
  summaryStatCard: { flex: 1, alignItems: 'center', gap: 4, paddingVertical: Spacing.md },
  summaryStatVal: { fontSize: 22, fontWeight: '900', fontVariant: ['tabular-nums'] },
  summaryStatLbl: { fontSize: 11, fontWeight: '700', textAlign: 'center' },
  summaryActions: { width: '100%', gap: Spacing.md, marginTop: Spacing.sm },
});
