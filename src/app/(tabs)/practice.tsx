import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useLocalSearchParams } from 'expo-router';
import React, { useMemo, useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { EnglishToSignView } from '@/components/EnglishToSignView';
import { SignGuideModal } from '@/components/SignGuideModal';
import { SignPreview } from '@/components/SignPreview';
import { SignToEnglishView } from '@/components/SignToEnglishView';
import { Card, Centered, Chip, TopStatsBar } from '@/components/ui';
import { Palette, Radius, Spacing } from '@/constants/theme';
import { getSignDemo, getSupportedSignCatalog } from '@/content/sign-demos';
import { findVocabById } from '@/content/vocabulary';
import { useApp } from '@/context/AppContext';
import { useTheme } from '@/hooks/use-theme';
import { HandScanner } from '@/recognition/HandScanner';

type CameraMode = 'sign-to-fil' | 'fil-to-sign' | 'practice';

function parseMode(raw?: string): CameraMode | null {
  if (raw === 'sign-to-fil' || raw === 'sign-to-en') return 'sign-to-fil';
  if (raw === 'fil-to-sign' || raw === 'en-to-sign') return 'fil-to-sign';
  if (raw === 'practice') return 'practice';
  return null;
}

export default function PracticeScreen() {
  const theme = useTheme();
  const params = useLocalSearchParams<{ mode?: string }>();
  const { language, lessons, progress, customSigns, builtInSignSettings } = useApp();

  const paramMode = parseMode(params.mode);
  const [selectedMode, setSelectedMode] = useState<{ fromParam: CameraMode | null; active: CameraMode }>({
    fromParam: paramMode,
    active: paramMode ?? 'sign-to-fil',
  });

  // Sync mode smoothly if navigated here with a new query param (no synchronous setState in useEffect).
  const mode: CameraMode =
    paramMode && paramMode !== selectedMode.fromParam ? paramMode : selectedMode.active;

  const setMode = (next: CameraMode) => {
    setSelectedMode({ fromParam: paramMode, active: next });
  };

  const [target, setTarget] = useState<string | null>(null);
  const [detected, setDetected] = useState<{ label: string | null; confidence: number }>({
    label: null,
    confidence: 0,
  });
  const [lastMatched, setLastMatched] = useState<string | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);
  // Hold recent dynamic recognition readouts briefly so static `null` frames don't wipe them immediately.
  const dynamicHoldUntilRef = useRef(0);

  const practiceCatalog = useMemo(() => {
    void customSigns;
    void builtInSignSettings;
    return getSupportedSignCatalog(language, 'practice');
  }, [language, customSigns, builtInSignSettings]);
  const effectiveTarget = useMemo(
    () => (target && practiceCatalog.some((c) => c.id === target) ? target : null),
    [practiceCatalog, target],
  );
  const targetVocab = useMemo(() => {
    void customSigns;
    void builtInSignSettings;
    return effectiveTarget ? findVocabById(language, effectiveTarget) : null;
  }, [language, effectiveTarget, customSigns, builtInSignSettings]);
  const targetDemo = useMemo(() => {
    void customSigns;
    return effectiveTarget ? getSignDemo(language, effectiveTarget) : null;
  }, [language, effectiveTarget, customSigns]);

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

  const lookupInfo = (label: string | null) => {
    if (!label) return null;
    const fromVocab = findVocabById(language, label);
    if (fromVocab) {
      return {
        primary: fromVocab.filipino,
        secondary: fromVocab.english !== fromVocab.filipino ? fromVocab.english : null,
        instructions: itemMap.get(label)?.instructions ?? fromVocab.instructions,
      };
    }
    const fromLesson = itemMap.get(label);
    return fromLesson
      ? { primary: fromLesson.meaning, secondary: null, instructions: fromLesson.instructions }
      : null;
  };

  const activeInfo = lookupInfo(effectiveTarget) ?? lookupInfo(detected.label);

  const handleMatch = (label: string) => {
    setLastMatched(label);
    if (Platform.OS !== 'web') {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    }
  };

  const handlePracticeFromTranslator = (label: string) => {
    setTarget(label);
    setLastMatched(null);
    setMode('practice');
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.background }]} edges={['top']}>
      <TopStatsBar language={language} stats={progress.stats} />

      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <Centered style={styles.content}>
          {/* 3-mode segmented control: Sign | Type | Practice */}
          <View style={[styles.modeBar, { backgroundColor: theme.muted, borderColor: theme.border }]}>
            {(
              [
                { id: 'sign-to-fil', label: 'Sign', icon: 'videocam' },
                { id: 'fil-to-sign', label: 'Type', icon: 'language' },
                { id: 'practice', label: 'Practice', icon: 'hand-left' },
              ] as const
            ).map((tab) => {
              const active = mode === tab.id;
              return (
                <Pressable
                  key={tab.id}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                  onPress={() => setMode(tab.id)}
                  style={({ pressed }) => [
                    styles.modeTab,
                    active && { backgroundColor: Palette.green },
                    !active && pressed && { opacity: 0.78 },
                  ]}>
                  <Ionicons
                    name={tab.icon}
                    size={16}
                    color={active ? '#FFFFFF' : theme.textSecondary}
                  />
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.modeTabText,
                      { color: active ? '#FFFFFF' : theme.text },
                    ]}>
                    {tab.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {mode === 'sign-to-fil' && (
            <SignToEnglishView onPracticeSign={handlePracticeFromTranslator} />
          )}

          {mode === 'fil-to-sign' && (
            <EnglishToSignView onPracticeSign={handlePracticeFromTranslator} />
          )}

          {mode === 'practice' && (
            <>
              <View style={styles.headerRow}>
                <Text style={[styles.title, { color: theme.text }]}>Practice</Text>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setGuideOpen(true)}
                  style={({ pressed }) => [
                    styles.guideBtn,
                    {
                      borderColor: theme.border,
                      backgroundColor: theme.card,
                      opacity: pressed ? 0.8 : 1,
                    },
                  ]}>
                  <Ionicons name="book-outline" size={16} color={theme.accentGreen} />
                  <Text style={[styles.guideBtnText, { color: theme.text }]}>Sign guide</Text>
                </Pressable>
              </View>

              <HandScanner
                language={language}
                targetLabel={effectiveTarget}
                paused={guideOpen}
                enableDynamic
                height={360}
                onPrediction={(label, confidence) => {
                  if (!label && Date.now() < dynamicHoldUntilRef.current) return;
                  setDetected((prev) =>
                    prev.label === label && Math.abs(prev.confidence - confidence) < 0.05
                      ? prev
                      : { label, confidence },
                  );
                }}
                onDynamicResult={(res) => {
                  if (res.label) {
                    dynamicHoldUntilRef.current = Date.now() + 2200;
                    setDetected({ label: res.label, confidence: res.confidence });
                  }
                }}
                onMatch={handleMatch}
              />

              {/* Compact live readout / match banner */}
              {effectiveTarget && lastMatched === effectiveTarget ? (
                <Card
                  style={[
                    styles.matchCard,
                    { borderColor: Palette.green, backgroundColor: theme.greenSoft },
                  ]}>
                  <Ionicons name="checkmark-circle" size={26} color={theme.accentGreen} />
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.matchTitle, { color: theme.accentGreen }]}>
                      Signed “{lookupInfo(effectiveTarget)?.primary ?? effectiveTarget}”
                    </Text>
                    <Text style={[styles.matchSub, { color: theme.textSecondary }]}>
                      Pick another sign below or switch to Free mode.
                    </Text>
                  </View>
                </Card>
              ) : (
                <View
                  style={[
                    styles.readoutStrip,
                    { backgroundColor: theme.card, borderColor: theme.border },
                  ]}>
                  <View style={styles.readoutTop}>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.readoutLabel, { color: theme.textSecondary }]}>
                        {effectiveTarget ? 'Target sign' : 'Detected'}
                      </Text>
                      <Text style={[styles.readoutBig, { color: theme.text }]}>
                        {effectiveTarget
                          ? lookupInfo(effectiveTarget)?.primary ?? effectiveTarget
                          : detected.label
                            ? lookupInfo(detected.label)?.primary ?? detected.label
                            : 'Waiting for hand…'}
                      </Text>
                      {activeInfo?.secondary && (
                        <Text style={[styles.readoutSecondary, { color: theme.textSecondary }]}>
                          {activeInfo.secondary}
                        </Text>
                      )}
                    </View>
                    {effectiveTarget && (
                      <Pressable
                        hitSlop={8}
                        onPress={() => {
                          setTarget(null);
                          setLastMatched(null);
                        }}
                        style={[styles.clearPill, { backgroundColor: theme.muted }]}>
                        <Text style={[styles.clearLink, { color: theme.text }]}>Free mode</Text>
                      </Pressable>
                    )}
                  </View>

                  {effectiveTarget && (
                    <>
                      <SignPreview
                        demo={targetDemo}
                        videoUrl={targetVocab?.previewMediaUrl}
                        referenceUrl={targetVocab?.referenceUrl}
                        referenceLabel={targetVocab?.referenceLabel}
                        title={lookupInfo(effectiveTarget)?.primary ?? effectiveTarget ?? undefined}
                        demoSize={180}
                        videoHeight={195}
                        compact
                      />
                      {activeInfo?.instructions && (
                        <Text style={[styles.readoutHint, { color: theme.textSecondary }]}>
                          {activeInfo.instructions}
                        </Text>
                      )}
                    </>
                  )}
                </View>
              )}

              {/* Target sign selector (flat section) */}
              <View style={styles.pickerSection}>
                <Text style={[styles.sectionTitle, { color: theme.text }]}>Choose a sign</Text>
                <View style={styles.chipGrid}>
                  <Chip
                    label="Free mode"
                    active={effectiveTarget === null}
                    color={Palette.green}
                    onPress={() => {
                      setTarget(null);
                      setLastMatched(null);
                    }}
                  />
                  {practiceCatalog.map((item) => (
                    <Chip
                      key={item.id}
                      label={item.id.length <= 2 ? item.id : item.filipino}
                      active={effectiveTarget === item.id}
                      color={Palette.green}
                      onPress={() => {
                        setTarget(item.id);
                        setLastMatched(null);
                      }}
                    />
                  ))}
                </View>
              </View>

              <SignGuideModal
                visible={guideOpen}
                onClose={() => setGuideOpen(false)}
                language={language}
                mode="practice"
                initialSignId={effectiveTarget}
                onPracticeSign={(lbl) => {
                  setTarget(lbl);
                  setLastMatched(null);
                }}
              />
            </>
          )}
        </Centered>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scroll: { padding: Spacing.lg, paddingBottom: Spacing.xxl * 2 },
  content: { gap: Spacing.md },
  modeBar: {
    flexDirection: 'row',
    padding: 4,
    borderRadius: Radius.lg,
    borderWidth: 1,
    gap: 4,
  },
  modeTab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 42,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 8,
    borderRadius: Radius.md,
  },
  modeTabText: { fontSize: 14, fontWeight: '700' },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  title: { fontSize: 22, fontWeight: '900', letterSpacing: -0.3 },
  guideBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 42,
    borderWidth: 1,
    borderRadius: Radius.pill,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  guideBtnText: { fontSize: 13, fontWeight: '700' },
  readoutStrip: {
    borderWidth: 1,
    borderRadius: Radius.lg,
    padding: Spacing.md + 2,
    gap: Spacing.sm,
  },
  readoutTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  readoutLabel: { fontSize: 12, fontWeight: '600' },
  clearPill: {
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: Radius.pill,
    minHeight: 38,
    justifyContent: 'center',
  },
  clearLink: { fontSize: 13, fontWeight: '700' },
  readoutBig: { fontSize: 22, fontWeight: '800', marginTop: 1 },
  readoutSecondary: { fontSize: 13, fontWeight: '600', marginTop: 1 },
  readoutHint: { fontSize: 13, lineHeight: 20 },
  matchCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
  },
  matchTitle: { fontSize: 16, fontWeight: '800' },
  matchSub: { fontSize: 13, marginTop: 2 },
  pickerSection: { gap: Spacing.sm, marginTop: Spacing.xs },
  sectionTitle: { fontSize: 16, fontWeight: '800' },
  chipGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
});
