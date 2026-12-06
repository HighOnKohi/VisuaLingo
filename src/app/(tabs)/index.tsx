import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Card, Centered, Chip, ChunkyButton, ProgressBar, TopStatsBar } from '@/components/ui';
import { Palette, Radius, Spacing } from '@/constants/theme';
import { CATEGORIES, LANGUAGES } from '@/content/curriculum';
import { useApp } from '@/context/AppContext';
import { useTheme } from '@/hooks/use-theme';
import { toLocalDateString } from '@/lib/dates';
import type { Lesson, LessonCategory } from '@/lib/types';

const CATEGORY_ORDER: LessonCategory[] = ['alphabet', 'numbers', 'words', 'phrases'];

export default function LearnScreen() {
  const theme = useTheme();
  const { language, lessons, progress, refreshAll } = useApp();
  const [selectedCategory, setSelectedCategory] = useState<LessonCategory | 'all'>('all');
  const [refreshing, setRefreshing] = useState(false);

  const today = toLocalDateString();
  const todayXp = progress.activity.find((a) => a.activity_date === today)?.xp ?? 0;
  const dailyGoal = progress.stats.daily_goal_xp;

  const grouped = useMemo(() => {
    const map: Record<LessonCategory, Lesson[]> = {
      alphabet: [],
      numbers: [],
      words: [],
      phrases: [],
    };
    for (const l of lessons) {
      if (map[l.category]) map[l.category].push(l);
    }
    return map;
  }, [lessons]);

  // Recommend the first incomplete lesson as the "Up Next" CTA.
  const nextLesson = useMemo(
    () => lessons.find((l) => progress.progress[l.id]?.status !== 'completed') ?? lessons[0],
    [lessons, progress.progress],
  );

  const visibleCategories =
    selectedCategory === 'all' ? CATEGORY_ORDER : [selectedCategory];

  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await refreshAll();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.background }]} edges={['top']}>
      <TopStatsBar
        language={language}
        stats={progress.stats}
        onLanguagePress={() => router.push('/(tabs)/settings')}
      />

      <ScrollView
        contentContainerStyle={styles.scroll}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}>
        <Centered style={styles.content}>
          {/* Hero / Daily goal card */}
          <Card style={styles.heroCard}>
            <View style={styles.heroHeader}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.eyebrow, { color: Palette.green }]}>
                  {LANGUAGES[language].name}
                </Text>
                <Text style={[styles.heroTitle, { color: theme.text }]}>
                  {todayXp >= dailyGoal ? 'Daily goal smashed!' : 'Keep your streak alive'}
                </Text>
              </View>
              <View style={styles.xpPill}>
                <Ionicons name="flash" size={16} color={Palette.orangeDark} />
                <Text style={styles.xpPillText}>
                  {todayXp}/{dailyGoal} XP
                </Text>
              </View>
            </View>
            <ProgressBar
              progress={dailyGoal > 0 ? todayXp / dailyGoal : 0}
              color={todayXp >= dailyGoal ? Palette.yellow : Palette.green}
            />
            {nextLesson && (
              <View style={styles.continueRow}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.upNextLabel, { color: theme.textSecondary }]}>Up next</Text>
                  <Text style={[styles.upNextTitle, { color: theme.text }]} numberOfLines={1}>
                    {nextLesson.title}
                  </Text>
                </View>
                <ChunkyButton
                  title="Start"
                  compact
                  icon="play"
                  onPress={() => router.push({ pathname: '/lesson/[id]', params: { id: nextLesson.id } })}
                />
              </View>
            )}
          </Card>

          {/* Bidirectional Sign Translator shortcut */}
          <Card style={styles.translatorCard}>
            <View style={styles.translatorHeader}>
              <Ionicons name="swap-horizontal" size={20} color={Palette.blue} />
              <View style={{ flex: 1 }}>
                <Text style={[styles.translatorTitle, { color: theme.text }]}>
                  {LANGUAGES[language].short} Sign Translator
                </Text>
                <Text style={[styles.translatorSub, { color: theme.textSecondary }]}>
                  Recognize signs with your camera or look up English phrases.
                </Text>
              </View>
            </View>
            <View style={styles.translatorBtns}>
              <ChunkyButton
                title="Sign → EN"
                variant="blue"
                compact
                icon="videocam"
                onPress={() =>
                  router.push({ pathname: '/(tabs)/practice', params: { mode: 'sign-to-en' } })
                }
                style={{ flex: 1 }}
              />
              <ChunkyButton
                title="EN → Sign"
                variant="purple"
                compact
                icon="language"
                onPress={() =>
                  router.push({ pathname: '/(tabs)/practice', params: { mode: 'en-to-sign' } })
                }
                style={{ flex: 1 }}
              />
            </View>
          </Card>

          {/* Category filter pills */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.filterRow}>
            <Chip
              label="All units"
              active={selectedCategory === 'all'}
              color={Palette.green}
              onPress={() => setSelectedCategory('all')}
            />
            {CATEGORY_ORDER.map((cat) => (
              <Chip
                key={cat}
                label={CATEGORIES[cat].title}
                icon={CATEGORIES[cat].icon as keyof typeof Ionicons.glyphMap}
                active={selectedCategory === cat}
                color={CATEGORIES[cat].color}
                onPress={() => setSelectedCategory(cat)}
              />
            ))}
          </ScrollView>

          {/* Duolingo-style units & winding lesson nodes */}
          {visibleCategories.map((cat, unitIdx) => {
            const unitLessons = grouped[cat];
            if (!unitLessons.length) return null;
            const meta = CATEGORIES[cat];
            const completedCount = unitLessons.filter(
              (l) => progress.progress[l.id]?.status === 'completed',
            ).length;

            return (
              <View key={cat} style={styles.unitSection}>
                <View style={[styles.unitBanner, { backgroundColor: meta.color }]}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.unitKicker}>UNIT {unitIdx + 1}</Text>
                    <Text style={styles.unitTitle}>{meta.title}</Text>
                    <Text style={styles.unitSub}>
                      {completedCount} of {unitLessons.length} lessons completed
                    </Text>
                  </View>
                  <View style={styles.unitIconWrap}>
                    <Ionicons
                      name={meta.icon as keyof typeof Ionicons.glyphMap}
                      size={28}
                      color="#FFFFFF"
                    />
                  </View>
                </View>

                <View style={styles.path}>
                  {unitLessons.map((lesson, idx) => {
                    const lp = progress.progress[lesson.id];
                    const done = lp?.status === 'completed';
                    const isNext = nextLesson?.id === lesson.id;
                    // Gentle horizontal sine offset for the classic winding path feel.
                    const offsets = [0, -34, -18, 28, 34, 0];
                    const offset = offsets[idx % offsets.length];

                    return (
                      <View key={lesson.id} style={[styles.nodeRow, { transform: [{ translateX: offset }] }]}>
                        <Pressable
                          onPress={() =>
                            router.push({ pathname: '/lesson/[id]', params: { id: lesson.id } })
                          }
                          style={({ pressed }) => [
                            styles.nodeCircle,
                            {
                              backgroundColor: done ? Palette.yellow : meta.color,
                              borderBottomWidth: pressed ? 2 : 6,
                              borderColor: done ? Palette.orangeDark : 'rgba(0,0,0,0.22)',
                              transform: [{ translateY: pressed ? 3 : 0 }],
                            },
                            isNext && styles.nodeActiveRing,
                          ]}>
                          <Ionicons
                            name={done ? 'checkmark-done' : isNext ? 'star' : 'hand-left'}
                            size={28}
                            color="#FFFFFF"
                          />
                        </Pressable>

                        <Pressable
                          onPress={() =>
                            router.push({ pathname: '/lesson/[id]', params: { id: lesson.id } })
                          }
                          style={[
                            styles.nodeCard,
                            { backgroundColor: theme.card, borderColor: isNext ? meta.color : theme.border },
                          ]}>
                          <View style={styles.nodeCardTop}>
                            <Text style={[styles.nodeTitle, { color: theme.text }]}>
                              {lesson.title}
                            </Text>
                            <View style={styles.xpBadge}>
                              <Text style={styles.xpBadgeText}>+{lesson.xp_reward} XP</Text>
                            </View>
                          </View>
                          <Text style={[styles.nodeMeta, { color: theme.textSecondary }]}>
                            {lesson.items.length} signs
                            {lp ? ` · Best ${lp.best_score_percent}%` : ' · Lesson + Quiz'}
                          </Text>
                        </Pressable>
                      </View>
                    );
                  })}
                </View>
              </View>
            );
          })}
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
  heroHeader: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  eyebrow: { fontSize: 12, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.6 },
  heroTitle: { fontSize: 19, fontWeight: '800', marginTop: 2 },
  xpPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FFF5D6',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: Radius.pill,
  },
  xpPillText: { fontSize: 12, fontWeight: '800', color: Palette.orangeDark },
  continueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    marginTop: Spacing.xs,
  },
  upNextLabel: { fontSize: 11, fontWeight: '700', textTransform: 'uppercase' },
  upNextTitle: { fontSize: 16, fontWeight: '800' },
  translatorCard: { gap: Spacing.sm },
  translatorHeader: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  translatorTitle: { fontSize: 15, fontWeight: '800' },
  translatorSub: { fontSize: 12, marginTop: 1 },
  translatorBtns: { flexDirection: 'row', gap: Spacing.sm, marginTop: 2 },
  filterRow: { gap: Spacing.sm, paddingVertical: 2 },
  unitSection: { gap: Spacing.md },
  unitBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: Spacing.lg,
    borderRadius: Radius.lg,
    gap: Spacing.md,
  },
  unitKicker: { color: 'rgba(255,255,255,0.85)', fontSize: 11, fontWeight: '800', letterSpacing: 1 },
  unitTitle: { color: '#FFFFFF', fontSize: 22, fontWeight: '900' },
  unitSub: { color: 'rgba(255,255,255,0.9)', fontSize: 13, fontWeight: '600', marginTop: 2 },
  unitIconWrap: {
    width: 52,
    height: 52,
    borderRadius: Radius.lg,
    backgroundColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  path: {
    gap: Spacing.md,
    paddingVertical: Spacing.sm,
    alignItems: 'center',
  },
  nodeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    width: '92%',
    maxWidth: 460,
  },
  nodeCircle: {
    width: 68,
    height: 68,
    borderRadius: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nodeActiveRing: {
    shadowColor: Palette.green,
    shadowOpacity: 0.4,
    shadowRadius: 10,
    elevation: 5,
  },
  nodeCard: {
    flex: 1,
    borderWidth: 2,
    borderRadius: Radius.lg,
    padding: Spacing.md,
    gap: 4,
  },
  nodeCardTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.sm },
  nodeTitle: { fontSize: 15, fontWeight: '800', flex: 1 },
  nodeMeta: { fontSize: 12, fontWeight: '600' },
  xpBadge: {
    backgroundColor: 'rgba(88, 204, 2, 0.14)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Radius.pill,
  },
  xpBadgeText: { fontSize: 11, fontWeight: '800', color: Palette.greenDark },
});
