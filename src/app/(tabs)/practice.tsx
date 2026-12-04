import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Card, Centered, Chip, TopStatsBar } from '@/components/ui';
import { Palette, Spacing } from '@/constants/theme';
import { LANGUAGES } from '@/content/curriculum';
import { useApp } from '@/context/AppContext';
import { useTheme } from '@/hooks/use-theme';
import { HandScanner } from '@/recognition/HandScanner';
import { getRecognizer } from '@/recognition/models';

export default function PracticeScreen() {
  const theme = useTheme();
  const { language, lessons, progress } = useApp();
  const [target, setTarget] = useState<string | null>(null);
  const [detected, setDetected] = useState<{ label: string | null; confidence: number }>({
    label: null,
    confidence: 0,
  });
  const [lastMatched, setLastMatched] = useState<string | null>(null);

  const recognizer = getRecognizer(language);

  // Map sign_label -> lesson item for showing meaning + instructions.
  const itemMap = useMemo(() => {
    const map = new Map<string, { meaning: string; instructions: string | null }>();
    for (const l of lessons) {
      for (const it of l.items) {
        if (!map.has(it.sign_label)) {
          map.set(it.sign_label, { meaning: it.meaning, instructions: it.instructions });
        }
      }
    }
    return map;
  }, [lessons]);

  const supportedLabels = useMemo(
    () => Array.from(recognizer.labels).sort(),
    [recognizer],
  );

  const activeInfo = (target ? itemMap.get(target) : null) ??
    (detected.label ? itemMap.get(detected.label) : null);

  const handleMatch = (label: string) => {
    setLastMatched(label);
    if (Platform.OS !== 'web') {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    }
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.background }]} edges={['top']}>
      <TopStatsBar
        language={language}
        stats={progress.stats}
        onLanguagePress={() => router.push('/(tabs)/settings')}
      />

      <ScrollView contentContainerStyle={styles.scroll}>
        <Centered style={styles.content}>
          <View style={styles.header}>
            <Text style={[styles.title, { color: theme.text }]}>Live Sign Camera</Text>
            <Text style={[styles.subtitle, { color: theme.textSecondary }]}>
              Show your hand in frame to test {LANGUAGES[language].short} handshapes on-device.
            </Text>
          </View>

          <HandScanner
            language={language}
            targetLabel={target}
            height={360}
            onPrediction={(label, confidence) => setDetected({ label, confidence })}
            onMatch={handleMatch}
          />

          {/* Live readout / match banner */}
          {target && lastMatched === target ? (
            <Card style={[styles.matchCard, { borderColor: Palette.green }]}>
              <Ionicons name="checkmark-circle" size={28} color={Palette.green} />
              <View style={{ flex: 1 }}>
                <Text style={[styles.matchTitle, { color: Palette.greenDark }]}>
                  Nice! You signed “{itemMap.get(target)?.meaning ?? target}”
                </Text>
                <Text style={[styles.matchSub, { color: theme.textSecondary }]}>
                  Pick another sign below or switch to Free mode.
                </Text>
              </View>
            </Card>
          ) : (
            <Card style={styles.readout}>
              <View style={styles.readoutTop}>
                <Text style={[styles.readoutLabel, { color: theme.textSecondary }]}>
                  {target ? `TARGET SIGN` : `DETECTED SIGN`}
                </Text>
                {target && (
                  <Pressable onPress={() => { setTarget(null); setLastMatched(null); }}>
                    <Text style={styles.clearLink}>Switch to free mode</Text>
                  </Pressable>
                )}
              </View>
              <Text style={[styles.readoutBig, { color: theme.text }]}>
                {target
                  ? itemMap.get(target)?.meaning ?? target
                  : detected.label
                    ? itemMap.get(detected.label)?.meaning ?? detected.label
                    : 'Waiting for hand…'}
              </Text>
              {activeInfo?.instructions && (
                <Text style={[styles.readoutHint, { color: theme.textSecondary }]}>
                  {activeInfo.instructions}
                </Text>
              )}
            </Card>
          )}

          {/* Target sign selector */}
          <Card style={styles.pickerCard}>
            <Text style={[styles.sectionTitle, { color: theme.text }]}>
              Practice a specific sign
            </Text>
            <Text style={[styles.sectionSub, { color: theme.textSecondary }]}>
              Tap any supported sign and hold it steady until the green bar fills.
            </Text>
            <View style={styles.chipGrid}>
              <Chip
                label="Free mode"
                active={target === null}
                color={Palette.blue}
                onPress={() => {
                  setTarget(null);
                  setLastMatched(null);
                }}
              />
              {supportedLabels.map((lbl) => (
                <Chip
                  key={lbl}
                  label={lbl}
                  active={target === lbl}
                  color={Palette.green}
                  onPress={() => {
                    setTarget(lbl);
                    setLastMatched(null);
                  }}
                />
              ))}
            </View>
          </Card>

          {/* Model status note */}
          {recognizer.source === 'starter' && (
            <Card style={[styles.infoCard, { backgroundColor: theme.muted }]}>
              <Ionicons name="sparkles-outline" size={20} color={Palette.purple} />
              <Text style={[styles.infoText, { color: theme.textSecondary }]}>
                Using the built-in starter recognizer ({supportedLabels.length} static handshapes).
                Train a full {LANGUAGES[language].short} model with{' '}
                <Text style={{ fontWeight: '700', color: theme.text }}>
                  ml/train.py --language {language} --install
                </Text>{' '}
                to unlock every letter and custom sign.
              </Text>
            </Card>
          )}
        </Centered>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scroll: { padding: Spacing.lg, paddingBottom: Spacing.xxl * 2 },
  content: { gap: Spacing.lg },
  header: { gap: 4 },
  title: { fontSize: 24, fontWeight: '900' },
  subtitle: { fontSize: 14, lineHeight: 20 },
  readout: { gap: 6 },
  readoutTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  readoutLabel: { fontSize: 11, fontWeight: '800', letterSpacing: 0.8 },
  clearLink: { fontSize: 12, fontWeight: '700', color: Palette.blue },
  readoutBig: { fontSize: 24, fontWeight: '900' },
  readoutHint: { fontSize: 14, lineHeight: 20 },
  matchCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    backgroundColor: 'rgba(88, 204, 2, 0.08)',
  },
  matchTitle: { fontSize: 16, fontWeight: '800' },
  matchSub: { fontSize: 13, marginTop: 2 },
  pickerCard: { gap: Spacing.sm },
  sectionTitle: { fontSize: 16, fontWeight: '800' },
  sectionSub: { fontSize: 13 },
  chipGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm, marginTop: Spacing.xs },
  infoCard: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.md },
  infoText: { flex: 1, fontSize: 13, lineHeight: 19 },
});
