import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import React, { useMemo, useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { EnglishToSignView } from '@/components/EnglishToSignView';
import { ResourceEmbed } from '@/components/ResourceEmbed';
import { SignDemoPlayer } from '@/components/SignDemoPlayer';
import { SignGuideModal } from '@/components/SignGuideModal';
import { SignToEnglishView } from '@/components/SignToEnglishView';
import { Card, Centered, Chip, TopStatsBar } from '@/components/ui';
import { Palette, Radius, Spacing } from '@/constants/theme';
import { LANGUAGES } from '@/content/curriculum';
import { getSignDemo, getSupportedSignCatalog } from '@/content/sign-demos';
import { findVocabById } from '@/content/vocabulary';
import { useApp } from '@/context/AppContext';
import { useTheme } from '@/hooks/use-theme';
import { HandScanner } from '@/recognition/HandScanner';
import { getRecognizer } from '@/recognition/models';

type CameraMode = 'sign-to-en' | 'en-to-sign' | 'practice';

function parseMode(raw?: string): CameraMode | null {
  if (raw === 'sign-to-en' || raw === 'en-to-sign' || raw === 'practice') return raw;
  return null;
}

export default function PracticeScreen() {
  const theme = useTheme();
  const params = useLocalSearchParams<{ mode?: string }>();
  const { language, lessons, progress, customSigns } = useApp();

  const paramMode = parseMode(params.mode);
  const [selectedMode, setSelectedMode] = useState<{ fromParam: CameraMode | null; active: CameraMode }>({
    fromParam: paramMode,
    active: paramMode ?? 'sign-to-en',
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

  const recognizer = useMemo(
    () => getRecognizer(language, customSigns),
    [language, customSigns],
  );
  const practiceCatalog = useMemo(() => {
    void customSigns;
    return getSupportedSignCatalog(language, 'practice');
  }, [language, customSigns]);
  const targetVocab = useMemo(() => {
    void customSigns;
    return target ? findVocabById(language, target) : null;
  }, [language, target, customSigns]);
  const targetDemo = useMemo(() => {
    void customSigns;
    return target ? getSignDemo(language, target) : null;
  }, [language, target, customSigns]);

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
    const fromLesson = itemMap.get(label);
    if (fromLesson) return fromLesson;
    const fromVocab = findVocabById(language, label);
    return fromVocab ? { meaning: fromVocab.english, instructions: fromVocab.instructions } : null;
  };

  const activeInfo = lookupInfo(target) ?? lookupInfo(detected.label);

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
      <TopStatsBar
        language={language}
        stats={progress.stats}
        onLanguagePress={() => router.push('/(tabs)/settings')}
      />

      <ScrollView contentContainerStyle={styles.scroll}>
        <Centered style={styles.content}>
          {/* 3-mode switcher: Sign -> English | English -> Sign | Practice */}
          <View style={[styles.modeBar, { backgroundColor: theme.muted, borderColor: theme.border }]}>
            {(
              [
                { id: 'sign-to-en', label: 'Sign → EN', icon: 'videocam' },
                { id: 'en-to-sign', label: 'EN → Sign', icon: 'language' },
                { id: 'practice', label: 'Practice', icon: 'hand-left' },
              ] as const
            ).map((tab) => {
              const active = mode === tab.id;
              return (
                <Pressable
                  key={tab.id}
                  onPress={() => setMode(tab.id)}
                  style={[
                    styles.modeTab,
                    active && { backgroundColor: Palette.green, borderColor: Palette.greenDark },
                  ]}>
                  <Ionicons
                    name={tab.icon}
                    size={15}
                    color={active ? '#FFFFFF' : theme.textSecondary}
                  />
                  <Text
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

          {mode === 'sign-to-en' && (
            <SignToEnglishView onPracticeSign={handlePracticeFromTranslator} />
          )}

          {mode === 'en-to-sign' && (
            <EnglishToSignView onPracticeSign={handlePracticeFromTranslator} />
          )}

          {mode === 'practice' && (
            <>
              <View style={styles.headerRow}>
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={[styles.title, { color: theme.text }]}>Live Sign Practice</Text>
                  <Text style={[styles.subtitle, { color: theme.textSecondary }]}>
                    Show your hand in frame to practice {LANGUAGES[language].short} static and dynamic signs on-device.
                  </Text>
                </View>
                <Pressable
                  onPress={() => setGuideOpen(true)}
                  style={[styles.guideBtn, { borderColor: Palette.blue, backgroundColor: 'rgba(28, 176, 246, 0.1)' }]}>
                  <Ionicons name="book-outline" size={15} color={Palette.blueDark} />
                  <Text style={[styles.guideBtnText, { color: Palette.blueDark }]}>
                    Guide ({practiceCatalog.length})
                  </Text>
                </Pressable>
              </View>

              <HandScanner
                language={language}
                targetLabel={target}
                enableDynamic
                height={360}
                onPrediction={(label, confidence) => {
                  if (!label && Date.now() < dynamicHoldUntilRef.current) return;
                  setDetected({ label, confidence });
                }}
                onDynamicResult={(res) => {
                  if (res.label) {
                    dynamicHoldUntilRef.current = Date.now() + 2200;
                    setDetected({ label: res.label, confidence: res.confidence });
                  }
                }}
                onMatch={handleMatch}
              />

              {/* Live readout / match banner */}
              {target && lastMatched === target ? (
                <Card style={[styles.matchCard, { borderColor: Palette.green }]}>
                  <Ionicons name="checkmark-circle" size={28} color={Palette.green} />
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.matchTitle, { color: Palette.greenDark }]}>
                      Nice! You signed “{lookupInfo(target)?.meaning ?? target}”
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
                      {target ? 'TARGET SIGN' : 'DETECTED SIGN'}
                    </Text>
                    {target && (
                      <Pressable onPress={() => { setTarget(null); setLastMatched(null); }}>
                        <Text style={styles.clearLink}>Switch to free mode</Text>
                      </Pressable>
                    )}
                  </View>
                  <Text style={[styles.readoutBig, { color: theme.text }]}>
                    {target
                      ? lookupInfo(target)?.meaning ?? target
                      : detected.label
                        ? lookupInfo(detected.label)?.meaning ?? detected.label
                        : 'Waiting for hand…'}
                  </Text>
                  {targetVocab?.previewMediaUrl ? (
                    <ResourceEmbed
                      key={targetVocab.previewMediaUrl}
                      url={targetVocab.previewMediaUrl}
                      externalUrl={targetVocab.referenceUrl}
                      externalLabel={targetVocab.referenceLabel}
                      title={targetVocab.english}
                      height={200}
                    />
                  ) : targetDemo ? (
                    <SignDemoPlayer
                      demo={targetDemo}
                      title={lookupInfo(target)?.meaning ?? target ?? undefined}
                      size={180}
                      compact
                    />
                  ) : null}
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
                  Tap any sign below to see how to perform it and match it on camera.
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
                  {practiceCatalog.map((item) => (
                    <Chip
                      key={item.id}
                      label={
                        item.id.length <= 2
                          ? item.id
                          : `${item.english}${item.hands === 2 ? ' (2H)' : ''}`
                      }
                      active={target === item.id}
                      color={item.motion === 'dynamic' ? Palette.purple : Palette.green}
                      onPress={() => {
                        setTarget(item.id);
                        setLastMatched(null);
                      }}
                    />
                  ))}
                </View>
              </Card>

              <SignGuideModal
                visible={guideOpen}
                onClose={() => setGuideOpen(false)}
                language={language}
                mode="practice"
                initialSignId={target}
                onPracticeSign={(lbl) => {
                  setTarget(lbl);
                  setLastMatched(null);
                }}
              />

              {/* Model status note */}
              {recognizer.source === 'starter' && (
                <Card style={[styles.infoCard, { backgroundColor: theme.muted }]}>
                  <Ionicons name="sparkles-outline" size={20} color={Palette.purple} />
                  <Text style={[styles.infoText, { color: theme.textSecondary }]}>
                    Using the built-in static starter recognizer ({practiceCatalog.length} total signs).
                    Train custom {LANGUAGES[language].short} models with{' '}
                    <Text style={{ fontWeight: '700', color: theme.text }}>
                      ml/train.py
                    </Text>{' '}
                    and{' '}
                    <Text style={{ fontWeight: '700', color: theme.text }}>
                      ml/train_sequences.py --language {language} --install
                    </Text>
                    .
                  </Text>
                </Card>
              )}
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
  content: { gap: Spacing.lg },
  modeBar: {
    flexDirection: 'row',
    padding: 4,
    borderRadius: Radius.lg,
    borderWidth: 2,
    gap: 4,
  },
  modeTab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: Radius.md,
    borderWidth: 0,
  },
  modeTabText: { fontSize: 13, fontWeight: '800' },
  headerRow: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.sm },
  guideBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderWidth: 2,
    borderRadius: Radius.pill,
    paddingHorizontal: Spacing.md,
    paddingVertical: 8,
  },
  guideBtnText: { fontSize: 12, fontWeight: '800' },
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
