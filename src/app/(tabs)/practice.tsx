import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useLocalSearchParams } from 'expo-router';
import React, { useMemo, useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { EnglishToSignView } from '@/components/EnglishToSignView';
import { RecognitionPerfPanel } from '@/components/RecognitionPerfPanel';
import { SignGuideModal } from '@/components/SignGuideModal';
import { SignPreview } from '@/components/SignPreview';
import { SignToEnglishView } from '@/components/SignToEnglishView';
import {
  Card,
  Centered,
  Chip,
  ModeSelector,
  StatusBadge,
  TopStatsBar,
  type ModeOption,
} from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { getSignDemo, getSupportedSignCatalog } from '@/content/sign-demos';
import { findVocabById } from '@/content/vocabulary';
import { useApp } from '@/context/AppContext';
import { useTheme } from '@/hooks/use-theme';
import {
  HandScanner,
  type EngineTelemetryPayload,
  type RecognitionEvent,
} from '@/recognition/HandScanner';
import { MODE_CONFIGS, type PrimaryRecognitionMode } from '@/recognition/modes';

type CameraMode = 'sign-to-fil' | 'fil-to-sign' | 'practice';

function parseMode(raw?: string): CameraMode | null {
  if (raw === 'sign-to-fil' || raw === 'sign-to-en') return 'sign-to-fil';
  if (raw === 'fil-to-sign' || raw === 'en-to-sign') return 'fil-to-sign';
  if (raw === 'practice') return 'practice';
  return null;
}

const REC_MODE_OPTIONS: ModeOption<PrimaryRecognitionMode>[] = [
  {
    id: 'mixed',
    label: MODE_CONFIGS.mixed.shortLabel,
    description: MODE_CONFIGS.mixed.description,
    icon: 'layers-outline',
  },
  {
    id: 'static',
    label: MODE_CONFIGS.static.shortLabel,
    description: MODE_CONFIGS.static.description,
    icon: 'hand-left-outline',
  },
  {
    id: 'dynamic',
    label: MODE_CONFIGS.dynamic.shortLabel,
    description: MODE_CONFIGS.dynamic.description,
    icon: 'pulse-outline',
  },
];

export default function PracticeScreen() {
  const theme = useTheme();
  const params = useLocalSearchParams<{ mode?: string }>();
  const { language, lessons, progress, settings, customSigns, builtInSignSettings } = useApp();

  const paramMode = parseMode(params.mode);
  const [selectedMode, setSelectedMode] = useState<{ fromParam: CameraMode | null; active: CameraMode }>({
    fromParam: paramMode,
    active: paramMode ?? 'sign-to-fil',
  });

  const mode: CameraMode =
    paramMode && paramMode !== selectedMode.fromParam ? paramMode : selectedMode.active;

  const setMode = (next: CameraMode) => {
    setSelectedMode({ fromParam: paramMode, active: next });
  };

  // Practice recognition mode (defaults to 'mixed')
  const [recMode, setRecMode] = useState<PrimaryRecognitionMode>('mixed');
  const [target, setTarget] = useState<string | null>(null);
  const [detected, setDetected] = useState<{ label: string | null; confidence: number }>({
    label: null,
    confidence: 0,
  });
  const [history, setHistory] = useState<{ label: string; confidence: number; kind: string }[]>([]);
  const [lastMatched, setLastMatched] = useState<string | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);
  const [telemetry, setTelemetry] = useState<EngineTelemetryPayload>({
    state: 'IDLE',
    mode: 'mixed',
    handCount: 0,
    isMoving: false,
    holdProgress: 0,
    liveLabel: null,
    confidence: 0,
    fps: 0,
    cameraFps: 0,
    inferMs: 0,
  });
  const dynamicHoldUntilRef = useRef(0);

  const practiceCatalog = useMemo(() => {
    void customSigns;
    void builtInSignSettings;
    return getSupportedSignCatalog(language, recMode);
  }, [language, recMode, customSigns, builtInSignSettings]);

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

  const handleRecModeChange = (next: PrimaryRecognitionMode) => {
    if (next === recMode) return;
    setRecMode(next);
    setDetected({ label: null, confidence: 0 });
    setLastMatched(null);
    dynamicHoldUntilRef.current = 0;
  };

  const handleMatch = (label: string) => {
    setLastMatched(label);
    if (Platform.OS !== 'web') {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    }
  };

  const handlePracticeEvent = (ev: RecognitionEvent) => {
    if ((ev.kind === 'static' || ev.kind === 'dynamic') && ev.label) {
      const display = lookupInfo(ev.label)?.primary ?? ev.label;
      setHistory((prev) => [{ label: display, confidence: ev.confidence, kind: ev.kind }, ...prev].slice(0, 6));
      if (ev.kind === 'dynamic') {
        dynamicHoldUntilRef.current = Date.now() + 2200;
        setDetected({ label: ev.label, confidence: ev.confidence });
      }
    }
  };

  const handlePracticeFromTranslator = (label: string) => {
    setTarget(label);
    setRecMode('mixed');
    setLastMatched(null);
    setMode('practice');
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.background }]} edges={['top']}>
      <TopStatsBar language={language} stats={progress.stats} />

      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <Centered style={styles.content}>
          {/* Top workspace switcher: Recognize | Lookup | Practice */}
          <View style={[styles.modeBar, { backgroundColor: theme.muted, borderColor: theme.border }]}>
            {(
              [
                { id: 'sign-to-fil', label: 'Recognize', icon: 'videocam-outline' },
                { id: 'fil-to-sign', label: 'Lookup', icon: 'search-outline' },
                { id: 'practice', label: 'Practice', icon: 'hand-left-outline' },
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
                    active && { backgroundColor: theme.card, borderColor: theme.border },
                    !active && pressed && { opacity: 0.78 },
                  ]}>
                  <Ionicons
                    name={tab.icon}
                    size={16}
                    color={active ? theme.tint : theme.textSecondary}
                  />
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.modeTabText,
                      { color: active ? theme.text : theme.textSecondary },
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
                <View style={styles.headerCopy}>
                  <Text style={[styles.title, { color: theme.text }]}>Practice Workspace</Text>
                  <Text style={[styles.subtitle, { color: theme.textSecondary }]}>
                    Train individual FSL signs or test recognition modes freely.
                  </Text>
                </View>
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
                  <Ionicons name="book-outline" size={16} color={theme.tint} />
                  <Text style={[styles.guideBtnText, { color: theme.text }]}>Guide</Text>
                </Pressable>
              </View>

              <ModeSelector
                options={REC_MODE_OPTIONS}
                value={recMode}
                onChange={handleRecModeChange}
                showDescription
              />

              <View style={[styles.cameraFrame, { borderColor: theme.border }]}>
                <HandScanner
                  language={language}
                  mode={recMode}
                  targetLabel={effectiveTarget}
                  paused={guideOpen}
                  enableDynamic={recMode !== 'static'}
                  height={350}
                  onPrediction={(label, confidence) => {
                    if (!label && Date.now() < dynamicHoldUntilRef.current) return;
                    setDetected((prev) =>
                      prev.label === label && Math.abs(prev.confidence - confidence) < 0.05
                        ? prev
                        : { label, confidence },
                    );
                  }}
                  onRecognitionEvent={handlePracticeEvent}
                  onEngineState={setTelemetry}
                  onMatch={handleMatch}
                />
              </View>

              {/* Status & confidence readout */}
              {effectiveTarget && lastMatched === effectiveTarget ? (
                <Card
                  style={[
                    styles.matchCard,
                    { borderColor: theme.tint, backgroundColor: theme.greenSoft },
                  ]}>
                  <Ionicons name="checkmark-circle" size={24} color={theme.accentGreen} />
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.matchTitle, { color: theme.accentGreen }]}>
                      Verified: {lookupInfo(effectiveTarget)?.primary ?? effectiveTarget}
                    </Text>
                    <Text style={[styles.matchSub, { color: theme.textSecondary }]}>
                      Select another sign below or switch back to Free mode.
                    </Text>
                  </View>
                </Card>
              ) : (
                <Card style={styles.readoutStrip}>
                  <View style={styles.readoutTop}>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={[styles.readoutLabel, { color: theme.textSecondary }]}>
                        {effectiveTarget ? 'Target sign' : 'Live recognition'}
                      </Text>
                      <Text style={[styles.readoutBig, { color: theme.text }]}>
                        {effectiveTarget
                          ? lookupInfo(effectiveTarget)?.primary ?? effectiveTarget
                          : detected.label
                            ? lookupInfo(detected.label)?.primary ?? detected.label
                            : 'Waiting for hand…'}
                      </Text>
                      {activeInfo?.secondary ? (
                        <Text style={[styles.readoutSecondary, { color: theme.textSecondary }]}>
                          {activeInfo.secondary}
                        </Text>
                      ) : null}
                    </View>
                    {detected.confidence > 0 && !effectiveTarget ? (
                      <StatusBadge
                        label={`${Math.round(detected.confidence * 100)}%`}
                        tone="primary"
                      />
                    ) : null}
                    {effectiveTarget ? (
                      <Pressable
                        hitSlop={8}
                        onPress={() => {
                          setTarget(null);
                          setLastMatched(null);
                        }}
                        style={[styles.clearPill, { backgroundColor: theme.muted }]}>
                        <Text style={[styles.clearLink, { color: theme.text }]}>Free mode</Text>
                      </Pressable>
                    ) : null}
                  </View>

                  {effectiveTarget && (
                    <>
                      <SignPreview
                        demo={targetDemo}
                        videoUrl={targetVocab?.previewMediaUrl}
                        referenceUrl={targetVocab?.referenceUrl}
                        referenceLabel={targetVocab?.referenceLabel}
                        title={lookupInfo(effectiveTarget)?.primary ?? effectiveTarget ?? undefined}
                        demoSize={175}
                        videoHeight={190}
                        compact
                      />
                      {activeInfo?.instructions ? (
                        <Text style={[styles.readoutHint, { color: theme.textSecondary }]}>
                          {activeInfo.instructions}
                        </Text>
                      ) : null}
                    </>
                  )}
                </Card>
              )}

              {/* Recent recognition history */}
              {history.length > 0 && (
                <View style={styles.historyBlock}>
                  <Text style={[styles.historyLabel, { color: theme.textSecondary }]}>
                    Recent recognitions
                  </Text>
                  <View style={styles.historyRow}>
                    {history.map((item, i) => (
                      <View
                        key={`${item.label}-${i}`}
                        style={[
                          styles.historyChip,
                          { backgroundColor: theme.card, borderColor: theme.border },
                        ]}>
                        <Text style={[styles.historyChipText, { color: theme.text }]}>
                          {item.label}
                        </Text>
                        <Text style={[styles.historyChipMeta, { color: theme.textSecondary }]}>
                          {Math.round(item.confidence * 100)}%
                        </Text>
                      </View>
                    ))}
                  </View>
                </View>
              )}

              <RecognitionPerfPanel telemetry={telemetry} visible={settings.show_perf_panel} />

              {/* Target sign catalog picker */}
              <View style={styles.pickerSection}>
                <Text style={[styles.sectionTitle, { color: theme.text }]}>
                  Practice signs ({practiceCatalog.length})
                </Text>
                <View style={styles.chipGrid}>
                  <Chip
                    label="Free mode"
                    active={effectiveTarget === null}
                    color={theme.tint}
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
                      color={theme.tint}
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
                mode={recMode}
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
    borderRadius: Radius.md,
    borderWidth: 1,
    gap: 4,
  },
  modeTab: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 40,
    paddingHorizontal: Spacing.xs + 2,
    paddingVertical: 8,
    borderRadius: Radius.sm + 1,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  modeTabText: { fontSize: 13.5, fontWeight: '700', flexShrink: 1 },
  headerRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  headerCopy: {
    flex: 1,
    minWidth: 180,
  },
  title: { fontSize: 21, fontWeight: '800', letterSpacing: -0.3 },
  subtitle: { fontSize: 12.5, lineHeight: 18, marginTop: 2 },
  guideBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 38,
    maxWidth: '100%',
    flexShrink: 0,
    borderWidth: 1,
    borderRadius: Radius.pill,
    paddingHorizontal: 13,
    paddingVertical: 7,
  },
  guideBtnText: { fontSize: 13, fontWeight: '700' },
  cameraFrame: {
    borderRadius: Radius.xl,
    borderWidth: 1,
    overflow: 'hidden',
  },
  readoutStrip: { gap: Spacing.sm, padding: Spacing.md + 2 },
  readoutTop: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  readoutLabel: { fontSize: 12, fontWeight: '600' },
  readoutBig: { fontSize: 20, fontWeight: '800', marginTop: 2 },
  readoutSecondary: { fontSize: 13, fontWeight: '500', marginTop: 1 },
  readoutHint: { fontSize: 13, lineHeight: 19 },
  clearPill: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: Radius.pill,
    minHeight: 34,
    justifyContent: 'center',
  },
  clearLink: { fontSize: 12.5, fontWeight: '700' },
  matchCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    padding: Spacing.md + 2,
  },
  matchTitle: { fontSize: 15.5, fontWeight: '700' },
  matchSub: { fontSize: 12.5, marginTop: 2 },
  historyBlock: { gap: Spacing.xs + 2 },
  historyLabel: { fontSize: 12, fontWeight: '600' },
  historyRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs + 2 },
  historyChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: Radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  historyChipText: { fontSize: 12.5, fontWeight: '700' },
  historyChipMeta: { fontSize: 11.5, fontWeight: '600', fontVariant: ['tabular-nums'] },
  pickerSection: { gap: Spacing.sm, marginTop: Spacing.xs },
  sectionTitle: { fontSize: 15, fontWeight: '700' },
  chipGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
});
