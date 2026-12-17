import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { ChunkyButton } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export interface AdminBulkTriggerProps {
  active: boolean;
  onPress: () => void;
  disabled?: boolean;
}

export function AdminBulkTrigger({ active, onPress, disabled }: AdminBulkTriggerProps) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.triggerBtn,
        {
          borderColor: active ? theme.tint : theme.border,
          backgroundColor: active ? theme.greenSoft : theme.card,
          opacity: disabled ? 0.5 : pressed ? 0.8 : 1,
        },
      ]}>
      <Ionicons
        name={active ? 'checkmark-done-outline' : 'checkbox-outline'}
        size={16}
        color={active ? theme.accentGreen : theme.text}
      />
      <Text
        style={[
          styles.triggerText,
          { color: active ? theme.accentGreen : theme.text },
        ]}>
        {active ? 'Done' : 'Select'}
      </Text>
    </Pressable>
  );
}

export interface AdminBulkBarProps {
  active: boolean;
  selectedCount: number;
  totalCount: number;
  busy?: boolean;
  enableLabel?: string;
  disableLabel?: string;
  onSelectAll: () => void;
  onClear: () => void;
  onBulkEnable: () => void;
  onBulkDisable: () => void;
}

export function AdminBulkBar({
  active,
  selectedCount,
  totalCount,
  busy = false,
  enableLabel = 'Show selected',
  disableLabel = 'Hide selected',
  onSelectAll,
  onClear,
  onBulkEnable,
  onBulkDisable,
}: AdminBulkBarProps) {
  const theme = useTheme();
  if (!active) return null;

  const allSelected = totalCount > 0 && selectedCount >= totalCount;

  const hasSelection = selectedCount > 0;

  return (
    <View
      style={[
        styles.barWrap,
        {
          backgroundColor: hasSelection ? theme.greenSoft : theme.muted,
          borderColor: hasSelection ? theme.tint : theme.border,
        },
      ]}>
      <View style={styles.barTop}>
        <Text style={[styles.countText, { color: theme.text }]}>
          {selectedCount} of {totalCount} selected
        </Text>
        <View style={styles.barLinks}>
          {!allSelected && totalCount > 0 && (
            <Pressable
              accessibilityRole="button"
              onPress={onSelectAll}
              disabled={busy}
              style={({ pressed }) => [styles.linkBtn, { opacity: pressed ? 0.7 : 1 }]}>
              <Text style={[styles.linkText, { color: theme.tint }]}>
                Select all ({totalCount})
              </Text>
            </Pressable>
          )}
          {selectedCount > 0 && (
            <Pressable
              accessibilityRole="button"
              onPress={onClear}
              disabled={busy}
              style={({ pressed }) => [styles.linkBtn, { opacity: pressed ? 0.7 : 1 }]}>
              <Text style={[styles.linkText, { color: theme.textSecondary }]}>Clear</Text>
            </Pressable>
          )}
        </View>
      </View>

      {selectedCount > 0 && (
        <View style={styles.actionRow}>
          <ChunkyButton
            title={busy ? 'Updating…' : `${enableLabel} (${selectedCount})`}
            variant="green"
            compact
            icon="eye-outline"
            disabled={busy}
            onPress={onBulkEnable}
            style={{ flexGrow: 1, flexBasis: 130 }}
          />
          <ChunkyButton
            title={busy ? 'Updating…' : `${disableLabel} (${selectedCount})`}
            variant="outline"
            compact
            icon="eye-off-outline"
            disabled={busy}
            onPress={onBulkDisable}
            style={{ flexGrow: 1, flexBasis: 130 }}
          />
        </View>
      )}
    </View>
  );
}

export interface BulkCheckboxProps {
  checked: boolean;
  onPress: () => void;
  label?: string;
}

export function BulkCheckbox({ checked, onPress, label }: BulkCheckboxProps) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      accessibilityLabel={label || (checked ? 'Deselect item' : 'Select item')}
      onPress={onPress}
      style={styles.checkboxBtn}>
      <Ionicons
        name={checked ? 'checkbox' : 'square-outline'}
        size={22}
        color={checked ? theme.tint : theme.textSecondary}
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  triggerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 40,
    maxWidth: '100%',
    flexShrink: 1,
    borderWidth: 1,
    borderRadius: Radius.md,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  triggerText: {
    fontSize: 13.5,
    fontWeight: '700',
  },
  barWrap: {
    borderWidth: 1,
    borderRadius: Radius.md,
    padding: Spacing.sm + 2,
    gap: Spacing.sm,
  },
  barTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
    flexWrap: 'wrap',
  },
  countText: {
    fontSize: 13,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  barLinks: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  linkBtn: {
    minHeight: 36,
    justifyContent: 'center',
    paddingHorizontal: 8,
    borderRadius: Radius.sm,
  },
  linkText: {
    fontSize: 12.5,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  actionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  checkboxBtn: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
