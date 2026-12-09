import { Ionicons } from '@expo/vector-icons';
import React, { useMemo, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { SignPreview } from '@/components/SignPreview';
import { Card, Centered, Chip, ChunkyButton } from '@/components/ui';
import { Palette, Radius, Spacing } from '@/constants/theme';
import { LANGUAGES } from '@/content/curriculum';
import {
  getSupportedSignCatalog,
  type SupportedSignInfo,
} from '@/content/sign-demos';
import { useApp } from '@/context/AppContext';
import { useTheme } from '@/hooks/use-theme';
import type { SignLanguage } from '@/lib/types';
import { MODE_CONFIGS, type RecognitionMode } from '@/recognition/modes';

type GuideFilter = 'all' | 'trained' | 'dynamic' | 'static';

export interface SignGuideModalProps {
  visible: boolean;
  onClose: () => void;
  language: SignLanguage;
  mode: RecognitionMode;
  initialSignId?: string | null;
  onPracticeSign?: (label: string) => void;
  onTestDecode?: (label: string) => void;
}

/**
 * User-facing "What Can I Sign?" guide showing every recognizable FSL sign for the active
 * mode with Filipino primary label, gloss, secondary English meaning, Trained AI vs. Starter
 * badge, offline animated 21-point hand-skeleton demo, tutorial video, and instructions.
 */
export function SignGuideModal(props: SignGuideModalProps) {
  if (!props.visible) return null;
  return <SignGuideModalContent {...props} />;
}

function SignGuideModalContent({
  visible,
  onClose,
  language,
  mode,
  initialSignId = null,
  onPracticeSign,
  onTestDecode,
}: SignGuideModalProps) {
  const theme = useTheme();
  const { customSigns } = useApp();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<GuideFilter>('all');
  const [picked, setPicked] = useState<{ key: string; id: string } | null>(null);

  const catalog = useMemo(() => {
    void customSigns;
    return getSupportedSignCatalog(language, mode);
  }, [language, mode, customSigns]);

  const contextKey = `${language}|${mode}|${initialSignId ?? ''}`;
  const selectedId =
    picked && picked.key === contextKey
      ? picked.id
      : initialSignId && catalog.some((c) => c.id === initialSignId)
        ? initialSignId
        : catalog[0]?.id ?? null;

  const selectedSign: SupportedSignInfo | null = useMemo(
    () => catalog.find((c) => c.id === selectedId) ?? catalog[0] ?? null,
    [catalog, selectedId],
  );

  const trainedCount = useMemo(
    () => catalog.filter((c) => c.backing === 'trained' || c.backing === 'custom').length,
    [catalog],
  );
  const customCount = useMemo(
    () => catalog.filter((c) => c.backing === 'custom').length,
    [catalog],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return catalog.filter((item) => {
      if (filter === 'trained' && item.backing !== 'trained' && item.backing !== 'custom') return false;
      if (filter === 'dynamic' && item.motion !== 'dynamic') return false;
      if (filter === 'static' && item.motion !== 'static') return false;
      if (!q) return true;
      return (
        item.filipino.toLowerCase().includes(q) ||
        item.english.toLowerCase().includes(q) ||
        item.gloss.toLowerCase().includes(q) ||
        item.id.toLowerCase().includes(q)
      );
    });
  }, [catalog, filter, search]);

  const modeCfg = MODE_CONFIGS[mode];

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}>
      <SafeAreaView style={[styles.safe, { backgroundColor: theme.background }]}>
        {/* Top bar */}
        <View style={[styles.topBar, { borderBottomColor: theme.border, backgroundColor: theme.card }]}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.topTitle, { color: theme.text }]}>
              {LANGUAGES[language].flag} {LANGUAGES[language].short} {modeCfg.label} Sign Guide
            </Text>
            <Text style={[styles.topSub, { color: theme.textSecondary }]}>
              {catalog.length} recognizable signs ({trainedCount} AI-trained
              {customCount > 0 ? ` incl. ${customCount} Custom` : ''} ·{' '}
              {catalog.length - trainedCount} Starter)
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            onPress={onClose}
            style={({ pressed }) => [
              styles.closeBtn,
              {
                borderColor: theme.border,
                backgroundColor: theme.muted,
                opacity: pressed ? 0.8 : 1,
              },
            ]}
            accessibilityLabel="Close sign guide">
            <Ionicons name="close" size={22} color={theme.text} />
          </Pressable>
        </View>

        <ScrollView contentContainerStyle={styles.scroll}>
          <Centered style={styles.content}>
            {/* Selected Sign Visual Demo Card */}
            {selectedSign && (
              <Card style={styles.detailCard}>
                <View style={styles.detailHeader}>
                  <View style={{ flex: 1 }}>
                    <View style={styles.pillRow}>
                      <View
                        style={[
                          styles.pill,
                          {
                            backgroundColor:
                              selectedSign.backing === 'custom'
                                ? theme.purpleSoft
                                : selectedSign.backing === 'trained'
                                  ? theme.greenSoft
                                  : theme.blueSoft,
                          },
                        ]}>
                        <Text
                          style={[
                            styles.pillText,
                            {
                              color:
                                selectedSign.backing === 'custom'
                                  ? theme.accentPurple
                                  : selectedSign.backing === 'trained'
                                    ? theme.accentGreen
                                    : theme.accentBlue,
                            },
                          ]}>
                          {selectedSign.backing === 'custom'
                            ? 'Custom AI'
                            : selectedSign.backing === 'trained'
                              ? 'Trained AI'
                              : 'Starter'}
                        </Text>
                      </View>
                      <View
                        style={[
                          styles.pill,
                          {
                            backgroundColor:
                              selectedSign.motion === 'dynamic'
                                ? theme.purpleSoft
                                : theme.muted,
                          },
                        ]}>
                        <Text
                          style={[
                            styles.pillText,
                            {
                              color:
                                selectedSign.motion === 'dynamic'
                                  ? theme.accentPurple
                                  : theme.textSecondary,
                            },
                          ]}>
                          {selectedSign.motion === 'dynamic' ? 'Motion' : 'Hold steady'}
                        </Text>
                      </View>
                      <View style={[styles.pill, { backgroundColor: theme.muted }]}>
                        <Text style={[styles.pillText, { color: theme.textSecondary }]}>
                          {selectedSign.hands === 2 ? '2 hands' : '1 hand'}
                        </Text>
                      </View>
                    </View>
                    <Text style={[styles.detailTitle, { color: theme.text }]}>
                      {selectedSign.filipino}
                    </Text>
                    <Text style={[styles.detailGloss, { color: theme.accentBlue }]}>
                      Gloss: {selectedSign.gloss}
                      {selectedSign.english &&
                      selectedSign.english.toLowerCase() !== selectedSign.filipino.toLowerCase()
                        ? ` · ${selectedSign.english}`
                        : ''}
                    </Text>
                  </View>
                </View>

                {/* Unified consistent Hand Preview (default) with optional real Video Tutorial toggle */}
                <SignPreview
                  demo={selectedSign.demo}
                  videoUrl={selectedSign.previewMediaUrl}
                  referenceUrl={selectedSign.referenceUrl}
                  referenceLabel={selectedSign.referenceLabel}
                  title={`${selectedSign.gloss} · ${selectedSign.filipino}`}
                  demoSize={215}
                  videoHeight={220}
                />

                <View style={[styles.tipBox, { backgroundColor: theme.muted }]}>
                  <Ionicons name="hand-left-outline" size={17} color={theme.accentBlue} />
                  <Text style={[styles.tipText, { color: theme.text }]}>
                    {selectedSign.instructions}
                  </Text>
                </View>

                <View style={styles.detailActions}>
                  {onPracticeSign && (
                    <ChunkyButton
                      title="Practice"
                      variant="green"
                      compact
                      icon="camera"
                      onPress={() => {
                        onPracticeSign(selectedSign.id);
                        onClose();
                      }}
                      style={{ flex: 1 }}
                    />
                  )}
                  {onTestDecode && (
                    <ChunkyButton
                      title="Test Decode"
                      variant="outline"
                      compact
                      icon="flash-outline"
                      onPress={() => {
                        onTestDecode(selectedSign.id);
                        onClose();
                      }}
                      style={{ flex: 1 }}
                    />
                  )}
                </View>
              </Card>
            )}

            {/* Search & Filters */}
            <View style={styles.filterBlock}>
              <TextInput
                value={search}
                onChangeText={setSearch}
                placeholder="Search Filipino word, gloss, or letter…"
                placeholderTextColor={theme.textSecondary}
                style={[
                  styles.searchInput,
                  { color: theme.text, borderColor: theme.border, backgroundColor: theme.card },
                ]}
              />
              <View style={styles.filterRow}>
                {(
                  [
                    { id: 'all', label: `All (${catalog.length})` },
                    { id: 'trained', label: `Trained AI (${trainedCount})` },
                    { id: 'dynamic', label: 'Motion' },
                    { id: 'static', label: 'Static' },
                  ] as const
                ).map((f) => (
                  <Chip
                    key={f.id}
                    label={f.label}
                    active={filter === f.id}
                    color={f.id === 'trained' ? Palette.green : Palette.blue}
                    onPress={() => setFilter(f.id)}
                  />
                ))}
              </View>
            </View>

            {/* Sign Directory List */}
            <View style={styles.list}>
              {filtered.map((item) => {
                const isSelected = selectedSign?.id === item.id;
                return (
                  <Pressable
                    key={item.id}
                    accessibilityRole="button"
                    onPress={() => setPicked({ key: contextKey, id: item.id })}
                    style={({ pressed }) => [
                      styles.rowCard,
                      {
                        backgroundColor: isSelected ? theme.blueSoft : theme.card,
                        borderColor: isSelected ? Palette.blue : theme.border,
                        opacity: pressed ? 0.88 : 1,
                      },
                    ]}>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={[styles.rowTitle, { color: theme.text }]}>
                        {item.filipino}
                      </Text>
                      <Text style={[styles.rowGloss, { color: theme.textSecondary }]}>
                        {item.gloss}
                        {item.english && item.english.toLowerCase() !== item.filipino.toLowerCase()
                          ? ` · ${item.english}`
                          : ''}{' '}
                        · {item.hands === 2 ? '2H' : '1H'} ·{' '}
                        {item.motion === 'dynamic' ? 'Motion' : 'Hold'}
                      </Text>
                    </View>
                    <View style={styles.rowRight}>
                      {item.previewMediaUrl && (
                        <Ionicons name="videocam-outline" size={16} color={theme.accentBlue} />
                      )}
                      {item.demo && (
                        <Ionicons name="hand-left-outline" size={16} color={theme.accentPurple} />
                      )}
                      <View
                        style={[
                          styles.miniBadge,
                          {
                            backgroundColor:
                              item.backing === 'custom'
                                ? theme.purpleSoft
                                : item.backing === 'trained'
                                  ? theme.greenSoft
                                  : theme.muted,
                          },
                        ]}>
                        <Text
                          style={[
                            styles.miniBadgeText,
                            {
                              color:
                                item.backing === 'custom'
                                  ? theme.accentPurple
                                  : item.backing === 'trained'
                                    ? theme.accentGreen
                                    : theme.textSecondary,
                            },
                          ]}>
                          {item.backing === 'custom'
                            ? 'Custom'
                            : item.backing === 'trained'
                              ? 'AI'
                              : 'Starter'}
                        </Text>
                      </View>
                    </View>
                  </Pressable>
                );
              })}
              {filtered.length === 0 && (
                <Text style={[styles.emptyText, { color: theme.textSecondary }]}>
                  No signs match “{search}”.
                </Text>
              )}
            </View>
          </Centered>
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
    borderBottomWidth: 1,
  },
  topTitle: { fontSize: 18, fontWeight: '900' },
  topSub: { fontSize: 12, marginTop: 2 },
  closeBtn: {
    width: 44,
    height: 44,
    borderRadius: Radius.pill,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scroll: { padding: Spacing.lg, paddingBottom: Spacing.xxl * 2 },
  content: { gap: Spacing.md },
  detailCard: { gap: Spacing.md },
  detailHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.sm },
  pillRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 6 },
  pill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radius.pill,
  },
  pillText: { fontSize: 11, fontWeight: '800' },
  detailTitle: { fontSize: 23, fontWeight: '900', letterSpacing: -0.3 },
  detailGloss: { fontSize: 13, fontWeight: '800', marginTop: 3 },
  tipBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm,
    padding: Spacing.md,
    borderRadius: Radius.md,
  },
  tipText: { flex: 1, fontSize: 13, lineHeight: 20 },
  detailActions: { flexDirection: 'row', gap: Spacing.sm },
  filterBlock: { gap: Spacing.sm },
  searchInput: {
    borderWidth: 1.5,
    borderRadius: Radius.md,
    minHeight: 48,
    paddingHorizontal: Spacing.md,
    paddingVertical: 11,
    fontSize: 15,
    fontWeight: '600',
  },
  filterRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  list: { gap: Spacing.sm },
  rowCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    minHeight: 60,
    paddingHorizontal: Spacing.md,
    paddingVertical: 12,
    borderRadius: Radius.lg,
    borderWidth: 1.5,
  },
  rowTitle: { fontSize: 15, fontWeight: '800' },
  rowGloss: { fontSize: 12, lineHeight: 17 },
  rowRight: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  miniBadge: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: Radius.pill,
  },
  miniBadgeText: { fontSize: 11, fontWeight: '800' },
  emptyText: { textAlign: 'center', paddingVertical: Spacing.lg, fontSize: 14 },
});
