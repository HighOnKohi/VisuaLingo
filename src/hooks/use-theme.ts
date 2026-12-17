import { useContext } from 'react';
import { useColorScheme } from 'react-native';

import { Colors, type ThemeColors } from '@/constants/theme';
import { AppContext } from '@/context/AppContext';

export function useResolvedColorScheme(): 'light' | 'dark' {
  const system = useColorScheme();
  const app = useContext(AppContext);
  const pref = app?.settings.theme_mode ?? 'system';
  if (pref === 'light' || pref === 'dark') return pref;
  return system === 'dark' ? 'dark' : 'light';
}

export function useTheme(): ThemeColors {
  const scheme = useResolvedColorScheme();
  return Colors[scheme];
}
