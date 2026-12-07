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

import { ResourceEmbed } from '@/components/ResourceEmbed';
import { SignDemoPlayer } from '@/components/SignDemoPlayer';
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
 * User-facing "What Can I Sign?" guide showing every recognizable sign for the active
 * language & mode with English translation, gloss, Trained AI vs. Starter badge,
 * offline animated 21-point hand-skeleton demo, ASL Lifeprint video, and instructions.
 */
export function SignGuideModal({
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
        <View style={[styles.topBar, { borderBottomColor: theme.border }]}>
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
            onPress={onClose}
            style={[styles.closeBtn, { borderColor: theme.border, backgroundColor: theme.card }]}
            accessibilityLabel="Close sign guide">
            <Ionicons name="close" size={20} color={theme.text} />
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
                                ? 'rgba(206, 130, 255, 0.2)'
                                : selectedSign.backing === 'trained'
                                  ? 'rgba(88, 204, 2, 0.16)'
                                  : 'rgba(28, 176, 246, 0.15)',
                          },
                        ]}>
                        <Text
                          style={[
                            styles.pillText,
                            {
                              color:
                                selectedSign.backing === 'custom'
                                  ? Palette.purpleDark
                                  : selectedSign.backing === 'trained'
                                    ? Palette.greenDark
                                    : Palette.blueDark,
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
                                ? 'rgba(206, 130, 255, 0.18)'
                                : theme.muted,
                          },
                        ]}>
                        <Text
                          style={[
                            styles.pillText,
                            {
                              color:
                                selectedSign.motion === 'dynamic'
                                  ? Palette.purpleDark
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
                    <Text style={[styles.detailEnglish, { color: theme.text }]}>
                      {selectedSign.english}
                    </Text>
                    <Text style={[styles.detailGloss, { color: Palette.blueDark }]}>
                      Gloss: {selectedSign.gloss}
                    </Text>
                  </View>
                </View>

                {/* Visual demo: verified tutorial preview when present, plus landmark skeleton for custom/FSL signs */}
                {selectedSign.previewMediaUrl ? (
                  <ResourceEmbed
                    key={selectedSign.previewMediaUrl}
                    url={selectedSign.previewMediaUrl}
                    externalUrl={selectedSign.referenceUrl}
                    externalLabel={
                      selectedSign.referenceLabel ??
                      (selectedSign.referenceUrl ? 'Full reference page' : undefined)
                    }
                    title={selectedSign.english}
                    height={220}
                  />
                ) : null}
                {selectedSign.demo &&
                (!selectedSign.previewMediaUrl || selectedSign.backing === 'custom') ? (
                  <SignDemoPlayer
                    demo={selectedSign.demo}
                    title={`${selectedSign.gloss} → ${selectedSign.english}`}
                    size={215}
                  />
                ) : null}

                <View style={[styles.tipBox, { backgroundColor: theme.muted }]}>
                  <Ionicons name="hand-left-outline" size={16} color={Palette.blue} />
                  <Text style={[styles.tipText, { color: theme.text }]}>
                    {selectedSign.instructions}
                  </Text>
                </View>

                <View style={styles.detailActions}>
                  {onPracticeSign && (
                    <ChunkyButton
                      title="Practice on Camera"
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
                      title="Test Translation"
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
                placeholder="Search English word, gloss, or letter…"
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

            {/* Sign Directory Grid */}
            <View style={styles.list}>
              {filtered.map((item) => {
                const isSelected = selectedSign?.id === item.id;
                return (
                  <Pressable
                    key={item.id}
                    onPress={() => setPicked({ key: contextKey, id: item.id })}
                    style={[
                      styles.rowCard,
                      {
                        backgroundColor: isSelected ? 'rgba(28, 176, 246, 0.1)' : theme.card,
                        borderColor: isSelected ? Palette.blue : theme.border,
                      },
                    ]}>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={[styles.rowEnglish, { color: theme.text }]}>
                        {item.english}
                      </Text>
                      <Text style={[styles.rowGloss, { color: theme.textSecondary }]}>
                        {item.gloss} · {item.hands === 2 ? '2 hands' : '1 hand'} ·{' '}
                        {item.motion === 'dynamic' ? 'Motion' : 'Hold'}
                      </Text>
                    </View>
                    <View style={styles.rowRight}>
                      {item.demo && (
                        <Ionicons name="play-circle" size={18} color={Palette.purple} />
                      )}
                      <View
                        style={[
                          styles.miniBadge,
                          {
                            backgroundColor:
                              item.backing === 'custom'
                                ? 'rgba(206, 130, 255, 0.2)'
                                : item.backing === 'trained'
                                  ? 'rgba(88, 204, 2, 0.16)'
                                  : theme.muted,
                          },
                        ]}>
                        <Text
                          style={[
                            styles.miniBadgeText,
                            {
                              color:
                                item.backing === 'custom'
                                  ? Palette.purpleDark
                                  : item.backing === 'trained'
                                    ? Palette.greenDark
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
    width: 36,
    height: 36,
    borderRadius: Radius.pill,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scroll: { padding: Spacing.lg, paddingBottom: Spacing.xxl * 2 },
  content: { gap: Spacing.md },
  detailCard: { gap: Spacing.md },
  detailHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.sm },
  pillRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 4 },
  pill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Radius.pill,
  },
  pillText: { fontSize: 11, fontWeight: '800' },
  detailEnglish: { fontSize: 22, fontWeight: '900' },
  detailGloss: { fontSize: 13, fontWeight: '800', marginTop: 2 },
  tipBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm,
    padding: Spacing.md,
    borderRadius: Radius.md,
  },
  tipText: { flex: 1, fontSize: 13, lineHeight: 19 },
  detailActions: { flexDirection: 'row', gap: Spacing.sm },
  filterBlock: { gap: Spacing.sm },
  searchInput: {
    borderWidth: 2,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: 10,
    fontSize: 14,
    fontWeight: '600',
  },
  filterRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs },
  list: { gap: Spacing.xs },
  rowCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingHorizontal: Spacing.md,
    paddingVertical: 12,
    borderRadius: Radius.md,
    borderWidth: 2,
  },
  rowEnglish: { fontSize: 15, fontWeight: '800' },
  rowGloss: { fontSize: 12 },
  rowRight: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  miniBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Radius.pill,
  },
  miniBadgeText: { fontSize: 11, fontWeight: '800' },
  emptyText: { textAlign: 'center', paddingVertical: Spacing.lg, fontSize: 13 },
});
