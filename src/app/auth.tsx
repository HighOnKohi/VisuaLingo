import { router } from 'expo-router';
import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { BrandLogo, Card, Centered, ChunkyButton } from '@/components/ui';
import { Palette, Radius, Spacing } from '@/constants/theme';
import { useApp } from '@/context/AppContext';
import { useTheme } from '@/hooks/use-theme';

export default function AuthScreen() {
  const theme = useTheme();
  const { signIn, signUp } = useApp();
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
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
              {mode === 'signin' ? 'Welcome back' : 'Create your account'}
            </Text>
            <Text style={[styles.subtitle, { color: theme.textSecondary }]}>
              Sync your sign-language streaks and progress across mobile and web.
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

            {error && <Text style={styles.error}>{error}</Text>}
            {notice && <Text style={styles.notice}>{notice}</Text>}

            <ChunkyButton
              title={busy ? 'Please wait…' : mode === 'signin' ? 'Sign In' : 'Create Account'}
              variant="green"
              disabled={busy}
              onPress={submit}
            />

            <Pressable
              onPress={() => {
                setMode(mode === 'signin' ? 'signup' : 'signin');
                setError(null);
              }}
              style={styles.switchBtn}>
              <Text style={styles.switchText}>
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
    borderWidth: 2,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: 12,
    fontSize: 15,
    fontWeight: '600',
  },
  error: { color: Palette.red, fontSize: 13, fontWeight: '700' },
  notice: { color: Palette.greenDark, fontSize: 13, fontWeight: '700' },
  switchBtn: { alignItems: 'center', paddingTop: Spacing.xs },
  switchText: { color: Palette.blue, fontSize: 14, fontWeight: '700' },
});
