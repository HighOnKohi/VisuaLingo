import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import React from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { MaxContentWidth, Palette, Radius, Spacing } from '@/constants/theme';
import { LANGUAGES } from '@/content/curriculum';
import { useTheme } from '@/hooks/use-theme';
import { effectiveStreak } from '@/lib/dates';
import type { SignLanguage, Stats } from '@/lib/types';

const LOGO_SOURCE = require('@/assets/images/logo.png');

export function BrandLogo({ size = 32 }: { size?: number }) {
  return (
    <Image
      source={LOGO_SOURCE}
      style={{ width: size, height: size }}
      contentFit="contain"
      accessibilityLabel="VisuaLingo logo"
    />
  );
}

type ButtonVariant = 'green' | 'blue' | 'orange' | 'red' | 'purple' | 'outline';

const VARIANT_STYLES: Record<ButtonVariant, { bg: string; border: string; text: string }> = {
  green: { bg: Palette.green, border: Palette.greenDark, text: '#FFFFFF' },
  blue: { bg: Palette.blue, border: Palette.blueDark, text: '#FFFFFF' },
  orange: { bg: Palette.orange, border: Palette.orangeDark, text: '#FFFFFF' },
  red: { bg: Palette.red, border: Palette.redDark, text: '#FFFFFF' },
  purple: { bg: Palette.purple, border: Palette.purpleDark, text: '#FFFFFF' },
  outline: { bg: 'transparent', border: '#D4D4D4', text: '#3C3C3C' },
};

export function ChunkyButton({
  title,
  onPress,
  variant = 'green',
  icon,
  disabled = false,
  compact = false,
  style,
}: {
  title: string;
  onPress?: () => void;
  variant?: ButtonVariant;
  icon?: keyof typeof Ionicons.glyphMap;
  disabled?: boolean;
  compact?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const theme = useTheme();
  const v = VARIANT_STYLES[variant];
  const isOutline = variant === 'outline';

  return (
    <Pressable
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.btn,
        compact && styles.btnCompact,
        {
          backgroundColor: isOutline ? theme.card : v.bg,
          borderColor: isOutline ? theme.border : v.border,
          borderWidth: isOutline ? 2 : 0,
          borderBottomWidth: pressed ? 2 : 4,
          transform: [{ translateY: pressed ? 2 : 0 }],
          opacity: disabled ? 0.5 : 1,
        },
        style,
      ]}>
      {icon && (
        <Ionicons
          name={icon}
          size={compact ? 16 : 19}
          color={isOutline ? theme.text : v.text}
        />
      )}
      <Text
        style={[
          styles.btnText,
          compact && styles.btnTextCompact,
          { color: isOutline ? theme.text : v.text },
        ]}>
        {title}
      </Text>
    </Pressable>
  );
}

export function Card({
  children,
  style,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const theme = useTheme();
  return (
    <View
      style={[
        styles.card,
        { backgroundColor: theme.card, borderColor: theme.border },
        style,
      ]}>
      {children}
    </View>
  );
}

export function Centered({
  children,
  style,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  return <View style={[styles.centered, style]}>{children}</View>;
}

export function ProgressBar({
  progress,
  color = Palette.green,
  height = 12,
}: {
  progress: number;
  color?: string;
  height?: number;
}) {
  const theme = useTheme();
  const pct = Math.max(0, Math.min(1, progress));
  return (
    <View style={[styles.barTrack, { height, backgroundColor: theme.muted }]}>
      <View
        style={[
          styles.barFill,
          { width: `${Math.round(pct * 100)}%`, backgroundColor: color },
        ]}
      />
    </View>
  );
}

export function Chip({
  label,
  active,
  color = Palette.blue,
  icon,
  onPress,
}: {
  label: string;
  active: boolean;
  color?: string;
  icon?: keyof typeof Ionicons.glyphMap;
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      style={[
        styles.chip,
        {
          backgroundColor: active ? color : theme.card,
          borderColor: active ? color : theme.border,
        },
      ]}>
      {icon && (
        <Ionicons name={icon} size={14} color={active ? '#FFFFFF' : theme.textSecondary} />
      )}
      <Text
        style={[
          styles.chipText,
          { color: active ? '#FFFFFF' : theme.text },
        ]}>
        {label}
      </Text>
    </Pressable>
  );
}

export function TopStatsBar({
  language,
  stats,
  onLanguagePress,
}: {
  language: SignLanguage;
  stats: Stats;
  onLanguagePress?: () => void;
}) {
  const theme = useTheme();
  const streak = effectiveStreak(stats.current_streak, stats.last_active_date);
  const langInfo = LANGUAGES[language];

  return (
    <View style={[styles.statsBar, { borderBottomColor: theme.border, backgroundColor: theme.background }]}>
      <Centered style={styles.statsBarInner}>
        <View style={styles.brandLeft}>
          <BrandLogo size={32} />
          <Pressable
            onPress={onLanguagePress}
            style={[styles.langPill, { backgroundColor: theme.muted, borderColor: theme.border }]}>
            <Text style={styles.langFlag}>{langInfo.flag}</Text>
            <Text style={[styles.langCode, { color: theme.text }]}>{langInfo.short}</Text>
            <Ionicons name="chevron-down" size={14} color={theme.textSecondary} />
          </Pressable>
        </View>

        <View style={styles.statGroup}>
          <View style={styles.statItem}>
            <Ionicons
              name="flame"
              size={20}
              color={streak > 0 ? Palette.orange : Palette.gray}
            />
            <Text style={[styles.statVal, { color: streak > 0 ? Palette.orange : theme.textSecondary }]}>
              {streak}
            </Text>
          </View>
          <View style={styles.statItem}>
            <Ionicons name="flash" size={20} color={Palette.yellow} />
            <Text style={[styles.statVal, { color: Palette.orangeDark }]}>{stats.xp}</Text>
          </View>
        </View>
      </Centered>
    </View>
  );
}

const styles = StyleSheet.create({
  btn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.sm,
    paddingVertical: 14,
    paddingHorizontal: Spacing.xl,
    borderRadius: Radius.lg,
  },
  btnCompact: {
    paddingVertical: 9,
    paddingHorizontal: Spacing.lg,
    borderRadius: Radius.md,
  },
  btnText: {
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  btnTextCompact: {
    fontSize: 13,
  },
  card: {
    borderRadius: Radius.lg,
    borderWidth: 2,
    padding: Spacing.lg,
  },
  centered: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  barTrack: {
    width: '100%',
    borderRadius: Radius.pill,
    overflow: 'hidden',
  },
  barFill: {
    height: '100%',
    borderRadius: Radius.pill,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: Radius.pill,
    borderWidth: 2,
  },
  chipText: {
    fontSize: 13,
    fontWeight: '700',
  },
  statsBar: {
    borderBottomWidth: 2,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.sm,
  },
  statsBarInner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  brandLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  langPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: Radius.pill,
    borderWidth: 1.5,
  },
  langFlag: { fontSize: 16 },
  langCode: { fontSize: 13, fontWeight: '800' },
  statGroup: { flexDirection: 'row', alignItems: 'center', gap: Spacing.lg },
  statItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  statVal: { fontSize: 15, fontWeight: '800' },
});
