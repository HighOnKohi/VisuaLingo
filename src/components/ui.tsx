import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import React from 'react';
import {
  Platform,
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
  outline: { bg: 'transparent', border: '#D4D4D4', text: '#1B2933' },
};

export function ChunkyButton({
  title,
  onPress,
  variant = 'green',
  icon,
  disabled = false,
  compact = false,
  fullWidth = false,
  style,
}: {
  title: string;
  onPress?: () => void;
  variant?: ButtonVariant;
  icon?: keyof typeof Ionicons.glyphMap;
  disabled?: boolean;
  compact?: boolean;
  fullWidth?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const theme = useTheme();
  const v = VARIANT_STYLES[variant];
  const isOutline = variant === 'outline';

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      disabled={disabled}
      hitSlop={4}
      onPress={onPress}
      style={({ pressed }) => [
        styles.btn,
        compact && styles.btnCompact,
        fullWidth && styles.btnFullWidth,
        {
          backgroundColor: isOutline ? theme.card : v.bg,
          borderColor: isOutline ? theme.border : v.border,
          borderWidth: isOutline ? 1.5 : 0,
          borderBottomWidth: pressed ? 2 : 4,
          transform: [{ translateY: pressed ? 2 : 0 }],
          opacity: disabled ? 0.48 : 1,
        },
        style,
      ]}>
      {icon && (
        <Ionicons
          name={icon}
          size={compact ? 17 : 20}
          color={isOutline ? theme.text : v.text}
        />
      )}
      <Text
        numberOfLines={1}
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
        {
          backgroundColor: theme.card,
          borderColor: theme.border,
        },
        !theme.isDark && styles.cardLightShadow,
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
  height = 10,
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
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      hitSlop={3}
      onPress={onPress}
      style={({ pressed }) => [
        styles.chip,
        {
          backgroundColor: active ? color : theme.muted,
          borderColor: active ? color : theme.border,
          opacity: pressed ? 0.86 : 1,
          transform: [{ scale: pressed ? 0.98 : 1 }],
        },
      ]}>
      {icon && (
        <Ionicons name={icon} size={15} color={active ? '#FFFFFF' : theme.textSecondary} />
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
}: {
  language: SignLanguage;
  stats: Stats;
}) {
  const theme = useTheme();
  const streak = effectiveStreak(stats.current_streak, stats.last_active_date);
  const langInfo = LANGUAGES[language];

  return (
    <View
      style={[
        styles.statsBar,
        { borderBottomColor: theme.border, backgroundColor: theme.background },
      ]}>
      <Centered style={styles.statsBarInner}>
        <View style={styles.brandLeft}>
          <BrandLogo size={34} />
          <View
            style={[
              styles.langPill,
              { backgroundColor: theme.muted, borderColor: theme.border },
            ]}>
            <Text style={styles.langFlag}>{langInfo.flag}</Text>
            <Text style={[styles.langCode, { color: theme.text }]}>{langInfo.short}</Text>
          </View>
        </View>

        <View style={styles.statGroup}>
          <View
            style={[
              styles.statPill,
              {
                backgroundColor: streak > 0 ? theme.orangeSoft : theme.muted,
                borderColor: streak > 0 ? 'transparent' : theme.border,
              },
            ]}>
            <Ionicons
              name="flame"
              size={18}
              color={streak > 0 ? theme.accentOrange : theme.textSecondary}
            />
            <Text
              style={[
                styles.statVal,
                { color: streak > 0 ? theme.accentOrange : theme.textSecondary },
              ]}>
              {streak}
            </Text>
          </View>
          <View
            style={[
              styles.statPill,
              { backgroundColor: theme.greenSoft, borderColor: 'transparent' },
            ]}>
            <Ionicons name="flash" size={17} color={theme.accentGreen} />
            <Text style={[styles.statVal, { color: theme.accentGreen }]}>{stats.xp}</Text>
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
    minHeight: 50,
    paddingVertical: 13,
    paddingHorizontal: Spacing.xl,
    borderRadius: Radius.lg,
  },
  btnCompact: {
    minHeight: 44,
    paddingVertical: 10,
    paddingHorizontal: Spacing.lg,
    borderRadius: Radius.md,
  },
  btnFullWidth: {
    width: '100%',
  },
  btnText: {
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: 0.3,
    textTransform: 'uppercase',
    flexShrink: 1,
  },
  btnTextCompact: {
    fontSize: 13,
    letterSpacing: 0.25,
  },
  card: {
    borderRadius: Radius.xl,
    borderWidth: 1.5,
    padding: Spacing.lg,
  },
  cardLightShadow: Platform.select({
    ios: {
      shadowColor: '#0E171D',
      shadowOpacity: 0.05,
      shadowRadius: 10,
      shadowOffset: { width: 0, height: 3 },
    },
    android: { elevation: 2 },
    default: {
      boxShadow: '0 2px 12px rgba(14, 23, 29, 0.05)',
    },
  }) as ViewStyle,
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
    justifyContent: 'center',
    gap: 6,
    minHeight: 42,
    paddingHorizontal: 15,
    paddingVertical: 9,
    borderRadius: Radius.pill,
    borderWidth: 1.5,
  },
  chipText: {
    fontSize: 13,
    fontWeight: '700',
  },
  statsBar: {
    borderBottomWidth: 1,
    paddingHorizontal: Spacing.lg,
    paddingVertical: 10,
  },
  statsBarInner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 38,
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
    borderWidth: 1,
  },
  langFlag: { fontSize: 15 },
  langCode: { fontSize: 13, fontWeight: '800', letterSpacing: 0.4 },
  statGroup: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  statPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: Radius.pill,
    borderWidth: 1,
  },
  statVal: { fontSize: 14, fontWeight: '800', fontVariant: ['tabular-nums'] },
});
