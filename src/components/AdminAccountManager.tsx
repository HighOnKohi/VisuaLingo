import { Ionicons } from '@expo/vector-icons';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';

import {
  AdminActionFooter,
  AdminBanner,
  AdminEditorSheet,
  AdminSearchBar,
  AdminSegmentedFilter,
  AdminStatStrip,
} from '@/components/AdminPrimitives';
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
  const { width } = useWindowDimensions();
  const isWideGrid = width >= 720;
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

  const roleCounts = useMemo(() => {
    let admins = 0;
    let staffOnly = 0;
    for (const acc of accounts) {
      const resolved = resolvePermissions(acc);
      if (acc.is_admin) {
        admins += 1;
      } else if (countEnabledPermissions(resolved) > 0) {
        staffOnly += 1;
      }
    }
    const staffTotal = admins + staffOnly;
    return {
      total: accounts.length,
      admins,
      staff: staffOnly,
      staffTotal,
      learners: accounts.length - staffTotal,
    };
  }, [accounts]);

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
      {/* Calm, restrained security note bar */}
      <View
        style={[
          styles.noteBar,
          { backgroundColor: theme.elevated, borderColor: theme.border },
        ]}>
        <Ionicons
          name="shield-checkmark-outline"
          size={18}
          color={theme.accentPurple}
          style={styles.noteIcon}
        />
        <Text style={[styles.noteText, { color: theme.textSecondary }]}>
          <Text style={{ color: theme.text, fontWeight: '700' }}>App Manager protection: </Text>
          App Manager status can only be modified in the database, and App Manager accounts are hidden here.
        </Text>
      </View>

      {statusMsg && (
        <AdminBanner
          tone={statusMsg.tone}
          text={statusMsg.text}
          onDismiss={() => setStatusMsg(null)}
        />
      )}

      <AdminStatStrip
        items={[
          { label: 'Accounts', value: roleCounts.total, tone: 'neutral' },
          { label: 'Admins', value: roleCounts.admins, tone: 'indigo' },
          { label: 'Staff', value: roleCounts.staff, tone: 'info' },
          { label: 'Learners', value: roleCounts.learners, tone: 'success' },
        ]}
      />

      <Card style={styles.listCard}>
        <View style={styles.rowBetween}>
          <View style={styles.flexOne}>
            <Text style={[styles.heading, { color: theme.text }]}>
              Accounts ({roleCounts.total})
            </Text>
            <Text style={[styles.sub, { color: theme.textSecondary }]}>
              Select any user to customize Admin Studio tool access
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

        <View style={isWideGrid ? styles.toolbarRowWide : styles.stackGap}>
          <View style={isWideGrid ? styles.flexOne : undefined}>
            <AdminSearchBar
              value={search}
              onChangeText={setSearch}
              placeholder="Search by display name or email…"
              resultCountLabel={`${filtered.length}/${roleCounts.total}`}
            />
          </View>
          <AdminSegmentedFilter
            value={roleFilter}
            onChange={setRoleFilter}
            style={isWideGrid ? { minWidth: 300 } : undefined}
            options={[
              { id: 'all', label: 'All', count: roleCounts.total },
              { id: 'staff', label: 'Staff', count: roleCounts.staffTotal },
              { id: 'learners', label: 'Learners', count: roleCounts.learners },
            ]}
          />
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
            const hasChanges =
              isExpanded && (draftIsAdmin !== acc.is_admin || !samePermissions(draftPerms, perms));
            const permSummary =
              enabledCount === PERMISSION_META.length
                ? 'All permissions'
                : enabledCount > 0
                  ? `${enabledCount} of ${PERMISSION_META.length} permissions`
                  : 'Learner access';

            const avatarPalette =
              roleLabel === 'Admin'
                ? { bg: theme.purpleSoft, fg: theme.accentPurple }
                : roleLabel === 'Staff'
                  ? { bg: theme.blueSoft, fg: theme.accentBlue }
                  : { bg: theme.muted, fg: theme.textSecondary };

            return (
              <View
                key={acc.id}
                style={[styles.accountRowWrap, { borderTopColor: theme.border }]}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => openEditor(acc)}
                  style={({ pressed }) => [styles.accountRow, { opacity: pressed ? 0.8 : 1 }]}>
                  <View style={[styles.avatar, { backgroundColor: avatarPalette.bg }]}>
                    <Text style={[styles.avatarText, { color: avatarPalette.fg }]}>
                      {(acc.display_name || acc.email || 'U')[0].toUpperCase()}
                    </Text>
                  </View>
                  <View style={styles.flexOne}>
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
                  <AdminEditorSheet
                    title={acc.display_name || acc.email || 'Account permissions'}
                    subtitle={acc.email}
                    badge={
                      hasChanges
                        ? { label: 'Unsaved changes', tone: 'warning' }
                        : { label: roleLabel, tone: roleLabel === 'Admin' ? 'indigo' : 'info' }
                    }
                    onClose={() => setExpandedId(null)}>
                    <View style={styles.presetGroup}>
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
                    </View>

                    <View
                      style={[
                        styles.permCell,
                        styles.adminStatusCard,
                        { backgroundColor: theme.card, borderColor: theme.border },
                      ]}>
                      <View style={styles.flexOne}>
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

                    <View style={styles.presetGroup}>
                      <Text style={[styles.editorLabel, { color: theme.textSecondary }]}>
                        Custom Admin Studio permissions
                      </Text>
                      <View style={isWideGrid ? styles.permGridWide : styles.stackGapSm}>
                        {PERMISSION_META.map((p) => (
                          <View
                            key={p.key}
                            style={[
                              styles.permCell,
                              isWideGrid && styles.permCellWide,
                              { backgroundColor: theme.card, borderColor: theme.border },
                            ]}>
                            <View style={styles.flexOne}>
                              <Text style={[styles.permTitle, { color: theme.text }]}>
                                {p.label}
                              </Text>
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
                      </View>
                    </View>

                    <AdminActionFooter
                      onCancel={() => setExpandedId(null)}
                      saveLabel={busyId === acc.id ? 'Saving…' : 'Save permissions'}
                      onSave={() => handleSave(acc)}
                      disabled={busyId === acc.id}
                    />
                  </AdminEditorSheet>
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
  flexOne: { flex: 1, minWidth: 0 },
  stackGap: { gap: Spacing.md },
  stackGapSm: { gap: Spacing.sm },
  noteBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    borderWidth: 1,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm + 3,
  },
  noteIcon: { flexShrink: 0 },
  noteText: { flex: 1, fontSize: 12.5, lineHeight: 18 },
  listCard: { gap: Spacing.md },
  rowBetween: {
    width: '100%',
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  toolbarRowWide: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  heading: { fontSize: 16.5, fontWeight: '800', letterSpacing: -0.2 },
  sub: { fontSize: 12, marginTop: 2 },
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
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { fontSize: 15, fontWeight: '800' },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  accName: { fontSize: 14.5, fontWeight: '700', flexShrink: 1 },
  accEmail: { fontSize: 12, fontWeight: '600', marginTop: 1 },
  accMeta: { fontSize: 11.5, marginTop: 1, fontVariant: ['tabular-nums'] },
  expandBtn: {
    width: 36,
    height: 36,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  presetGroup: { gap: Spacing.xs + 2 },
  editorLabel: { fontSize: 12, fontWeight: '700' },
  adminStatusCard: {
    borderRadius: Radius.md,
  },
  permGridWide: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  permCell: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    borderWidth: 1,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm + 2,
    minHeight: 56,
  },
  permCellWide: {
    flexBasis: '48.8%',
    flexGrow: 1,
  },
  permTitle: { fontSize: 13.5, fontWeight: '700' },
  permDesc: { fontSize: 12, lineHeight: 17, marginTop: 1 },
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
