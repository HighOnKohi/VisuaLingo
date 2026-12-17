import '@/global.css';

import { Platform } from 'react-native';

import type { LessonCategory } from '@/lib/types';

/**
 * Deep Teal & Warm Slate palette — original, calm academic visual identity
 * built for high legibility across small Android displays and desktop web.
 */
export const Palette = {
  // Primary (Deep Teal)
  primary: '#0F766E',
  primaryDark: '#115E59',
  primaryLight: '#14B8A6',
  // Secondary (Slate Cyan / Steel Blue)
  secondary: '#0369A1',
  secondaryDark: '#075985',
  // Semantic accents
  success: '#0F766E',
  warning: '#D97706',
  danger: '#DC2626',
  indigo: '#4F46E5',
  indigoDark: '#3730A3',

  // Backward-compatible semantic token aliases mapped cleanly to the new identity
  green: '#0F766E',
  greenDark: '#115E59',
  blue: '#0369A1',
  blueDark: '#075985',
  orange: '#D97706',
  orangeDark: '#B45309',
  red: '#DC2626',
  redDark: '#B91C1C',
  purple: '#4F46E5',
  purpleDark: '#3730A3',
  yellow: '#D97706',
  gold: '#F59E0B',
  gray: '#64748B',
};

export const Colors = {
  light: {
    isDark: false,
    text: '#111827',
    textSecondary: '#52606D',
    background: '#F6F7F5',
    card: '#FFFFFF',
    elevated: '#F0F3F1',
    border: '#E2E7E5',
    muted: '#ECF0EE',
    tint: '#0F766E',
    accentGreen: '#0F766E',
    accentBlue: '#0369A1',
    accentPurple: '#4338CA',
    accentOrange: '#B45309',
    accentRed: '#B91C1C',
    greenSoft: 'rgba(15, 118, 110, 0.10)',
    blueSoft: 'rgba(3, 105, 161, 0.10)',
    purpleSoft: 'rgba(79, 70, 229, 0.10)',
    orangeSoft: 'rgba(217, 119, 6, 0.11)',
    redSoft: 'rgba(220, 38, 38, 0.10)',
  },
  dark: {
    isDark: true,
    text: '#F3F6F8',
    textSecondary: '#94A3B8',
    background: '#0E1318',
    card: '#151C23',
    elevated: '#1B242E',
    border: '#24303B',
    muted: '#1C2630',
    tint: '#2DD4BF',
    accentGreen: '#2DD4BF',
    accentBlue: '#38BDF8',
    accentPurple: '#A5B4FC',
    accentOrange: '#FBBF24',
    accentRed: '#F87171',
    greenSoft: 'rgba(45, 212, 191, 0.14)',
    blueSoft: 'rgba(56, 189, 248, 0.14)',
    purpleSoft: 'rgba(165, 180, 252, 0.14)',
    orangeSoft: 'rgba(251, 191, 36, 0.14)',
    redSoft: 'rgba(248, 113, 113, 0.15)',
  },
} as const;

export type ThemeColors = (typeof Colors)['light'] | (typeof Colors)['dark'];

export function getCategoryAccent(category: LessonCategory, isDark: boolean): {
  color: string;
  soft: string;
} {
  switch (category) {
    case 'alphabet':
      return {
        color: isDark ? '#2DD4BF' : '#0F766E',
        soft: isDark ? 'rgba(45, 212, 191, 0.14)' : 'rgba(15, 118, 110, 0.10)',
      };
    case 'numbers':
      return {
        color: isDark ? '#38BDF8' : '#0369A1',
        soft: isDark ? 'rgba(56, 189, 248, 0.14)' : 'rgba(3, 105, 161, 0.10)',
      };
    case 'words':
      return {
        color: isDark ? '#A5B4FC' : '#4338CA',
        soft: isDark ? 'rgba(165, 180, 252, 0.14)' : 'rgba(67, 56, 202, 0.10)',
      };
    case 'phrases':
      return {
        color: isDark ? '#FBBF24' : '#B45309',
        soft: isDark ? 'rgba(251, 191, 36, 0.14)' : 'rgba(180, 83, 9, 0.10)',
      };
  }
}

export const Fonts = Platform.select({
  ios: { rounded: 'ui-rounded', mono: 'ui-monospace' },
  web: { rounded: 'var(--font-rounded)', mono: 'var(--font-mono)' },
  default: { rounded: 'normal', mono: 'monospace' },
});

export const Spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;
export const Radius = { sm: 8, md: 12, lg: 16, xl: 20, pill: 999 } as const;
export const MaxContentWidth = 820;
