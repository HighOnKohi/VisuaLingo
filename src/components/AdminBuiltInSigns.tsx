import { Ionicons } from '@expo/vector-icons';
import React, { useMemo, useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';

import { AdminBulkBar, AdminBulkTrigger, BulkCheckbox } from '@/components/AdminBulkBar';
import {
  AdminActionFooter,
  AdminBanner,
  AdminEditorSheet,
  AdminField,
  AdminSearchBar,
  AdminSegmentedFilter,
  AdminStatStrip,
} from '@/components/AdminPrimitives';
import { Card, Chip, ChunkyButton, IconButton, StatusBadge } from '@/components/ui';
import { Palette, Radius, Spacing } from '@/constants/theme';
import { getRawBuiltInVocabulary, type VocabEntry } from '@/content/vocabulary';
import { useApp } from '@/context/AppContext';
import { useTheme } from '@/hooks/use-theme';
import {
  bulkToggleBuiltInSignsEnabled,
  enableAllBuiltInSigns,
  resetBuiltInSignSetting,
  saveBuiltInSignSetting,
} from '@/lib/api';
import { isSafeHttpUrl } from '@/lib/embeds';
import type { BuiltInSignSetting } from '@/lib/types';
import { isBuiltInSignCustomized } from '@/recognition/built-in-signs';
import { getTrainedDynamicLabels, getTrainedStaticLabels } from '@/recognition/models';

type StatusFilter = 'all' | 'active' | 'disabled' | 'customized';
type GroupFilter = 'all' | 'words' | 'alphabet' | 'numbers';

function getAiBadgeLabel(
  entry: VocabEntry,
  trainedStatic: Set<string>,
  trainedDynamic: Set<string>,
): string {
  if (trainedStatic.has(entry.id) || trainedDynamic.has(entry.id)) {
    return 'Trained AI';
  }
  if (entry.motion === 'static' && entry.category === 'numbers' && entry.id !== '10') {
    return 'Starter';
  }
  return 'Reference';
}

/**
 * Admin panel for enabling/disabling and customizing every pre-built FSL sign
 * across Camera Recognition, Sign Guide, Type-to-Sign, and Practice.
 */
export function AdminBuiltInSigns({
  onRequestScrollTop,
}: {
  onRequestScrollTop?: () => void;
} = {}) {
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const isWide = width >= 920;
  const isCompactRow = width < 600;
  const { builtInSignSettings, refreshBuiltInSignSettings } = useApp();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [groupFilter, setGroupFilter] = useState<GroupFilter>('all');
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<{ text: string; tone: 'ok' | 'err' } | null>(null);

  // Inline edit state
  const [editingEntry, setEditingEntry] = useState<VocabEntry | null>(null);
  const [editFilipino, setEditFilipino] = useState('');
  const [editEnglish, setEditEnglish] = useState('');
  const [editGloss, setEditGloss] = useState('');
  const [editMediaUrl, setEditMediaUrl] = useState('');
  const [editInstructions, setEditInstructions] = useState('');
  const [editEnabled, setEditEnabled] = useState(true);

  const rawEntries = useMemo(() => getRawBuiltInVocabulary('fsl'), []);
  const trainedStatic = useMemo(() => getTrainedStaticLabels('fsl'), []);
  const trainedDynamic = useMemo(() => getTrainedDynamicLabels('fsl'), []);

  const settingsById = useMemo(() => {
    const map = new Map<string, BuiltInSignSetting>();
    for (const row of builtInSignSettings) {
      if (row.language === 'fsl') {
        map.set(row.sign_id, row);
      }
    }
    return map;
  }, [builtInSignSettings]);

  const rows = useMemo(() => {
    return rawEntries.map((entry) => {
      const setting = settingsById.get(entry.id) ?? null;
      const enabled = setting ? setting.is_enabled : true;
      const customized = isBuiltInSignCustomized(setting);
      return {
        entry,
        setting,
        enabled,
        customized,
        displayFilipino: setting?.filipino_override?.trim() || entry.filipino,
        displayEnglish: setting?.english_override?.trim() || entry.english,
        displayGloss: setting?.gloss_override?.trim() || entry.gloss,
        displayInstructions: setting?.instructions_override?.trim() || entry.instructions,
        displayMediaUrl: setting?.media_url_override?.trim() || entry.previewMediaUrl || '',
        aiBadge: getAiBadgeLabel(entry, trainedStatic, trainedDynamic),
      };
    });
  }, [rawEntries, settingsById, trainedStatic, trainedDynamic]);

  const counts = useMemo(() => {
    let active = 0;
    let customized = 0;
    let trained = 0;
    for (const r of rows) {
      if (r.enabled) active += 1;
      if (r.customized) customized += 1;
      if (r.aiBadge === 'Trained AI') trained += 1;
    }
    return {
      total: rows.length,
      active,
      disabled: rows.length - active,
      customized,
      trained,
    };
  }, [rows]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (statusFilter === 'active' && !r.enabled) return false;
      if (statusFilter === 'disabled' && r.enabled) return false;
      if (statusFilter === 'customized' && !r.customized) return false;

      if (groupFilter === 'alphabet' && r.entry.category !== 'alphabet') return false;
      if (groupFilter === 'numbers' && r.entry.category !== 'numbers') return false;
      if (
        groupFilter === 'words' &&
        (r.entry.category === 'alphabet' || r.entry.category === 'numbers')
      ) {
        return false;
      }

      if (!q) return true;
      return (
        r.displayFilipino.toLowerCase().includes(q) ||
        r.displayEnglish.toLowerCase().includes(q) ||
        r.displayGloss.toLowerCase().includes(q) ||
        r.entry.id.toLowerCase().includes(q)
      );
    });
  }, [rows, search, statusFilter, groupFilter]);

  const openEditor = (row: (typeof rows)[number]) => {
    setEditingEntry(row.entry);
    setEditFilipino(row.setting?.filipino_override ?? row.entry.filipino);
    setEditEnglish(row.setting?.english_override ?? row.entry.english);
    setEditGloss(row.setting?.gloss_override ?? row.entry.gloss);
    setEditMediaUrl(row.setting?.media_url_override ?? row.entry.previewMediaUrl ?? '');
    setEditInstructions(row.setting?.instructions_override ?? row.entry.instructions);
    setEditEnabled(row.enabled);
    setStatusMsg(null);
    onRequestScrollTop?.();
  };

  const handleToggleEnabled = async (row: (typeof rows)[number], nextEnabled: boolean) => {
    setBusyKey(row.entry.id);
    setStatusMsg(null);
    try {
      await saveBuiltInSignSetting({
        language: 'fsl',
        sign_id: row.entry.id,
        is_enabled: nextEnabled,
        filipino_override: row.setting?.filipino_override ?? null,
        english_override: row.setting?.english_override ?? null,
        gloss_override: row.setting?.gloss_override ?? null,
        instructions_override: row.setting?.instructions_override ?? null,
        media_url_override: row.setting?.media_url_override ?? null,
      });
      await refreshBuiltInSignSettings();
      if (editingEntry?.id === row.entry.id) {
        setEditEnabled(nextEnabled);
      }
    } catch (err) {
      setStatusMsg({
        text: err instanceof Error ? err.message : 'Could not toggle sign.',
        tone: 'err',
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleEnableAll = async () => {
    setBusyKey('enable-all');
    setStatusMsg(null);
    try {
      await enableAllBuiltInSigns('fsl');
      await refreshBuiltInSignSettings();
      setStatusMsg({ text: 'All pre-built FSL signs enabled.', tone: 'ok' });
    } catch (err) {
      setStatusMsg({
        text: err instanceof Error ? err.message : 'Could not enable all signs.',
        tone: 'err',
      });
    } finally {
      setBusyKey(null);
    }
  };

  const toggleSelectId = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleBulkToggle = async (nextEnabled: boolean) => {
    if (selectedIds.length === 0) return;
    setBusyKey('bulk');
    setStatusMsg(null);
    try {
      const payload = selectedIds.map((id) => {
        const existing = settingsById.get(id);
        return {
          language: 'fsl' as const,
          sign_id: id,
          is_enabled: nextEnabled,
          filipino_override: existing?.filipino_override ?? null,
          english_override: existing?.english_override ?? null,
          gloss_override: existing?.gloss_override ?? null,
          instructions_override: existing?.instructions_override ?? null,
          media_url_override: existing?.media_url_override ?? null,
        };
      });
      await bulkToggleBuiltInSignsEnabled(payload);
      await refreshBuiltInSignSettings();
      setStatusMsg({
        text: `${nextEnabled ? 'Enabled' : 'Disabled'} ${selectedIds.length} built-in ${selectedIds.length === 1 ? 'sign' : 'signs'}.`,
        tone: 'ok',
      });
      setSelectedIds([]);
      setSelectMode(false);
    } catch (err) {
      setStatusMsg({
        text: err instanceof Error ? err.message : 'Bulk built-in sign update failed.',
        tone: 'err',
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleSaveEdit = async () => {
    if (!editingEntry) return;
    const trimmedMedia = editMediaUrl.trim();
    if (trimmedMedia && !isSafeHttpUrl(trimmedMedia)) {
      setStatusMsg({
        text: 'Enter a valid http(s) URL for Demo / Tutorial URL, or leave it blank.',
        tone: 'err',
      });
      return;
    }

    const filOverride =
      editFilipino.trim() && editFilipino.trim() !== editingEntry.filipino
        ? editFilipino.trim()
        : null;
    const engOverride =
      editEnglish.trim() && editEnglish.trim() !== editingEntry.english
        ? editEnglish.trim()
        : null;
    const glossOverride =
      editGloss.trim() && editGloss.trim() !== editingEntry.gloss ? editGloss.trim() : null;
    const instrOverride =
      editInstructions.trim() && editInstructions.trim() !== editingEntry.instructions
        ? editInstructions.trim()
        : null;
    const mediaOverride =
      trimmedMedia && trimmedMedia !== (editingEntry.previewMediaUrl ?? '')
        ? trimmedMedia
        : null;

    setBusyKey(editingEntry.id);
    setStatusMsg(null);
    try {
      if (
        editEnabled &&
        !filOverride &&
        !engOverride &&
        !glossOverride &&
        !instrOverride &&
        !mediaOverride
      ) {
        await resetBuiltInSignSetting('fsl', editingEntry.id);
      } else {
        await saveBuiltInSignSetting({
          language: 'fsl',
          sign_id: editingEntry.id,
          is_enabled: editEnabled,
          filipino_override: filOverride,
          english_override: engOverride,
          gloss_override: glossOverride,
          instructions_override: instrOverride,
          media_url_override: mediaOverride,
        });
      }
      await refreshBuiltInSignSettings();
      setEditingEntry(null);
      setStatusMsg({ text: `Saved "${editingEntry.filipino}".`, tone: 'ok' });
    } catch (err) {
      setStatusMsg({
        text: err instanceof Error ? err.message : 'Could not save built-in sign.',
        tone: 'err',
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleResetDefault = async () => {
    if (!editingEntry) return;
    setBusyKey(editingEntry.id);
    setStatusMsg(null);
    try {
      await resetBuiltInSignSetting('fsl', editingEntry.id);
      await refreshBuiltInSignSettings();
      setEditingEntry(null);
      setStatusMsg({ text: `Reset "${editingEntry.filipino}" to default.`, tone: 'ok' });
    } catch (err) {
      setStatusMsg({
        text: err instanceof Error ? err.message : 'Could not reset sign.',
        tone: 'err',
      });
    } finally {
      setBusyKey(null);
    }
  };

  const inputStyle = [
    styles.input,
    { color: theme.text, borderColor: theme.border, backgroundColor: theme.card },
  ];

  const editingRow = editingEntry
    ? rows.find((r) => r.entry.id === editingEntry.id) ?? null
    : null;

  return (
    <View style={styles.root}>
      {statusMsg && (
        <AdminBanner
          tone={statusMsg.tone}
          text={statusMsg.text}
          onDismiss={() => setStatusMsg(null)}
        />
      )}

      {editingEntry && (
        <AdminEditorSheet
          title={`Edit "${editingEntry.filipino}"`}
          subtitle={`ID: ${editingEntry.id} · ${editingRow?.aiBadge ?? 'Reference'}`}
          badge={{ label: 'Built-in override', tone: 'indigo' }}
          onClose={() => setEditingEntry(null)}>
          <View style={isWide ? styles.twoCol : styles.stackGap}>
            <AdminField label="Filipino label" style={isWide ? styles.flexOne : undefined}>
              <TextInput
                value={editFilipino}
                onChangeText={setEditFilipino}
                placeholder={editingEntry.filipino}
                placeholderTextColor={theme.textSecondary}
                style={inputStyle}
              />
            </AdminField>

            <AdminField label="English label" style={isWide ? styles.flexOne : undefined}>
              <TextInput
                value={editEnglish}
                onChangeText={setEditEnglish}
                placeholder={editingEntry.english}
                placeholderTextColor={theme.textSecondary}
                style={inputStyle}
              />
            </AdminField>
          </View>

          <View style={isWide ? styles.twoCol : styles.stackGap}>
            <AdminField label="Gloss" style={isWide ? styles.flexOne : undefined}>
              <TextInput
                value={editGloss}
                onChangeText={setEditGloss}
                autoCapitalize="characters"
                placeholder={editingEntry.gloss}
                placeholderTextColor={theme.textSecondary}
                style={inputStyle}
              />
            </AdminField>

            <AdminField
              label="Demo / tutorial URL"
              hint="Optional"
              style={isWide ? styles.flexOne : undefined}>
              <TextInput
                value={editMediaUrl}
                onChangeText={setEditMediaUrl}
                autoCapitalize="none"
                placeholder="https://youtube.com/watch?v=..."
                placeholderTextColor={theme.textSecondary}
                style={inputStyle}
              />
            </AdminField>
          </View>

          <AdminField label="Instructions">
            <TextInput
              value={editInstructions}
              onChangeText={setEditInstructions}
              multiline
              placeholder={editingEntry.instructions}
              placeholderTextColor={theme.textSecondary}
              style={[inputStyle, { minHeight: 72 }]}
            />
          </AdminField>

          <View style={[styles.switchBox, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <View style={styles.switchRow}>
              <Text style={[styles.switchLabel, { color: theme.text }]}>
                Enabled across Camera, Guide &amp; Translator
              </Text>
              <Switch
                value={editEnabled}
                onValueChange={setEditEnabled}
                trackColor={{ false: theme.border, true: Palette.primary }}
              />
            </View>
          </View>

          <AdminActionFooter
            onCancel={() => setEditingEntry(null)}
            saveLabel={busyKey === editingEntry.id ? 'Saving…' : 'Save changes'}
            onSave={handleSaveEdit}
            disabled={busyKey === editingEntry.id}
          />

          {(editingRow?.customized || !editingRow?.enabled) && (
            <ChunkyButton
              title="Reset to built-in default"
              variant="outline"
              compact
              fullWidth
              icon="refresh-outline"
              disabled={busyKey === editingEntry.id}
              onPress={handleResetDefault}
            />
          )}
        </AdminEditorSheet>
      )}

      <AdminStatStrip
        items={[
          { label: 'Active', value: counts.active, tone: 'success' },
          { label: 'Disabled', value: counts.disabled, tone: 'warning' },
          { label: 'Customized', value: counts.customized, tone: 'indigo' },
          { label: 'Trained AI', value: counts.trained, tone: 'info' },
        ]}
      />

      <Card style={styles.listCard}>
        <View style={styles.rowBetween}>
          <View style={styles.flexOne}>
            <Text style={[styles.heading, { color: theme.text }]}>Pre-built FSL signs</Text>
            <Text style={[styles.sub, { color: theme.textSecondary }]}>
              {counts.active} / {counts.total} active across Camera, Sign Guide &amp; Translator
            </Text>
          </View>
          <View style={styles.headerActions}>
            {counts.disabled > 0 && !selectMode && (
              <ChunkyButton
                title={busyKey === 'enable-all' ? 'Enabling…' : 'Enable all'}
                variant="outline"
                compact
                disabled={busyKey === 'enable-all'}
                onPress={handleEnableAll}
              />
            )}
            {filteredRows.length > 0 && (
              <AdminBulkTrigger
                active={selectMode}
                onPress={() => {
                  setSelectMode((m) => !m);
                  setSelectedIds([]);
                }}
              />
            )}
          </View>
        </View>

        <AdminSearchBar
          value={search}
          onChangeText={setSearch}
          placeholder="Search Filipino, English, gloss, or ID…"
          resultCountLabel={`${filteredRows.length}/${counts.total}`}
        />

        <AdminSegmentedFilter
          value={statusFilter}
          onChange={setStatusFilter}
          options={[
            { id: 'all', label: 'All', count: counts.total },
            { id: 'active', label: 'Active', count: counts.active },
            { id: 'disabled', label: 'Disabled', count: counts.disabled },
            { id: 'customized', label: 'Customized', count: counts.customized },
          ]}
        />

        <View style={styles.chipRow}>
          {(
            [
              { id: 'all', label: 'All groups' },
              { id: 'words', label: 'Words' },
              { id: 'alphabet', label: 'Alphabet' },
              { id: 'numbers', label: 'Numbers' },
            ] as const
          ).map((g) => (
            <Chip
              key={g.id}
              label={g.label}
              active={groupFilter === g.id}
              color={Palette.secondary}
              onPress={() => setGroupFilter(g.id)}
            />
          ))}
        </View>

        <AdminBulkBar
          active={selectMode}
          selectedCount={selectedIds.length}
          totalCount={filteredRows.length}
          busy={busyKey === 'bulk'}
          enableLabel="Enable"
          disableLabel="Disable"
          onSelectAll={() => setSelectedIds(filteredRows.map((r) => r.entry.id))}
          onClear={() => setSelectedIds([])}
          onBulkEnable={() => handleBulkToggle(true)}
          onBulkDisable={() => handleBulkToggle(false)}
        />

        {filteredRows.length === 0 ? (
          <Text style={[styles.emptyText, { color: theme.textSecondary }]}>
            No pre-built signs match these filters.
          </Text>
        ) : (
          filteredRows.map((row) => {
            const checked = selectedIds.includes(row.entry.id);
            const isDyn = row.entry.motion === 'dynamic';
            return (
              <View
                key={row.entry.id}
                style={[styles.itemRowWrap, { borderTopColor: theme.border }]}>
                <View style={styles.rowTop}>
                  {selectMode && (
                    <BulkCheckbox
                      checked={checked}
                      onPress={() => toggleSelectId(row.entry.id)}
                      label={`Select ${row.displayFilipino}`}
                    />
                  )}
                  <View
                    style={[
                      styles.leadingIconBox,
                      { backgroundColor: isDyn ? theme.blueSoft : theme.greenSoft },
                    ]}>
                    <Ionicons
                      name={isDyn ? 'pulse-outline' : 'hand-left-outline'}
                      size={17}
                      color={isDyn ? theme.accentBlue : theme.accentGreen}
                    />
                  </View>
                  <Pressable
                    disabled={!selectMode}
                    onPress={() => toggleSelectId(row.entry.id)}
                    style={styles.flexOne}>
                    <View style={styles.titleRow}>
                      <Text style={[styles.listTitle, { color: theme.text }]} numberOfLines={1}>
                        {row.displayFilipino}
                      </Text>
                      <StatusBadge
                        label={row.enabled ? 'Active' : 'Off'}
                        tone={row.enabled ? 'success' : 'warning'}
                      />
                      {row.customized && <StatusBadge label="Customized" tone="indigo" />}
                    </View>
                    {!isCompactRow && (
                      <Text style={[styles.listSub, { color: theme.textSecondary }]} numberOfLines={1}>
                        {row.displayGloss} · {row.displayEnglish} ·{' '}
                        {isDyn ? 'Motion' : 'Static'} · {row.aiBadge}
                      </Text>
                    )}
                  </Pressable>
                  {!selectMode && !isCompactRow && (
                    <View style={styles.rowControls}>
                      <Switch
                        value={row.enabled}
                        disabled={busyKey === row.entry.id}
                        onValueChange={(next) => handleToggleEnabled(row, next)}
                        trackColor={{ false: theme.border, true: Palette.primary }}
                      />
                      <IconButton
                        icon="create-outline"
                        label={`Edit ${row.displayFilipino}`}
                        tone="info"
                        shape="rounded"
                        size={38}
                        onPress={() => openEditor(row)}
                      />
                    </View>
                  )}
                  {!selectMode && isCompactRow && (
                    <Switch
                      value={row.enabled}
                      disabled={busyKey === row.entry.id}
                      onValueChange={(next) => handleToggleEnabled(row, next)}
                      trackColor={{ false: theme.border, true: Palette.primary }}
                    />
                  )}
                </View>

                {!selectMode && isCompactRow && (
                  <View style={styles.rowBottomMobile}>
                    <Text
                      style={[styles.listSub, styles.flexOne, { color: theme.textSecondary }]}
                      numberOfLines={1}>
                      {row.displayGloss} · {row.displayEnglish} · {row.aiBadge}
                    </Text>
                    <IconButton
                      icon="create-outline"
                      label={`Edit ${row.displayFilipino}`}
                      tone="info"
                      shape="rounded"
                      size={38}
                      onPress={() => openEditor(row)}
                    />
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
  flexOne: { flex: 1, minWidth: 0 },
  stackGap: { gap: Spacing.md },
  twoCol: { flexDirection: 'row', gap: Spacing.sm },
  listCard: { gap: Spacing.md },
  rowBetween: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
    flexWrap: 'wrap',
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs + 2,
    flexWrap: 'wrap',
    maxWidth: '100%',
    flexShrink: 1,
    minWidth: 0,
  },
  heading: { fontSize: 16.5, fontWeight: '800', letterSpacing: -0.2 },
  sub: { fontSize: 12, marginTop: 2, fontVariant: ['tabular-nums'] },
  input: {
    borderWidth: 1,
    borderRadius: Radius.md,
    minHeight: 46,
    paddingHorizontal: Spacing.md,
    paddingVertical: 10,
    fontSize: 14.5,
    fontWeight: '600',
  },
  switchBox: {
    borderWidth: 1,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.md,
    minHeight: 46,
  },
  switchLabel: { flex: 1, fontSize: 14, fontWeight: '700' },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs + 2 },
  itemRowWrap: {
    paddingTop: Spacing.md,
    borderTopWidth: 1,
    gap: Spacing.xs + 2,
  },
  rowTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    minHeight: 44,
  },
  rowBottomMobile: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  rowControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs + 2,
  },
  leadingIconBox: {
    width: 36,
    height: 36,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  listTitle: { fontSize: 14.5, fontWeight: '700', flexShrink: 1 },
  listSub: { fontSize: 12, marginTop: 2 },
  emptyText: { fontSize: 13, textAlign: 'center', paddingVertical: Spacing.lg },
});
