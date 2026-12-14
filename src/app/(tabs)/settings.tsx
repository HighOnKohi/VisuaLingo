import { Ionicons } from '@expo/vector-icons';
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

import { BrandLogo, Card, Centered, Chip, ChunkyButton } from '@/components/ui';
import { Palette, Radius, Spacing } from '@/constants/theme';
import { LANGUAGES } from '@/content/curriculum';
import { useApp } from '@/context/AppContext';
import { useTheme } from '@/hooks/use-theme';
import { getRoleLabel } from '@/lib/permissions';

const GOALS = [10, 20, 30, 50];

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

  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await refreshAll();
    } finally {
      setRefreshing(false);
    }
  };
  const langInfo = LANGUAGES[language];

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
          {/* Compact account / brand header */}
          {session ? (
            <Card style={styles.card}>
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
                {hasAdminAccess && (
                  <View style={[styles.adminPill, { backgroundColor: theme.purpleSoft }]}>
                    <Text style={[styles.adminPillText, { color: theme.accentPurple }]}>
                      {roleLabel}
                    </Text>
                  </View>
                )}
              </View>
              {hasAdminAccess && (
                <ChunkyButton
                  title="Open Admin Studio"
                  variant="purple"
                  icon="construct"
                  fullWidth
                  onPress={() => router.push('/admin')}
                />
              )}
            </Card>
          ) : (
            <View style={styles.brandHeader}>
              <BrandLogo size={42} />
              <View style={{ flex: 1 }}>
                <Text style={[styles.title, { color: theme.text }]}>VisuaLingo</Text>
                <Text style={[styles.sectionSub, { color: theme.textSecondary }]}>
                  {supabaseEnabled
                    ? 'Sign in to sync your streaks across devices'
                    : 'Offline guest mode — progress is saved on this device.'}
                </Text>
              </View>
            </View>
          )}

          {supabaseEnabled && !session && (
            <ChunkyButton
              title="Sign in or create account"
              variant="blue"
              icon="log-in-outline"
              fullWidth
              onPress={() => router.push('/auth')}
            />
          )}

          {/* Preferences */}
          <Card style={styles.card}>
            <View style={styles.langRow}>
              <Text style={styles.langFlag}>{langInfo.flag}</Text>
              <View style={{ flex: 1 }}>
                <Text style={[styles.rowTitle, { color: theme.text }]}>Language</Text>
                <Text style={[styles.rowSub, { color: theme.textSecondary }]}>{langInfo.name}</Text>
              </View>
              <Ionicons name="checkmark-circle" size={22} color={theme.accentGreen} />
            </View>

            <View style={[styles.divider, { backgroundColor: theme.border }]} />

            <View style={styles.prefBlock}>
              <Text style={[styles.rowTitle, { color: theme.text }]}>Daily goal</Text>
              <View style={styles.chipRow}>
                {GOALS.map((g) => (
                  <Chip
                    key={g}
                    label={`${g} XP`}
                    active={activeGoal === g}
                    color={Palette.green}
                    onPress={() => updateSettings({ daily_goal_xp: g })}
                  />
                ))}
              </View>
            </View>

            <View style={[styles.divider, { backgroundColor: theme.border }]} />

            <View style={styles.switchRow}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.rowTitle, { color: theme.text }]}>Camera in quizzes</Text>
                <Text style={[styles.rowSub, { color: theme.textSecondary }]}>
                  Practice signing directly during lesson quizzes
                </Text>
              </View>
              <Switch
                value={settings.camera_enabled}
                onValueChange={(v) => updateSettings({ camera_enabled: v })}
                trackColor={{ true: Palette.green }}
              />
            </View>
          </Card>

          {/* Subtle bottom account action */}
          {session ? (
            <ChunkyButton
              title="Sign out"
              variant="outline"
              compact
              fullWidth
              onPress={signOut}
            />
          ) : (
            <ChunkyButton
              title="Reset guest progress"
              variant="outline"
              compact
              fullWidth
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
  title: { fontSize: 22, fontWeight: '900', letterSpacing: -0.3 },
  card: { gap: Spacing.md },
  sectionSub: { fontSize: 13, lineHeight: 19, marginTop: 2 },
  langRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  langFlag: { fontSize: 26 },
  prefBlock: { gap: Spacing.sm },
  rowTitle: { fontSize: 15, fontWeight: '800' },
  rowSub: { fontSize: 13, marginTop: 2, lineHeight: 18 },
  divider: { height: 1, width: '100%' },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, minHeight: 44 },
  userRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: Palette.blue,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { color: '#FFFFFF', fontSize: 18, fontWeight: '900' },
  userName: { fontSize: 16, fontWeight: '800' },
  userEmail: { fontSize: 13, marginTop: 1 },
  adminPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radius.pill,
  },
  adminPillText: { fontSize: 12, fontWeight: '800' },
});
