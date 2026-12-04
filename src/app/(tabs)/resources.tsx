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

  const renderCard = (r: Resource) => {
    const cat = r.category_id ? catMap[r.category_id] : null;
    const accent = r.accent_color || cat?.color || Palette.blue;
    const thumb = r.thumbnail_url || resolveEmbed(r.url, r.resource_type).thumbnailUrl;

    return (
      <Pressable
        key={r.id}
        onPress={() => openResource(r)}
        style={({ pressed }) => [
          styles.resCard,
          {
            backgroundColor: theme.card,
            borderColor: theme.border,
            borderLeftColor: accent,
            opacity: pressed ? 0.9 : 1,
          },
        ]}>
        {thumb && (
          <Image
            source={{ uri: thumb }}
            style={styles.thumb}
            contentFit="cover"
          />
        )}
        <View style={styles.resBody}>
          <View style={styles.resMetaRow}>
            {cat && (
              <View style={[styles.catBadge, { backgroundColor: `${accent}20` }]}>
                <Text style={[styles.catBadgeText, { color: accent }]}>{cat.name}</Text>
              </View>
            )}
            <View style={[styles.modeBadge, { backgroundColor: theme.muted }]}>
              <Ionicons
                name={TYPE_ICONS[r.resource_type] ?? 'link'}
                size={12}
                color={theme.textSecondary}
              />
              <Text style={[styles.modeText, { color: theme.textSecondary }]}>
                {r.display_mode === 'embed' ? 'In-app' : 'External'}
              </Text>
            </View>
            {r.language && (
              <Text style={[styles.langTag, { color: theme.textSecondary }]}>
                {r.language.toUpperCase()}
              </Text>
            )}
            {!r.is_published && (
              <Text style={[styles.draftTag]}>DRAFT</Text>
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
                  <Text key={tag} style={[styles.tag, { color: theme.textSecondary }]}>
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
      <TopStatsBar
        language={language}
        stats={progress.stats}
        onLanguagePress={() => router.push('/(tabs)/settings')}
      />

      <ScrollView
        contentContainerStyle={styles.scroll}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}>
        <Centered style={styles.content}>
          <View style={styles.headerRow}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.title, { color: theme.text }]}>Resources</Text>
              <Text style={[styles.subtitle, { color: theme.textSecondary }]}>
                Videos, guides, charts &amp; dictionaries curated by instructors.
              </Text>
            </View>
            {isAdmin && (
              <ChunkyButton
                title="Manage"
                compact
                variant="purple"
                icon="settings-outline"
                onPress={() => router.push('/admin')}
              />
            )}
          </View>

          {/* Search box */}
          <View style={[styles.searchBox, { backgroundColor: theme.muted, borderColor: theme.border }]}>
            <Ionicons name="search" size={18} color={theme.textSecondary} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Search videos, tags, topics…"
              placeholderTextColor={theme.textSecondary}
              style={[styles.searchInput, { color: theme.text }]}
            />
            {query.length > 0 && (
              <Pressable onPress={() => setQuery('')}>
                <Ionicons name="close-circle" size={18} color={theme.textSecondary} />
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

          <View style={styles.section}>
            {featured.length > 0 && rest.length > 0 && (
              <Text style={[styles.sectionTitle, { color: theme.text }]}>Library</Text>
            )}
            {rest.map(renderCard)}
          </View>

          {filtered.length === 0 && (
            <Card style={styles.emptyCard}>
              <Ionicons name="folder-open-outline" size={32} color={theme.textSecondary} />
              <Text style={[styles.emptyTitle, { color: theme.text }]}>No resources found</Text>
              <Text style={[styles.emptySub, { color: theme.textSecondary }]}>
                {query
                  ? 'Try clearing your search or choosing another category.'
                  : 'Admins can embed YouTube videos, charts, PDFs and articles from Admin Studio.'}
              </Text>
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
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  title: { fontSize: 24, fontWeight: '900' },
  subtitle: { fontSize: 14, marginTop: 2 },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    borderWidth: 2,
    borderRadius: Radius.lg,
    paddingHorizontal: Spacing.md,
    paddingVertical: 10,
  },
  searchInput: { flex: 1, fontSize: 15, fontWeight: '600' },
  filterRow: { gap: Spacing.sm, paddingVertical: 2 },
  section: { gap: Spacing.md },
  sectionTitle: { fontSize: 16, fontWeight: '800', marginTop: Spacing.xs },
  resCard: {
    borderRadius: Radius.lg,
    borderWidth: 2,
    borderLeftWidth: 6,
    overflow: 'hidden',
  },
  thumb: { width: '100%', height: 150, backgroundColor: '#1B2B32' },
  resBody: { padding: Spacing.md, gap: 6 },
  resMetaRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  catBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: Radius.pill },
  catBadgeText: { fontSize: 11, fontWeight: '800' },
  modeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Radius.pill,
  },
  modeText: { fontSize: 11, fontWeight: '700' },
  langTag: { fontSize: 11, fontWeight: '800' },
  draftTag: {
    fontSize: 10,
    fontWeight: '800',
    color: Palette.orangeDark,
    backgroundColor: '#FFF5D6',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: Radius.sm,
  },
  resTitle: { fontSize: 16, fontWeight: '800' },
  resDesc: { fontSize: 13, lineHeight: 19 },
  resFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
    marginTop: 4,
  },
  resHost: { fontSize: 12, fontWeight: '600', flex: 1 },
  tagRow: { flexDirection: 'row', gap: 6 },
  tag: { fontSize: 11, fontWeight: '700' },
  emptyCard: { alignItems: 'center', gap: Spacing.sm, paddingVertical: Spacing.xl },
  emptyTitle: { fontSize: 16, fontWeight: '800' },
  emptySub: { fontSize: 13, textAlign: 'center', lineHeight: 19 },
});
