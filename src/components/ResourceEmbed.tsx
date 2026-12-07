import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as WebBrowser from 'expo-web-browser';
import React from 'react';
import { Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { WebView } from 'react-native-webview';

import { Palette, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { hostnameOf, isSafeHttpUrl, resolveEmbed } from '@/lib/embeds';
import type { ResourceType } from '@/lib/types';

export interface ResourceEmbedProps {
  url: string;
  resourceType?: ResourceType;
  displayMode?: 'embed' | 'link';
  title?: string;
  height?: number;
  /** Optional override URL for the footer external link (e.g. source lesson page for attribution). */
  externalUrl?: string;
  externalLabel?: string;
}

export function openExternalUrl(url: string) {
  if (!isSafeHttpUrl(url)) return;
  if (Platform.OS === 'web') {
    Linking.openURL(url).catch(() => {});
  } else {
    WebBrowser.openBrowserAsync(url).catch(() => Linking.openURL(url));
  }
}

export function ResourceEmbed({
  url,
  resourceType,
  displayMode = 'embed',
  title = 'Embedded resource',
  height,
  externalUrl,
  externalLabel,
}: ResourceEmbedProps) {
  const theme = useTheme();

  if (!isSafeHttpUrl(url)) {
    return (
      <View style={[styles.fallback, { backgroundColor: theme.muted, borderColor: theme.border }]}>
        <Ionicons name="alert-circle-outline" size={24} color={Palette.red} />
        <Text style={[styles.fallbackText, { color: theme.textSecondary }]}>Invalid link URL</Text>
      </View>
    );
  }

  const parsed = resolveEmbed(url, resourceType);
  const frameHeight = height ?? (parsed.kind === 'youtube' || parsed.kind === 'vimeo' ? 240 : 420);

  if (displayMode === 'link') {
    return (
      <Pressable
        onPress={() => openExternalUrl(url)}
        style={[styles.linkCard, { backgroundColor: theme.muted, borderColor: theme.border }]}>
        <Ionicons name="open-outline" size={22} color={Palette.blue} />
        <View style={{ flex: 1 }}>
          <Text style={[styles.linkTitle, { color: theme.text }]} numberOfLines={1}>
            {title}
          </Text>
          <Text style={[styles.linkHost, { color: theme.textSecondary }]} numberOfLines={1}>
            {hostnameOf(url)}
          </Text>
        </View>
        <Text style={styles.linkAction}>Open</Text>
      </Pressable>
    );
  }

  return (
    <View style={[styles.container, { borderColor: theme.border, backgroundColor: theme.muted }]}>
      {parsed.kind === 'image' ? (
        <Image
          source={{ uri: parsed.embedUrl }}
          style={{
            width: '100%',
            height: height ?? 260,
            backgroundColor: parsed.embedUrl.includes('abc-gifs') ? '#FFFFFF' : '#111',
          }}
          contentFit="contain"
        />
      ) : Platform.OS === 'web' ? (
        parsed.kind === 'video' ? (
          <video
            src={parsed.embedUrl}
            controls
            loop
            playsInline
            style={{ width: '100%', height: frameHeight, backgroundColor: '#000', display: 'block' }}
          />
        ) : (
          <iframe
            src={parsed.embedUrl}
            title={title}
            style={{ width: '100%', height: frameHeight, border: 'none', display: 'block', backgroundColor: '#fff' }}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            allowFullScreen
          />
        )
      ) : (
        <View style={{ height: frameHeight }}>
          <WebView
            source={
              parsed.kind === 'video'
                ? {
                    html: `<!doctype html><html><body style="margin:0;background:#000;display:flex;align-items:center;justify-content:center;height:100vh"><video src="${parsed.embedUrl.replace(/"/g, '&quot;')}" controls loop playsinline style="max-width:100%;max-height:100%"></video></body></html>`,
                  }
                : { uri: parsed.embedUrl }
            }
            allowsInlineMediaPlayback
            allowsFullscreenVideo
            javaScriptEnabled
            domStorageEnabled
            style={{ flex: 1 }}
          />
        </View>
      )}

      <View style={[styles.footer, { backgroundColor: theme.card, borderTopColor: theme.border }]}>
        <Text style={[styles.footerHost, { color: theme.textSecondary }]} numberOfLines={1}>
          {hostnameOf(externalUrl ?? url)}
        </Text>
        <Pressable onPress={() => openExternalUrl(externalUrl ?? url)} style={styles.footerBtn}>
          <Text style={styles.footerBtnText}>{externalLabel ?? 'Open externally'}</Text>
          <Ionicons name="open-outline" size={14} color={Palette.blue} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: '100%',
    borderRadius: Radius.lg,
    borderWidth: 2,
    overflow: 'hidden',
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderTopWidth: 1,
    gap: Spacing.sm,
  },
  footerHost: { fontSize: 12, fontWeight: '600', flex: 1 },
  footerBtn: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  footerBtnText: { fontSize: 12, fontWeight: '700', color: Palette.blue },
  fallback: {
    padding: Spacing.lg,
    borderRadius: Radius.md,
    borderWidth: 1.5,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  fallbackText: { fontSize: 13, fontWeight: '600' },
  linkCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    padding: Spacing.lg,
    borderRadius: Radius.lg,
    borderWidth: 2,
  },
  linkTitle: { fontSize: 15, fontWeight: '700' },
  linkHost: { fontSize: 12, marginTop: 2 },
  linkAction: { fontSize: 13, fontWeight: '800', color: Palette.blue, textTransform: 'uppercase' },
});
