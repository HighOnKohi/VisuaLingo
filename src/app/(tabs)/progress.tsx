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

  const lessonById = useMemo(
    () => Object.fromEntries(lessons.map((l) => [l.id, l])),
    [lessons],
  );

  const completedLessons = lessons.filter(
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
          <View>
            <Text style={[styles.title, { color: theme.text }]}>Progress &amp; Streaks</Text>
            <Text style={[styles.subtitle, { color: theme.textSecondary }]}>
              Track your {LANGUAGES[language].short} practice consistency and quiz mastery.
            </Text>
          </View>

          {/* Summary stat grid */}
          <View style={styles.grid}>
            <Card style={styles.statCard}>
              <View style={[styles.statIconWrap, { backgroundColor: theme.orangeSoft }]}>
                <Ionicons
                  name="flame"
                  size={24}
                  color={streak > 0 ? theme.accentOrange : theme.textSecondary}
                />
              </View>
              <Text style={[styles.statBig, { color: theme.text }]}>{streak}</Text>
              <Text style={[styles.statLbl, { color: theme.textSecondary }]}>Day streak</Text>
            </Card>
            <Card style={styles.statCard}>
              <View style={[styles.statIconWrap, { backgroundColor: theme.orangeSoft }]}>
                <Ionicons name="trophy" size={24} color={Palette.yellow} />
              </View>
              <Text style={[styles.statBig, { color: theme.text }]}>{stats.longest_streak}</Text>
              <Text style={[styles.statLbl, { color: theme.textSecondary }]}>Best streak</Text>
            </Card>
            <Card style={styles.statCard}>
              <View style={[styles.statIconWrap, { backgroundColor: theme.blueSoft }]}>
                <Ionicons name="flash" size={24} color={theme.accentBlue} />
              </View>
              <Text style={[styles.statBig, { color: theme.text }]}>{stats.xp}</Text>
              <Text style={[styles.statLbl, { color: theme.textSecondary }]}>Total XP</Text>
            </Card>
            <Card style={styles.statCard}>
              <View style={[styles.statIconWrap, { backgroundColor: theme.greenSoft }]}>
                <Ionicons name="checkmark-circle" size={24} color={theme.accentGreen} />
              </View>
              <Text style={[styles.statBig, { color: theme.text }]}>
                {completedLessons}/{lessons.length}
              </Text>
              <Text style={[styles.statLbl, { color: theme.textSecondary }]}>
                {LANGUAGES[language].short} lessons
              </Text>
            </Card>
          </View>

          {/* Daily goal + 7-day streak strip */}
          <Card style={styles.sectionCard}>
            <View style={styles.rowBetween}>
              <Text style={[styles.sectionTitle, { color: theme.text }]}>This Week</Text>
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
                    {d.active ? <Ionicons name="flame" size={17} color="#FFFFFF" /> : null}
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
              <Text style={[styles.sectionTitle, { color: theme.text }]}>12-Week Activity</Text>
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
            <Text style={[styles.sectionTitle, { color: theme.text }]}>
              {LANGUAGES[language].short} Mastery by Unit
            </Text>
            {CATEGORY_ORDER.map((cat) => {
              const unit = lessons.filter((l) => l.category === cat);
              const done = unit.filter((l) => progress.progress[l.id]?.status === 'completed').length;
              const meta = CATEGORIES[cat];
              return (
                <View key={cat} style={styles.catRow}>
                  <View style={styles.rowBetween}>
                    <View style={styles.catLabelWrap}>
                      <Ionicons
                        name={meta.icon as keyof typeof Ionicons.glyphMap}
                        size={17}
                        color={meta.color}
                      />
                      <Text style={[styles.catName, { color: theme.text }]}>{meta.title}</Text>
                    </View>
                    <Text style={[styles.mutedSmall, { color: theme.textSecondary }]}>
                      {done}/{unit.length} completed
                    </Text>
                  </View>
                  <ProgressBar
                    progress={unit.length ? done / unit.length : 0}
                    color={meta.color}
                    height={10}
                  />
                </View>
              );
            })}
          </Card>

          {/* Recent quiz results */}
          <Card style={styles.sectionCard}>
            <View style={styles.rowBetween}>
              <Text style={[styles.sectionTitle, { color: theme.text }]}>Recent Quiz Results</Text>
              {attempts.length > 0 && (
                <Text style={[styles.mutedSmall, { color: theme.accentGreen }]}>
                  Avg {avgScore}%
                </Text>
              )}
            </View>

            {attempts.length === 0 ? (
              <View style={[styles.emptyBox, { backgroundColor: theme.muted }]}>
                <Ionicons name="ribbon-outline" size={24} color={theme.textSecondary} />
                <Text style={[styles.emptyText, { color: theme.textSecondary }]}>
                  Complete your first lesson quiz to see your scores here.
                </Text>
              </View>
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
                        size={17}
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
  content: { gap: Spacing.lg },
  title: { fontSize: 26, fontWeight: '900', letterSpacing: -0.4 },
  subtitle: { fontSize: 14, lineHeight: 20, marginTop: 3 },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.md,
  },
  statCard: {
    flexGrow: 1,
    flexBasis: '44%',
    alignItems: 'center',
    gap: 6,
    paddingVertical: Spacing.lg,
  },
  statIconWrap: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statBig: { fontSize: 26, fontWeight: '900', fontVariant: ['tabular-nums'] },
  statLbl: { fontSize: 12, fontWeight: '700' },
  sectionCard: { gap: Spacing.md },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.sm },
  sectionTitle: { fontSize: 17, fontWeight: '800' },
  goalText: { fontSize: 13, fontWeight: '800', fontVariant: ['tabular-nums'] },
  mutedSmall: { fontSize: 12, fontWeight: '700', fontVariant: ['tabular-nums'] },
  weekRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: Spacing.xs,
  },
  weekDay: { alignItems: 'center', gap: 6 },
  weekDot: {
    width: 36,
    height: 36,
    borderRadius: 18,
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
    width: 15,
    height: 15,
    borderRadius: 4,
  },
  catRow: { gap: 7 },
  catLabelWrap: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  catName: { fontSize: 14, fontWeight: '700' },
  emptyBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    padding: Spacing.md,
    borderRadius: Radius.md,
  },
  emptyText: { flex: 1, fontSize: 13, lineHeight: 19 },
  attemptRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    paddingTop: Spacing.md,
    borderTopWidth: 1,
  },
  attemptIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  attemptTitle: { fontSize: 14, fontWeight: '800' },
  attemptMeta: { fontSize: 12, marginTop: 2, fontVariant: ['tabular-nums'] },
  attemptXp: { fontSize: 13, fontWeight: '800', fontVariant: ['tabular-nums'] },
});
