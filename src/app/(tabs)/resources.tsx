import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import React, { useMemo, useState } from 'react';
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { openExternalUrl } from '@/components/ResourceEmbed';
import { Card, Centered, Chip, ChunkyButton, TopStatsBar } from '@/components/ui';
import { Palette, Radius, Spacing } from '@/constants/theme';
import { useApp } from '@/context/AppContext';
import { useTheme } from '@/hooks/use-theme';
import { hostnameOf, resolveEmbed } from '@/lib/embeds';
import type { Resource } from '@/lib/types';

export default function ResourcesScreen() {
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const isCompactViewport = width < 560;
  const { language, progress, categories, resources, permissions, refreshResources } = useApp();
  const canManageResources = permissions.manage_resources || permissions.manage_categories;
  const [selectedCat, setSelectedCat] = useState<string>('all');
  const [query, setQuery] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const catMap = useMemo(
    () => Object.fromEntries(categories.map((c) => [c.id, c])),
    [categories],
  );

  const visibleCategories = useMemo(
    () => categories.filter((c) => c.is_published !== false),
    [categories],
  );

  const visibleCategoryIds = useMemo(
    () => new Set(visibleCategories.map((c) => c.id)),
    [visibleCategories],
  );

  const effectiveCat =
    selectedCat === 'all' || visibleCategoryIds.has(selectedCat) ? selectedCat : 'all';

  const hiddenCount = useMemo(
    () =>
      resources.filter(
        (r) =>
          !r.is_published ||
          (r.category_id !== null && !visibleCategoryIds.has(r.category_id)),
      ).length + categories.filter((c) => c.is_published === false).length,
    [resources, categories, visibleCategoryIds],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return resources.filter((r) => {
      if (!r.is_published) return false;
      if (r.language && r.language !== language) return false;
      if (r.category_id && !visibleCategoryIds.has(r.category_id)) return false;
      if (effectiveCat !== 'all' && r.category_id !== effectiveCat) return false;
      if (!q) return true;
      return (
        r.title.toLowerCase().includes(q) ||
        (r.description ?? '').toLowerCase().includes(q) ||
        r.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [effectiveCat, language, query, resources, visibleCategoryIds]);

  const featured = useMemo(() => filtered.filter((r) => r.is_featured), [filtered]);
  const rest = useMemo(() => filtered.filter((r) => !r.is_featured), [filtered]);

  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await refreshResources();
    } finally {
      setRefreshing(false);
    }
  };

  const openResource = (r: Resource) => {
    if (r.display_mode === 'link') {
      openExternalUrl(r.url);
    } else {
      router.push({ pathname: '/resource/[id]', params: { id: r.id } });
    }
  };

  const hasActiveFilter = query.trim().length > 0 || effectiveCat !== 'all';

  const renderCard = (r: Resource) => {
    const cat = r.category_id ? catMap[r.category_id] : null;
    const thumb = r.thumbnail_url || resolveEmbed(r.url, r.resource_type).thumbnailUrl;
    const metaParts = [
      !r.is_published ? 'Draft' : null,
      cat?.name ?? null,
      r.display_mode === 'embed' ? 'In-app' : 'External',
      hostnameOf(r.url),
    ].filter(Boolean);

    return (
      <Pressable
        key={r.id}
        accessibilityRole="button"
        onPress={() => openResource(r)}
        style={({ pressed }) => [
          styles.resCard,
          {
            backgroundColor: theme.card,
            borderColor: theme.border,
            opacity: pressed ? 0.88 : 1,
          },
        ]}>
        {thumb && (
          <Image
            source={{ uri: thumb }}
            style={[styles.thumb, { backgroundColor: theme.muted }]}
            contentFit="cover"
          />
        )}
        <View style={styles.resBody}>
          <Text style={[styles.resTitle, { color: theme.text }]}>{r.title}</Text>
          {r.description ? (
            <Text style={[styles.resDesc, { color: theme.textSecondary }]} numberOfLines={2}>
              {r.description}
            </Text>
          ) : null}
          <Text style={[styles.resMetaLine, { color: theme.textSecondary }]} numberOfLines={1}>
            {metaParts.join(' · ')}
          </Text>
        </View>
      </Pressable>
    );
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.background }]} edges={['top']}>
      <TopStatsBar language={language} stats={progress.stats} />

      <ScrollView
        contentContainerStyle={styles.scroll}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}>
        <Centered style={styles.content}>
          <View style={[styles.headerRow, isCompactViewport && styles.headerRowStacked]}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.title, { color: theme.text }]}>Resources</Text>
              <Text style={[styles.subtitle, { color: theme.textSecondary }]}>
                Videos, guides &amp; dictionaries curated by instructors.
              </Text>
            </View>
            {canManageResources && (
              <ChunkyButton
                title={isCompactViewport ? 'Manage resources' : 'Manage'}
                variant="purple"
                compact={!isCompactViewport}
                icon="settings-outline"
                fullWidth={isCompactViewport}
                onPress={() => router.push('/admin')}
              />
            )}
          </View>

          {/* Search box */}
          <View style={[styles.searchBox, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <Ionicons name="search" size={18} color={theme.textSecondary} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Search videos, guides, topics…"
              placeholderTextColor={theme.textSecondary}
              style={[styles.searchInput, { color: theme.text }]}
            />
            {query.length > 0 && (
              <Pressable
                onPress={() => setQuery('')}
                hitSlop={8}
                style={styles.clearBtn}
                accessibilityLabel="Clear search">
                <Ionicons name="close-circle" size={20} color={theme.textSecondary} />
              </Pressable>
            )}
          </View>

          {/* Category filter chips */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.filterRow}>
            <Chip
              label="All"
              active={effectiveCat === 'all'}
              color={Palette.blue}
              onPress={() => setSelectedCat('all')}
            />
            {visibleCategories.map((c) => (
              <Chip
                key={c.id}
                label={c.name}
                icon={(c.icon as keyof typeof Ionicons.glyphMap) || 'folder'}
                active={effectiveCat === c.id}
                color={Palette.blue}
                onPress={() => setSelectedCat(c.id)}
              />
            ))}
          </ScrollView>

          {featured.length > 0 && (
            <View style={styles.section}>
              <Text style={[styles.sectionTitle, { color: theme.text }]}>Featured</Text>
              {featured.map(renderCard)}
            </View>
          )}

          {rest.length > 0 && (
            <View style={styles.section}>
              {featured.length > 0 && (
                <Text style={[styles.sectionTitle, { color: theme.text }]}>Library</Text>
              )}
              {rest.map(renderCard)}
            </View>
          )}

          {filtered.length === 0 && (
            <Card style={styles.emptyCard}>
              <Ionicons name="folder-open-outline" size={32} color={theme.textSecondary} />
              <Text style={[styles.emptyTitle, { color: theme.text }]}>No resources found</Text>
              <Text style={[styles.emptySub, { color: theme.textSecondary }]}>
                {hasActiveFilter
                  ? 'No items match your current search or category.'
                  : canManageResources && hiddenCount > 0
                    ? `${hiddenCount} hidden ${hiddenCount === 1 ? 'item is' : 'items are'} turned off and can be enabled in Admin Studio.`
                    : 'Instructors can add FSL videos, charts, and guides from Admin Studio.'}
              </Text>
              {hasActiveFilter ? (
                <ChunkyButton
                  title="Clear filters"
                  variant="outline"
                  compact
                  icon="refresh"
                  onPress={() => {
                    setQuery('');
                    setSelectedCat('all');
                  }}
                />
              ) : canManageResources ? (
                <ChunkyButton
                  title="Add resource"
                  variant="purple"
                  compact
                  icon="add-circle-outline"
                  onPress={() => router.push('/admin')}
                />
              ) : null}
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
  content: { gap: Spacing.md },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.md,
  },
  headerRowStacked: {
    flexDirection: 'column',
    alignItems: 'stretch',
    gap: Spacing.md,
  },
  title: { fontSize: 24, fontWeight: '900', letterSpacing: -0.3 },
  subtitle: { fontSize: 13, lineHeight: 19, marginTop: 2 },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    minHeight: 48,
    borderWidth: 1,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md + 2,
    paddingVertical: 10,
  },
  searchInput: { flex: 1, fontSize: 15, fontWeight: '600' },
  clearBtn: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterRow: { gap: Spacing.sm, paddingVertical: 2 },
  section: { gap: Spacing.md },
  sectionTitle: { fontSize: 16, fontWeight: '800', marginTop: Spacing.xs },
  resCard: {
    borderRadius: Radius.lg,
    borderWidth: 1,
    overflow: 'hidden',
  },
  thumb: { width: '100%', height: 160 },
  resBody: { padding: Spacing.lg, gap: 6 },
  resTitle: { fontSize: 17, fontWeight: '800', lineHeight: 22 },
  resDesc: { fontSize: 14, lineHeight: 20 },
  resMetaLine: { fontSize: 12, fontWeight: '600', marginTop: 2 },
  emptyCard: {
    alignItems: 'center',
    gap: Spacing.sm + 2,
    paddingVertical: Spacing.xl + 4,
    paddingHorizontal: Spacing.lg,
  },
  emptyTitle: { fontSize: 17, fontWeight: '800' },
  emptySub: { fontSize: 13, textAlign: 'center', lineHeight: 19, maxWidth: 320 },
});
