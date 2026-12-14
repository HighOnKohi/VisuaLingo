/**
 * Runtime registry & helpers for admin-managed pre-built FSL signs.
 *
 * Admins can enable/disable any pre-built FSL sign or customize its Filipino/English
 * label, gloss, instructions, and demo media URL without redeploying the app.
 *
 * Keep free of React/Expo imports and `@/` path aliases so Node (`npm run test:core`)
 * and Expo `'use dom'` WebViews can import directly.
 */
import type { BuiltInSignSetting, SignLanguage } from '../lib/types';

let activeSettings: BuiltInSignSetting[] = [];

export function setActiveBuiltInSignSettings(settings: BuiltInSignSetting[]): void {
  activeSettings = settings.filter(
    (s) => Boolean(s && s.language === 'fsl' && typeof s.sign_id === 'string'),
  );
}

export function getActiveBuiltInSignSettings(language?: SignLanguage): BuiltInSignSetting[] {
  if (!language) return activeSettings.slice();
  return activeSettings.filter((s) => s.language === language);
}

export function getBuiltInSignSetting(
  language: SignLanguage,
  signId: string,
  explicit?: BuiltInSignSetting[] | null,
): BuiltInSignSetting | null {
  const pool = explicit ?? activeSettings;
  const upper = signId.toUpperCase();
  return (
    pool.find(
      (s) =>
        s.language === language &&
        (s.sign_id === signId || s.sign_id.toUpperCase() === upper),
    ) ?? null
  );
}

export function isBuiltInSignDisabled(
  language: SignLanguage,
  signId: string,
  explicit?: BuiltInSignSetting[] | null,
): boolean {
  const setting = getBuiltInSignSetting(language, signId, explicit);
  return Boolean(setting && setting.is_enabled === false);
}

export function getDisabledBuiltInSignIds(
  language: SignLanguage,
  explicit?: BuiltInSignSetting[] | null,
): Set<string> {
  const pool = explicit ?? activeSettings;
  const disabled = new Set<string>();
  for (const s of pool) {
    if (s.language === language && s.is_enabled === false) {
      disabled.add(s.sign_id);
    }
  }
  return disabled;
}

export function isBuiltInSignCustomized(setting: BuiltInSignSetting | null | undefined): boolean {
  if (!setting) return false;
  return Boolean(
    setting.filipino_override?.trim() ||
      setting.english_override?.trim() ||
      setting.gloss_override?.trim() ||
      setting.instructions_override?.trim() ||
      setting.media_url_override?.trim(),
  );
}

/** Deterministic lightweight signature for change detection (e.g. HandScannerDom configKey). */
export function builtInSignSettingsSignature(settings?: BuiltInSignSetting[] | null): string {
  if (!settings || settings.length === 0) return 'none';
  return settings
    .map(
      (s) =>
        `${s.language}:${s.sign_id}:${s.is_enabled ? 1 : 0}:${s.filipino_override ?? ''}:${s.english_override ?? ''}:${s.gloss_override ?? ''}:${s.updated_at ?? ''}`,
    )
    .sort()
    .join('|');
}
