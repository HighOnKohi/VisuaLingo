import { router, Stack, useLocalSearchParams } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';

import { openExternalUrl, ResourceEmbed } from '@/components/ResourceEmbed';
import { Card, Centered, ChunkyButton } from '@/components/ui';
import { Palette, Radius, Spacing } from '@/constants/theme';
import { useApp } from '@/context/AppContext';
import { useTheme } from '@/hooks/use-theme';
import { fetchResource } from '@/lib/api';
import type { Resource } from '@/lib/types';

export default function ResourceDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const theme = useTheme();
  const { resources, categories } = useApp();
  const [resource, setResource] = useState<Resource | null>(
    () => resources.find((r) => r.id === id) ?? null,
  );
  const [loading, setLoading] = useState(!resource);

  useEffect(() => {
    if (!id) return;
    let active = true;
    fetchResource(id)
      .then((res) => {
        if (active && res) setResource(res);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [id]);

  if (loading) {
    return (
      <View style={[styles.center, { backgroundColor: theme.background }]}>
        <ActivityIndicator size="large" color={Palette.blue} />
      </View>
    );
  }

  if (!resource) {
    return (
      <View style={[styles.center, { backgroundColor: theme.background }]}>
        <Text style={[styles.title, { color: theme.text }]}>Resource not found.</Text>
        <ChunkyButton title="Back" onPress={() => router.back()} />
      </View>
    );
  }

  const category = categories.find((c) => c.id === resource.category_id);
  const accent = resource.accent_color || category?.color || Palette.blue;

  return (
    <View style={[styles.root, { backgroundColor: theme.background }]}>
      <Stack.Screen options={{ title: resource.title }} />
      <ScrollView contentContainerStyle={styles.scroll}>
        <Centered style={styles.content}>
          <ResourceEmbed
            url={resource.url}
            resourceType={resource.resource_type}
            displayMode={resource.display_mode}
            title={resource.title}
            height={resource.resource_type === 'youtube' || resource.resource_type === 'video' ? 300 : 480}
          />

          <Card style={styles.infoCard}>
            <View style={styles.metaRow}>
              {category && (
                <View style={[styles.badge, { backgroundColor: `${accent}20` }]}>
                  <Text style={[styles.badgeText, { color: accent }]}>{category.name}</Text>
                </View>
              )}
              {resource.language && (
                <View style={[styles.badge, { backgroundColor: theme.muted }]}>
                  <Text style={[styles.badgeText, { color: theme.textSecondary }]}>
                    {resource.language.toUpperCase()}
                  </Text>
                </View>
              )}
            </View>

            <Text style={[styles.title, { color: theme.text }]}>{resource.title}</Text>
            {resource.description ? (
              <Text style={[styles.desc, { color: theme.textSecondary }]}>
                {resource.description}
              </Text>
            ) : null}

            {resource.tags.length > 0 && (
              <View style={styles.tagRow}>
                {resource.tags.map((t) => (
                  <View key={t} style={[styles.tag, { backgroundColor: theme.muted }]}>
                    <Text style={[styles.tagText, { color: theme.textSecondary }]}>#{t}</Text>
                  </View>
                ))}
              </View>
            )}

            <ChunkyButton
              title="Open in Browser"
              variant="blue"
              fullWidth
              icon="open-outline"
              onPress={() => openExternalUrl(resource.url)}
            />
          </Card>
        </Centered>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: Spacing.md, padding: Spacing.xl },
  scroll: { padding: Spacing.lg, paddingBottom: Spacing.xxl * 2 },
  content: { gap: Spacing.lg },
  infoCard: { gap: Spacing.md },
  metaRow: { flexDirection: 'row', gap: Spacing.sm, flexWrap: 'wrap' },
  badge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: Radius.pill },
  badgeText: { fontSize: 12, fontWeight: '800' },
  title: { fontSize: 22, fontWeight: '900' },
  desc: { fontSize: 15, lineHeight: 22 },
  tagRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs },
  tag: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: Radius.pill },
  tagText: { fontSize: 12, fontWeight: '700' },
});
