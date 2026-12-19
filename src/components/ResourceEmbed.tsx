import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as WebBrowser from 'expo-web-browser';
import React, { useMemo, useState } from 'react';
import { ActivityIndicator, Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';

import { Palette, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  buildNativeEmbedDocument,
  hostnameOf,
  isSafeHttpUrl,
  NATIVE_EMBED_BASE_URL,
  resolveEmbed,
  shouldAllowInEmbedWebView,
  type ParsedEmbed,
} from '@/lib/embeds';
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

function NativeEmbedWebView({
  parsed,
  title,
  height,
  openUrl,
}: {
  parsed: ParsedEmbed;
  title: string;
  height: number;
  openUrl: string;
}) {
  const theme = useTheme();
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [useStandardYouTube, setUseStandardYouTube] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);

  const isVideoLike =
    parsed.kind === 'youtube' || parsed.kind === 'vimeo' || parsed.kind === 'video';

  // Keep `source` memoized independently of loading/error state so Android RNCWebViewManagerImpl
  // does not re-call loadDataWithBaseURL() when spinner or overlay state changes.
  const webViewSource = useMemo(() => {
    void reloadTick;
    const doc = buildNativeEmbedDocument(parsed, {
      title,
      standardYouTubeDomain: useStandardYouTube,
    });
    if (doc) {
      return { html: doc.html, baseUrl: doc.baseUrl };
    }
    return {
      uri: parsed.embedUrl,
      headers: { Referer: NATIVE_EMBED_BASE_URL },
    };
  }, [parsed, reloadTick, title, useStandardYouTube]);

  const handleRetry = () => {
    setErrorMsg(null);
    setLoading(true);
    setReloadTick((t) => t + 1);
  };

  const handleMessage = (event: WebViewMessageEvent) => {
    try {
      const payload = JSON.parse(event.nativeEvent.data) as { type?: string; code?: number };
      if (payload?.type === 'youtube-error') {
        const code = Number(payload.code);
        if ((code === 152 || code === 153) && !useStandardYouTube) {
          setUseStandardYouTube(true);
          setLoading(true);
          setErrorMsg(null);
          return;
        }
        setLoading(false);
        if (code === 101 || code === 150) {
          setErrorMsg('The video owner disabled in-app playback.');
        } else {
          setErrorMsg('Unable to play this video in-app.');
        }
        return;
      }
      if (payload?.type === 'video-error') {
        setLoading(false);
        setErrorMsg('Could not play this video file in-app.');
      }
    } catch {
      // Ignore unrelated postMessage payloads from embedded sites
    }
  };

  return (
    <View
      style={[
        styles.nativeFrame,
        { height, backgroundColor: isVideoLike ? '#000000' : theme.card },
      ]}>
      <WebView
        key={`${reloadTick}-${useStandardYouTube ? 'std' : 'nc'}`}
        source={webViewSource}
        originWhitelist={['https://*', 'http://*']}
        androidLayerType="hardware"
        allowsInlineMediaPlayback
        allowsFullscreenVideo
        allowsProtectedMedia
        javaScriptEnabled
        domStorageEnabled
        thirdPartyCookiesEnabled
        mixedContentMode="compatibility"
        mediaPlaybackRequiresUserAction={false}
        setSupportMultipleWindows={false}
        nestedScrollEnabled
        style={[
          styles.nativeWebView,
          { backgroundColor: isVideoLike ? '#000000' : theme.card },
        ]}
        onShouldStartLoadWithRequest={(req) => {
          if (!shouldAllowInEmbedWebView(parsed.kind, req.url)) {
            openExternalUrl(req.url);
            return false;
          }
          return true;
        }}
        onLoadEnd={() => setLoading(false)}
        onError={() => {
          setLoading(false);
          setErrorMsg('Could not load this embedded media in-app.');
        }}
        onHttpError={(ev) => {
          if (
            ev.nativeEvent.statusCode >= 400 &&
            ev.nativeEvent.url === parsed.embedUrl &&
            parsed.kind !== 'iframe'
          ) {
            setLoading(false);
            setErrorMsg('The media host returned an error.');
          }
        }}
        onRenderProcessGone={() => {
          setLoading(false);
          setErrorMsg('The video player reloaded unexpectedly.');
        }}
        onMessage={handleMessage}
      />

      {loading && !errorMsg && (
        <View style={styles.loadingOverlay} pointerEvents="none">
          <ActivityIndicator color={isVideoLike ? '#FFFFFF' : theme.tint} />
        </View>
      )}

      {errorMsg && (
        <View
          style={[
            styles.errorOverlay,
            { backgroundColor: isVideoLike ? 'rgba(14, 19, 24, 0.94)' : theme.card },
          ]}>
          <Ionicons
            name="alert-circle-outline"
            size={24}
            color={isVideoLike ? '#F87171' : Palette.red}
          />
          <Text
            style={[
              styles.errorTitle,
              { color: isVideoLike ? '#F3F6F8' : theme.text },
            ]}>
            {errorMsg}
          </Text>
          <View style={styles.errorActions}>
            <Pressable
              accessibilityRole="button"
              onPress={handleRetry}
              style={[
                styles.errorBtn,
                {
                  borderColor: isVideoLike ? 'rgba(255,255,255,0.28)' : theme.border,
                  backgroundColor: isVideoLike ? 'rgba(255,255,255,0.08)' : theme.muted,
                },
              ]}>
              <Ionicons
                name="refresh-outline"
                size={15}
                color={isVideoLike ? '#FFFFFF' : theme.text}
              />
              <Text
                style={[
                  styles.errorBtnText,
                  { color: isVideoLike ? '#FFFFFF' : theme.text },
                ]}>
                Retry
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => openExternalUrl(openUrl)}
              style={[
                styles.errorBtn,
                { borderColor: Palette.primary, backgroundColor: Palette.primary },
              ]}>
              <Ionicons name="open-outline" size={15} color="#FFFFFF" />
              <Text style={[styles.errorBtnText, { color: '#FFFFFF' }]}>Open externally</Text>
            </Pressable>
          </View>
        </View>
      )}
    </View>
  );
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
            preload="metadata"
            style={{ width: '100%', height: frameHeight, backgroundColor: '#000', display: 'block' }}
          />
        ) : (
          <iframe
            src={parsed.embedUrl}
            title={title}
            referrerPolicy="strict-origin-when-cross-origin"
            style={{
              width: '100%',
              height: frameHeight,
              border: 'none',
              display: 'block',
              backgroundColor: parsed.kind === 'youtube' || parsed.kind === 'vimeo' ? '#000' : '#fff',
            }}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen"
            allowFullScreen
          />
        )
      ) : (
        <NativeEmbedWebView
          key={`${parsed.kind}|${parsed.embedUrl}`}
          parsed={parsed}
          title={title}
          height={frameHeight}
          openUrl={externalUrl ?? url}
        />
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
    alignSelf: 'stretch',
    borderRadius: Radius.lg,
    borderWidth: 2,
    overflow: 'hidden',
  },
  nativeFrame: {
    width: '100%',
    position: 'relative',
    overflow: 'hidden',
  },
  nativeWebView: {
    flex: 1,
    opacity: 0.99,
  },
  loadingOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.18)',
  },
  errorOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.lg,
    gap: Spacing.sm + 2,
  },
  errorTitle: {
    fontSize: 13.5,
    fontWeight: '700',
    textAlign: 'center',
    lineHeight: 19,
  },
  errorActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.sm,
    marginTop: 2,
  },
  errorBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 38,
    paddingHorizontal: Spacing.md,
    paddingVertical: 8,
    borderRadius: Radius.md,
    borderWidth: 1,
  },
  errorBtnText: {
    fontSize: 12.5,
    fontWeight: '700',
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
