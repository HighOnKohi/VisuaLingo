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
import type { Resource, ResourceType } from '@/lib/types';

const TYPE_ICONS: Record<ResourceType, keyof typeof Ionicons.glyphMap> = {
  youtube: 'logo-youtube',
  video: 'videocam',
  image: 'image',
  article: 'document-text',
  pdf: 'document',
  link: 'link',
};

export default function ResourcesScreen() {
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const isCompactViewport = width < 560;
  const { language, progress, categories, resources, isAdmin, refreshResources } = useApp();
  const [selectedCat, setSelectedCat] = useState<string>('all');
  const [query, setQuery] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const catMap = useMemo(
    () => Object.fromEntries(categories.map((c) => [c.id, c])),
    [categories],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return resources.filter((r) => {
      if (!r.is_published && !isAdmin) return false;
      if (r.language && r.language !== language && !isAdmin) return false;
      if (selectedCat !== 'all' && r.category_id !== selectedCat) return false;
      if (!q) return true;
      return (
        r.title.toLowerCase().includes(q) ||
        (r.description ?? '').toLowerCase().includes(q) ||
        r.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [isAdmin, language, query, resources, selectedCat]);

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

  const hasActiveFilter = query.trim().length > 0 || selectedCat !== 'all';

  const renderCard = (r: Resource) => {
    const cat = r.category_id ? catMap[r.category_id] : null;
    const accent = r.accent_color || cat?.color || Palette.blue;
    const thumb = r.thumbnail_url || resolveEmbed(r.url, r.resource_type).thumbnailUrl;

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
            opacity: pressed ? 0.9 : 1,
            transform: [{ scale: pressed ? 0.99 : 1 }],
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
          <View style={styles.resMetaRow}>
            {cat && (
              <View style={[styles.catBadge, { backgroundColor: `${accent}24` }]}>
                <View style={[styles.catDot, { backgroundColor: accent }]} />
                <Text style={[styles.catBadgeText, { color: theme.text }]}>{cat.name}</Text>
              </View>
            )}
            <View style={[styles.modeBadge, { backgroundColor: theme.muted }]}>
              <Ionicons
                name={TYPE_ICONS[r.resource_type] ?? 'link'}
                size={13}
                color={theme.textSecondary}
              />
              <Text style={[styles.modeText, { color: theme.textSecondary }]}>
                {r.display_mode === 'embed' ? 'In-app' : 'External'}
              </Text>
            </View>
            {r.language && (
              <View style={[styles.modeBadge, { backgroundColor: theme.muted }]}>
                <Text style={[styles.langTag, { color: theme.textSecondary }]}>
                  {r.language.toUpperCase()}
                </Text>
              </View>
            )}
            {!r.is_published && (
              <View style={[styles.draftBadge, { backgroundColor: theme.orangeSoft }]}>
                <Text style={[styles.draftTag, { color: theme.accentOrange }]}>DRAFT</Text>
              </View>
            )}
          </View>

          <Text style={[styles.resTitle, { color: theme.text }]}>{r.title}</Text>
          {r.description ? (
            <Text style={[styles.resDesc, { color: theme.textSecondary }]} numberOfLines={2}>
              {r.description}
            </Text>
          ) : null}

          <View style={styles.resFooter}>
            <Text style={[styles.resHost, { color: theme.textSecondary }]} numberOfLines={1}>
              {hostnameOf(r.url)}
            </Text>
            {r.tags.length > 0 && (
              <View style={styles.tagRow}>
                {r.tags.slice(0, 3).map((tag) => (
                  <Text key={tag} style={[styles.tag, { color: theme.accentBlue }]}>
                    #{tag}
                  </Text>
                ))}
              </View>
            )}
          </View>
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
                Videos, guides, charts &amp; dictionaries curated by instructors.
              </Text>
            </View>
            {isAdmin && (
              <ChunkyButton
                title={isCompactViewport ? 'Manage in Admin Studio' : 'Manage Studio'}
                variant="purple"
                icon="settings-outline"
                fullWidth={isCompactViewport}
                onPress={() => router.push('/admin')}
              />
            )}
          </View>

          {/* Search box */}
          <View style={[styles.searchBox, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <Ionicons name="search" size={19} color={theme.textSecondary} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Search videos, tags, topics…"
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
              active={selectedCat === 'all'}
              color={Palette.blue}
              onPress={() => setSelectedCat('all')}
            />
            {categories.map((c) => (
              <Chip
                key={c.id}
                label={c.name}
                icon={(c.icon as keyof typeof Ionicons.glyphMap) || 'folder'}
                active={selectedCat === c.id}
                color={c.color || Palette.blue}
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
              <View style={[styles.emptyIconWrap, { backgroundColor: theme.muted }]}>
                <Ionicons name="folder-open-outline" size={32} color={theme.textSecondary} />
              </View>
              <Text style={[styles.emptyTitle, { color: theme.text }]}>No resources found</Text>
              <Text style={[styles.emptySub, { color: theme.textSecondary }]}>
                {hasActiveFilter
                  ? 'No items match your current search or category filter.'
                  : 'Admins can embed YouTube videos, charts, PDFs, and articles from Admin Studio.'}
              </Text>
              {hasActiveFilter ? (
                <ChunkyButton
                  title="Clear Filters"
                  variant="outline"
                  compact
                  icon="refresh"
                  onPress={() => {
                    setQuery('');
                    setSelectedCat('all');
                  }}
                />
              ) : isAdmin ? (
                <ChunkyButton
                  title="Add First Resource"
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
  content: { gap: Spacing.md + 2 },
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
  title: { fontSize: 26, fontWeight: '900', letterSpacing: -0.4 },
  subtitle: { fontSize: 14, lineHeight: 20, marginTop: 3 },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    minHeight: 50,
    borderWidth: 1.5,
    borderRadius: Radius.lg,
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
  sectionTitle: { fontSize: 17, fontWeight: '800', marginTop: Spacing.xs },
  resCard: {
    borderRadius: Radius.xl,
    borderWidth: 1.5,
    overflow: 'hidden',
  },
  thumb: { width: '100%', height: 164 },
  resBody: { padding: Spacing.lg, gap: 8 },
  resMetaRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  catBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radius.pill,
  },
  catDot: { width: 7, height: 7, borderRadius: 4 },
  catBadgeText: { fontSize: 12, fontWeight: '800' },
  modeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: Radius.pill,
  },
  modeText: { fontSize: 11, fontWeight: '700' },
  langTag: { fontSize: 11, fontWeight: '800' },
  draftBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Radius.pill,
  },
  draftTag: { fontSize: 10, fontWeight: '800', letterSpacing: 0.4 },
  resTitle: { fontSize: 17, fontWeight: '800', lineHeight: 23 },
  resDesc: { fontSize: 14, lineHeight: 20 },
  resFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
    marginTop: 4,
  },
  resHost: { fontSize: 12, fontWeight: '600', flex: 1 },
  tagRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  tag: { fontSize: 12, fontWeight: '700' },
  emptyCard: {
    alignItems: 'center',
    gap: Spacing.md,
    paddingVertical: Spacing.xl + 6,
    paddingHorizontal: Spacing.lg,
  },
  emptyIconWrap: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: { fontSize: 18, fontWeight: '900' },
  emptySub: { fontSize: 14, textAlign: 'center', lineHeight: 20, maxWidth: 340 },
});
