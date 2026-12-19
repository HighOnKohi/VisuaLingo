import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AdminBanner, AdminField } from '@/components/AdminPrimitives';
import {
  Card,
  Centered,
  ChunkyButton,
  EmptyState,
  SectionHeader,
  StatusBadge,
} from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { useApp } from '@/context/AppContext';
import { useTheme } from '@/hooks/use-theme';
import {
  evaluatePasswordStrength,
  formatAccountDate,
  isReauthRequiredError,
  validateDisplayName,
  validateEmailChange,
  validatePasswordChange,
} from '@/lib/account';
import { getRoleLabel } from '@/lib/permissions';

interface NoticeState {
  tone: 'ok' | 'err' | 'info';
  text: string;
}

function confirmAction(title: string, message: string, onConfirm: () => void, confirmLabel = 'Confirm') {
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined' && window.confirm(`${title}\n\n${message}`)) {
      onConfirm();
    }
    return;
  }
  Alert.alert(title, message, [
    { text: 'Cancel', style: 'cancel' },
    { text: confirmLabel, style: 'destructive', onPress: onConfirm },
  ]);
}

function AccountAvatar({
  fallbackText,
  size = 56,
}: {
  fallbackText: string;
  size?: number;
}) {
  const theme = useTheme();

  return (
    <View
      style={[
        styles.avatarFallback,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: theme.tint,
        },
      ]}>
      <Text style={[styles.avatarInitial, { fontSize: Math.round(size * 0.4) }]}>
        {(fallbackText.trim()[0] || 'U').toUpperCase()}
      </Text>
    </View>
  );
}

function PasswordInput({
  value,
  onChangeText,
  placeholder,
  autoComplete,
  editable = true,
}: {
  value: string;
  onChangeText: (next: string) => void;
  placeholder: string;
  autoComplete?: 'current-password' | 'new-password' | 'off';
  editable?: boolean;
}) {
  const theme = useTheme();
  const [visible, setVisible] = useState(false);

  return (
    <View
      style={[
        styles.passwordWrap,
        {
          backgroundColor: theme.muted,
          borderColor: theme.border,
          opacity: editable ? 1 : 0.6,
        },
      ]}>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        secureTextEntry={!visible}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete={autoComplete}
        editable={editable}
        placeholder={placeholder}
        placeholderTextColor={theme.textSecondary}
        style={[styles.passwordInput, { color: theme.text }]}
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={visible ? 'Hide password' : 'Show password'}
        hitSlop={8}
        onPress={() => setVisible((v) => !v)}
        style={styles.eyeBtn}>
        <Ionicons
          name={visible ? 'eye-off-outline' : 'eye-outline'}
          size={19}
          color={theme.textSecondary}
        />
      </Pressable>
    </View>
  );
}

export default function AccountScreen() {
  const theme = useTheme();
  const {
    supabaseEnabled,
    session,
    profile,
    isAppManager,
    hasAdminAccess,
    progress,
    updateAccountProfile,
    changePassword,
    requestReauthentication,
    changeEmail,
    sendPasswordReset,
    signOutScope,
    resetAccountProgress,
    deleteAccount,
  } = useApp();

  // Draft values use `draft ?? serverValue` to avoid sync setState inside useEffect.
  const [displayNameDraft, setDisplayNameDraft] = useState<string | null>(null);
  const [profileNotice, setProfileNotice] = useState<NoticeState | null>(null);
  const [profileBusy, setProfileBusy] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [reauthNeeded, setReauthNeeded] = useState(false);
  const [reauthNonce, setReauthNonce] = useState('');
  const [passwordNotice, setPasswordNotice] = useState<NoticeState | null>(null);
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [resetLinkBusy, setResetLinkBusy] = useState(false);

  const [newEmail, setNewEmail] = useState('');
  const [emailPassword, setEmailPassword] = useState('');
  const [emailNotice, setEmailNotice] = useState<NoticeState | null>(null);
  const [emailBusy, setEmailBusy] = useState(false);

  const [sessionNotice, setSessionNotice] = useState<NoticeState | null>(null);
  const [sessionBusy, setSessionBusy] = useState<string | null>(null);

  const [dangerNotice, setDangerNotice] = useState<NoticeState | null>(null);
  const [resetProgressBusy, setResetProgressBusy] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deleteBusy, setDeleteBusy] = useState(false);

  const serverDisplayName = profile?.display_name ?? '';
  const displayName = displayNameDraft ?? serverDisplayName;

  if (!session) {
    return (
      <SafeAreaView style={[styles.safe, { backgroundColor: theme.background }]} edges={['bottom']}>
        <ScrollView contentContainerStyle={styles.scroll}>
          <Centered style={styles.wrap}>
            <EmptyState
              icon={supabaseEnabled ? 'person-circle-outline' : 'cloud-offline-outline'}
              title={supabaseEnabled ? 'Sign in to manage your account' : 'Offline guest mode'}
              message={
                supabaseEnabled
                  ? 'Create an account or sign in to update your profile, change your password, manage sessions, and sync progress.'
                  : 'Account management is unavailable while Supabase is not configured. Your learning progress stays stored locally on this device.'
              }
              action={
                supabaseEnabled ? (
                  <ChunkyButton
                    title="Sign in or create account"
                    variant="green"
                    icon="log-in-outline"
                    compact
                    onPress={() => router.replace('/auth')}
                  />
                ) : (
                  <ChunkyButton
                    title="Back to Profile"
                    variant="outline"
                    compact
                    onPress={() => router.back()}
                  />
                )
              }
            />
          </Centered>
        </ScrollView>
      </SafeAreaView>
    );
  }

  const email = session.user.email ?? '';
  const pendingEmail = session.user.new_email ?? null;
  const emailVerified = Boolean(session.user.email_confirmed_at);
  const roleLabel = getRoleLabel(profile);
  const memberSince = formatAccountDate(session.user.created_at);
  const profileDirty = displayName.trim() !== serverDisplayName.trim();
  const strength = evaluatePasswordStrength(newPassword);

  const strengthColor =
    strength.score <= 1
      ? theme.accentRed
      : strength.score === 2
        ? theme.accentOrange
        : strength.score === 3
          ? theme.accentBlue
          : theme.accentGreen;

  const inputStyle = [
    styles.input,
    { color: theme.text, borderColor: theme.border, backgroundColor: theme.muted },
  ];

  const handleSaveProfile = async () => {
    setProfileNotice(null);
    const nameCheck = validateDisplayName(displayName);
    if (!nameCheck.ok) {
      setProfileNotice({ tone: 'err', text: nameCheck.error });
      return;
    }

    setProfileBusy(true);
    try {
      await updateAccountProfile({
        display_name: nameCheck.value,
      });
      setDisplayNameDraft(null);
      setProfileNotice({ tone: 'ok', text: 'Profile updated.' });
    } catch (err) {
      setProfileNotice({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Could not update your profile.',
      });
    } finally {
      setProfileBusy(false);
    }
  };

  const handleSendReauthCode = async () => {
    setPasswordNotice(null);
    setPasswordBusy(true);
    try {
      await requestReauthentication();
      setReauthNeeded(true);
      setPasswordNotice({
        tone: 'info',
        text: 'Verification code sent to your email. Enter the 6-digit code below and tap Update password.',
      });
    } catch (err) {
      setPasswordNotice({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Could not send verification code.',
      });
    } finally {
      setPasswordBusy(false);
    }
  };

  const handleChangePassword = async () => {
    setPasswordNotice(null);
    const check = validatePasswordChange({
      currentPassword,
      newPassword,
      confirmPassword,
    });
    if (!check.ok) {
      setPasswordNotice({ tone: 'err', text: check.error });
      return;
    }
    if (reauthNeeded && !reauthNonce.trim()) {
      setPasswordNotice({
        tone: 'err',
        text: 'Enter the verification code sent to your email, or tap Send code.',
      });
      return;
    }

    setPasswordBusy(true);
    try {
      await changePassword({
        currentPassword,
        newPassword,
        nonce: reauthNeeded ? reauthNonce.trim() : undefined,
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setReauthNonce('');
      setReauthNeeded(false);
      setPasswordNotice({ tone: 'ok', text: 'Your password has been updated.' });
    } catch (err) {
      if (isReauthRequiredError(err)) {
        setReauthNeeded(true);
        setPasswordNotice({
          tone: 'info',
          text: 'For extra security, request a verification code from your email below to finish updating your password.',
        });
      } else {
        setPasswordNotice({
          tone: 'err',
          text: err instanceof Error ? err.message : 'Could not update your password.',
        });
      }
    } finally {
      setPasswordBusy(false);
    }
  };

  const handleSendPasswordReset = async () => {
    if (!email) return;
    setPasswordNotice(null);
    setResetLinkBusy(true);
    try {
      await sendPasswordReset(email);
      setPasswordNotice({
        tone: 'ok',
        text: `Password reset link sent to ${email}. Check your inbox.`,
      });
    } catch (err) {
      setPasswordNotice({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Could not send reset link.',
      });
    } finally {
      setResetLinkBusy(false);
    }
  };

  const handleChangeEmail = async () => {
    setEmailNotice(null);
    const check = validateEmailChange(email, newEmail);
    if (!check.ok) {
      setEmailNotice({ tone: 'err', text: check.error });
      return;
    }
    if (!emailPassword) {
      setEmailNotice({ tone: 'err', text: 'Enter your current password to confirm this change.' });
      return;
    }

    setEmailBusy(true);
    try {
      await changeEmail({ newEmail: check.value, currentPassword: emailPassword });
      setNewEmail('');
      setEmailPassword('');
      setEmailNotice({
        tone: 'ok',
        text: 'Confirmation sent. Open the verification link sent to your email inbox to finalize the change.',
      });
    } catch (err) {
      setEmailNotice({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Could not update your email address.',
      });
    } finally {
      setEmailBusy(false);
    }
  };

  const handleSignOutScope = async (scope: 'local' | 'others' | 'global') => {
    setSessionNotice(null);
    setSessionBusy(scope);
    try {
      await signOutScope(scope);
      if (scope === 'others') {
        setSessionNotice({ tone: 'ok', text: 'Signed out of all other devices.' });
      } else {
        router.replace('/(tabs)/settings');
      }
    } catch (err) {
      setSessionNotice({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Could not update active sessions.',
      });
    } finally {
      setSessionBusy(null);
    }
  };

  const handleResetProgress = () => {
    confirmAction(
      'Reset learning progress?',
      'This permanently clears your synced XP, streaks, completed lessons, and quiz history for this account.',
      async () => {
        setDangerNotice(null);
        setResetProgressBusy(true);
        try {
          await resetAccountProgress();
          setDangerNotice({ tone: 'ok', text: 'Your learning progress has been reset to zero.' });
        } catch (err) {
          setDangerNotice({
            tone: 'err',
            text: err instanceof Error ? err.message : 'Could not reset learning progress.',
          });
        } finally {
          setResetProgressBusy(false);
        }
      },
      'Reset progress',
    );
  };

  const handleDeleteAccount = () => {
    setDangerNotice(null);
    if (!deletePassword) {
      setDangerNotice({ tone: 'err', text: 'Enter your current password to delete your account.' });
      return;
    }
    if (deleteConfirmText.trim().toUpperCase() !== 'DELETE') {
      setDangerNotice({ tone: 'err', text: 'Type DELETE to confirm permanent account deletion.' });
      return;
    }

    confirmAction(
      'Delete your account?',
      'This permanently deletes your VisuaLingo account, profile, XP, streaks, and quiz history. This cannot be undone.',
      async () => {
        setDeleteBusy(true);
        try {
          await deleteAccount(deletePassword);
          router.replace('/(tabs)');
        } catch (err) {
          setDangerNotice({
            tone: 'err',
            text: err instanceof Error ? err.message : 'Could not delete your account.',
          });
        } finally {
          setDeleteBusy(false);
        }
      },
      'Delete account',
    );
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.background }]} edges={['bottom']}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.flexOne}>
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <Centered style={styles.wrap}>
            {/* 1. Account Overview */}
            <Card style={styles.card}>
              <View style={styles.overviewRow}>
                <AccountAvatar fallbackText={displayName || email} size={56} />
                <View style={styles.overviewCopy}>
                  <Text style={[styles.overviewName, { color: theme.text }]} numberOfLines={1}>
                    {serverDisplayName || 'Learner'}
                  </Text>
                  <Text style={[styles.overviewEmail, { color: theme.textSecondary }]} numberOfLines={1}>
                    {email}
                  </Text>
                  <View style={styles.badgeRow}>
                    <StatusBadge
                      label={roleLabel}
                      tone={hasAdminAccess ? 'indigo' : 'neutral'}
                    />
                    <StatusBadge
                      label={emailVerified ? 'Verified' : 'Unverified'}
                      tone={emailVerified ? 'success' : 'warning'}
                      icon={emailVerified ? 'checkmark-circle-outline' : 'alert-circle-outline'}
                    />
                  </View>
                </View>
              </View>

              <View
                style={[
                  styles.statsStrip,
                  { backgroundColor: theme.elevated, borderColor: theme.border },
                ]}>
                <View style={styles.statCell}>
                  <Text style={[styles.statValue, { color: theme.text }]}>
                    {profile?.xp ?? progress.stats.xp}
                  </Text>
                  <Text style={[styles.statLabel, { color: theme.textSecondary }]}>XP</Text>
                </View>
                <View style={[styles.statCell, { borderLeftWidth: 1, borderLeftColor: theme.border }]}>
                  <Text style={[styles.statValue, { color: theme.text }]}>
                    {profile?.longest_streak ?? progress.stats.longest_streak}d
                  </Text>
                  <Text style={[styles.statLabel, { color: theme.textSecondary }]}>Best streak</Text>
                </View>
                <View style={[styles.statCell, { borderLeftWidth: 1, borderLeftColor: theme.border }]}>
                  <Text style={[styles.statValue, { color: theme.text }]} numberOfLines={1}>
                    {memberSince}
                  </Text>
                  <Text style={[styles.statLabel, { color: theme.textSecondary }]}>Member since</Text>
                </View>
              </View>

              {pendingEmail && (
                <AdminBanner
                  tone="info"
                  text={`Pending email change to ${pendingEmail}. Check your inbox for the confirmation link.`}
                />
              )}
            </Card>

            {/* 2. Profile Details */}
            <SectionHeader title="Profile Details" />
            <Card style={styles.card}>
              <AdminField label="Display name" required hint="Max 60 chars">
                <TextInput
                  value={displayName}
                  onChangeText={setDisplayNameDraft}
                  placeholder="Your name"
                  placeholderTextColor={theme.textSecondary}
                  maxLength={60}
                  style={inputStyle}
                />
              </AdminField>

              {profileNotice && (
                <AdminBanner
                  tone={profileNotice.tone}
                  text={profileNotice.text}
                  onDismiss={() => setProfileNotice(null)}
                />
              )}

              <ChunkyButton
                title={profileBusy ? 'Saving…' : 'Save profile'}
                variant="green"
                compact
                fullWidth
                icon="checkmark-outline"
                disabled={profileBusy || !profileDirty}
                onPress={handleSaveProfile}
              />
            </Card>

            {/* 3. Change Password */}
            <SectionHeader title="Password & Security" />
            <Card style={styles.card}>
              <AdminField label="Current password" required>
                <PasswordInput
                  value={currentPassword}
                  onChangeText={setCurrentPassword}
                  placeholder="Enter current password"
                  autoComplete="current-password"
                  editable={!passwordBusy}
                />
              </AdminField>

              <AdminField label="New password" required hint="Min 6 chars">
                <PasswordInput
                  value={newPassword}
                  onChangeText={setNewPassword}
                  placeholder="Choose a new password"
                  autoComplete="new-password"
                  editable={!passwordBusy}
                />
                {newPassword.length > 0 && (
                  <View style={styles.strengthBlock}>
                    <View style={styles.strengthBars}>
                      {[1, 2, 3, 4].map((step) => (
                        <View
                          key={step}
                          style={[
                            styles.strengthSeg,
                            {
                              backgroundColor:
                                strength.score >= step ? strengthColor : theme.border,
                            },
                          ]}
                        />
                      ))}
                    </View>
                    <View style={styles.strengthMeta}>
                      <Text style={[styles.strengthLabel, { color: strengthColor }]}>
                        {strength.label}
                      </Text>
                      <Text style={[styles.strengthHint, { color: theme.textSecondary }]}>
                        {strength.hint}
                      </Text>
                    </View>
                  </View>
                )}
              </AdminField>

              <AdminField label="Confirm new password" required>
                <PasswordInput
                  value={confirmPassword}
                  onChangeText={setConfirmPassword}
                  placeholder="Re-enter new password"
                  autoComplete="new-password"
                  editable={!passwordBusy}
                />
              </AdminField>

              {reauthNeeded && (
                <AdminField label="Email verification code" required hint="6-digit OTP">
                  <View style={styles.reauthRow}>
                    <TextInput
                      value={reauthNonce}
                      onChangeText={setReauthNonce}
                      keyboardType="number-pad"
                      autoCapitalize="none"
                      placeholder="123456"
                      placeholderTextColor={theme.textSecondary}
                      style={[inputStyle, styles.flexOne, styles.tabular]}
                    />
                    <ChunkyButton
                      title="Send code"
                      variant="outline"
                      compact
                      disabled={passwordBusy}
                      onPress={handleSendReauthCode}
                    />
                  </View>
                </AdminField>
              )}

              {passwordNotice && (
                <AdminBanner
                  tone={passwordNotice.tone}
                  text={passwordNotice.text}
                  onDismiss={() => setPasswordNotice(null)}
                />
              )}

              <ChunkyButton
                title={passwordBusy ? 'Updating password…' : 'Update password'}
                variant="green"
                compact
                fullWidth
                icon="lock-closed-outline"
                disabled={passwordBusy}
                onPress={handleChangePassword}
              />

              <Pressable
                accessibilityRole="button"
                disabled={resetLinkBusy || !email}
                onPress={handleSendPasswordReset}
                style={({ pressed }) => [
                  styles.textLinkBtn,
                  { opacity: resetLinkBusy ? 0.5 : pressed ? 0.72 : 1 },
                ]}>
                <Ionicons name="mail-outline" size={15} color={theme.accentBlue} />
                <Text style={[styles.textLink, { color: theme.accentBlue }]}>
                  {resetLinkBusy
                    ? 'Sending reset link…'
                    : 'Forgot current password? Email a reset link'}
                </Text>
              </Pressable>
            </Card>

            {/* 4. Change Email */}
            <SectionHeader title="Email Address" />
            <Card style={styles.card}>
              <View style={[styles.currentEmailRow, { backgroundColor: theme.elevated, borderColor: theme.border }]}>
                <Text style={[styles.currentEmailLabel, { color: theme.textSecondary }]}>
                  Current email
                </Text>
                <Text style={[styles.currentEmailVal, { color: theme.text }]} numberOfLines={1}>
                  {email}
                </Text>
              </View>

              <AdminField label="New email address" required>
                <TextInput
                  value={newEmail}
                  onChangeText={setNewEmail}
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="email-address"
                  placeholder="new-email@example.com"
                  placeholderTextColor={theme.textSecondary}
                  style={inputStyle}
                  editable={!emailBusy}
                />
              </AdminField>

              <AdminField label="Current password" required hint="Confirms identity">
                <PasswordInput
                  value={emailPassword}
                  onChangeText={setEmailPassword}
                  placeholder="Enter current password"
                  autoComplete="current-password"
                  editable={!emailBusy}
                />
              </AdminField>

              <Text style={[styles.helperCopy, { color: theme.textSecondary }]}>
                We will send a confirmation link before switching your sign-in email. Depending on project settings, both your current and new inbox may need to confirm.
              </Text>

              {emailNotice && (
                <AdminBanner
                  tone={emailNotice.tone}
                  text={emailNotice.text}
                  onDismiss={() => setEmailNotice(null)}
                />
              )}

              <ChunkyButton
                title={emailBusy ? 'Sending confirmation…' : 'Update email'}
                variant="blue"
                compact
                fullWidth
                icon="mail-open-outline"
                disabled={emailBusy}
                onPress={handleChangeEmail}
              />
            </Card>

            {/* 5. Active Sessions */}
            <SectionHeader title="Sessions" />
            <Card style={styles.card}>
              <Text style={[styles.helperCopy, { color: theme.textSecondary }]}>
                Control where your account stays signed in across web browsers and mobile devices.
              </Text>

              {sessionNotice && (
                <AdminBanner
                  tone={sessionNotice.tone}
                  text={sessionNotice.text}
                  onDismiss={() => setSessionNotice(null)}
                />
              )}

              <View style={styles.stackSm}>
                <ChunkyButton
                  title={sessionBusy === 'others' ? 'Signing out…' : 'Sign out other devices'}
                  variant="outline"
                  compact
                  fullWidth
                  icon="phone-portrait-outline"
                  disabled={sessionBusy !== null}
                  onPress={() => handleSignOutScope('others')}
                />
                <ChunkyButton
                  title={sessionBusy === 'local' ? 'Signing out…' : 'Sign out this device'}
                  variant="outline"
                  compact
                  fullWidth
                  icon="log-out-outline"
                  disabled={sessionBusy !== null}
                  onPress={() => handleSignOutScope('local')}
                />
                <ChunkyButton
                  title={sessionBusy === 'global' ? 'Signing out…' : 'Sign out everywhere'}
                  variant="outline"
                  compact
                  fullWidth
                  icon="shield-outline"
                  disabled={sessionBusy !== null}
                  onPress={() =>
                    confirmAction(
                      'Sign out everywhere?',
                      'This signs out your account on this device and every other active browser or phone.',
                      () => {
                        void handleSignOutScope('global');
                      },
                      'Sign out all',
                    )
                  }
                />
              </View>
            </Card>

            {/* 6. Learning Data & Danger Zone */}
            <SectionHeader title="Data & Account Removal" />
            <Card style={[styles.card, { borderColor: theme.isDark ? 'rgba(248, 113, 113, 0.35)' : '#FECACA' }]}>
              {dangerNotice && (
                <AdminBanner
                  tone={dangerNotice.tone}
                  text={dangerNotice.text}
                  onDismiss={() => setDangerNotice(null)}
                />
              )}

              <View style={styles.dangerBlock}>
                <View style={styles.flexOne}>
                  <Text style={[styles.dangerTitle, { color: theme.text }]}>
                    Reset learning progress
                  </Text>
                  <Text style={[styles.helperCopy, { color: theme.textSecondary }]}>
                    Clears your cloud XP, streaks, completed lessons, and quiz history while keeping your account.
                  </Text>
                </View>
                <ChunkyButton
                  title={resetProgressBusy ? 'Resetting…' : 'Reset progress'}
                  variant="outline"
                  compact
                  icon="refresh-outline"
                  disabled={resetProgressBusy || deleteBusy}
                  onPress={handleResetProgress}
                />
              </View>

              <View style={[styles.divider, { backgroundColor: theme.border }]} />

              {isAppManager ? (
                <AdminBanner
                  tone="info"
                  text="App Manager accounts cannot be deleted from inside the app. Manage this account directly in the database."
                />
              ) : (
                <View style={styles.stackSm}>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                      setDeleteOpen((open) => !open);
                      setDangerNotice(null);
                    }}
                    style={[
                      styles.disclosureRow,
                      { backgroundColor: theme.redSoft, borderColor: theme.accentRed },
                    ]}>
                    <Ionicons name="trash-outline" size={18} color={theme.accentRed} />
                    <Text style={[styles.disclosureText, { color: theme.accentRed }]}>
                      Delete account permanently
                    </Text>
                    <Ionicons
                      name={deleteOpen ? 'chevron-up' : 'chevron-down'}
                      size={18}
                      color={theme.accentRed}
                    />
                  </Pressable>

                  {deleteOpen && (
                    <View style={[styles.deleteSheet, { backgroundColor: theme.elevated, borderColor: theme.border }]}>
                      <Text style={[styles.helperCopy, { color: theme.textSecondary }]}>
                        Deleting your account permanently removes your profile, XP, streaks, and quiz history. This cannot be undone.
                      </Text>

                      <AdminField label="Current password" required>
                        <PasswordInput
                          value={deletePassword}
                          onChangeText={setDeletePassword}
                          placeholder="Enter current password"
                          autoComplete="current-password"
                          editable={!deleteBusy}
                        />
                      </AdminField>

                      <AdminField label="Type DELETE to confirm" required>
                        <TextInput
                          value={deleteConfirmText}
                          onChangeText={setDeleteConfirmText}
                          autoCapitalize="characters"
                          autoCorrect={false}
                          placeholder="DELETE"
                          placeholderTextColor={theme.textSecondary}
                          style={inputStyle}
                          editable={!deleteBusy}
                        />
                      </AdminField>

                      <ChunkyButton
                        title={deleteBusy ? 'Deleting account…' : 'Permanently delete account'}
                        variant="red"
                        compact
                        fullWidth
                        icon="trash-outline"
                        disabled={deleteBusy}
                        onPress={handleDeleteAccount}
                      />
                    </View>
                  )}
                </View>
              )}
            </Card>
          </Centered>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  flexOne: { flex: 1, minWidth: 0 },
  stackSm: { gap: Spacing.sm },
  scroll: { padding: Spacing.lg, paddingBottom: Spacing.xxl * 2 },
  wrap: { maxWidth: 640, gap: Spacing.md },
  card: { gap: Spacing.md },
  overviewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
  },
  overviewCopy: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  overviewName: {
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  overviewEmail: {
    fontSize: 13,
    fontWeight: '500',
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 4,
  },
  avatarFallback: {
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  avatarInitial: {
    color: '#FFFFFF',
    fontWeight: '800',
  },
  statsStrip: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    borderWidth: 1,
    borderRadius: Radius.md,
    overflow: 'hidden',
  },
  statCell: {
    flex: 1,
    minWidth: 86,
    paddingHorizontal: Spacing.sm + 2,
    paddingVertical: Spacing.sm + 2,
    gap: 2,
    alignItems: 'center',
  },
  statValue: {
    fontSize: 14,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  statLabel: {
    fontSize: 11,
    fontWeight: '600',
  },
  input: {
    borderWidth: 1,
    borderRadius: Radius.md,
    minHeight: 46,
    paddingHorizontal: Spacing.md,
    paddingVertical: 10,
    fontSize: 14.5,
    fontWeight: '600',
  },
  tabular: {
    fontVariant: ['tabular-nums'],
  },
  passwordWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: Radius.md,
    minHeight: 46,
    paddingLeft: Spacing.md,
    paddingRight: 4,
  },
  passwordInput: {
    flex: 1,
    minWidth: 0,
    fontSize: 14.5,
    fontWeight: '600',
    paddingVertical: 10,
  },
  eyeBtn: {
    width: 40,
    height: 42,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  strengthBlock: {
    gap: 6,
    marginTop: 2,
  },
  strengthBars: {
    flexDirection: 'row',
    gap: 5,
  },
  strengthSeg: {
    flex: 1,
    height: 4,
    borderRadius: 2,
  },
  strengthMeta: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  strengthLabel: {
    fontSize: 12,
    fontWeight: '800',
  },
  strengthHint: {
    fontSize: 12,
    flexShrink: 1,
  },
  reauthRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  textLinkBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 38,
    paddingHorizontal: Spacing.sm,
  },
  textLink: {
    fontSize: 13,
    fontWeight: '700',
    textAlign: 'center',
    flexShrink: 1,
  },
  currentEmailRow: {
    borderWidth: 1,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm + 2,
    gap: 2,
  },
  currentEmailLabel: {
    fontSize: 11.5,
    fontWeight: '600',
  },
  currentEmailVal: {
    fontSize: 14,
    fontWeight: '700',
  },
  helperCopy: {
    fontSize: 12.5,
    lineHeight: 18,
  },
  divider: {
    height: 1,
    width: '100%',
  },
  dangerBlock: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.md,
  },
  dangerTitle: {
    fontSize: 14.5,
    fontWeight: '700',
  },
  disclosureRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    minHeight: 44,
    paddingHorizontal: Spacing.md,
    paddingVertical: 10,
    borderRadius: Radius.md,
    borderWidth: 1,
  },
  disclosureText: {
    flex: 1,
    fontSize: 14,
    fontWeight: '700',
  },
  deleteSheet: {
    borderWidth: 1,
    borderRadius: Radius.md,
    padding: Spacing.md,
    gap: Spacing.md,
  },
});
