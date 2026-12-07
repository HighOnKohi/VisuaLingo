import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { ResourceEmbed } from '@/components/ResourceEmbed';
import { SignDemoPlayer } from '@/components/SignDemoPlayer';
import { Palette, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { SignDemoData } from '@/lib/types';

export interface SignPreviewProps {
  /** Offline 21-point hand-skeleton preview (bundled dataset or admin custom sign). */
  demo?: SignDemoData | null;
  /** Optional real video / GIF / image tutorial URL (Lifeprint, YouTube, admin media_url, or custom preview_url). */
  videoUrl?: string | null;
  /** Optional source reference webpage URL (e.g. Lifeprint page). */
  referenceUrl?: string | null;
  referenceLabel?: string | null;
  /** Display title for the sign. */
  title?: string;
  /** Stage size for SignDemoPlayer (default 210). */
  demoSize?: number;
  /** Height for embedded video tutorial (default 235). */
  videoHeight?: number;
  /** Compact padding for tighter containers like Practice readout. */
  compact?: boolean;
  /** Label for the real video tutorial option tab. */
  videoLabel?: string;
  /** Default view when both hand preview and video tutorial exist (defaults to consistent 'skeleton'). */
  defaultTab?: 'skeleton' | 'video';
}

/**
 * Unified sign demonstration widget used across Sign Guide, EN → Sign, Practice, and Lessons.
 *
 * Shows the consistent 21-point animated Hand Preview (`SignDemoPlayer`) by default for all
 * signs (built-in & custom alike) and offers a clean one-tap toggle to watch the real
 * video/photo tutorial whenever a tutorial URL is available.
 */
export function SignPreview({
  demo = null,
  videoUrl = null,
  referenceUrl = null,
  referenceLabel = null,
  title,
  demoSize = 210,
  videoHeight = 235,
  compact = false,
  videoLabel = 'Video Tutorial',
  defaultTab = 'skeleton',
}: SignPreviewProps) {
  const theme = useTheme();
  const hasDemo = Boolean(demo && demo.frames && demo.frames.length > 0);
  const embedTarget = videoUrl || referenceUrl || null;
  const hasVideo = Boolean(embedTarget);

  const contextKey = `${title ?? ''}|${demo?.source ?? ''}|${demo?.frames?.length ?? 0}|${embedTarget ?? ''}`;
  const [picked, setPicked] = useState<{ key: string; tab: 'skeleton' | 'video' } | null>(null);

  if (!hasDemo && !hasVideo) return null;

  const activeTab: 'skeleton' | 'video' =
    hasDemo && hasVideo
      ? picked && picked.key === contextKey
        ? picked.tab
        : defaultTab
      : hasDemo
        ? 'skeleton'
        : 'video';

  return (
    <View style={styles.root}>
      {hasDemo && hasVideo && (
        <View
          style={[
            styles.toggleBar,
            { backgroundColor: theme.muted, borderColor: theme.border },
          ]}>
          <Pressable
            onPress={() => setPicked({ key: contextKey, tab: 'skeleton' })}
            style={[
              styles.toggleBtn,
              activeTab === 'skeleton' && {
                backgroundColor: '#121E26',
                borderColor: Palette.blue,
              },
            ]}>
            <Ionicons
              name="hand-left-outline"
              size={14}
              color={activeTab === 'skeleton' ? '#FFFFFF' : theme.textSecondary}
            />
            <Text
              style={[
                styles.toggleText,
                { color: activeTab === 'skeleton' ? '#FFFFFF' : theme.text },
              ]}>
              Hand Preview
            </Text>
          </Pressable>

          <Pressable
            onPress={() => setPicked({ key: contextKey, tab: 'video' })}
            style={[
              styles.toggleBtn,
              activeTab === 'video' && {
                backgroundColor: Palette.blue,
                borderColor: Palette.blueDark,
              },
            ]}>
            <Ionicons
              name="videocam-outline"
              size={14}
              color={activeTab === 'video' ? '#FFFFFF' : theme.textSecondary}
            />
            <Text
              style={[
                styles.toggleText,
                { color: activeTab === 'video' ? '#FFFFFF' : theme.text },
              ]}>
              {videoLabel}
            </Text>
          </Pressable>
        </View>
      )}

      {activeTab === 'skeleton' && demo ? (
        <SignDemoPlayer
          demo={demo}
          title={title}
          size={demoSize}
          compact={compact}
        />
      ) : embedTarget ? (
        <View
          style={[
            styles.videoCard,
            {
              backgroundColor: '#121E26',
              borderColor: theme.border,
              padding: compact ? Spacing.sm : Spacing.md,
            },
          ]}>
          {!hasDemo && (
            <View style={styles.videoHeader}>
              <View style={styles.videoBadge}>
                <Ionicons name="videocam-outline" size={12} color="#FFFFFF" />
                <Text style={styles.videoBadgeText}>{videoLabel}</Text>
              </View>
              {title && (
                <Text style={styles.videoTitle} numberOfLines={1}>
                  {title}
                </Text>
              )}
            </View>
          )}
          <ResourceEmbed
            key={embedTarget}
            url={embedTarget}
            externalUrl={referenceUrl ?? undefined}
            externalLabel={
              referenceLabel ??
              (referenceUrl
                ? referenceUrl.includes('lifeprint.com')
                  ? 'Full Lifeprint page'
                  : 'Open tutorial link'
                : undefined)
            }
            title={title}
            height={videoUrl ? videoHeight : Math.max(videoHeight, 320)}
          />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    width: '100%',
    gap: Spacing.xs,
  },
  toggleBar: {
    flexDirection: 'row',
    padding: 3,
    borderRadius: Radius.md,
    borderWidth: 1.5,
    gap: 4,
  },
  toggleBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: Spacing.sm,
    borderRadius: Radius.sm,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  toggleText: {
    fontSize: 12,
    fontWeight: '800',
  },
  videoCard: {
    borderRadius: Radius.lg,
    borderWidth: 2,
    gap: Spacing.sm,
  },
  videoHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.xs,
  },
  videoBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(28, 176, 246, 0.28)',
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: Radius.pill,
  },
  videoBadgeText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
  },
  videoTitle: {
    color: '#DCE8F0',
    fontSize: 12,
    fontWeight: '700',
    flexShrink: 1,
  },
});
