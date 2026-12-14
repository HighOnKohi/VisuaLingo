import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useMemo, useState } from 'react';
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Card, Centered, ChunkyButton, ProgressBar, TopStatsBar } from '@/components/ui';
import { Palette, Radius, Spacing } from '@/constants/theme';
import { CATEGORIES } from '@/content/curriculum';
import { useApp } from '@/context/AppContext';
import { useTheme } from '@/hooks/use-theme';
import { toLocalDateString } from '@/lib/dates';
import type { Lesson, LessonCategory } from '@/lib/types';

const CATEGORY_ORDER: LessonCategory[] = ['alphabet', 'numbers', 'words', 'phrases'];

export default function LearnScreen() {
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const isNarrow = width < 430;
  const { language, lessons, progress, permissions, refreshAll } = useApp();
  const canManageLessons = permissions.manage_lessons;
  const [refreshing, setRefreshing] = useState(false);

  const today = toLocalDateString();
  const todayXp = progress.activity.find((a) => a.activity_date === today)?.xp ?? 0;
  const dailyGoal = progress.stats.daily_goal_xp;

  const activeLessons = useMemo(
    () => lessons.filter((l) => l.is_published),
    [lessons],
  );

  const grouped = useMemo(() => {
    const map: Record<LessonCategory, Lesson[]> = {
      alphabet: [],
      numbers: [],
      words: [],
      phrases: [],
    };
    for (const l of activeLessons) {
      if (map[l.category]) map[l.category].push(l);
    }
    return map;
  }, [activeLessons]);

  // Recommend the first incomplete lesson as the "Continue" CTA.
  const nextLesson = useMemo(
    () => activeLessons.find((l) => progress.progress[l.id]?.status !== 'completed') ?? activeLessons[0],
    [activeLessons, progress.progress],
  );

  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await refreshAll();
    } finally {
      setRefreshing(false);
    }
  };

  const pathOffsets = isNarrow ? [0, -10, -5, 8, 10, 0] : [0, -22, -12, 18, 22, 0];

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.background }]} edges={['top']}>
      <TopStatsBar language={language} stats={progress.stats} />

      <ScrollView
        contentContainerStyle={styles.scroll}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}>
        <Centered style={styles.content}>
          {/* Slim daily goal + Continue CTA */}
          <Card style={styles.continueCard}>
            <View style={styles.goalRow}>
              <Text style={[styles.goalLabel, { color: theme.textSecondary }]}>
                {todayXp >= dailyGoal ? 'Daily goal met' : 'Daily goal'}
              </Text>
              <Text style={[styles.xpText, { color: theme.accentGreen }]}>
                {todayXp}/{dailyGoal} XP
              </Text>
            </View>
            <ProgressBar
              progress={dailyGoal > 0 ? todayXp / dailyGoal : 0}
              color={todayXp >= dailyGoal ? Palette.yellow : Palette.green}
              height={7}
            />
            {nextLesson && (
              <View style={styles.continueRow}>
                <View style={{ flex: 1, minWidth: 140 }}>
                  <Text style={[styles.upNextLabel, { color: theme.textSecondary }]}>
                    {progress.progress[nextLesson.id] ? 'Continue' : 'Up next'}
                  </Text>
                  <Text style={[styles.upNextTitle, { color: theme.text }]} numberOfLines={1}>
                    {nextLesson.title}
                  </Text>
                </View>
                <ChunkyButton
                  title={progress.progress[nextLesson.id] ? 'Continue' : 'Start'}
                  compact
                  icon="play"
                  onPress={() =>
                    router.push({ pathname: '/lesson/[id]', params: { id: nextLesson.id } })
                  }
                />
              </View>
            )}
          </Card>

          {/* Clean units & gentle winding lesson path */}
          {CATEGORY_ORDER.map((cat, unitIdx) => {
            const unitLessons = grouped[cat];
            if (!unitLessons.length) return null;
            const meta = CATEGORIES[cat];
            const completedCount = unitLessons.filter(
              (l) => progress.progress[l.id]?.status === 'completed',
            ).length;

            return (
              <View key={cat} style={styles.unitSection}>
                <View style={[styles.unitHeader, { borderBottomColor: theme.border }]}>
                  <View style={[styles.unitIconPill, { backgroundColor: theme.greenSoft }]}>
                    <Ionicons
                      name={meta.icon as keyof typeof Ionicons.glyphMap}
                      size={18}
                      color={theme.accentGreen}
                    />
                  </View>
                  <Text style={[styles.unitTitle, { color: theme.text }]} numberOfLines={1}>
                    Unit {unitIdx + 1} · {meta.title}
                  </Text>
                  <Text style={[styles.unitCount, { color: theme.textSecondary }]}>
                    {completedCount}/{unitLessons.length} done
                  </Text>
                </View>

                <View style={styles.path}>
                  {unitLessons.map((lesson, idx) => {
                    const lp = progress.progress[lesson.id];
                    const done = lp?.status === 'completed';
                    const isNext = nextLesson?.id === lesson.id;
                    const offset = pathOffsets[idx % pathOffsets.length];

                    return (
                      <View
                        key={lesson.id}
                        style={[styles.nodeRow, { transform: [{ translateX: offset }] }]}>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`Open ${lesson.title}`}
                          onPress={() =>
                            router.push({ pathname: '/lesson/[id]', params: { id: lesson.id } })
                          }
                          style={({ pressed }) => [
                            styles.nodeCircle,
                            {
                              backgroundColor: done
                                ? Palette.yellow
                                : isNext
                                  ? Palette.green
                                  : theme.muted,
                              borderColor: done
                                ? Palette.orangeDark
                                : isNext
                                  ? Palette.greenDark
                                  : theme.border,
                              borderWidth: done || isNext ? 0 : 1,
                              borderBottomWidth: done || isNext ? (pressed ? 1 : 4) : 1,
                              transform: [{ translateY: pressed ? 1 : 0 }],
                            },
                          ]}>
                          <Ionicons
                            name={done ? 'checkmark-done' : isNext ? 'star' : 'hand-left-outline'}
                            size={24}
                            color={done || isNext ? '#FFFFFF' : theme.textSecondary}
                          />
                        </Pressable>

                        <Pressable
                          accessibilityRole="button"
                          onPress={() =>
                            router.push({ pathname: '/lesson/[id]', params: { id: lesson.id } })
                          }
                          style={({ pressed }) => [
                            styles.nodeCard,
                            {
                              backgroundColor: theme.card,
                              borderColor: isNext ? Palette.green : theme.border,
                              opacity: pressed ? 0.88 : 1,
                            },
                          ]}>
                          <View style={styles.nodeCardTop}>
                            <Text style={[styles.nodeTitle, { color: theme.text }]} numberOfLines={1}>
                              {lesson.title}
                            </Text>
                            <Text style={[styles.xpBadgeText, { color: theme.accentGreen }]}>
                              +{lesson.xp_reward} XP
                            </Text>
                          </View>
                          <Text style={[styles.nodeMeta, { color: theme.textSecondary }]}>
                            {lesson.items.filter((it) => it.is_published !== false).length} signs
                            {lp ? ` · Best ${lp.best_score_percent}%` : ''}
                          </Text>
                        </Pressable>
                      </View>
                    );
                  })}
                </View>
              </View>
            );
          })}

          {activeLessons.length === 0 && (
            <Card style={{ alignItems: 'center', gap: Spacing.md, paddingVertical: Spacing.xl }}>
              <Ionicons name="school-outline" size={32} color={theme.textSecondary} />
              <Text style={[styles.upNextTitle, { color: theme.text, textAlign: 'center' }]}>
                No active lessons right now
              </Text>
              <Text style={[styles.nodeMeta, { color: theme.textSecondary, textAlign: 'center' }]}>
                {canManageLessons
                  ? 'Enable or add FSL lessons in Admin Studio.'
                  : 'Check back soon for new lessons.'}
              </Text>
              {canManageLessons && (
                <ChunkyButton
                  title="Open Admin Studio"
                  variant="purple"
                  compact
                  icon="settings-outline"
                  onPress={() => router.push('/admin')}
                />
              )}
            </Card>
          )}
        </Centered>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scroll: { padding: Spacing.lg, paddingBottom: Spacing.xxl * 2 },
  content: { gap: Spacing.lg },
  continueCard: { gap: Spacing.sm + 2 },
  goalRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  goalLabel: { fontSize: 12, fontWeight: '700' },
  xpText: { fontSize: 12, fontWeight: '800', fontVariant: ['tabular-nums'] },
  continueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.md,
    marginTop: Spacing.xs,
  },
  upNextLabel: { fontSize: 12, fontWeight: '600' },
  upNextTitle: { fontSize: 17, fontWeight: '800', marginTop: 1 },
  unitSection: { gap: Spacing.md },
  unitHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingBottom: Spacing.sm,
    borderBottomWidth: 1,
  },
  unitIconPill: {
    width: 34,
    height: 34,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  unitTitle: { flex: 1, fontSize: 16, fontWeight: '800' },
  unitCount: { fontSize: 12, fontWeight: '700', fontVariant: ['tabular-nums'] },
  path: {
    gap: Spacing.md,
    paddingVertical: Spacing.xs,
    paddingHorizontal: Spacing.xs,
    alignItems: 'center',
  },
  nodeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    width: '94%',
    maxWidth: 480,
  },
  nodeCircle: {
    width: 58,
    height: 58,
    borderRadius: 29,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nodeCard: {
    flex: 1,
    borderWidth: 1,
    borderRadius: Radius.lg,
    paddingHorizontal: Spacing.md + 2,
    paddingVertical: Spacing.md,
    minHeight: 62,
    justifyContent: 'center',
    gap: 3,
  },
  nodeCardTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.sm },
  nodeTitle: { fontSize: 15, fontWeight: '800', flex: 1 },
  nodeMeta: { fontSize: 12, fontWeight: '600' },
  xpBadgeText: { fontSize: 12, fontWeight: '800', fontVariant: ['tabular-nums'] },
});
