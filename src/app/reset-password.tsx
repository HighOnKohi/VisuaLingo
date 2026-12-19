import { Ionicons } from '@expo/vector-icons';
import * as Linking from 'expo-linking';
import { router, useLocalSearchParams } from 'expo-router';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { BrandLogo, Card, Centered, ChunkyButton } from '@/components/ui';
import { Palette, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { supabase } from '@/lib/supabase';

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
 * Password recovery screen (`/reset-password` on Web and `visualingo://reset-password`
 * on Native). Verifies `token_hash` via `verifyOtp({ type: 'recovery' })` so reset
 * links work cleanly across devices (including mobile APK requests opened in a browser)
 * without PKCE code-verifier mismatches.
 */
export default function ResetPasswordScreen() {
  const theme = useTheme();
  const linkingUrl = Linking.useLinkingURL();
  const routeParams = useLocalSearchParams<{
    token_hash?: string;
    code?: string;
    error?: string;
    error_description?: string;
  }>();

  const [stage, setStage] = useState<'verifying' | 'ready' | 'done' | 'error'>('verifying');
  const [stageError, setStageError] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;

    async function verifyRecovery() {
      if (!supabase) {
        if (active) {
          setStage('error');
          setStageError('Supabase is not configured in this environment.');
        }
        return;
      }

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
          setStage('error');
          setStageError(errDesc);
        }
        return;
      }

      const tokenHash =
        (typeof routeParams.token_hash === 'string' && routeParams.token_hash) ||
        fromUrl.token_hash ||
        '';
      const code =
        (typeof routeParams.code === 'string' && routeParams.code) || fromUrl.code || '';

      try {
        if (tokenHash) {
          const { error } = await supabase.auth.verifyOtp({
            token_hash: tokenHash,
            type: 'recovery',
          });
          if (error) throw error;
          if (Platform.OS === 'web' && typeof window !== 'undefined' && window.history?.replaceState) {
            window.history.replaceState({}, '', '/reset-password');
          }
          if (active) setStage('ready');
          return;
        }

        if (code) {
          const { error } = await supabase.auth.exchangeCodeForSession(code);
          if (error) throw error;
          if (Platform.OS === 'web' && typeof window !== 'undefined' && window.history?.replaceState) {
            window.history.replaceState({}, '', '/reset-password');
          }
          if (active) setStage('ready');
          return;
        }

        const { data } = await supabase.auth.getSession();
        if (data.session) {
          if (active) setStage('ready');
          return;
        }

        if (active) {
          setStage('error');
          setStageError('This password reset link is invalid or has expired. Request a new link from Sign In.');
        }
      } catch (err) {
        if (active) {
          setStage('error');
          setStageError(
            err instanceof Error
              ? err.message
              : 'Unable to validate reset link. Please request a fresh password reset email.',
          );
        }
      }
    }

    void verifyRecovery();
    return () => {
      active = false;
    };
  }, [
    linkingUrl,
    routeParams.code,
    routeParams.error,
    routeParams.error_description,
    routeParams.token_hash,
  ]);

  const handleSavePassword = async () => {
    setFormError(null);
    if (password.length < 6) {
      setFormError('Password must be at least 6 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setFormError('Passwords do not match.');
      return;
    }
    if (!supabase) {
      setFormError('Supabase is not configured.');
      return;
    }

    setBusy(true);
    try {
      const { error } = await supabase.auth.updateUser({ password });
      if (error) throw error;
      setStage('done');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not update password.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={[styles.root, { backgroundColor: theme.background }]}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <Centered style={styles.wrap}>
          <Card style={styles.card}>
            <View style={{ alignItems: 'center', marginBottom: 4 }}>
              <BrandLogo size={64} />
            </View>

            {stage === 'verifying' && (
              <View style={styles.centerBlock}>
                <ActivityIndicator size="large" color={Palette.green} />
                <Text style={[styles.title, { color: theme.text }]}>Checking reset link…</Text>
                <Text style={[styles.subtitle, { color: theme.textSecondary }]}>
                  Verifying your VisuaLingo recovery token.
                </Text>
              </View>
            )}

            {stage === 'ready' && (
              <>
                <Text style={[styles.title, { color: theme.text }]}>Choose a new password</Text>
                <Text style={[styles.subtitle, { color: theme.textSecondary }]}>
                  Enter a new password for your VisuaLingo account.
                </Text>

                <View style={styles.field}>
                  <Text style={[styles.label, { color: theme.textSecondary }]}>New Password</Text>
                  <View
                    style={[
                      styles.passwordWrap,
                      { borderColor: theme.border, backgroundColor: theme.muted },
                    ]}>
                    <TextInput
                      value={password}
                      onChangeText={setPassword}
                      secureTextEntry={!showPassword}
                      autoCapitalize="none"
                      autoCorrect={false}
                      autoComplete="new-password"
                      placeholder="At least 6 characters"
                      placeholderTextColor={theme.textSecondary}
                      style={[styles.passwordInput, { color: theme.text }]}
                    />
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
                      hitSlop={8}
                      onPress={() => setShowPassword((v) => !v)}
                      style={styles.eyeBtn}>
                      <Ionicons
                        name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                        size={20}
                        color={theme.textSecondary}
                      />
                    </Pressable>
                  </View>
                </View>

                <View style={styles.field}>
                  <Text style={[styles.label, { color: theme.textSecondary }]}>Confirm Password</Text>
                  <View
                    style={[
                      styles.passwordWrap,
                      { borderColor: theme.border, backgroundColor: theme.muted },
                    ]}>
                    <TextInput
                      value={confirmPassword}
                      onChangeText={setConfirmPassword}
                      secureTextEntry={!showConfirm}
                      autoCapitalize="none"
                      autoCorrect={false}
                      autoComplete="new-password"
                      placeholder="Re-enter your new password"
                      placeholderTextColor={theme.textSecondary}
                      style={[styles.passwordInput, { color: theme.text }]}
                    />
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={showConfirm ? 'Hide password' : 'Show password'}
                      hitSlop={8}
                      onPress={() => setShowConfirm((v) => !v)}
                      style={styles.eyeBtn}>
                      <Ionicons
                        name={showConfirm ? 'eye-off-outline' : 'eye-outline'}
                        size={20}
                        color={theme.textSecondary}
                      />
                    </Pressable>
                  </View>
                </View>

                {formError && <Text style={[styles.error, { color: theme.accentRed }]}>{formError}</Text>}

                <ChunkyButton
                  title={busy ? 'Updating password…' : 'Update Password'}
                  variant="green"
                  disabled={busy}
                  onPress={handleSavePassword}
                />
              </>
            )}

            {stage === 'done' && (
              <View style={styles.centerBlock}>
                <Ionicons name="checkmark-circle" size={46} color={theme.accentGreen} />
                <Text style={[styles.title, { color: theme.text }]}>Password Updated!</Text>
                <Text style={[styles.subtitle, { color: theme.textSecondary }]}>
                  Your VisuaLingo password has been changed successfully.
                </Text>
                <ChunkyButton
                  title="Continue to VisuaLingo"
                  variant="green"
                  onPress={() => router.replace('/(tabs)')}
                  style={{ width: '100%' }}
                />
              </View>
            )}

            {stage === 'error' && (
              <View style={styles.centerBlock}>
                <Ionicons name="alert-circle" size={46} color={theme.accentRed} />
                <Text style={[styles.title, { color: theme.text }]}>Reset Link Expired</Text>
                <Text style={[styles.subtitle, { color: theme.textSecondary }]}>
                  {stageError || 'Please request a new password reset email.'}
                </Text>
                <ChunkyButton
                  title="Back to Sign In"
                  variant="blue"
                  onPress={() => router.replace('/auth')}
                  style={{ width: '100%' }}
                />
              </View>
            )}
          </Card>
        </Centered>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scroll: { padding: Spacing.lg, paddingTop: Spacing.xl },
  wrap: { maxWidth: 440 },
  card: { gap: Spacing.md },
  centerBlock: { alignItems: 'center', gap: Spacing.sm, paddingVertical: Spacing.sm },
  title: { fontSize: 22, fontWeight: '900', textAlign: 'center' },
  subtitle: { fontSize: 14, lineHeight: 20, textAlign: 'center' },
  field: { gap: 6 },
  label: { fontSize: 13, fontWeight: '700' },
  passwordWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: Radius.md,
    minHeight: 48,
    paddingLeft: Spacing.md + 2,
    paddingRight: 4,
  },
  passwordInput: {
    flex: 1,
    minWidth: 0,
    paddingVertical: 12,
    fontSize: 15,
    fontWeight: '600',
  },
  eyeBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  error: { fontSize: 13, fontWeight: '700' },
});
