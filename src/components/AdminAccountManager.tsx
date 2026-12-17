import { Ionicons } from '@expo/vector-icons';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';

import { Card, Chip, ChunkyButton, StatusBadge } from '@/components/ui';
import { Palette, Radius, Spacing } from '@/constants/theme';
import { useApp } from '@/context/AppContext';
import { useTheme } from '@/hooks/use-theme';
import { fetchManagedAccounts, updateAccountPermissions } from '@/lib/api';
import {
  countEnabledPermissions,
  getRoleLabel,
  PERMISSION_META,
  resolvePermissions,
  ROLE_PRESETS,
  type AccountPermissions,
  type PermissionKey,
} from '@/lib/permissions';
import type { ManagedAccount } from '@/lib/types';

type RoleFilter = 'all' | 'staff' | 'learners';

function samePermissions(a: AccountPermissions, b: AccountPermissions): boolean {
  return PERMISSION_META.every((p) => a[p.key] === b[p.key]);
}

/**
 * App-Manager-only account and permission customization panel.
 * App Manager accounts are DB-only (`is_app_manager`) and never listed here.
 */
export function AdminAccountManager() {
  const theme = useTheme();
  const { isAppManager } = useApp();

  const [accounts, setAccounts] = useState<ManagedAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<RoleFilter>('all');
  const [statusMsg, setStatusMsg] = useState<{ text: string; tone: 'ok' | 'err' } | null>(null);

  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [draftIsAdmin, setDraftIsAdmin] = useState(false);
  const [draftPerms, setDraftPerms] = useState<AccountPermissions>(() => resolvePermissions(null));

  const reloadAccounts = useCallback(async () => {
    setLoading(true);
    setStatusMsg(null);
    try {
      const rows = await fetchManagedAccounts();
      setAccounts(rows);
    } catch (err) {
      setStatusMsg({
        text: err instanceof Error ? err.message : 'Could not load accounts.',
        tone: 'err',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isAppManager) return;
    let active = true;
    fetchManagedAccounts()
      .then((rows) => {
        if (active) setAccounts(rows);
      })
      .catch((err) => {
        if (active) {
          setStatusMsg({
            text: err instanceof Error ? err.message : 'Could not load accounts.',
            tone: 'err',
          });
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [isAppManager]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return accounts.filter((acc) => {
      const resolved = resolvePermissions(acc);
      const isStaff = acc.is_admin || countEnabledPermissions(resolved) > 0;
      if (roleFilter === 'staff' && !isStaff) return false;
      if (roleFilter === 'learners' && isStaff) return false;
      if (!q) return true;
      return (
        (acc.display_name ?? '').toLowerCase().includes(q) ||
        acc.email.toLowerCase().includes(q)
      );
    });
  }, [accounts, roleFilter, search]);

  if (!isAppManager) {
    return (
      <Card style={styles.lockCard}>
        <View style={[styles.lockIconWrap, { backgroundColor: theme.purpleSoft }]}>
          <Ionicons name="shield-checkmark-outline" size={26} color={theme.accentPurple} />
        </View>
        <Text style={[styles.lockTitle, { color: theme.text }]}>App Manager access required</Text>
        <Text style={[styles.lockBody, { color: theme.textSecondary }]}>
          Account permission management is restricted to App Managers. This status can only be
          granted directly inside the database.
        </Text>
      </Card>
    );
  }

  const openEditor = (acc: ManagedAccount) => {
    if (expandedId === acc.id) {
      setExpandedId(null);
      return;
    }
    setExpandedId(acc.id);
    setDraftIsAdmin(acc.is_admin);
    setDraftPerms(resolvePermissions(acc));
    setStatusMsg(null);
  };

  const togglePerm = (key: PermissionKey, next: boolean) => {
    setDraftPerms((prev) => ({ ...prev, [key]: next }));
  };

  const handleSave = async (acc: ManagedAccount) => {
    setBusyId(acc.id);
    setStatusMsg(null);
    try {
      const updated = await updateAccountPermissions(acc.id, draftIsAdmin, draftPerms);
      setAccounts((prev) => prev.map((row) => (row.id === updated.id ? updated : row)));
      setExpandedId(null);
      setStatusMsg({
        text: `Updated permissions for ${updated.display_name || updated.email}.`,
        tone: 'ok',
      });
    } catch (err) {
      setStatusMsg({
        text: err instanceof Error ? err.message : 'Could not update account permissions.',
        tone: 'err',
      });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <View style={styles.root}>
      <Card style={[styles.infoCard, { backgroundColor: theme.purpleSoft, borderColor: theme.accentPurple }]}>
        <View style={styles.infoHeader}>
          <Ionicons name="shield-checkmark" size={20} color={theme.accentPurple} />
          <Text style={[styles.infoTitle, { color: theme.accentPurple }]}>
            App Manager account controls
          </Text>
        </View>
        <Text style={[styles.infoBody, { color: theme.text }]}>
          Customize which Admin Studio tools each user can access. App Manager status can only be
          changed directly in the database, and App Manager accounts are hidden and protected here.
        </Text>
      </Card>

      {statusMsg && (
        <Card
          style={{
            borderColor: statusMsg.tone === 'err' ? theme.accentRed : theme.tint,
            backgroundColor: statusMsg.tone === 'err' ? theme.redSoft : theme.greenSoft,
          }}>
          <View style={styles.statusRow}>
            <Ionicons
              name={
                statusMsg.tone === 'err' ? 'alert-circle-outline' : 'checkmark-circle-outline'
              }
              size={18}
              color={statusMsg.tone === 'err' ? theme.accentRed : theme.accentGreen}
            />
            <Text
              style={{
                flex: 1,
                color: statusMsg.tone === 'err' ? theme.accentRed : theme.accentGreen,
                fontWeight: '700',
                fontSize: 13.5,
                lineHeight: 19,
              }}>
              {statusMsg.text}
            </Text>
          </View>
        </Card>
      )}

      <Card style={styles.listCard}>
        <View style={styles.rowBetween}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.heading, { color: theme.text }]}>
              Accounts ({accounts.length})
            </Text>
            <Text style={[styles.sub, { color: theme.textSecondary }]}>
              Tap any user to customize Admin Studio permissions
            </Text>
          </View>
          <ChunkyButton
            title={loading ? 'Loading…' : 'Refresh'}
            variant="outline"
            compact
            icon="refresh"
            disabled={loading}
            onPress={reloadAccounts}
          />
        </View>

        <View style={[styles.searchBox, { backgroundColor: theme.muted, borderColor: theme.border }]}>
          <Ionicons name="search" size={18} color={theme.textSecondary} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            autoCapitalize="none"
            placeholder="Search by name or email…"
            placeholderTextColor={theme.textSecondary}
            style={[styles.searchInput, { color: theme.text }]}
          />
          {search.length > 0 && (
            <Pressable
              onPress={() => setSearch('')}
              hitSlop={8}
              style={styles.clearBtn}
              accessibilityLabel="Clear search">
              <Ionicons name="close-circle" size={18} color={theme.textSecondary} />
            </Pressable>
          )}
        </View>

        <View style={styles.chipRow}>
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'staff', label: 'Admins & Staff' },
              { id: 'learners', label: 'Learners' },
            ] as const
          ).map((f) => (
            <Chip
              key={f.id}
              label={f.label}
              active={roleFilter === f.id}
              color={Palette.primary}
              onPress={() => setRoleFilter(f.id)}
            />
          ))}
        </View>

        {loading ? (
          <View style={styles.loaderWrap}>
            <ActivityIndicator size="small" color={theme.tint} />
          </View>
        ) : filtered.length === 0 ? (
          <Text style={[styles.emptyText, { color: theme.textSecondary }]}>
            No accounts match this filter.
          </Text>
        ) : (
          filtered.map((acc) => {
            const perms = resolvePermissions(acc);
            const enabledCount = countEnabledPermissions(perms);
            const roleLabel = getRoleLabel(acc);
            const isExpanded = expandedId === acc.id;
            const permSummary =
              enabledCount === PERMISSION_META.length
                ? 'All permissions'
                : enabledCount > 0
                  ? `${enabledCount} of ${PERMISSION_META.length} permissions`
                  : 'Learner access';

            return (
              <View
                key={acc.id}
                style={[styles.accountRowWrap, { borderTopColor: theme.border }]}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => openEditor(acc)}
                  style={styles.accountRow}>
                  <View style={styles.avatar}>
                    <Text style={styles.avatarText}>
                      {(acc.display_name || acc.email || 'U')[0].toUpperCase()}
                    </Text>
                  </View>
                  <View style={{ flex: 1, gap: 2 }}>
                    <View style={styles.titleRow}>
                      <Text style={[styles.accName, { color: theme.text }]} numberOfLines={1}>
                        {acc.display_name || 'Learner'}
                      </Text>
                      <StatusBadge
                        label={roleLabel}
                        tone={
                          roleLabel === 'Admin'
                            ? 'indigo'
                            : roleLabel === 'Staff'
                              ? 'info'
                              : 'neutral'
                        }
                      />
                    </View>
                    <Text style={[styles.accEmail, { color: theme.textSecondary }]} numberOfLines={1}>
                      {acc.email || 'No email'}
                    </Text>
                    <Text style={[styles.accMeta, { color: theme.textSecondary }]}>
                      {permSummary} · {acc.xp} XP
                    </Text>
                  </View>
                  <View
                    style={[
                      styles.expandBtn,
                      { backgroundColor: isExpanded ? theme.greenSoft : theme.muted },
                    ]}>
                    <Ionicons
                      name={isExpanded ? 'chevron-up' : 'options-outline'}
                      size={18}
                      color={isExpanded ? theme.accentGreen : theme.textSecondary}
                    />
                  </View>
                </Pressable>

                {isExpanded && (
                  <View
                    style={[
                      styles.editorPanel,
                      { borderColor: theme.tint, backgroundColor: theme.muted },
                    ]}>
                    <Text style={[styles.editorLabel, { color: theme.textSecondary }]}>
                      Quick role preset
                    </Text>
                    <View style={styles.chipRow}>
                      {ROLE_PRESETS.map((preset) => {
                        const activePreset =
                          draftIsAdmin === preset.is_admin &&
                          samePermissions(draftPerms, preset.permissions);
                        return (
                          <Chip
                            key={preset.id}
                            label={preset.label}
                            active={activePreset}
                            color={Palette.primary}
                            onPress={() => {
                              setDraftIsAdmin(preset.is_admin);
                              setDraftPerms({ ...preset.permissions });
                            }}
                          />
                        );
                      })}
                    </View>

                    <View style={[styles.permRow, { borderTopColor: theme.border }]}>
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.permTitle, { color: theme.text }]}>Admin status</Text>
                        <Text style={[styles.permDesc, { color: theme.textSecondary }]}>
                          Shows Admin badge on profile and grants default admin role
                        </Text>
                      </View>
                      <Switch
                        value={draftIsAdmin}
                        onValueChange={setDraftIsAdmin}
                        trackColor={{ false: theme.border, true: Palette.primary }}
                      />
                    </View>

                    <Text style={[styles.editorLabel, { color: theme.textSecondary }]}>
                      Custom Admin Studio permissions
                    </Text>
                    {PERMISSION_META.map((p) => (
                      <View
                        key={p.key}
                        style={[styles.permRow, { borderTopColor: theme.border }]}>
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.permTitle, { color: theme.text }]}>{p.label}</Text>
                          <Text style={[styles.permDesc, { color: theme.textSecondary }]}>
                            {p.description}
                          </Text>
                        </View>
                        <Switch
                          value={draftPerms[p.key]}
                          onValueChange={(next) => togglePerm(p.key, next)}
                          trackColor={{ false: theme.border, true: Palette.primary }}
                        />
                      </View>
                    ))}

                    <View style={styles.editorActions}>
                      <ChunkyButton
                        title="Cancel"
                        variant="outline"
                        compact
                        disabled={busyId === acc.id}
                        onPress={() => setExpandedId(null)}
                        style={{ flex: 1 }}
                      />
                      <ChunkyButton
                        title={busyId === acc.id ? 'Saving…' : 'Save permissions'}
                        variant="green"
                        compact
                        disabled={busyId === acc.id}
                        onPress={() => handleSave(acc)}
                        style={{ flex: 1.4 }}
                      />
                    </View>
                  </View>
                )}
              </View>
            );
          })
        )}
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: Spacing.md },
  statusRow: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.sm },
  infoCard: { gap: Spacing.xs },
  infoHeader: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs + 2 },
  infoTitle: { fontSize: 15, fontWeight: '700' },
  infoBody: { fontSize: 13, lineHeight: 19 },
  listCard: { gap: Spacing.sm + 2 },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  heading: { fontSize: 17, fontWeight: '800', letterSpacing: -0.2 },
  sub: { fontSize: 12, marginTop: 2 },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    minHeight: 46,
    borderWidth: 1,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
  },
  searchInput: { flex: 1, fontSize: 14, fontWeight: '600' },
  clearBtn: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs + 2 },
  loaderWrap: { paddingVertical: Spacing.xl, alignItems: 'center' },
  emptyText: { fontSize: 13, textAlign: 'center', paddingVertical: Spacing.lg },
  accountRowWrap: { borderTopWidth: 1, paddingTop: Spacing.sm + 2, gap: Spacing.sm },
  accountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    minHeight: 56,
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: Palette.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { color: '#FFFFFF', fontSize: 16, fontWeight: '800' },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  accName: { fontSize: 15, fontWeight: '700', flexShrink: 1 },
  accEmail: { fontSize: 12, fontWeight: '600' },
  accMeta: { fontSize: 11 },
  expandBtn: {
    width: 36,
    height: 36,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  editorPanel: {
    borderWidth: 1,
    borderRadius: Radius.lg,
    padding: Spacing.md,
    gap: Spacing.sm,
  },
  editorLabel: { fontSize: 12, fontWeight: '700', marginTop: 2 },
  permRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    paddingTop: Spacing.sm,
    borderTopWidth: 1,
    minHeight: 48,
  },
  permTitle: { fontSize: 14, fontWeight: '700' },
  permDesc: { fontSize: 12, lineHeight: 17, marginTop: 1 },
  editorActions: { flexDirection: 'row', gap: Spacing.sm, marginTop: Spacing.xs },
  lockCard: { alignItems: 'center', gap: Spacing.md, paddingVertical: Spacing.xl },
  lockIconWrap: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
  lockTitle: { fontSize: 18, fontWeight: '800' },
  lockBody: { fontSize: 14, textAlign: 'center', lineHeight: 20 },
});
