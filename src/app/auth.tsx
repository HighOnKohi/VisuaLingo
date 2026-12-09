import { router } from 'expo-router';
import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { BrandLogo, Card, Centered, ChunkyButton } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { useApp } from '@/context/AppContext';
import { useTheme } from '@/hooks/use-theme';
import { supabase } from '@/lib/supabase';

export default function AuthScreen() {
  const theme = useTheme();
  const { signIn, signUp } = useApp();
  const [mode, setMode] = useState<'signin' | 'signup' | 'forgot'>('signin');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const exitAuth = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(tabs)');
    }
  };

  const submit = async () => {
    setError(null);
    setNotice(null);
    if (mode === 'forgot') {
      if (!email.trim()) {
        setError('Enter the email address for your account.');
        return;
      }
      if (!supabase) {
        setError('Supabase is not configured.');
        return;
      }
      setBusy(true);
      try {
        const redirectTo =
          Platform.OS === 'web' && typeof window !== 'undefined'
            ? `${window.location.origin}/reset-password`
            : 'visualingo://reset-password';
        const { error: resetErr } = await supabase.auth.resetPasswordForEmail(email.trim(), {
          redirectTo,
        });
        if (resetErr) throw resetErr;
        setNotice('Password reset link sent! Check your inbox to choose a new password.');
        setMode('signin');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not send password reset email.');
      } finally {
        setBusy(false);
      }
      return;
    }

    if (!email.trim() || !password) {
      setError('Enter your email and password.');
      return;
    }
    setBusy(true);
    try {
      if (mode === 'signin') {
        await signIn(email, password);
        exitAuth();
      } else {
        const res = await signUp(email, password, displayName || email.split('@')[0]);
        if (res.needsConfirm) {
          setNotice('Check your inbox to confirm your email, then sign in.');
          setMode('signin');
        } else {
          exitAuth();
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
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
              <BrandLogo size={68} />
            </View>
            <Text style={[styles.title, { color: theme.text }]}>
              {mode === 'signin'
                ? 'Welcome back'
                : mode === 'signup'
                  ? 'Create your account'
                  : 'Reset your password'}
            </Text>
            <Text style={[styles.subtitle, { color: theme.textSecondary }]}>
              {mode === 'forgot'
                ? 'Enter your email and we will send you a VisuaLingo password reset link.'
                : 'Sync your sign-language streaks and progress across mobile and web.'}
            </Text>

            {mode === 'signup' && (
              <View style={styles.field}>
                <Text style={[styles.label, { color: theme.textSecondary }]}>Display Name</Text>
                <TextInput
                  value={displayName}
                  onChangeText={setDisplayName}
                  placeholder="Alex"
                  placeholderTextColor={theme.textSecondary}
                  style={[styles.input, { color: theme.text, borderColor: theme.border, backgroundColor: theme.muted }]}
                />
              </View>
            )}

            <View style={styles.field}>
              <Text style={[styles.label, { color: theme.textSecondary }]}>Email</Text>
              <TextInput
                value={email}
                onChangeText={setEmail}
                autoCapitalize="none"
                keyboardType="email-address"
                placeholder="you@example.com"
                placeholderTextColor={theme.textSecondary}
                style={[styles.input, { color: theme.text, borderColor: theme.border, backgroundColor: theme.muted }]}
              />
            </View>

            {mode !== 'forgot' && (
              <View style={styles.field}>
                <Text style={[styles.label, { color: theme.textSecondary }]}>Password</Text>
                <TextInput
                  value={password}
                  onChangeText={setPassword}
                  secureTextEntry
                  placeholder="At least 6 characters"
                  placeholderTextColor={theme.textSecondary}
                  style={[styles.input, { color: theme.text, borderColor: theme.border, backgroundColor: theme.muted }]}
                />
              </View>
            )}

            {error && <Text style={[styles.error, { color: theme.accentRed }]}>{error}</Text>}
            {notice && <Text style={[styles.notice, { color: theme.accentGreen }]}>{notice}</Text>}

            <ChunkyButton
              title={
                busy
                  ? 'Please wait…'
                  : mode === 'signin'
                    ? 'Sign In'
                    : mode === 'signup'
                      ? 'Create Account'
                      : 'Send Reset Link'
              }
              variant="green"
              disabled={busy}
              onPress={submit}
            />

            {mode === 'signin' && (
              <Pressable
                onPress={() => {
                  setMode('forgot');
                  setError(null);
                  setNotice(null);
                }}
                style={styles.switchBtn}>
                <Text style={[styles.switchText, { color: theme.textSecondary }]}>
                  Forgot your password?
                </Text>
              </Pressable>
            )}

            <Pressable
              onPress={() => {
                setMode(mode === 'signin' ? 'signup' : 'signin');
                setError(null);
                setNotice(null);
              }}
              style={styles.switchBtn}>
              <Text style={[styles.switchText, { color: theme.accentBlue }]}>
                {mode === 'signin'
                  ? 'New to VisuaLingo? Create an account'
                  : 'Already have an account? Sign in'}
              </Text>
            </Pressable>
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
  title: { fontSize: 24, fontWeight: '900' },
  subtitle: { fontSize: 14, lineHeight: 20 },
  field: { gap: 6 },
  label: { fontSize: 12, fontWeight: '800', textTransform: 'uppercase' },
  input: {
    borderWidth: 1.5,
    borderRadius: Radius.md,
    minHeight: 50,
    paddingHorizontal: Spacing.md + 2,
    paddingVertical: 13,
    fontSize: 15,
    fontWeight: '600',
  },
  error: { fontSize: 13, fontWeight: '700' },
  notice: { fontSize: 13, fontWeight: '700' },
  switchBtn: { alignItems: 'center', minHeight: 44, justifyContent: 'center' },
  switchText: { fontSize: 14, fontWeight: '700' },
});
