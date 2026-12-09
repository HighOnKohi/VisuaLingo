import '@/global.css';

import { Platform } from 'react-native';

/** Playful, high-contrast VisuaLingo palette tuned for crisp legibility in light & dark modes. */
export const Palette = {
  green: '#4CB800',
  greenDark: '#398E00',
  blue: '#169FE2',
  blueDark: '#0F7EB8',
  orange: '#EB8200',
  orangeDark: '#BC6500',
  red: '#EA3B3B',
  redDark: '#C12424',
  purple: '#924CE6',
  purpleDark: '#702EC2',
  yellow: '#F5BC00',
  gold: '#FFD426',
  gray: '#8FA2AE',
};

export const Colors = {
  light: {
    isDark: false,
    text: '#1B2933',
    textSecondary: '#586B78',
    background: '#F4F7FA',
    card: '#FFFFFF',
    border: '#DCE5EC',
    muted: '#EAF0F4',
    tint: Palette.green,
    accentGreen: '#348300',
    accentBlue: '#0E79B2',
    accentPurple: '#7330C2',
    accentOrange: '#B86200',
    accentRed: '#C42424',
    greenSoft: 'rgba(76, 184, 0, 0.12)',
    blueSoft: 'rgba(22, 159, 226, 0.12)',
    purpleSoft: 'rgba(146, 76, 230, 0.12)',
    orangeSoft: 'rgba(235, 130, 0, 0.13)',
    redSoft: 'rgba(234, 59, 59, 0.12)',
  },
  dark: {
    isDark: true,
    text: '#F2F7FA',
    textSecondary: '#9DB1BF',
    background: '#0E171D',
    card: '#16242D',
    border: '#2A404E',
    muted: '#1D2F3A',
    tint: '#64D90F',
    accentGreen: '#7EE32D',
    accentBlue: '#56C7FF',
    accentPurple: '#CFA3FF',
    accentOrange: '#FFB647',
    accentRed: '#FF7070',
    greenSoft: 'rgba(100, 217, 15, 0.15)',
    blueSoft: 'rgba(86, 199, 255, 0.15)',
    purpleSoft: 'rgba(207, 163, 255, 0.16)',
    orangeSoft: 'rgba(255, 182, 71, 0.15)',
    redSoft: 'rgba(255, 112, 112, 0.16)',
  },
} as const;

export type ThemeColors = (typeof Colors)['light'] | (typeof Colors)['dark'];

export const Fonts = Platform.select({
  ios: { rounded: 'ui-rounded', mono: 'ui-monospace' },
  web: { rounded: 'var(--font-rounded)', mono: 'var(--font-mono)' },
  default: { rounded: 'normal', mono: 'monospace' },
});

export const Spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;
export const Radius = { sm: 10, md: 14, lg: 18, xl: 22, pill: 999 } as const;
export const MaxContentWidth = 760;
