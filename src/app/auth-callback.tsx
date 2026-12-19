import { Ionicons } from '@expo/vector-icons';
import type { EmailOtpType } from '@supabase/supabase-js';
import * as Linking from 'expo-linking';
import { router, useLocalSearchParams } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, StyleSheet, Text, View } from 'react-native';

import { BrandLogo, Card, Centered, ChunkyButton } from '@/components/ui';
import { Palette, Spacing } from '@/constants/theme';
import { useApp } from '@/context/AppContext';
import { useTheme } from '@/hooks/use-theme';
import { supabase } from '@/lib/supabase';

const VALID_OTP_TYPES = new Set<EmailOtpType>([
  'email',
  'signup',
  'magiclink',
  'recovery',
  'invite',
  'email_change',
]);

function extractParamsFromUrl(url: string | null): Record<string, string> {
  if (!url) return {};
  const out: Record<string, string> = {};
  try {
    const parsed = new URL(url);
    parsed.searchParams.forEach((val, key) => {
      out[key] = val;
    });
    if (parsed.hash && parsed.hash.length > 1) {
      const hashParams = new URLSearchParams(parsed.hash.replace(/^#/, ''));
      hashParams.forEach((val, key) => {
        if (!out[key]) out[key] = val;
      });
    }
  } catch {
    // Ignore malformed deep-link URLs
  }
  return out;
}

/**
 * Auth redirect landing screen (`/auth-callback` on Web and `visualingo://auth-callback`
 * on Native). Completes domain-branded `token_hash` email confirmations, magic links,
 * invites, and email changes without exposing `*.supabase.co` URLs in user emails.
 */
export default function AuthCallbackScreen() {
  const theme = useTheme();
  const { refreshAll } = useApp();
  const linkingUrl = Linking.useLinkingURL();
  const routeParams = useLocalSearchParams<{
    code?: string;
    token_hash?: string;
    type?: string;
    error?: string;
    error_description?: string;
  }>();

  const [status, setStatus] = useState<'verifying' | 'confirmed' | 'error'>('verifying');
  const [message, setMessage] = useState<string>('Verifying your VisuaLingo link…');

  useEffect(() => {
    let active = true;

    async function complete() {
      const webHref =
        Platform.OS === 'web' && typeof window !== 'undefined' ? window.location.href : null;
      const fromUrl = extractParamsFromUrl(webHref || linkingUrl || null);

      const errDesc =
        (typeof routeParams.error_description === 'string' && routeParams.error_description) ||
        fromUrl.error_description ||
        (typeof routeParams.error === 'string' && routeParams.error) ||
        fromUrl.error;
      if (errDesc) {
        if (active) {
          setStatus('error');
          setMessage(errDesc);
        }
        return;
      }

      const tokenHash =
        (typeof routeParams.token_hash === 'string' && routeParams.token_hash) ||
        fromUrl.token_hash ||
        '';
      const code =
        (typeof routeParams.code === 'string' && routeParams.code) || fromUrl.code || '';
      const rawType = (
        (typeof routeParams.type === 'string' && routeParams.type) ||
        fromUrl.type ||
        ''
      )
        .trim()
        .toLowerCase();

      if (rawType === 'recovery') {
        router.replace({
          pathname: './reset-password',
          params: {
            ...(tokenHash ? { token_hash: tokenHash } : {}),
            ...(code ? { code } : {}),
            type: 'recovery',
          },
        });
        return;
      }

      if (!supabase) {
        if (active) {
          setStatus('error');
          setMessage('Supabase is not configured in this environment.');
        }
        return;
      }

      try {
        if (tokenHash) {
          const otpType: EmailOtpType = VALID_OTP_TYPES.has(rawType as EmailOtpType)
            ? (rawType as EmailOtpType)
            : 'email';
          const { data, error } = await supabase.auth.verifyOtp({
            token_hash: tokenHash,
            type: otpType,
          });
          if (error) throw error;

          if (Platform.OS === 'web' && typeof window !== 'undefined' && window.history?.replaceState) {
            window.history.replaceState({}, '', '/auth-callback');
          }

          if (data.session) {
            await refreshAll().catch(() => {});
            if (active) router.replace('/(tabs)');
            return;
          }
          if (active) {
            setStatus('confirmed');
            setMessage(
              rawType === 'email_change'
                ? 'Your email address has been updated! You can now sign in with your new email.'
                : 'Your email has been verified! You can now sign in to VisuaLingo.',
            );
          }
          return;
        }

        if (code) {
          const { data, error } = await supabase.auth.exchangeCodeForSession(code);
          if (error) throw error;
          if (Platform.OS === 'web' && typeof window !== 'undefined' && window.history?.replaceState) {
            window.history.replaceState({}, '', '/auth-callback');
          }
          if (data.session) {
            await refreshAll().catch(() => {});
            if (active) router.replace('/(tabs)');
            return;
          }
          if (active) {
            setStatus('confirmed');
            setMessage('Verification complete! You can now sign in to VisuaLingo.');
          }
          return;
        }

        // Fallback: check if Supabase already picked up a hash session on web
        const { data: sessData } = await supabase.auth.getSession();
        if (sessData.session) {
          await refreshAll().catch(() => {});
          if (active) router.replace('/(tabs)');
          return;
        }

        if (active) {
          setStatus('error');
          setMessage('This verification link is missing a token or has already expired.');
        }
      } catch (err) {
        if (active) {
          setStatus('error');
          setMessage(
            err instanceof Error
              ? err.message
              : 'Unable to verify your link. It may have expired or already been used.',
          );
        }
      }
    }

    void complete();
    return () => {
      active = false;
    };
  }, [
    linkingUrl,
    refreshAll,
    routeParams.code,
    routeParams.error,
    routeParams.error_description,
    routeParams.token_hash,
    routeParams.type,
  ]);

  return (
    <View style={[styles.root, { backgroundColor: theme.background }]}>
      <Centered style={styles.wrap}>
        <Card style={styles.card}>
          <View style={styles.logoWrap}>
            <BrandLogo size={64} />
          </View>

          {status === 'verifying' && (
            <>
              <ActivityIndicator size="large" color={Palette.green} />
              <Text style={[styles.title, { color: theme.text }]}>Verifying your account</Text>
              <Text style={[styles.body, { color: theme.textSecondary }]}>{message}</Text>
            </>
          )}

          {status === 'confirmed' && (
            <>
              <Ionicons name="checkmark-circle" size={44} color={Palette.green} />
              <Text style={[styles.title, { color: theme.text }]}>Email Confirmed!</Text>
              <Text style={[styles.body, { color: theme.textSecondary }]}>{message}</Text>
              <ChunkyButton
                title="Sign In"
                variant="green"
                onPress={() => router.replace('/auth')}
                style={{ width: '100%' }}
              />
            </>
          )}

          {status === 'error' && (
            <>
              <Ionicons name="alert-circle" size={44} color={Palette.red} />
              <Text style={[styles.title, { color: theme.text }]}>Verification Failed</Text>
              <Text style={[styles.body, { color: theme.textSecondary }]}>{message}</Text>
              <ChunkyButton
                title="Back to Sign In"
                variant="blue"
                onPress={() => router.replace('/auth')}
                style={{ width: '100%' }}
              />
            </>
          )}
        </Card>
      </Centered>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'center', padding: Spacing.lg },
  wrap: { maxWidth: 440 },
  card: { alignItems: 'center', gap: Spacing.md, paddingVertical: Spacing.xl },
  logoWrap: { marginBottom: 4 },
  title: { fontSize: 22, fontWeight: '900', textAlign: 'center' },
  body: { fontSize: 14, lineHeight: 20, textAlign: 'center' },
});
