import { Ionicons } from '@expo/vector-icons';
import React, { useMemo } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Card, Centered, ProgressBar, TopStatsBar } from '@/components/ui';
import { Palette, Radius, Spacing } from '@/constants/theme';
import { CATEGORIES, LANGUAGES } from '@/content/curriculum';
import { useApp } from '@/context/AppContext';
import { useTheme } from '@/hooks/use-theme';
import { addDays, effectiveStreak, parseLocalDate, toLocalDateString } from '@/lib/dates';
import type { LessonCategory } from '@/lib/types';

const CATEGORY_ORDER: LessonCategory[] = ['alphabet', 'numbers', 'words', 'phrases'];
const DAY_LABELS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

export default function ProgressScreen() {
  const theme = useTheme();
  const { language, lessons, progress } = useApp();
  const { stats, attempts, activity } = progress;

  const today = toLocalDateString();
  const streak = effectiveStreak(stats.current_streak, stats.last_active_date, today);
  const activityByDate = useMemo(
    () => Object.fromEntries(activity.map((a) => [a.activity_date, a])),
    [activity],
  );
  const todayXp = activityByDate[today]?.xp ?? 0;

  // Last 7 days strip
  const last7 = useMemo(() => {
    return Array.from({ length: 7 }, (_, idx) => {
      const date = addDays(today, idx - 6);
      const d = parseLocalDate(date);
      return {
        date,
        label: DAY_LABELS[d.getDay()],
        active: (activityByDate[date]?.xp ?? 0) > 0,
        isToday: date === today,
      };
    });
  }, [activityByDate, today]);

  // 84-day (12-week) activity heatmap
  const heatmapDays = useMemo(() => {
    return Array.from({ length: 84 }, (_, idx) => {
      const date = addDays(today, idx - 83);
      const xp = activityByDate[date]?.xp ?? 0;
      return { date, xp };
    });
  }, [activityByDate, today]);

  const activeLessons = useMemo(
    () => lessons.filter((l) => l.is_published),
    [lessons],
  );

  const lessonById = useMemo(
    () => Object.fromEntries(lessons.map((l) => [l.id, l])),
    [lessons],
  );

  const completedLessons = activeLessons.filter(
    (l) => progress.progress[l.id]?.status === 'completed',
  ).length;

  const avgScore = useMemo(() => {
    if (!attempts.length) return 0;
    const sum = attempts.reduce(
      (acc, a) => acc + Math.round((100 * a.score) / Math.max(1, a.total)),
      0,
    );
    return Math.round(sum / attempts.length);
  }, [attempts]);

  const heatColor = (xp: number) => {
    if (xp <= 0) return theme.muted;
    if (xp < stats.daily_goal_xp * 0.5) return theme.isDark ? '#2B5E16' : '#B8F28B';
    if (xp < stats.daily_goal_xp) return theme.isDark ? '#3F8E1A' : '#7EE030';
    return Palette.green;
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.background }]} edges={['top']}>
      <TopStatsBar language={language} stats={stats} />

      <ScrollView contentContainerStyle={styles.scroll}>
        <Centered style={styles.content}>
          <Text style={[styles.title, { color: theme.text }]}>Progress</Text>

          {/* Unified 2x2 summary card */}
          <Card style={styles.summaryCard}>
            <View style={styles.summaryGrid}>
              <View style={[styles.summaryItem, { backgroundColor: theme.muted }]}>
                <Text style={[styles.statBig, { color: theme.accentOrange }]}>{streak}</Text>
                <Text style={[styles.statLbl, { color: theme.textSecondary }]}>Day streak</Text>
              </View>
              <View style={[styles.summaryItem, { backgroundColor: theme.muted }]}>
                <Text style={[styles.statBig, { color: theme.text }]}>{stats.longest_streak}</Text>
                <Text style={[styles.statLbl, { color: theme.textSecondary }]}>Best streak</Text>
              </View>
              <View style={[styles.summaryItem, { backgroundColor: theme.muted }]}>
                <Text style={[styles.statBig, { color: theme.accentGreen }]}>{stats.xp}</Text>
                <Text style={[styles.statLbl, { color: theme.textSecondary }]}>Total XP</Text>
              </View>
              <View style={[styles.summaryItem, { backgroundColor: theme.muted }]}>
                <Text style={[styles.statBig, { color: theme.text }]}>
                  {completedLessons}/{activeLessons.length}
                </Text>
                <Text style={[styles.statLbl, { color: theme.textSecondary }]}>
                  {LANGUAGES[language].short} lessons
                </Text>
              </View>
            </View>
          </Card>

          {/* Daily goal + 7-day streak strip */}
          <Card style={styles.sectionCard}>
            <View style={styles.rowBetween}>
              <Text style={[styles.sectionTitle, { color: theme.text }]}>This week</Text>
              <Text style={[styles.goalText, { color: theme.accentGreen }]}>
                Today: {todayXp}/{stats.daily_goal_xp} XP
              </Text>
            </View>
            <ProgressBar progress={stats.daily_goal_xp > 0 ? todayXp / stats.daily_goal_xp : 0} />

            <View style={styles.weekRow}>
              {last7.map((d) => (
                <View key={d.date} style={styles.weekDay}>
                  <View
                    style={[
                      styles.weekDot,
                      {
                        backgroundColor: d.active ? Palette.orange : theme.muted,
                        borderColor: d.isToday ? theme.accentOrange : 'transparent',
                        borderWidth: d.isToday ? 2 : 0,
                      },
                    ]}>
                    {d.active ? <Ionicons name="flame" size={16} color="#FFFFFF" /> : null}
                  </View>
                  <Text
                    style={[
                      styles.weekLabel,
                      { color: d.isToday ? theme.accentOrange : theme.textSecondary },
                    ]}>
                    {d.label}
                  </Text>
                </View>
              ))}
            </View>
          </Card>

          {/* 12-week activity calendar */}
          <Card style={styles.sectionCard}>
            <View style={styles.rowBetween}>
              <Text style={[styles.sectionTitle, { color: theme.text }]}>12-week activity</Text>
              <Text style={[styles.mutedSmall, { color: theme.textSecondary }]}>
                {activity.length} active {activity.length === 1 ? 'day' : 'days'}
              </Text>
            </View>
            <View style={styles.heatmap}>
              {heatmapDays.map((d) => (
                <View
                  key={d.date}
                  style={[styles.heatCell, { backgroundColor: heatColor(d.xp) }]}
                />
              ))}
            </View>
          </Card>

          {/* Category mastery */}
          <Card style={styles.sectionCard}>
            <Text style={[styles.sectionTitle, { color: theme.text }]}>Mastery by unit</Text>
            {CATEGORY_ORDER.map((cat) => {
              const unit = activeLessons.filter((l) => l.category === cat);
              const done = unit.filter((l) => progress.progress[l.id]?.status === 'completed').length;
              const meta = CATEGORIES[cat];
              return (
                <View key={cat} style={styles.catRow}>
                  <View style={styles.rowBetween}>
                    <View style={styles.catLabelWrap}>
                      <Ionicons
                        name={meta.icon as keyof typeof Ionicons.glyphMap}
                        size={16}
                        color={meta.color}
                      />
                      <Text style={[styles.catName, { color: theme.text }]}>{meta.title}</Text>
                    </View>
                    <Text style={[styles.mutedSmall, { color: theme.textSecondary }]}>
                      {done}/{unit.length}
                    </Text>
                  </View>
                  <ProgressBar
                    progress={unit.length ? done / unit.length : 0}
                    color={meta.color}
                    height={8}
                  />
                </View>
              );
            })}
          </Card>

          {/* Recent quiz results */}
          <Card style={styles.sectionCard}>
            <View style={styles.rowBetween}>
              <Text style={[styles.sectionTitle, { color: theme.text }]}>Recent quizzes</Text>
              {attempts.length > 0 && (
                <Text style={[styles.mutedSmall, { color: theme.accentGreen }]}>
                  Avg {avgScore}%
                </Text>
              )}
            </View>

            {attempts.length === 0 ? (
              <Text style={[styles.emptyText, { color: theme.textSecondary }]}>
                Complete your first lesson quiz to see your scores here.
              </Text>
            ) : (
              attempts.slice(0, 12).map((a) => {
                const lesson = lessonById[a.lesson_id];
                const pct = Math.round((100 * a.score) / Math.max(1, a.total));
                return (
                  <View
                    key={a.id}
                    style={[styles.attemptRow, { borderTopColor: theme.border }]}>
                    <View
                      style={[
                        styles.attemptIcon,
                        { backgroundColor: a.passed ? theme.greenSoft : theme.redSoft },
                      ]}>
                      <Ionicons
                        name={a.passed ? 'checkmark' : 'refresh'}
                        size={16}
                        color={a.passed ? theme.accentGreen : theme.accentRed}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.attemptTitle, { color: theme.text }]} numberOfLines={1}>
                        {lesson?.title ?? 'Lesson quiz'}
                      </Text>
                      <Text style={[styles.attemptMeta, { color: theme.textSecondary }]}>
                        {a.score}/{a.total} ({pct}%) · {new Date(a.created_at).toLocaleDateString()}
                      </Text>
                    </View>
                    <Text style={[styles.attemptXp, { color: theme.accentOrange }]}>
                      +{a.xp_earned} XP
                    </Text>
                  </View>
                );
              })
            )}
          </Card>
        </Centered>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scroll: { padding: Spacing.lg, paddingBottom: Spacing.xxl * 2 },
  content: { gap: Spacing.md + 2 },
  title: { fontSize: 24, fontWeight: '900', letterSpacing: -0.3 },
  summaryCard: { padding: Spacing.md },
  summaryGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  summaryItem: {
    flexGrow: 1,
    flexBasis: '46%',
    alignItems: 'center',
    gap: 2,
    paddingVertical: Spacing.md,
    paddingHorizontal: Spacing.sm,
    borderRadius: Radius.md,
  },
  statBig: { fontSize: 24, fontWeight: '900', fontVariant: ['tabular-nums'] },
  statLbl: { fontSize: 12, fontWeight: '600' },
  sectionCard: { gap: Spacing.md },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.sm },
  sectionTitle: { fontSize: 16, fontWeight: '800' },
  goalText: { fontSize: 13, fontWeight: '800', fontVariant: ['tabular-nums'] },
  mutedSmall: { fontSize: 12, fontWeight: '700', fontVariant: ['tabular-nums'] },
  weekRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: Spacing.xs,
  },
  weekDay: { alignItems: 'center', gap: 6 },
  weekDot: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  weekLabel: { fontSize: 12, fontWeight: '800' },
  heatmap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 5,
  },
  heatCell: {
    width: 14,
    height: 14,
    borderRadius: 4,
  },
  catRow: { gap: 6 },
  catLabelWrap: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  catName: { fontSize: 14, fontWeight: '700' },
  emptyText: { fontSize: 13, lineHeight: 19 },
  attemptRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    paddingTop: Spacing.md,
    borderTopWidth: 1,
  },
  attemptIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  attemptTitle: { fontSize: 14, fontWeight: '800' },
  attemptMeta: { fontSize: 12, marginTop: 2, fontVariant: ['tabular-nums'] },
  attemptXp: { fontSize: 13, fontWeight: '800', fontVariant: ['tabular-nums'] },
});
