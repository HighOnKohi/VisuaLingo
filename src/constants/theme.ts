import '@/global.css';

import { Platform } from 'react-native';

/** Duolingo-inspired palette: bright, friendly, high-contrast. */
export const Palette = {
  green: '#58CC02',
  greenDark: '#46A302',
  blue: '#1CB0F6',
  blueDark: '#1899D6',
  orange: '#FF9600',
  orangeDark: '#E08600',
  red: '#FF4B4B',
  redDark: '#EA2B2B',
  purple: '#CE82FF',
  purpleDark: '#A568CC',
  yellow: '#FFC800',
  gold: '#FFD900',
  gray: '#AFAFAF',
};

export const Colors = {
  light: {
    text: '#3C3C3C',
    textSecondary: '#777777',
    background: '#FFFFFF',
    card: '#FFFFFF',
    border: '#E5E5E5',
    muted: '#F7F7F7',
    tint: Palette.green,
  },
  dark: {
    text: '#F1F7FB',
    textSecondary: '#A6B4BF',
    background: '#131F24',
    card: '#1B2B32',
    border: '#37464F',
    muted: '#202F36',
    tint: Palette.green,
  },
} as const;

export type ThemeColors = (typeof Colors)['light'] | (typeof Colors)['dark'];

export const Fonts = Platform.select({
  ios: { rounded: 'ui-rounded', mono: 'ui-monospace' },
  web: { rounded: 'var(--font-rounded)', mono: 'var(--font-mono)' },
  default: { rounded: 'normal', mono: 'monospace' },
});

export const Spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;
export const Radius = { sm: 8, md: 12, lg: 16, xl: 24, pill: 999 } as const;
export const MaxContentWidth = 720;
