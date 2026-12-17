import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { ResourceEmbed } from '@/components/ResourceEmbed';
import {
  Card,
  Centered,
  ChunkyButton,
  LoadingState,
  ProgressBar,
  StatusBadge,
} from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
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
    return <LoadingState label="Preparing assessment…" />;
  }

  if (!lesson || questions.length === 0) {
    return (
      <View style={[styles.center, { backgroundColor: theme.background }]}>
        <Text style={[styles.heading, { color: theme.text }]}>Assessment unavailable.</Text>
        <ChunkyButton title="Go back" onPress={() => router.back()} />
      </View>
    );
  }

  // Results summary
  if (result) {
    return (
      <View style={[styles.root, { backgroundColor: theme.background }]}>
        <Stack.Screen options={{ title: 'Assessment Summary' }} />
        <ScrollView contentContainerStyle={styles.scroll}>
          <Centered style={styles.summaryWrap}>
            <Card style={styles.summaryCard}>
              <View
                style={[
                  styles.resultBadgeCircle,
                  { backgroundColor: result.passed ? theme.greenSoft : theme.orangeSoft },
                ]}>
                <Ionicons
                  name={result.passed ? 'checkmark-circle' : 'refresh-circle'}
                  size={44}
                  color={result.passed ? theme.accentGreen : theme.accentOrange}
                />
              </View>

              <Text style={[styles.summaryTitle, { color: theme.text }]}>
                {result.passed ? 'Assessment passed' : 'Needs more practice'}
              </Text>
              <Text style={[styles.summarySub, { color: theme.textSecondary }]}>
                {result.passed
                  ? `You completed ${lesson.title} and earned XP toward your study goal.`
                  : `Score at least ${lesson.pass_percent}% to mark this lesson complete.`}
              </Text>

              <View style={styles.summaryStats}>
                <View style={[styles.summaryStatBox, { backgroundColor: theme.muted }]}>
                  <Text style={[styles.summaryStatVal, { color: theme.tint }]}>
                    {result.percent}%
                  </Text>
                  <Text style={[styles.summaryStatLbl, { color: theme.textSecondary }]}>
                    {score}/{questions.length} correct
                  </Text>
                </View>
                <View style={[styles.summaryStatBox, { backgroundColor: theme.muted }]}>
                  <Text style={[styles.summaryStatVal, { color: theme.accentBlue }]}>
                    +{result.xpEarned}
                  </Text>
                  <Text style={[styles.summaryStatLbl, { color: theme.textSecondary }]}>XP earned</Text>
                </View>
                <View style={[styles.summaryStatBox, { backgroundColor: theme.muted }]}>
                  <Text style={[styles.summaryStatVal, { color: theme.accentOrange }]}>
                    {result.stats.current_streak}d
                  </Text>
                  <Text style={[styles.summaryStatLbl, { color: theme.textSecondary }]}>
                    {result.streakExtended ? 'Streak +1' : 'Streak'}
                  </Text>
                </View>
              </View>
            </Card>

            <View style={styles.summaryActions}>
              <ChunkyButton
                title="Back to Dashboard"
                variant="green"
                onPress={() => router.replace('/(tabs)')}
              />
              <ChunkyButton
                title="Retake Assessment"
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
      <Stack.Screen options={{ title: `${lesson.title} Assessment` }} />

      <ScrollView contentContainerStyle={styles.scroll}>
        <Centered style={styles.content}>
          {/* Question progress bar */}
          <View style={styles.progressRow}>
            <View style={{ flex: 1 }}>
              <ProgressBar
                progress={(qIndex + (status !== 'answering' ? 1 : 0)) / questions.length}
                color={theme.tint}
              />
            </View>
            <Text style={[styles.stepText, { color: theme.textSecondary }]}>
              {qIndex + 1} / {questions.length}
            </Text>
          </View>

          {/* Question card */}
          <Card style={styles.qCard}>
            <StatusBadge
              label={isCameraQ ? 'Camera demonstration' : 'Multiple choice'}
              tone={isCameraQ ? 'indigo' : 'primary'}
              icon={isCameraQ ? 'videocam-outline' : 'help-circle-outline'}
            />

            <Text style={[styles.prompt, { color: theme.text }]}>{activePrompt}</Text>
            {isCameraQ && q.subtitle ? (
              <Text style={[styles.hint, { color: theme.textSecondary }]}>Hint: {q.subtitle}</Text>
            ) : null}

            {q.media_url ? <ResourceEmbed url={q.media_url} height={200} /> : null}

            {isCameraQ ? (
              <View style={styles.cameraWrap}>
                <View style={[styles.scannerWrap, { borderColor: theme.border }]}>
                  <HandScanner
                    language={lesson.language}
                    mode="practice"
                    targetLabel={q.answer}
                    allowedLabels={lesson.items
                      .filter((it) => it.is_published !== false)
                      .map((it) => it.sign_label)}
                    paused={status !== 'answering'}
                    height={320}
                    onMatch={handleCameraMatch}
                  />
                </View>
                {status === 'answering' && q.fallbackMc && (
                  <Pressable onPress={() => setUseFallbackMc(true)} style={styles.fallbackLink}>
                    <Text style={[styles.fallbackLinkText, { color: theme.accentBlue }]}>
                      Camera unavailable? Switch to multiple choice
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
                    ? theme.accentGreen
                    : showWrong
                      ? theme.accentRed
                      : isPicked
                        ? theme.tint
                        : theme.border;
                  const bgColor = showRight
                    ? theme.greenSoft
                    : showWrong
                      ? theme.redSoft
                      : isPicked
                        ? theme.blueSoft
                        : theme.card;

                  return (
                    <Pressable
                      key={opt}
                      disabled={status !== 'answering'}
                      onPress={() => setSelected(opt)}
                      style={[styles.optionBtn, { borderColor, backgroundColor: bgColor }]}>
                      <Text style={[styles.optionText, { color: theme.text }]}>{opt}</Text>
                      {showRight && <Ionicons name="checkmark-circle" size={20} color={theme.accentGreen} />}
                      {showWrong && <Ionicons name="close-circle" size={20} color={theme.accentRed} />}
                    </Pressable>
                  );
                })}
              </View>
            )}
          </Card>

          {/* Feedback */}
          {status !== 'answering' && (
            <Card
              style={[
                styles.feedbackCard,
                {
                  borderColor: status === 'correct' ? theme.accentGreen : theme.accentRed,
                  backgroundColor: status === 'correct' ? theme.greenSoft : theme.redSoft,
                },
              ]}>
              <Ionicons
                name={status === 'correct' ? 'checkmark-circle' : 'close-circle'}
                size={24}
                color={status === 'correct' ? theme.accentGreen : theme.accentRed}
              />
              <View style={{ flex: 1 }}>
                <Text
                  style={[
                    styles.feedbackTitle,
                    { color: status === 'correct' ? theme.accentGreen : theme.accentRed },
                  ]}>
                  {status === 'correct' ? 'Correct' : 'Incorrect'}
                </Text>
                {status === 'wrong' && (
                  <Text style={[styles.feedbackSub, { color: theme.text }]}>
                    Expected answer: {activeAnswer}
                  </Text>
                )}
              </View>
            </Card>
          )}

          {status === 'answering' ? (
            !isCameraQ ? (
              <ChunkyButton
                title="Submit Answer"
                variant="green"
                disabled={!selected}
                onPress={checkMultipleChoice}
              />
            ) : (
              <ChunkyButton
                title="Skip Camera Item"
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
                    ? 'View Results'
                    : 'Next Question'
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
  heading: { fontSize: 18, fontWeight: '700' },
  scroll: { padding: Spacing.lg, paddingBottom: Spacing.xxl * 2 },
  content: { gap: Spacing.lg },
  progressRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  stepText: { fontSize: 13, fontWeight: '700', fontVariant: ['tabular-nums'] },
  qCard: { gap: Spacing.md, alignItems: 'flex-start' },
  prompt: { fontSize: 18.5, fontWeight: '700', lineHeight: 25 },
  hint: { fontSize: 13, lineHeight: 19 },
  cameraWrap: { width: '100%', gap: Spacing.sm },
  scannerWrap: { borderRadius: Radius.xl, borderWidth: 1, overflow: 'hidden' },
  fallbackLink: { alignItems: 'center', minHeight: 40, justifyContent: 'center' },
  fallbackLinkText: { fontSize: 13.5, fontWeight: '600' },
  options: { width: '100%', gap: Spacing.sm, marginTop: Spacing.xs },
  optionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.md,
    minHeight: 52,
    borderWidth: 1,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md + 2,
    paddingVertical: Spacing.md,
  },
  optionText: { flex: 1, fontSize: 15, fontWeight: '600', lineHeight: 21 },
  feedbackCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    padding: Spacing.md,
  },
  feedbackTitle: { fontSize: 15, fontWeight: '700' },
  feedbackSub: { fontSize: 13, fontWeight: '600', marginTop: 2 },
  summaryWrap: { gap: Spacing.lg, paddingVertical: Spacing.lg },
  summaryCard: { alignItems: 'center', gap: Spacing.md, paddingVertical: Spacing.xl },
  resultBadgeCircle: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  summaryTitle: { fontSize: 22, fontWeight: '800', textAlign: 'center' },
  summarySub: { fontSize: 14, textAlign: 'center', lineHeight: 20, maxWidth: 340 },
  summaryStats: { width: '100%', flexDirection: 'row', gap: Spacing.sm, marginTop: Spacing.xs },
  summaryStatBox: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: Spacing.md,
    paddingHorizontal: Spacing.xs,
    borderRadius: Radius.md,
    gap: 2,
  },
  summaryStatVal: { fontSize: 20, fontWeight: '800', fontVariant: ['tabular-nums'] },
  summaryStatLbl: { fontSize: 11.5, fontWeight: '600', textAlign: 'center' },
  summaryActions: { gap: Spacing.sm + 2 },
});
