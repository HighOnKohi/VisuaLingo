import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Pressable, StyleSheet, Text, TextInput, View, type StyleProp, type ViewStyle } from 'react-native';

import { ChunkyButton, StatusBadge, type BadgeTone } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export function AdminBanner({
  tone,
  text,
  onDismiss,
}: {
  tone: 'ok' | 'err' | 'info';
  text: string;
  onDismiss?: () => void;
}) {
  const theme = useTheme();
  const palette =
    tone === 'ok'
      ? { bg: theme.greenSoft, border: theme.tint, fg: theme.accentGreen, icon: 'checkmark-circle-outline' as const }
      : tone === 'err'
        ? { bg: theme.redSoft, border: theme.accentRed, fg: theme.accentRed, icon: 'alert-circle-outline' as const }
        : { bg: theme.blueSoft, border: theme.accentBlue, fg: theme.accentBlue, icon: 'information-circle-outline' as const };

  return (
    <View
      style={[
        styles.banner,
        { backgroundColor: palette.bg, borderColor: palette.border },
      ]}>
      <Ionicons name={palette.icon} size={18} color={palette.fg} style={styles.bannerIcon} />
      <Text style={[styles.bannerText, { color: palette.fg }]}>{text}</Text>
      {onDismiss && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Dismiss message"
          hitSlop={6}
          onPress={onDismiss}
          style={({ pressed }) => [styles.bannerClose, { opacity: pressed ? 0.65 : 1 }]}>
          <Ionicons name="close" size={16} color={palette.fg} />
        </Pressable>
      )}
    </View>
  );
}

export function AdminSearchBar({
  value,
  onChangeText,
  placeholder,
  resultCountLabel,
}: {
  value: string;
  onChangeText: (next: string) => void;
  placeholder: string;
  resultCountLabel?: string;
}) {
  const theme = useTheme();
  return (
    <View
      style={[
        styles.searchBox,
        { backgroundColor: theme.muted, borderColor: theme.border },
      ]}>
      <Ionicons name="search" size={17} color={theme.textSecondary} />
      <TextInput
        value={value}
        onChangeText={onChangeText}
        autoCapitalize="none"
        placeholder={placeholder}
        placeholderTextColor={theme.textSecondary}
        style={[styles.searchInput, { color: theme.text }]}
      />
      {resultCountLabel ? (
        <View style={[styles.countPill, { backgroundColor: theme.card, borderColor: theme.border }]}>
          <Text style={[styles.countPillText, { color: theme.textSecondary }]}>
            {resultCountLabel}
          </Text>
        </View>
      ) : null}
      {value.length > 0 && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Clear search"
          hitSlop={8}
          onPress={() => onChangeText('')}
          style={({ pressed }) => [styles.clearBtn, { opacity: pressed ? 0.65 : 1 }]}>
          <Ionicons name="close-circle" size={18} color={theme.textSecondary} />
        </Pressable>
      )}
    </View>
  );
}

export interface SegmentedOption<T extends string> {
  id: T;
  label: string;
  count?: number;
  icon?: keyof typeof Ionicons.glyphMap;
}

export function AdminSegmentedFilter<T extends string>({
  options,
  value,
  onChange,
  style,
}: {
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (next: T) => void;
  style?: StyleProp<ViewStyle>;
}) {
  const theme = useTheme();
  return (
    <View
      style={[
        styles.segTrack,
        { backgroundColor: theme.muted, borderColor: theme.border },
        style,
      ]}>
      {options.map((opt) => {
        const active = opt.id === value;
        return (
          <Pressable
            key={opt.id}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            onPress={() => onChange(opt.id)}
            style={({ pressed }) => [
              styles.segBtn,
              active && {
                backgroundColor: theme.card,
                borderColor: theme.border,
              },
              !active && pressed && { opacity: 0.72 },
            ]}>
            {opt.icon ? (
              <Ionicons
                name={opt.icon}
                size={14}
                color={active ? theme.tint : theme.textSecondary}
              />
            ) : null}
            <Text
              numberOfLines={1}
              style={[
                styles.segText,
                { color: active ? theme.text : theme.textSecondary },
              ]}>
              {opt.label}
            </Text>
            {opt.count !== undefined ? (
              <Text
                style={[
                  styles.segCount,
                  {
                    color: active ? theme.tint : theme.textSecondary,
                    backgroundColor: active ? theme.greenSoft : 'transparent',
                  },
                ]}>
                {opt.count}
              </Text>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}

export interface StatStripItem {
  label: string;
  value: number | string;
  tone?: 'neutral' | 'success' | 'warning' | 'info' | 'indigo';
}

export function AdminStatStrip({ items }: { items: readonly StatStripItem[] }) {
  const theme = useTheme();
  return (
    <View
      style={[
        styles.statStrip,
        { backgroundColor: theme.elevated, borderColor: theme.border },
      ]}>
      {items.map((item, idx) => {
        const dotColor =
          item.tone === 'success'
            ? theme.accentGreen
            : item.tone === 'warning'
              ? theme.accentOrange
              : item.tone === 'info'
                ? theme.accentBlue
                : item.tone === 'indigo'
                  ? theme.accentPurple
                  : theme.textSecondary;
        return (
          <View
            key={item.label}
            style={[
              styles.statCell,
              idx > 0 && { borderLeftColor: theme.border, borderLeftWidth: 1 },
            ]}>
            <View style={styles.statValueRow}>
              <View style={[styles.statDot, { backgroundColor: dotColor }]} />
              <Text style={[styles.statValue, { color: theme.text }]}>{item.value}</Text>
            </View>
            <Text style={[styles.statLabel, { color: theme.textSecondary }]} numberOfLines={1}>
              {item.label}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

export function AdminEditorSheet({
  title,
  subtitle,
  badge,
  onClose,
  leading,
  children,
}: {
  title: string;
  subtitle?: string;
  badge?: { label: string; tone?: BadgeTone };
  onClose?: () => void;
  leading?: React.ReactNode;
  children: React.ReactNode;
}) {
  const theme = useTheme();
  return (
    <View
      style={[
        styles.sheet,
        { backgroundColor: theme.elevated, borderColor: theme.border },
      ]}>
      <View style={[styles.sheetHeader, { borderBottomColor: theme.border }]}>
        {leading}
        <View style={styles.sheetHeaderCopy}>
          <View style={styles.sheetTitleRow}>
            <Text style={[styles.sheetTitle, { color: theme.text }]} numberOfLines={1}>
              {title}
            </Text>
            {badge ? <StatusBadge label={badge.label} tone={badge.tone ?? 'info'} /> : null}
          </View>
          {subtitle ? (
            <Text style={[styles.sheetSub, { color: theme.textSecondary }]}>{subtitle}</Text>
          ) : null}
        </View>
        {onClose && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close editor"
            hitSlop={6}
            onPress={onClose}
            style={({ pressed }) => [
              styles.sheetCloseBtn,
              { backgroundColor: theme.card, borderColor: theme.border, opacity: pressed ? 0.7 : 1 },
            ]}>
            <Ionicons name="close" size={17} color={theme.text} />
          </Pressable>
        )}
      </View>
      <View style={styles.sheetBody}>{children}</View>
    </View>
  );
}

export function AdminField({
  label,
  required,
  hint,
  children,
  style,
}: {
  label: string;
  required?: boolean;
  hint?: string;
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const theme = useTheme();
  return (
    <View style={[styles.field, style]}>
      <View style={styles.fieldLabelRow}>
        <Text style={[styles.fieldLabel, { color: theme.textSecondary }]}>
          {label}
          {required ? (
            <Text style={{ color: theme.accentRed }}> *</Text>
          ) : null}
        </Text>
        {hint ? (
          <Text style={[styles.fieldHint, { color: theme.textSecondary }]} numberOfLines={1}>
            {hint}
          </Text>
        ) : null}
      </View>
      {children}
    </View>
  );
}

export function AdminActionFooter({
  cancelLabel = 'Cancel',
  onCancel,
  saveLabel,
  onSave,
  disabled,
  saveIcon,
}: {
  cancelLabel?: string;
  onCancel: () => void;
  saveLabel: string;
  onSave: () => void;
  disabled?: boolean;
  saveIcon?: keyof typeof Ionicons.glyphMap;
}) {
  return (
    <View style={styles.footerRow}>
      <ChunkyButton
        title={cancelLabel}
        variant="outline"
        compact
        disabled={disabled}
        onPress={onCancel}
        style={{ flexGrow: 1, flexBasis: 110 }}
      />
      <ChunkyButton
        title={saveLabel}
        variant="green"
        compact
        icon={saveIcon}
        disabled={disabled}
        onPress={onSave}
        style={{ flexGrow: 1.4, flexBasis: 140 }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    borderWidth: 1,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm + 2,
  },
  bannerIcon: { flexShrink: 0 },
  bannerText: {
    flex: 1,
    fontSize: 13.5,
    fontWeight: '700',
    lineHeight: 19,
  },
  bannerClose: {
    width: 28,
    height: 28,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    minHeight: 44,
    borderWidth: 1,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
  },
  searchInput: {
    flex: 1,
    minWidth: 0,
    fontSize: 14,
    fontWeight: '600',
    paddingVertical: 8,
  },
  countPill: {
    borderWidth: 1,
    borderRadius: Radius.pill,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  countPillText: {
    fontSize: 11.5,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  clearBtn: {
    width: 30,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segTrack: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    padding: 4,
    borderRadius: Radius.md,
    borderWidth: 1,
    gap: 4,
  },
  segBtn: {
    flexGrow: 1,
    minWidth: 0,
    maxWidth: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    minHeight: 36,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: Radius.sm + 1,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  segText: {
    fontSize: 12.5,
    fontWeight: '700',
    flexShrink: 1,
  },
  segCount: {
    fontSize: 11,
    fontWeight: '700',
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: Radius.pill,
    overflow: 'hidden',
    fontVariant: ['tabular-nums'],
  },
  statStrip: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    borderWidth: 1,
    borderRadius: Radius.md,
    overflow: 'hidden',
  },
  statCell: {
    flex: 1,
    minWidth: 74,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm + 2,
    gap: 2,
  },
  statValueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  statDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  statValue: {
    fontSize: 16,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  statLabel: {
    fontSize: 11,
    fontWeight: '600',
  },
  sheet: {
    borderWidth: 1,
    borderRadius: Radius.lg,
    overflow: 'hidden',
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingHorizontal: Spacing.md + 2,
    paddingVertical: Spacing.sm + 4,
    borderBottomWidth: 1,
  },
  sheetHeaderCopy: { flex: 1, minWidth: 0, gap: 2 },
  sheetTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    flexWrap: 'wrap',
  },
  sheetTitle: { fontSize: 15.5, fontWeight: '800', letterSpacing: -0.2 },
  sheetSub: { fontSize: 12, lineHeight: 16 },
  sheetCloseBtn: {
    width: 34,
    height: 34,
    borderRadius: Radius.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetBody: {
    padding: Spacing.md + 2,
    gap: Spacing.md,
  },
  field: { gap: 6 },
  fieldLabelRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  fieldLabel: {
    fontSize: 12.5,
    fontWeight: '700',
  },
  fieldHint: {
    fontSize: 11,
    fontWeight: '600',
  },
  footerRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: Spacing.sm,
    marginTop: 2,
  },
});
