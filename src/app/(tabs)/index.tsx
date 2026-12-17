import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useMemo, useState } from 'react';
import {
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  Card,
  Centered,
  ChunkyButton,
  EmptyState,
  FilterPill,
  LearningCard,
  ProgressBar,
  ScreenHeader,
  SectionHeader,
  StatusBadge,
  TopStatsBar,
} from '@/components/ui';
import { getCategoryAccent, Radius, Spacing } from '@/constants/theme';
import { CATEGORIES } from '@/content/curriculum';
import { useApp } from '@/context/AppContext';
import { useTheme } from '@/hooks/use-theme';
import { toLocalDateString } from '@/lib/dates';
import type { Lesson, LessonCategory } from '@/lib/types';

const CATEGORY_ORDER: LessonCategory[] = ['alphabet', 'numbers', 'words', 'phrases'];

export default function LearnScreen() {
  const theme = useTheme();
  const { language, profile, lessons, progress, permissions, refreshAll } = useApp();
  const canManageLessons = permissions.manage_lessons;
  const [selectedCat, setSelectedCat] = useState<'all' | LessonCategory>('all');
  const [refreshing, setRefreshing] = useState(false);

  const today = toLocalDateString();
  const todayXp = progress.activity.find((a) => a.activity_date === today)?.xp ?? 0;
  const dailyGoal = progress.stats.daily_goal_xp;

  const activeLessons = useMemo(
    () => lessons.filter((l) => l.is_published),
    [lessons],
  );

  const lessonById = useMemo(
    () => Object.fromEntries(lessons.map((l) => [l.id, l])),
    [lessons],
  );

  const completedTotal = useMemo(
    () => activeLessons.filter((l) => progress.progress[l.id]?.status === 'completed').length,
    [activeLessons, progress.progress],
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

  const nextLesson = useMemo(
    () => activeLessons.find((l) => progress.progress[l.id]?.status !== 'completed') ?? activeLessons[0],
    [activeLessons, progress.progress],
  );

  const visibleCategories = useMemo(
    () =>
      selectedCat === 'all'
        ? CATEGORY_ORDER
        : CATEGORY_ORDER.filter((cat) => cat === selectedCat),
    [selectedCat],
  );

  const recentAttempts = progress.attempts.slice(0, 3);

  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await refreshAll();
    } finally {
      setRefreshing(false);
    }
  };

  const greetingName = profile?.display_name?.trim();

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.background }]} edges={['top']}>
      <TopStatsBar language={language} stats={progress.stats} />

      <ScrollView
        contentContainerStyle={styles.scroll}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}>
        <Centered style={styles.content}>
          <ScreenHeader
            title={greetingName ? `Welcome back, ${greetingName}` : 'Filipino Sign Language'}
            subtitle={`${completedTotal} of ${activeLessons.length} lessons completed`}
            right={
              <StatusBadge
                label={todayXp >= dailyGoal ? 'Goal met' : `${todayXp}/${dailyGoal} XP`}
                tone={todayXp >= dailyGoal ? 'success' : 'primary'}
              />
            }
          />

          {/* Continue Learning & Daily Progress Hero Card */}
          <Card style={styles.heroCard}>
            <View style={styles.heroTop}>
              <Text style={[styles.heroLabel, { color: theme.textSecondary }]}>
                Daily study target
              </Text>
              <Text style={[styles.heroMetric, { color: theme.tint }]}>
                {todayXp} / {dailyGoal} XP
              </Text>
            </View>
            <ProgressBar
              progress={dailyGoal > 0 ? todayXp / dailyGoal : 0}
              color={todayXp >= dailyGoal ? theme.accentOrange : theme.tint}
              height={7}
            />

            {nextLesson ? (
              <View style={[styles.continueBox, { backgroundColor: theme.muted }]}>
                <View style={styles.continueCopy}>
                  <Text style={[styles.continueEyebrow, { color: theme.textSecondary }]}>
                    {progress.progress[nextLesson.id] ? 'Continue learning' : 'Recommended next'}
                  </Text>
                  <Text style={[styles.continueTitle, { color: theme.text }]} numberOfLines={1}>
                    {nextLesson.title}
                  </Text>
                  <Text style={[styles.continueMeta, { color: theme.textSecondary }]}>
                    {CATEGORIES[nextLesson.category].title} ·{' '}
                    {nextLesson.items.filter((it) => it.is_published !== false).length} signs
                  </Text>
                </View>
                <ChunkyButton
                  title={progress.progress[nextLesson.id] ? 'Continue' : 'Start'}
                  compact
                  icon="arrow-forward"
                  onPress={() =>
                    router.push({ pathname: '/lesson/[id]', params: { id: nextLesson.id } })
                  }
                />
              </View>
            ) : null}
          </Card>

          {/* Category filter pills */}
          {activeLessons.length > 0 && (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.filterRow}>
              <FilterPill
                label="All units"
                active={selectedCat === 'all'}
                color={theme.tint}
                onPress={() => setSelectedCat('all')}
              />
              {CATEGORY_ORDER.map((cat) => {
                if (!grouped[cat].length) return null;
                return (
                  <FilterPill
                    key={cat}
                    label={CATEGORIES[cat].title}
                    active={selectedCat === cat}
                    color={theme.tint}
                    onPress={() => setSelectedCat(cat)}
                  />
                );
              })}
            </ScrollView>
          )}

          {/* Structured curriculum sections */}
          {visibleCategories.map((cat) => {
            const unitLessons = grouped[cat];
            if (!unitLessons.length) return null;
            const meta = CATEGORIES[cat];
            const accent = getCategoryAccent(cat, theme.isDark);
            const completedCount = unitLessons.filter(
              (l) => progress.progress[l.id]?.status === 'completed',
            ).length;

            return (
              <View key={cat} style={styles.unitSection}>
                <SectionHeader
                  title={meta.title}
                  meta={`${completedCount}/${unitLessons.length} completed`}
                />

                <View style={styles.lessonList}>
                  {unitLessons.map((lesson) => {
                    const lp = progress.progress[lesson.id];
                    const done = lp?.status === 'completed';
                    const isNext = nextLesson?.id === lesson.id;
                    const signCount = lesson.items.filter((it) => it.is_published !== false).length;
                    const subtitle = [
                      `${signCount} ${signCount === 1 ? 'sign' : 'signs'}`,
                      lp ? `Best ${lp.best_score_percent}%` : 'Not started',
                    ].join(' · ');

                    return (
                      <LearningCard
                        key={lesson.id}
                        title={lesson.title}
                        subtitle={subtitle}
                        icon={meta.icon as keyof typeof Ionicons.glyphMap}
                        accentColor={accent.color}
                        accentSoft={accent.soft}
                        highlighted={isNext}
                        rightText={`+${lesson.xp_reward} XP`}
                        badge={
                          done ? (
                            <StatusBadge label="Mastered" tone="success" icon="checkmark" />
                          ) : isNext ? (
                            <StatusBadge label="Up next" tone="warning" />
                          ) : undefined
                        }
                        onPress={() =>
                          router.push({ pathname: '/lesson/[id]', params: { id: lesson.id } })
                        }
                      />
                    );
                  })}
                </View>
              </View>
            );
          })}

          {/* Compact Recent Activity */}
          {recentAttempts.length > 0 && (
            <View style={styles.unitSection}>
              <SectionHeader title="Recent activity" />
              <Card style={styles.recentCard}>
                {recentAttempts.map((a, idx) => {
                  const l = lessonById[a.lesson_id];
                  const pct = Math.round((100 * a.score) / Math.max(1, a.total));
                  return (
                    <View
                      key={a.id}
                      style={[
                        styles.recentRow,
                        idx > 0 && { borderTopWidth: 1, borderTopColor: theme.border, paddingTop: Spacing.sm + 2 },
                      ]}>
                      <Ionicons
                        name={a.passed ? 'checkmark-circle' : 'ellipse-outline'}
                        size={18}
                        color={a.passed ? theme.accentGreen : theme.textSecondary}
                      />
                      <Text style={[styles.recentTitle, { color: theme.text }]} numberOfLines={1}>
                        {l?.title ?? 'Lesson assessment'}
                      </Text>
                      <Text style={[styles.recentScore, { color: theme.textSecondary }]}>
                        {pct}% · +{a.xp_earned} XP
                      </Text>
                    </View>
                  );
                })}
              </Card>
            </View>
          )}

          {activeLessons.length === 0 && (
            <EmptyState
              icon="book-outline"
              title="No active lessons right now"
              message={
                canManageLessons
                  ? 'Enable or publish FSL lessons in Admin Studio.'
                  : 'Check back soon for updated lessons.'
              }
              action={
                canManageLessons ? (
                  <ChunkyButton
                    title="Open Admin Studio"
                    variant="purple"
                    compact
                    icon="settings-outline"
                    onPress={() => router.push('/admin')}
                  />
                ) : undefined
              }
            />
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
  heroCard: { gap: Spacing.md },
  heroTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  heroLabel: { fontSize: 12.5, fontWeight: '600' },
  heroMetric: { fontSize: 12.5, fontWeight: '700', fontVariant: ['tabular-nums'] },
  continueBox: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.md,
    padding: Spacing.md,
    borderRadius: Radius.md,
  },
  continueCopy: { flex: 1, minWidth: 0, flexBasis: 160, gap: 2 },
  continueEyebrow: { fontSize: 11.5, fontWeight: '600' },
  continueTitle: { fontSize: 16.5, fontWeight: '700' },
  continueMeta: { fontSize: 12, fontWeight: '500' },
  filterRow: { gap: Spacing.sm, paddingVertical: 2 },
  unitSection: { gap: Spacing.sm + 2 },
  lessonList: { gap: Spacing.sm + 2 },
  recentCard: { gap: Spacing.sm + 2, padding: Spacing.md + 2 },
  recentRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm + 2 },
  recentTitle: { flex: 1, fontSize: 13.5, fontWeight: '600' },
  recentScore: { fontSize: 12.5, fontWeight: '600', fontVariant: ['tabular-nums'] },
});
