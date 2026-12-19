import { router } from 'expo-router';
import React, { useState } from 'react';
import {
  Alert,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  BrandLogo,
  Card,
  Centered,
  Chip,
  ChunkyButton,
  ModeSelector,
  ScreenHeader,
  SectionHeader,
  StatusBadge,
  type ModeOption,
} from '@/components/ui';
import { Palette, Radius, Spacing } from '@/constants/theme';
import { LANGUAGES } from '@/content/curriculum';
import { useApp } from '@/context/AppContext';
import { useTheme } from '@/hooks/use-theme';
import type { ThemeModePref } from '@/lib/local-store';
import { getRoleLabel } from '@/lib/permissions';

const GOALS = [10, 20, 30, 50];

const THEME_OPTIONS: ModeOption<ThemeModePref>[] = [
  { id: 'system', label: 'System', icon: 'phone-portrait-outline' },
  { id: 'light', label: 'Light', icon: 'sunny-outline' },
  { id: 'dark', label: 'Dark', icon: 'moon-outline' },
];

export default function SettingsScreen() {
  const theme = useTheme();
  const {
    supabaseEnabled,
    session,
    profile,
    hasAdminAccess,
    language,
    settings,
    updateSettings,
    refreshAll,
    signOut,
    resetGuestProgress,
  } = useApp();

  const [refreshing, setRefreshing] = useState(false);
  const roleLabel = getRoleLabel(profile);
  const activeGoal = profile?.daily_goal_xp ?? settings.daily_goal_xp;
  const langInfo = LANGUAGES[language];

  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await refreshAll();
    } finally {
      setRefreshing(false);
    }
  };

  const confirmReset = () => {
    if (Platform.OS === 'web') {
      if (
        typeof window !== 'undefined' &&
        window.confirm('Reset local progress?\n\nThis clears your guest XP, streak, and quiz history on this device.')
      ) {
        resetGuestProgress();
      }
      return;
    }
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
      <ScrollView
        contentContainerStyle={styles.scroll}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}>
        <Centered style={styles.content}>
          <ScreenHeader
            title="Profile & Settings"
            subtitle="Manage your FSL learning preferences and account."
          />

          {/* Account Header */}
          {session ? (
            <Card style={styles.card}>
              <View style={styles.userRow}>
                <View style={[styles.avatar, { backgroundColor: theme.tint }]}>
                  <Text style={styles.avatarText}>
                    {(profile?.display_name || session.user.email || 'U')[0].toUpperCase()}
                  </Text>
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={[styles.userName, { color: theme.text }]}>
                    {profile?.display_name || 'Learner'}
                  </Text>
                  <Text style={[styles.userEmail, { color: theme.textSecondary }]} numberOfLines={1}>
                    {session.user.email}
                  </Text>
                </View>
                {hasAdminAccess ? (
                  <StatusBadge label={roleLabel} tone="indigo" />
                ) : (
                  <StatusBadge label="Learner" tone="neutral" />
                )}
              </View>
              <View style={styles.accountActions}>
                <ChunkyButton
                  title="Manage account"
                  variant={hasAdminAccess ? 'outline' : 'green'}
                  compact
                  icon="person-circle-outline"
                  fullWidth
                  onPress={() => router.push('/account')}
                />
                {hasAdminAccess && (
                  <ChunkyButton
                    title="Open Admin Studio"
                    variant="green"
                    compact
                    icon="construct-outline"
                    fullWidth
                    onPress={() => router.push('/admin')}
                  />
                )}
              </View>
            </Card>
          ) : (
            <Card style={styles.card}>
              <View style={styles.brandHeader}>
                <BrandLogo size={42} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={[styles.userName, { color: theme.text }]}>VisuaLingo</Text>
                  <Text style={[styles.sectionSub, { color: theme.textSecondary }]}>
                    {supabaseEnabled
                      ? 'Sign in to sync progress, streaks, and custom signs across devices.'
                      : 'Offline guest mode — progress and recognition run locally on this device.'}
                  </Text>
                </View>
              </View>
              {supabaseEnabled && (
                <ChunkyButton
                  title="Sign in or create account"
                  variant="green"
                  icon="log-in-outline"
                  fullWidth
                  onPress={() => router.push('/auth')}
                />
              )}
            </Card>
          )}

          {/* Learning Preferences */}
          <SectionHeader title="Learning Preferences" />
          <Card style={styles.card}>
            <View style={styles.langRow}>
              <Text style={styles.langFlag}>{langInfo.flag}</Text>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={[styles.rowTitle, { color: theme.text }]}>Active Language</Text>
                <Text style={[styles.rowSub, { color: theme.textSecondary }]}>
                  {langInfo.name} ({langInfo.short})
                </Text>
              </View>
              <StatusBadge label="Active" tone="primary" icon="checkmark" />
            </View>

            <View style={[styles.divider, { backgroundColor: theme.border }]} />

            <View style={styles.prefBlock}>
              <Text style={[styles.rowTitle, { color: theme.text }]}>Daily XP Goal</Text>
              <View style={styles.chipRow}>
                {GOALS.map((g) => (
                  <Chip
                    key={g}
                    label={`${g} XP`}
                    active={activeGoal === g}
                    color={Palette.primary}
                    onPress={() => updateSettings({ daily_goal_xp: g })}
                  />
                ))}
              </View>
            </View>

            <View style={[styles.divider, { backgroundColor: theme.border }]} />

            <View style={styles.switchRow}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={[styles.rowTitle, { color: theme.text }]}>Camera in Quizzes</Text>
                <Text style={[styles.rowSub, { color: theme.textSecondary }]}>
                  Include live sign-it camera challenges during assessments
                </Text>
              </View>
              <Switch
                value={settings.camera_enabled}
                onValueChange={(v) => updateSettings({ camera_enabled: v })}
                trackColor={{ true: theme.tint }}
              />
            </View>
          </Card>

          {/* Appearance & Diagnostics */}
          <SectionHeader title="Appearance & Diagnostics" />
          <Card style={styles.card}>
            <View style={styles.prefBlock}>
              <Text style={[styles.rowTitle, { color: theme.text }]}>Color Theme</Text>
              <ModeSelector
                options={THEME_OPTIONS}
                value={settings.theme_mode}
                onChange={(next) => updateSettings({ theme_mode: next })}
                showDescription={false}
              />
            </View>

            <View style={[styles.divider, { backgroundColor: theme.border }]} />

            <View style={styles.switchRow}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={[styles.rowTitle, { color: theme.text }]}>Performance Monitor</Text>
                <Text style={[styles.rowSub, { color: theme.textSecondary }]}>
                  Show developer FPS, latency, buffer, and dropped-frame stats on Camera screens
                </Text>
              </View>
              <Switch
                value={settings.show_perf_panel}
                onValueChange={(v) => updateSettings({ show_perf_panel: v })}
                trackColor={{ true: theme.tint }}
              />
            </View>
          </Card>

          {/* Account Actions */}
          {session ? (
            <ChunkyButton
              title="Sign out"
              variant="outline"
              compact
              fullWidth
              icon="log-out-outline"
              onPress={signOut}
            />
          ) : (
            <ChunkyButton
              title="Reset guest progress"
              variant="outline"
              compact
              fullWidth
              icon="refresh-outline"
              onPress={confirmReset}
            />
          )}
        </Centered>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scroll: { padding: Spacing.lg, paddingBottom: Spacing.xxl * 2 },
  content: { gap: Spacing.md + 2 },
  brandHeader: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  card: { gap: Spacing.md },
  sectionSub: { fontSize: 13, lineHeight: 18, marginTop: 2 },
  langRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  langFlag: { fontSize: 24 },
  prefBlock: { gap: Spacing.sm },
  rowTitle: { fontSize: 14.5, fontWeight: '700' },
  rowSub: { fontSize: 12.5, marginTop: 2, lineHeight: 18 },
  divider: { height: 1, width: '100%' },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, minHeight: 44 },
  userRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  accountActions: { gap: Spacing.sm },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { color: '#FFFFFF', fontSize: 18, fontWeight: '800' },
  userName: { fontSize: 16, fontWeight: '700' },
  userEmail: { fontSize: 13, marginTop: 1 },
});
