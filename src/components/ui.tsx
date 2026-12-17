import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import React from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { MaxContentWidth, Palette, Radius, Spacing } from '@/constants/theme';
import { LANGUAGES } from '@/content/curriculum';
import { useTheme } from '@/hooks/use-theme';
import { effectiveStreak } from '@/lib/dates';
import type { SignLanguage, Stats } from '@/lib/types';

const LOGO_SOURCE = require('@/assets/images/logo.png');

export function BrandLogo({ size = 28 }: { size?: number }) {
  return (
    <Image
      source={LOGO_SOURCE}
      style={{ width: size, height: size, borderRadius: Math.round(size * 0.22) }}
      contentFit="contain"
      accessibilityLabel="VisuaLingo logo"
    />
  );
}

type ButtonVariant = 'green' | 'blue' | 'orange' | 'red' | 'purple' | 'outline';

const VARIANT_STYLES: Record<ButtonVariant, { bg: string; text: string }> = {
  green: { bg: Palette.primary, text: '#FFFFFF' },
  blue: { bg: Palette.secondary, text: '#FFFFFF' },
  orange: { bg: Palette.warning, text: '#FFFFFF' },
  red: { bg: Palette.danger, text: '#FFFFFF' },
  purple: { bg: Palette.indigo, text: '#FFFFFF' },
  outline: { bg: 'transparent', text: '#111827' },
};

/**
 * Modern flat action button (maintains `ChunkyButton` export for seamless callers,
 * removing chunky 3D cartoon bottom borders in favor of crisp elevation & borders).
 */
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
        isOutline
          ? {
              backgroundColor: theme.card,
              borderColor: theme.border,
              borderWidth: 1,
              opacity: disabled ? 0.48 : pressed ? 0.78 : 1,
            }
          : {
              backgroundColor: v.bg,
              borderWidth: 0,
              opacity: disabled ? 0.48 : pressed ? 0.86 : 1,
              transform: [{ scale: pressed ? 0.99 : 1 }],
            },
        style,
      ]}>
      {icon && (
        <Ionicons
          name={icon}
          size={compact ? 16 : 18}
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

export function PrimaryButton(
  props: Omit<React.ComponentProps<typeof ChunkyButton>, 'variant'>,
) {
  return <ChunkyButton {...props} variant="green" />;
}

export function SecondaryButton(
  props: Omit<React.ComponentProps<typeof ChunkyButton>, 'variant'>,
) {
  return <ChunkyButton {...props} variant="outline" />;
}

export function IconButton({
  icon,
  label,
  onPress,
  tone = 'neutral',
  shape = 'circle',
  disabled = false,
  size = 38,
  style,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
  tone?: 'neutral' | 'primary' | 'info' | 'warning' | 'danger';
  shape?: 'circle' | 'rounded';
  disabled?: boolean;
  size?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const theme = useTheme();
  const bg =
    tone === 'primary'
      ? theme.greenSoft
      : tone === 'info'
        ? theme.blueSoft
        : tone === 'warning'
          ? theme.orangeSoft
          : tone === 'danger'
            ? theme.redSoft
            : theme.muted;
  const fg =
    tone === 'primary'
      ? theme.accentGreen
      : tone === 'info'
        ? theme.accentBlue
        : tone === 'warning'
          ? theme.accentOrange
          : tone === 'danger'
            ? theme.accentRed
            : theme.textSecondary;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      hitSlop={6}
      onPress={onPress}
      style={({ pressed }) => [
        {
          width: size,
          height: size,
          borderRadius: shape === 'rounded' ? Radius.md : Radius.pill,
          backgroundColor: bg,
          alignItems: 'center',
          justifyContent: 'center',
          opacity: disabled ? 0.45 : pressed ? 0.75 : 1,
        },
        style,
      ]}>
      <Ionicons name={icon} size={Math.round(size * 0.48)} color={fg} />
    </Pressable>
  );
}

export function ScreenContainer({
  children,
  edges = ['top'],
}: {
  children: React.ReactNode;
  edges?: ('top' | 'bottom' | 'left' | 'right')[];
}) {
  const theme = useTheme();
  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.background }]} edges={edges}>
      {children}
    </SafeAreaView>
  );
}

export function ScreenHeader({
  title,
  subtitle,
  right,
}: {
  title: string;
  subtitle?: string;
  right?: React.ReactNode;
}) {
  const theme = useTheme();
  return (
    <View style={styles.screenHeader}>
      <View style={styles.screenHeaderCopy}>
        <Text style={[styles.screenTitle, { color: theme.text }]}>{title}</Text>
        {subtitle ? (
          <Text style={[styles.screenSubtitle, { color: theme.textSecondary }]}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {right ? <View style={styles.screenHeaderRight}>{right}</View> : null}
    </View>
  );
}

export function SectionHeader({
  title,
  meta,
  action,
}: {
  title: string;
  meta?: string;
  action?: React.ReactNode;
}) {
  const theme = useTheme();
  return (
    <View style={styles.sectionHeader}>
      <View style={styles.sectionHeaderLeft}>
        <Text style={[styles.sectionTitle, { color: theme.text }]}>{title}</Text>
        {meta ? (
          <Text style={[styles.sectionMeta, { color: theme.textSecondary }]}>{meta}</Text>
        ) : null}
      </View>
      {action}
    </View>
  );
}

export type BadgeTone = 'primary' | 'success' | 'info' | 'warning' | 'danger' | 'neutral' | 'indigo';

export function StatusBadge({
  label,
  tone = 'neutral',
  icon,
}: {
  label: string;
  tone?: BadgeTone;
  icon?: keyof typeof Ionicons.glyphMap;
}) {
  const theme = useTheme();
  const map: Record<BadgeTone, { bg: string; fg: string }> = {
    primary: { bg: theme.greenSoft, fg: theme.accentGreen },
    success: { bg: theme.greenSoft, fg: theme.accentGreen },
    info: { bg: theme.blueSoft, fg: theme.accentBlue },
    warning: { bg: theme.orangeSoft, fg: theme.accentOrange },
    danger: { bg: theme.redSoft, fg: theme.accentRed },
    indigo: { bg: theme.purpleSoft, fg: theme.accentPurple },
    neutral: { bg: theme.muted, fg: theme.textSecondary },
  };
  const palette = map[tone];
  return (
    <View style={[styles.badge, { backgroundColor: palette.bg }]}>
      {icon ? <Ionicons name={icon} size={12} color={palette.fg} /> : null}
      <Text style={[styles.badgeText, { color: palette.fg }]} numberOfLines={1}>
        {label}
      </Text>
    </View>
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
  color = Palette.primary,
  height = 7,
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

export function ProgressCard({
  label,
  valueText,
  progress,
  color,
  footer,
}: {
  label: string;
  valueText: string;
  progress: number;
  color?: string;
  footer?: React.ReactNode;
}) {
  const theme = useTheme();
  return (
    <Card style={styles.progressCard}>
      <View style={styles.progressTop}>
        <Text style={[styles.progressLabel, { color: theme.textSecondary }]}>{label}</Text>
        <Text style={[styles.progressValue, { color: theme.tint }]}>{valueText}</Text>
      </View>
      <ProgressBar progress={progress} color={color ?? theme.tint} height={7} />
      {footer}
    </Card>
  );
}

export function LearningCard({
  title,
  subtitle,
  icon,
  accentColor,
  accentSoft,
  badge,
  rightText,
  highlighted = false,
  onPress,
}: {
  title: string;
  subtitle: string;
  icon: keyof typeof Ionicons.glyphMap;
  accentColor: string;
  accentSoft: string;
  badge?: React.ReactNode;
  rightText?: string;
  highlighted?: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      onPress={onPress}
      style={({ pressed }) => [
        styles.learningCard,
        {
          backgroundColor: theme.card,
          borderColor: highlighted ? theme.tint : theme.border,
          opacity: pressed ? 0.86 : 1,
        },
        !theme.isDark && styles.cardLightShadow,
      ]}>
      <View style={[styles.learningIconBox, { backgroundColor: accentSoft }]}>
        <Ionicons name={icon} size={20} color={accentColor} />
      </View>
      <View style={styles.learningBody}>
        <View style={styles.learningTitleRow}>
          <Text style={[styles.learningTitle, { color: theme.text }]} numberOfLines={1}>
            {title}
          </Text>
          {badge}
        </View>
        <Text style={[styles.learningMeta, { color: theme.textSecondary }]} numberOfLines={1}>
          {subtitle}
        </Text>
      </View>
      <View style={styles.learningRight}>
        {rightText ? (
          <Text style={[styles.learningXp, { color: theme.textSecondary }]}>{rightText}</Text>
        ) : null}
        <Ionicons name="chevron-forward" size={18} color={theme.textSecondary} />
      </View>
    </Pressable>
  );
}

export function Chip({
  label,
  active,
  color = Palette.primary,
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
          backgroundColor: active ? color : theme.card,
          borderColor: active ? color : theme.border,
          opacity: pressed ? 0.85 : 1,
        },
      ]}>
      {icon && (
        <Ionicons name={icon} size={15} color={active ? '#FFFFFF' : theme.textSecondary} />
      )}
      <Text style={[styles.chipText, { color: active ? '#FFFFFF' : theme.text }]}>
        {label}
      </Text>
    </Pressable>
  );
}

export const FilterPill = Chip;

export interface ModeOption<T extends string> {
  id: T;
  label: string;
  description?: string;
  icon?: keyof typeof Ionicons.glyphMap;
}

/**
 * Clean 3-option segmented mode selector designed for small Android phones and desktop web.
 * Renders the active option cleanly with optional concise mode guidance beneath.
 */
export function ModeSelector<T extends string>({
  options,
  value,
  onChange,
  showDescription = true,
}: {
  options: ModeOption<T>[];
  value: T;
  onChange: (next: T) => void;
  showDescription?: boolean;
}) {
  const theme = useTheme();
  const activeOption = options.find((o) => o.id === value);

  return (
    <View style={styles.modeWrap}>
      <View
        style={[
          styles.modeTrack,
          { backgroundColor: theme.muted, borderColor: theme.border },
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
                styles.modeSeg,
                active && {
                  backgroundColor: theme.card,
                  borderColor: theme.border,
                },
                !active && pressed && { opacity: 0.72 },
              ]}>
              {opt.icon ? (
                <Ionicons
                  name={opt.icon}
                  size={15}
                  color={active ? theme.tint : theme.textSecondary}
                />
              ) : null}
              <Text
                numberOfLines={1}
                style={[
                  styles.modeSegText,
                  { color: active ? theme.text : theme.textSecondary },
                ]}>
                {opt.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
      {showDescription && activeOption?.description ? (
        <Text style={[styles.modeDesc, { color: theme.textSecondary }]}>
          {activeOption.description}
        </Text>
      ) : null}
    </View>
  );
}

export function EmptyState({
  icon,
  title,
  message,
  action,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  message: string;
  action?: React.ReactNode;
}) {
  const theme = useTheme();
  return (
    <Card style={styles.emptyCard}>
      <View style={[styles.emptyIconCircle, { backgroundColor: theme.muted }]}>
        <Ionicons name={icon} size={26} color={theme.textSecondary} />
      </View>
      <Text style={[styles.emptyTitle, { color: theme.text }]}>{title}</Text>
      <Text style={[styles.emptySub, { color: theme.textSecondary }]}>{message}</Text>
      {action}
    </Card>
  );
}

export function LoadingState({ label = 'Loading…' }: { label?: string }) {
  const theme = useTheme();
  return (
    <View style={[styles.loadingWrap, { backgroundColor: theme.background }]}>
      <ActivityIndicator size="large" color={theme.tint} />
      <Text style={[styles.loadingText, { color: theme.textSecondary }]}>{label}</Text>
    </View>
  );
}

export function TopStatsBar({
  language,
  stats,
  subtitle,
}: {
  language: SignLanguage;
  stats: Stats;
  subtitle?: string;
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
          <BrandLogo size={26} />
          <View>
            <Text style={[styles.brandName, { color: theme.text }]}>
              VisuaLingo · {langInfo.short}
            </Text>
            {subtitle ? (
              <Text style={[styles.brandSub, { color: theme.textSecondary }]}>{subtitle}</Text>
            ) : null}
          </View>
        </View>

        <View style={styles.statGroup}>
          <View
            style={[
              styles.statPill,
              {
                backgroundColor: streak > 0 ? theme.orangeSoft : theme.muted,
                borderColor: theme.border,
              },
            ]}>
            <Ionicons
              name="flame-outline"
              size={14}
              color={streak > 0 ? theme.accentOrange : theme.textSecondary}
            />
            <Text
              style={[
                styles.statVal,
                { color: streak > 0 ? theme.accentOrange : theme.textSecondary },
              ]}>
              {streak}d
            </Text>
          </View>
          <View
            style={[
              styles.statPill,
              { backgroundColor: theme.greenSoft, borderColor: theme.border },
            ]}>
            <Ionicons name="sparkles-outline" size={14} color={theme.accentGreen} />
            <Text style={[styles.statVal, { color: theme.accentGreen }]}>{stats.xp} XP</Text>
          </View>
        </View>
      </Centered>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  btn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.sm,
    minHeight: 46,
    maxWidth: '100%',
    flexShrink: 1,
    minWidth: 0,
    paddingVertical: 11,
    paddingHorizontal: Spacing.lg + 2,
    borderRadius: Radius.md,
  },
  btnCompact: {
    minHeight: 40,
    paddingVertical: 9,
    paddingHorizontal: Spacing.md + 1,
    borderRadius: Radius.md,
  },
  btnFullWidth: { width: '100%' },
  btnText: {
    fontSize: 15,
    fontWeight: '700',
    letterSpacing: 0.1,
    flexShrink: 1,
  },
  btnTextCompact: { fontSize: 13.5, letterSpacing: 0.1 },
  screenHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: Spacing.md,
  },
  screenHeaderCopy: { flex: 1, minWidth: 0, gap: 2 },
  screenHeaderRight: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: Spacing.xs,
    maxWidth: '100%',
    flexShrink: 1,
  },
  screenTitle: { fontSize: 24, fontWeight: '800', letterSpacing: -0.4 },
  screenSubtitle: { fontSize: 13.5, lineHeight: 19 },
  sectionHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  sectionHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: Spacing.sm,
    flex: 1,
    minWidth: 0,
  },
  sectionTitle: { fontSize: 16, fontWeight: '700', letterSpacing: -0.1 },
  sectionMeta: { fontSize: 12.5, fontWeight: '600', fontVariant: ['tabular-nums'] },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Radius.pill,
  },
  badgeText: { fontSize: 11.5, fontWeight: '700' },
  card: {
    borderRadius: Radius.lg,
    borderWidth: 1,
    padding: Spacing.lg,
  },
  cardLightShadow: Platform.select({
    ios: {
      shadowColor: '#0F172A',
      shadowOpacity: 0.035,
      shadowRadius: 8,
      shadowOffset: { width: 0, height: 2 },
    },
    android: { elevation: 1 },
    default: {
      boxShadow: '0 1px 6px rgba(15, 23, 42, 0.04)',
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
  progressCard: { gap: Spacing.sm + 2 },
  progressTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  progressLabel: { fontSize: 12.5, fontWeight: '600' },
  progressValue: { fontSize: 12.5, fontWeight: '700', fontVariant: ['tabular-nums'] },
  learningCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    borderWidth: 1,
    borderRadius: Radius.lg,
    padding: Spacing.md + 2,
    minHeight: 68,
  },
  learningIconBox: {
    width: 42,
    height: 42,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  learningBody: { flex: 1, minWidth: 0, gap: 3 },
  learningTitleRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  learningTitle: { fontSize: 15.5, fontWeight: '700', flexShrink: 1 },
  learningMeta: { fontSize: 12.5, fontWeight: '500' },
  learningRight: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  learningXp: { fontSize: 12, fontWeight: '600', fontVariant: ['tabular-nums'] },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 38,
    maxWidth: '100%',
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: Radius.pill,
    borderWidth: 1,
  },
  chipText: { fontSize: 13, fontWeight: '600', flexShrink: 1 },
  modeWrap: { gap: Spacing.xs + 2 },
  modeTrack: {
    flexDirection: 'row',
    padding: 4,
    borderRadius: Radius.md,
    borderWidth: 1,
    gap: 4,
  },
  modeSeg: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 38,
    paddingHorizontal: Spacing.xs + 2,
    paddingVertical: 7,
    borderRadius: Radius.sm + 1,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  modeSegText: { fontSize: 13.5, fontWeight: '700', flexShrink: 1 },
  modeDesc: { fontSize: 12.5, lineHeight: 18, paddingHorizontal: 2 },
  emptyCard: {
    alignItems: 'center',
    gap: Spacing.sm + 2,
    paddingVertical: Spacing.xl + 4,
    paddingHorizontal: Spacing.lg,
  },
  emptyIconCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: { fontSize: 16.5, fontWeight: '700', textAlign: 'center' },
  emptySub: { fontSize: 13.5, textAlign: 'center', lineHeight: 19, maxWidth: 320 },
  loadingWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.md,
    padding: Spacing.xl,
  },
  loadingText: { fontSize: 14, fontWeight: '600' },
  statsBar: {
    borderBottomWidth: 1,
    paddingHorizontal: Spacing.lg,
    paddingVertical: 8,
  },
  statsBarInner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
    minHeight: 34,
  },
  brandLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm + 2,
    flexShrink: 1,
    minWidth: 0,
  },
  brandName: { fontSize: 14.5, fontWeight: '800', letterSpacing: -0.2 },
  brandSub: { fontSize: 11, fontWeight: '500' },
  statGroup: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs + 2 },
  statPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: Radius.pill,
  },
  statVal: { fontSize: 12, fontWeight: '700', fontVariant: ['tabular-nums'] },
});
