import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React from 'react';
import { Alert, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BrandLogo, Card, Centered, Chip, ChunkyButton } from '@/components/ui';
import { Palette, Radius, Spacing } from '@/constants/theme';
import { LANGUAGES } from '@/content/curriculum';
import { useApp } from '@/context/AppContext';
import { useTheme } from '@/hooks/use-theme';

const GOALS = [10, 20, 30, 50];

export default function SettingsScreen() {
  const theme = useTheme();
  const {
    supabaseEnabled,
    session,
    profile,
    isAdmin,
    language,
    settings,
    updateSettings,
    signOut,
    resetGuestProgress,
  } = useApp();

  const activeGoal = profile?.daily_goal_xp ?? settings.daily_goal_xp;
  const langInfo = LANGUAGES[language];

  const confirmReset = () => {
    Alert.alert(
      'Reset local progress?',
      'This clears your guest XP, streak, and quiz history on this device.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Reset', style: 'destructive', onPress: () => resetGuestProgress() },
      ],
    );
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.background }]} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <Centered style={styles.content}>
          <View style={styles.brandHeader}>
            <BrandLogo size={50} />
            <View style={{ flex: 1 }}>
              <Text style={[styles.title, { color: theme.text }]}>VisuaLingo</Text>
              <Text style={[styles.sectionSub, { color: theme.textSecondary }]}>
                Profile &amp; Settings
              </Text>
            </View>
          </View>

          {/* Active Sign Language (FSL) */}
          <Card style={styles.card}>
            <Text style={[styles.sectionTitle, { color: theme.text }]}>Sign Language</Text>
            <View
              style={[
                styles.langOption,
                {
                  borderColor: Palette.green,
                  backgroundColor: theme.greenSoft,
                },
              ]}>
              <Text style={styles.langFlag}>{langInfo.flag}</Text>
              <View style={{ flex: 1 }}>
                <Text style={[styles.langName, { color: theme.text }]}>{langInfo.name}</Text>
                <Text style={[styles.langShort, { color: theme.textSecondary }]}>
                  {langInfo.short} lessons, alphabet &amp; on-device recognizer
                </Text>
              </View>
              <Ionicons name="checkmark-circle" size={24} color={theme.accentGreen} />
            </View>
          </Card>

          {/* Daily XP Goal */}
          <Card style={styles.card}>
            <Text style={[styles.sectionTitle, { color: theme.text }]}>Daily XP Goal</Text>
            <View style={styles.chipRow}>
              {GOALS.map((g) => (
                <Chip
                  key={g}
                  label={`${g} XP`}
                  active={activeGoal === g}
                  color={Palette.orange}
                  onPress={() => updateSettings({ daily_goal_xp: g })}
                />
              ))}
            </View>
          </Card>

          {/* Camera in quizzes */}
          <Card style={styles.card}>
            <View style={styles.switchRow}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.sectionTitle, { color: theme.text }]}>
                  Camera challenges in quizzes
                </Text>
                <Text style={[styles.sectionSub, { color: theme.textSecondary }]}>
                  Ask you to sign with the camera during lessons when supported.
                </Text>
              </View>
              <Switch
                value={settings.camera_enabled}
                onValueChange={(v) => updateSettings({ camera_enabled: v })}
                trackColor={{ true: Palette.green }}
              />
            </View>
          </Card>

          {/* Account / Supabase */}
          <Card style={styles.card}>
            <Text style={[styles.sectionTitle, { color: theme.text }]}>Account &amp; Sync</Text>
            {!supabaseEnabled ? (
              <>
                <Text style={[styles.sectionSub, { color: theme.textSecondary }]}>
                  Running in local Guest mode. Add{' '}
                  <Text style={{ fontWeight: '700', color: theme.text }}>
                    EXPO_PUBLIC_SUPABASE_URL
                  </Text>{' '}
                  and{' '}
                  <Text style={{ fontWeight: '700', color: theme.text }}>
                    EXPO_PUBLIC_SUPABASE_ANON_KEY
                  </Text>{' '}
                  in .env to enable cloud sync, sign-in, and Admin Studio.
                </Text>
                <ChunkyButton
                  title="Reset guest progress"
                  variant="outline"
                  compact
                  fullWidth
                  onPress={confirmReset}
                />
              </>
            ) : session ? (
              <>
                <View style={styles.userRow}>
                  <View style={styles.avatar}>
                    <Text style={styles.avatarText}>
                      {(profile?.display_name || session.user.email || 'U')[0].toUpperCase()}
                    </Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.userName, { color: theme.text }]}>
                      {profile?.display_name || 'Learner'}
                    </Text>
                    <Text style={[styles.userEmail, { color: theme.textSecondary }]} numberOfLines={1}>
                      {session.user.email}
                    </Text>
                  </View>
                  {isAdmin && (
                    <View style={[styles.adminPill, { backgroundColor: theme.purpleSoft }]}>
                      <Text style={[styles.adminPillText, { color: theme.accentPurple }]}>ADMIN</Text>
                    </View>
                  )}
                </View>

                {isAdmin && (
                  <ChunkyButton
                    title="Open Admin Studio"
                    variant="purple"
                    icon="construct"
                    fullWidth
                    onPress={() => router.push('/admin')}
                  />
                )}

                <ChunkyButton
                  title="Sign out"
                  variant="outline"
                  compact
                  fullWidth
                  onPress={signOut}
                />
              </>
            ) : (
              <>
                <Text style={[styles.sectionSub, { color: theme.textSecondary }]}>
                  Sign in to sync your streaks across devices and access Admin Studio (if your
                  account has admin privileges).
                </Text>
                <ChunkyButton
                  title="Sign in or create account"
                  variant="blue"
                  icon="log-in-outline"
                  fullWidth
                  onPress={() => router.push('/auth')}
                />
                <ChunkyButton
                  title="Reset guest progress"
                  variant="outline"
                  compact
                  fullWidth
                  onPress={confirmReset}
                />
              </>
            )}
          </Card>
        </Centered>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scroll: { padding: Spacing.lg, paddingBottom: Spacing.xxl * 2 },
  content: { gap: Spacing.lg },
  brandHeader: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  title: { fontSize: 26, fontWeight: '900', letterSpacing: -0.4 },
  card: { gap: Spacing.md },
  sectionTitle: { fontSize: 17, fontWeight: '800' },
  sectionSub: { fontSize: 13, lineHeight: 20 },
  langOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    padding: Spacing.md,
    borderRadius: Radius.lg,
    borderWidth: 1.5,
  },
  langFlag: { fontSize: 28 },
  langName: { fontSize: 15, fontWeight: '800' },
  langShort: { fontSize: 12, marginTop: 2 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  userRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  avatar: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: Palette.blue,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { color: '#FFFFFF', fontSize: 18, fontWeight: '900' },
  userName: { fontSize: 16, fontWeight: '800' },
  userEmail: { fontSize: 13 },
  adminPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radius.pill,
  },
  adminPillText: { fontSize: 11, fontWeight: '900', letterSpacing: 0.4 },
});
