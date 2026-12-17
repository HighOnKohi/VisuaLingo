import { Ionicons } from '@expo/vector-icons';
import { useCameraPermissions } from 'expo-camera';
import { useIsFocused } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  AppState,
  Linking,
  Platform,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';

import { isNativeHandTrackerAvailable } from '../../modules/visualingo-hand-tracker';
import { AdminBulkBar, AdminBulkTrigger, BulkCheckbox } from '@/components/AdminBulkBar';
import {
  AdminBanner,
  AdminField,
  AdminSearchBar,
  AdminSegmentedFilter,
  AdminStatStrip,
} from '@/components/AdminPrimitives';
import AdminSignTrainerDom, { type CapturedSignTake } from '@/components/AdminSignTrainerDom';
import { NativeAdminSignTrainer } from '@/components/NativeAdminSignTrainer';
import { SignDemoPlayer } from '@/components/SignDemoPlayer';
import {
  type BadgeTone,
  Card,
  Chip,
  ChunkyButton,
  IconButton,
  ProgressBar,
  StatusBadge,
} from '@/components/ui';
import { Palette, Radius, Spacing } from '@/constants/theme';
import { useApp } from '@/context/AppContext';
import { useTheme } from '@/hooks/use-theme';
import {
  bulkToggleCustomSignsPublished,
  deleteCustomSign,
  saveCustomSign,
  toggleCustomSignPublished,
} from '@/lib/api';
import { isSafeHttpUrl } from '@/lib/embeds';
import type {
  CustomSign,
  CustomSignCategory,
  SignDemoData,
  SignLanguage,
} from '@/lib/types';
import {
  CUSTOM_SEQ_DIM,
  CUSTOM_STATIC_DIM,
  evaluateSampleConsistency,
  MIN_RECOMMENDED_TAKES,
  RECOMMENDED_TAKES,
  slugifySign,
} from '@/recognition/custom-signs';

const MemoAdminSignTrainerDom = React.memo(AdminSignTrainerDom);

const TRAINER_WEBCAM_DOM_PROPS: import('expo/dom').DOMProps = {
  scrollEnabled: false,
  nestedScrollEnabled: false,
  allowsInlineMediaPlayback: true,
  mediaPlaybackRequiresUserAction: false,
  style: { flex: 1, backgroundColor: '#0E1318' },
};

const TRAINER_VIDEO_DOM_PROPS: import('expo/dom').DOMProps = {
  scrollEnabled: true,
  nestedScrollEnabled: true,
  allowsInlineMediaPlayback: true,
  mediaPlaybackRequiresUserAction: false,
  style: { flex: 1, backgroundColor: '#0E1318' },
};

const CATEGORIES: { id: CustomSignCategory; label: string }[] = [
  { id: 'general', label: 'General' },
  { id: 'greetings', label: 'Greetings' },
  { id: 'courtesy', label: 'Courtesy' },
  { id: 'responses', label: 'Responses' },
  { id: 'people', label: 'People' },
  { id: 'needs', label: 'Needs' },
  { id: 'emotions', label: 'Emotions' },
  { id: 'alphabet', label: 'Alphabet' },
  { id: 'numbers', label: 'Numbers' },
];

type TrainerSubTab = 'library' | 'train';
type PublishFilter = 'all' | 'live' | 'draft';

interface DraftTake {
  id: string;
  vector: number[];
  hands: 1 | 2;
  durationMs: number;
  demo: SignDemoData | null;
  source: 'webcam' | 'video' | 'saved';
}

function confirmDelete(title: string, message: string, onConfirm: () => void) {
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined' && window.confirm(`${title}\n\n${message}`)) {
      onConfirm();
    }
  } else {
    Alert.alert(title, message, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: onConfirm },
    ]);
  }
}

export function AdminSignTrainer({
  onRequestScrollTop,
}: {
  onRequestScrollTop?: () => void;
} = {}) {
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const isWide = width >= 920;
  const isCompactRow = width < 600;
  const { customSigns, refreshCustomSigns } = useApp();
  const [camPerm, requestCamPerm] = useCameraPermissions();
  const isFocused = useIsFocused();
  const [appActive, setAppActive] = useState(() => AppState.currentState === 'active');

  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState) => {
      setAppActive(nextState === 'active');
    });
    return () => sub.remove();
  }, []);

  const [subTab, setSubTab] = useState<TrainerSubTab>(() =>
    customSigns.some((s) => s.language === 'fsl') ? 'library' : 'train',
  );
  const [libSearch, setLibSearch] = useState('');
  const [libFilter, setLibFilter] = useState<PublishFilter>('all');

  // Sign metadata state
  const [editId, setEditId] = useState<string | undefined>(undefined);
  const signLang: SignLanguage = 'fsl';
  const [english, setEnglish] = useState('');
  const [gloss, setGloss] = useState('');
  const [glossTouched, setGlossTouched] = useState(false);
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [category, setCategory] = useState<CustomSignCategory>('general');
  const [motion, setMotion] = useState<'static' | 'dynamic'>('dynamic');
  const [instructions, setInstructions] = useState('');
  const [previewUrl, setPreviewUrl] = useState('');
  const [isPublished, setIsPublished] = useState(true);

  // Capture mode & takes
  const [captureMode, setCaptureMode] = useState<'webcam' | 'video'>('webcam');
  const [takes, setTakes] = useState<DraftTake[]>([]);
  const [savedDemo, setSavedDemo] = useState<SignDemoData | null>(null);
  const [takeSeq, setTakeSeq] = useState(1);

  // Save/list UI state
  const [busy, setBusy] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedSignIds, setSelectedSignIds] = useState<string[]>([]);
  const [statusMsg, setStatusMsg] = useState<{ text: string; tone: 'ok' | 'err' | 'info' } | null>(
    null,
  );

  const vectors = useMemo(() => takes.map((t) => t.vector), [takes]);

  const consistency = useMemo(
    () => evaluateSampleConsistency(motion, vectors),
    [motion, vectors],
  );

  const activeDemo = useMemo<SignDemoData | null>(() => {
    if (takes.length === 0) return savedDemo;
    const medIdx = consistency.medoidIndex >= 0 ? consistency.medoidIndex : 0;
    const preferred = takes[medIdx]?.demo;
    if (preferred) return preferred;
    for (const t of takes) {
      if (t.demo) return t.demo;
    }
    return savedDemo;
  }, [takes, consistency.medoidIndex, savedDemo]);

  const detectedHands: 1 | 2 = useMemo(() => {
    const twoCount = takes.filter((t) => t.hands === 2).length;
    if (takes.length > 0) return twoCount >= Math.ceil(takes.length / 2) ? 2 : 1;
    return activeDemo?.hands ?? 1;
  }, [takes, activeDemo]);

  const approxKb = useMemo(() => {
    const bytes = JSON.stringify({ prototypes: vectors, demo: activeDemo }).length;
    return Math.max(1, Math.round(bytes / 1024));
  }, [vectors, activeDemo]);

  const handleEnglishChange = (val: string) => {
    setEnglish(val);
    if (!glossTouched) {
      setGloss(val.trim().toUpperCase().replace(/\s+/g, '-'));
    }
    if (!slugTouched) {
      setSlug(slugifySign(val, category));
    }
  };

  const handleCategoryChange = (next: CustomSignCategory) => {
    setCategory(next);
    if (!slugTouched && english.trim()) {
      setSlug(slugifySign(english, next));
    }
  };

  const handleMotionChange = (next: 'static' | 'dynamic') => {
    if (next === motion) return;
    if (takes.length > 0) {
      setStatusMsg({
        text: `Switched to ${next === 'dynamic' ? 'Movement' : 'Hold Steady'} — cleared previous incompatible takes.`,
        tone: 'info',
      });
      setTakes([]);
      setSavedDemo(null);
    }
    setMotion(next);
  };

  const handleCaptureTakeLatest = (take: CapturedSignTake) => {
    const expectedDim = motion === 'static' ? CUSTOM_STATIC_DIM : CUSTOM_SEQ_DIM;
    if (take.vector.length !== expectedDim) return;
    setTakes((prev) => [
      ...prev,
      {
        id: `take-${takeSeq}`,
        vector: take.vector,
        hands: take.hands,
        durationMs: take.durationMs,
        demo: take.demo,
        source: take.source,
      },
    ]);
    setTakeSeq((n) => n + 1);
    setStatusMsg(null);
  };

  const captureHandlerRef = useRef(handleCaptureTakeLatest);
  useEffect(() => {
    captureHandlerRef.current = handleCaptureTakeLatest;
  });

  const handleCaptureTake = useCallback(async (take: CapturedSignTake) => {
    captureHandlerRef.current(take);
  }, []);

  const removeTake = (id: string) => {
    setTakes((prev) => prev.filter((t) => t.id !== id));
  };

  const resetForm = () => {
    setEditId(undefined);
    setEnglish('');
    setGloss('');
    setGlossTouched(false);
    setSlug('');
    setSlugTouched(false);
    setCategory('general');
    setMotion('dynamic');
    setInstructions('');
    setPreviewUrl('');
    setIsPublished(true);
    setTakes([]);
    setSavedDemo(null);
    setStatusMsg(null);
  };

  const startNewSign = () => {
    resetForm();
    setSubTab('train');
    onRequestScrollTop?.();
  };

  const loadForEdit = (sign: CustomSign) => {
    setEditId(sign.id);
    setEnglish(sign.english);
    setGloss(sign.gloss);
    setGlossTouched(true);
    setSlug(sign.slug);
    setSlugTouched(true);
    setCategory(sign.category);
    setMotion(sign.motion);
    setInstructions(sign.instructions ?? '');
    setPreviewUrl(sign.preview_url ?? '');
    setIsPublished(sign.is_published);
    setSavedDemo(sign.demo);
    setTakes(
      sign.prototypes.map((vec, i) => ({
        id: `saved-${sign.id}-${i}`,
        vector: vec,
        hands: sign.hands,
        durationMs: sign.demo?.durationMs ?? 1200,
        demo: i === 0 ? sign.demo : null,
        source: 'saved',
      })),
    );
    setStatusMsg({
      text: `Editing "${sign.english}" (${sign.prototypes.length} saved takes). Record additional takes to boost accuracy!`,
      tone: 'info',
    });
    setSubTab('train');
    onRequestScrollTop?.();
  };

  const handleSave = async () => {
    setStatusMsg(null);
    const cleanEnglish = english.trim();
    const cleanSlug = slugifySign(slug || cleanEnglish, category);
    const cleanGloss = (gloss.trim() || cleanEnglish.toUpperCase()).slice(0, 48);
    const cleanPreview = previewUrl.trim() || null;

    if (!cleanEnglish || !cleanSlug) {
      setStatusMsg({ text: 'Enter a sign word or phrase first.', tone: 'err' });
      return;
    }
    if (cleanPreview && !isSafeHttpUrl(cleanPreview)) {
      setStatusMsg({
        text: 'Tutorial Video URL must be a valid http(s) link (or leave it empty).',
        tone: 'err',
      });
      return;
    }
    if (takes.length === 0) {
      setStatusMsg({
        text: 'Capture at least 1 landmark take (3–5 takes recommended) before saving.',
        tone: 'err',
      });
      return;
    }

    setBusy(true);
    try {
      await saveCustomSign({
        id: editId,
        language: signLang,
        slug: cleanSlug,
        gloss: cleanGloss,
        english: cleanEnglish,
        category,
        motion,
        hands: detectedHands,
        instructions: instructions.trim() || null,
        preview_url: cleanPreview,
        demo: activeDemo,
        prototypes: vectors,
        sample_count: takes.length,
        consistency_score: takes.length >= 2 ? consistency.score : null,
        is_published: isPublished,
      });
      await refreshCustomSigns();
      const savedName = cleanEnglish;
      const wasPublished = isPublished;
      resetForm();
      setSubTab('library');
      setStatusMsg({
        text: wasPublished
          ? `Saved & published "${savedName}" (FSL)! Learners can now recognize and view it live.`
          : `Saved draft "${savedName}" (FSL). Toggle Live when ready to roll out.`,
        tone: 'ok',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not save custom sign.';
      const needsSql =
        msg.includes('custom_signs') || msg.includes('42P01') || msg.includes('PGRST205');
      setStatusMsg({
        text: needsSql
          ? `${msg} — Run supabase/migrations/20261207000000_custom_signs.sql in your Supabase SQL Editor first.`
          : msg,
        tone: 'err',
      });
    } finally {
      setBusy(false);
    }
  };

  const allFslSigns = useMemo(
    () => customSigns.filter((s) => s.language === 'fsl'),
    [customSigns],
  );

  const libStats = useMemo(() => {
    let live = 0;
    for (const s of allFslSigns) {
      if (s.is_published) live += 1;
    }
    return {
      total: allFslSigns.length,
      live,
      draft: allFslSigns.length - live,
    };
  }, [allFslSigns]);

  const filteredSigns = useMemo(() => {
    const q = libSearch.trim().toLowerCase();
    return allFslSigns.filter((s) => {
      if (libFilter === 'live' && !s.is_published) return false;
      if (libFilter === 'draft' && s.is_published) return false;
      if (!q) return true;
      return (
        s.english.toLowerCase().includes(q) ||
        s.gloss.toLowerCase().includes(q) ||
        s.category.toLowerCase().includes(q)
      );
    });
  }, [allFslSigns, libFilter, libSearch]);

  const tierColors: Record<typeof consistency.tier, { tone: BadgeTone; label: string }> = {
    insufficient: { tone: 'info', label: 'Need 3+ takes' },
    low: { tone: 'danger', label: 'Low consistency' },
    fair: { tone: 'warning', label: 'Fair consistency' },
    good: { tone: 'success', label: 'Good accuracy' },
    excellent: { tone: 'success', label: 'Excellent accuracy' },
  };
  const tierMeta = tierColors[consistency.tier];

  const isExternalEmbedLink =
    Boolean(previewUrl.trim()) &&
    /youtube\.com|youtu\.be|vimeo\.com|drive\.google\.com/i.test(previewUrl);

  const inputStyle = [
    styles.input,
    { color: theme.text, borderColor: theme.border, backgroundColor: theme.card },
  ];

  const detailsDone = Boolean(english.trim());
  const captureDone = takes.length >= MIN_RECOMMENDED_TAKES;
  const readyToPublish = detailsDone && takes.length >= 1;

  return (
    <View style={styles.root}>
      {/* Top sub-view switcher so Library browsing does not initialize the camera */}
      <AdminSegmentedFilter
        value={subTab}
        onChange={(next) => {
          setSubTab(next);
          setStatusMsg(null);
        }}
        options={[
          { id: 'library', label: 'Library', count: libStats.total, icon: 'albums-outline' },
          {
            id: 'train',
            label: editId ? 'Edit Sign' : 'Train Sign',
            icon: editId ? 'create-outline' : 'sparkles-outline',
          },
        ]}
      />

      {statusMsg && (
        <AdminBanner
          tone={statusMsg.tone}
          text={statusMsg.text}
          onDismiss={() => setStatusMsg(null)}
        />
      )}

      {/* ---------------- LIBRARY VIEW ---------------- */}
      {subTab === 'library' && (
        <>
          <AdminStatStrip
            items={[
              { label: 'Custom signs', value: libStats.total, tone: 'neutral' },
              { label: 'Live', value: libStats.live, tone: 'success' },
              { label: 'Drafts', value: libStats.draft, tone: 'warning' },
            ]}
          />

          <Card style={styles.card}>
            <View style={styles.rowBetween}>
              <Text style={[styles.heading, { color: theme.text }]}>
                Saved FSL Custom Signs ({libStats.total})
              </Text>
              <View style={styles.headerActions}>
                {filteredSigns.length > 0 && (
                  <AdminBulkTrigger
                    active={selectMode}
                    onPress={() => {
                      setSelectMode((m) => !m);
                      setSelectedSignIds([]);
                    }}
                  />
                )}
                <ChunkyButton
                  title="Train new sign"
                  variant="green"
                  compact
                  icon="add"
                  onPress={startNewSign}
                />
              </View>
            </View>

            <View style={isWide ? styles.toolbarRowWide : styles.stackGap}>
              <View style={isWide ? styles.flexOne : undefined}>
                <AdminSearchBar
                  value={libSearch}
                  onChangeText={setLibSearch}
                  placeholder="Search custom signs by word, gloss, or category…"
                  resultCountLabel={`${filteredSigns.length}/${libStats.total}`}
                />
              </View>
              <AdminSegmentedFilter
                value={libFilter}
                onChange={setLibFilter}
                style={isWide ? { minWidth: 260 } : undefined}
                options={[
                  { id: 'all', label: 'All', count: libStats.total },
                  { id: 'live', label: 'Live', count: libStats.live },
                  { id: 'draft', label: 'Drafts', count: libStats.draft },
                ]}
              />
            </View>

            <AdminBulkBar
              active={selectMode}
              selectedCount={selectedSignIds.length}
              totalCount={filteredSigns.length}
              busy={busy}
              enableLabel="Publish"
              disableLabel="Draft"
              onSelectAll={() => setSelectedSignIds(filteredSigns.map((s) => s.id))}
              onClear={() => setSelectedSignIds([])}
              onBulkEnable={async () => {
                if (selectedSignIds.length === 0) return;
                setBusy(true);
                setStatusMsg(null);
                try {
                  await bulkToggleCustomSignsPublished(selectedSignIds, true);
                  await refreshCustomSigns();
                  setStatusMsg({
                    text: `Published ${selectedSignIds.length} custom ${selectedSignIds.length === 1 ? 'sign' : 'signs'}.`,
                    tone: 'ok',
                  });
                  setSelectedSignIds([]);
                  setSelectMode(false);
                } catch (err) {
                  setStatusMsg({
                    text: err instanceof Error ? err.message : 'Bulk publish failed.',
                    tone: 'err',
                  });
                } finally {
                  setBusy(false);
                }
              }}
              onBulkDisable={async () => {
                if (selectedSignIds.length === 0) return;
                setBusy(true);
                setStatusMsg(null);
                try {
                  await bulkToggleCustomSignsPublished(selectedSignIds, false);
                  await refreshCustomSigns();
                  setStatusMsg({
                    text: `Moved ${selectedSignIds.length} custom ${selectedSignIds.length === 1 ? 'sign' : 'signs'} to Draft.`,
                    tone: 'info',
                  });
                  setSelectedSignIds([]);
                  setSelectMode(false);
                } catch (err) {
                  setStatusMsg({
                    text: err instanceof Error ? err.message : 'Bulk draft update failed.',
                    tone: 'err',
                  });
                } finally {
                  setBusy(false);
                }
              }}
            />

            {filteredSigns.length === 0 ? (
              <Text style={[styles.emptyText, { color: theme.textSecondary }]}>
                {allFslSigns.length === 0
                  ? 'No custom signs saved yet. Tap "+ Train new sign" above to capture 3–5 takes.'
                  : 'No custom signs match this search or filter.'}
              </Text>
            ) : (
              filteredSigns.map((sign) => {
                const checked = selectedSignIds.includes(sign.id);
                const isDyn = sign.motion === 'dynamic';
                return (
                  <View key={sign.id} style={[styles.itemRowWrap, { borderTopColor: theme.border }]}>
                    <View style={styles.rowTop}>
                      {selectMode && (
                        <BulkCheckbox
                          checked={checked}
                          onPress={() =>
                            setSelectedSignIds((prev) =>
                              prev.includes(sign.id)
                                ? prev.filter((x) => x !== sign.id)
                                : [...prev, sign.id],
                            )
                          }
                          label={`Select ${sign.english}`}
                        />
                      )}
                      <View
                        style={[
                          styles.leadingIconBox,
                          { backgroundColor: isDyn ? theme.blueSoft : theme.greenSoft },
                        ]}>
                        <Ionicons
                          name={isDyn ? 'pulse-outline' : 'hand-left-outline'}
                          size={18}
                          color={isDyn ? theme.accentBlue : theme.accentGreen}
                        />
                      </View>
                      <Pressable
                        disabled={!selectMode}
                        onPress={() =>
                          setSelectedSignIds((prev) =>
                            prev.includes(sign.id)
                              ? prev.filter((x) => x !== sign.id)
                              : [...prev, sign.id],
                          )
                        }
                        style={styles.flexOne}>
                        <View style={styles.savedTitleRow}>
                          <Text style={[styles.savedName, { color: theme.text }]} numberOfLines={1}>
                            {sign.english}
                          </Text>
                          <StatusBadge
                            label={sign.is_published ? 'Live' : 'Draft'}
                            tone={sign.is_published ? 'success' : 'warning'}
                          />
                        </View>
                        {!isCompactRow && (
                          <Text style={[styles.listSub, { color: theme.textSecondary }]}>
                            {sign.gloss} · {isDyn ? 'Motion' : 'Static'} · {sign.hands}H ·{' '}
                            {sign.sample_count} takes
                            {sign.consistency_score !== null
                              ? ` · ${Math.round(sign.consistency_score * 100)}% consistency`
                              : ''}
                          </Text>
                        )}
                      </Pressable>

                      {!selectMode && !isCompactRow && (
                        <View style={styles.rowControls}>
                          <Switch
                            value={sign.is_published}
                            disabled={togglingId === sign.id}
                            onValueChange={async (next) => {
                              setTogglingId(sign.id);
                              setStatusMsg(null);
                              try {
                                await toggleCustomSignPublished(sign.id, next);
                                await refreshCustomSigns();
                                if (editId === sign.id) setIsPublished(next);
                              } catch (err) {
                                setStatusMsg({
                                  text:
                                    err instanceof Error
                                      ? err.message
                                      : 'Could not update sign status.',
                                  tone: 'err',
                                });
                              } finally {
                                setTogglingId(null);
                              }
                            }}
                            trackColor={{ false: theme.border, true: Palette.primary }}
                          />
                          <IconButton
                            icon="create-outline"
                            label={`Edit ${sign.english}`}
                            tone="info"
                            shape="rounded"
                            size={38}
                            onPress={() => loadForEdit(sign)}
                          />
                          <IconButton
                            icon="trash-outline"
                            label={`Delete ${sign.english}`}
                            tone="danger"
                            shape="rounded"
                            size={38}
                            onPress={() =>
                              confirmDelete(
                                'Delete custom sign',
                                `Remove "${sign.english}" (${sign.language.toUpperCase()}) from VisuaLingo for all users?`,
                                async () => {
                                  try {
                                    await deleteCustomSign(sign.id);
                                    await refreshCustomSigns();
                                    if (editId === sign.id) resetForm();
                                    setStatusMsg({ text: `Deleted "${sign.english}".`, tone: 'info' });
                                  } catch (err) {
                                    setStatusMsg({
                                      text: err instanceof Error ? err.message : 'Delete failed.',
                                      tone: 'err',
                                    });
                                  }
                                },
                              )
                            }
                          />
                        </View>
                      )}

                      {!selectMode && isCompactRow && (
                        <Switch
                          value={sign.is_published}
                          disabled={togglingId === sign.id}
                          onValueChange={async (next) => {
                            setTogglingId(sign.id);
                            setStatusMsg(null);
                            try {
                              await toggleCustomSignPublished(sign.id, next);
                              await refreshCustomSigns();
                              if (editId === sign.id) setIsPublished(next);
                            } catch (err) {
                              setStatusMsg({
                                text:
                                  err instanceof Error
                                    ? err.message
                                    : 'Could not update sign status.',
                                tone: 'err',
                              });
                            } finally {
                              setTogglingId(null);
                            }
                          }}
                          trackColor={{ false: theme.border, true: Palette.primary }}
                        />
                      )}
                    </View>

                    {!selectMode && isCompactRow && (
                      <View style={styles.rowBottomMobile}>
                        <Text
                          style={[styles.listSub, styles.flexOne, { color: theme.textSecondary }]}
                          numberOfLines={1}>
                          {sign.gloss} · {sign.hands}H · {sign.sample_count} takes
                        </Text>
                        <View style={styles.rowControls}>
                          <IconButton
                            icon="create-outline"
                            label={`Edit ${sign.english}`}
                            tone="info"
                            shape="rounded"
                            size={38}
                            onPress={() => loadForEdit(sign)}
                          />
                          <IconButton
                            icon="trash-outline"
                            label={`Delete ${sign.english}`}
                            tone="danger"
                            shape="rounded"
                            size={38}
                            onPress={() =>
                              confirmDelete(
                                'Delete custom sign',
                                `Remove "${sign.english}" (${sign.language.toUpperCase()}) from VisuaLingo for all users?`,
                                async () => {
                                  try {
                                    await deleteCustomSign(sign.id);
                                    await refreshCustomSigns();
                                    if (editId === sign.id) resetForm();
                                    setStatusMsg({ text: `Deleted "${sign.english}".`, tone: 'info' });
                                  } catch (err) {
                                    setStatusMsg({
                                      text: err instanceof Error ? err.message : 'Delete failed.',
                                      tone: 'err',
                                    });
                                  }
                                },
                              )
                            }
                          />
                        </View>
                      </View>
                    )}
                  </View>
                );
              })
            )}
          </Card>
        </>
      )}

      {/* ---------------- TRAIN / EDIT SIGN VIEW ---------------- */}
      {subTab === 'train' && (
        <>
          {/* 3-Step Workflow Stepper */}
          <View
            style={[
              styles.stepperBar,
              { backgroundColor: theme.elevated, borderColor: theme.border },
            ]}>
            <View style={styles.stepPill}>
              <Ionicons
                name={detailsDone ? 'checkmark-circle' : 'ellipse-outline'}
                size={16}
                color={detailsDone ? theme.accentGreen : theme.textSecondary}
              />
              <Text style={[styles.stepText, { color: theme.text }]}>1. Details</Text>
            </View>
            <View style={[styles.stepDivider, { backgroundColor: theme.border }]} />
            <View style={styles.stepPill}>
              <Ionicons
                name={captureDone ? 'checkmark-circle' : 'ellipse-outline'}
                size={16}
                color={captureDone ? theme.accentGreen : theme.textSecondary}
              />
              <Text style={[styles.stepText, { color: theme.text }]}>
                2. Capture ({takes.length}/{RECOMMENDED_TAKES})
              </Text>
            </View>
            <View style={[styles.stepDivider, { backgroundColor: theme.border }]} />
            <View style={styles.stepPill}>
              <Ionicons
                name={readyToPublish ? 'checkmark-circle' : 'ellipse-outline'}
                size={16}
                color={readyToPublish ? theme.accentGreen : theme.textSecondary}
              />
              <Text style={[styles.stepText, { color: theme.text }]}>3. Publish</Text>
            </View>
          </View>

          {/* ---------------- Step 1 · Sign Details ---------------- */}
          <Card style={styles.card}>
            <View style={styles.rowBetween}>
              <View style={styles.flexOne}>
                <Text style={[styles.heading, { color: theme.text }]}>
                  {editId ? `Step 1 · Edit "${english || slug}"` : 'Step 1 · Sign Details'}
                </Text>
                <Text style={[styles.sub, { color: theme.textSecondary }]}>
                  Zero video is stored in Supabase — only compact normalized hand-landmark coordinates.
                </Text>
              </View>
              {editId && (
                <ChunkyButton
                  title="Cancel edit"
                  variant="outline"
                  compact
                  onPress={() => {
                    resetForm();
                    setSubTab('library');
                  }}
                />
              )}
            </View>

            <AdminField label="Sign motion type">
              <AdminSegmentedFilter
                value={motion}
                onChange={handleMotionChange}
                options={[
                  { id: 'dynamic', label: 'Movement (Dynamic)', icon: 'pulse-outline' },
                  { id: 'static', label: 'Hold Steady (Static)', icon: 'hand-left-outline' },
                ]}
              />
            </AdminField>

            <AdminField label="Sign word or phrase" required>
              <TextInput
                value={english}
                onChangeText={handleEnglishChange}
                placeholder="e.g. Kape, Magandang gabi, Paumanhin"
                placeholderTextColor={theme.textSecondary}
                style={inputStyle}
              />
            </AdminField>

            <View style={styles.twoCol}>
              <AdminField label="Gloss" style={styles.flexOne}>
                <TextInput
                  value={gloss}
                  onChangeText={(v) => {
                    setGloss(v);
                    setGlossTouched(true);
                  }}
                  placeholder="KAPE"
                  placeholderTextColor={theme.textSecondary}
                  style={inputStyle}
                />
              </AdminField>
              <AdminField label="Slug ID" style={styles.flexOne}>
                <TextInput
                  value={slug}
                  onChangeText={(v) => {
                    setSlug(v);
                    setSlugTouched(true);
                  }}
                  placeholder="kape"
                  autoCapitalize="none"
                  placeholderTextColor={theme.textSecondary}
                  style={inputStyle}
                />
              </AdminField>
            </View>

            <AdminField label="Category">
              <View style={styles.chipRow}>
                {CATEGORIES.map((c) => (
                  <Chip
                    key={c.id}
                    label={c.label}
                    active={category === c.id}
                    color={Palette.primary}
                    onPress={() => handleCategoryChange(c.id)}
                  />
                ))}
              </View>
            </AdminField>

            <AdminField label="Signing instructions" hint="Shown to learners">
              <TextInput
                value={instructions}
                onChangeText={setInstructions}
                placeholder="Describe handshape, starting location, and movement clearly…"
                placeholderTextColor={theme.textSecondary}
                multiline
                style={[inputStyle, { minHeight: 68 }]}
              />
            </AdminField>

            <AdminField label="Optional tutorial video link" hint="YouTube / MP4">
              <TextInput
                value={previewUrl}
                onChangeText={setPreviewUrl}
                placeholder="https://youtu.be/... or https://.../demo.mp4"
                autoCapitalize="none"
                keyboardType="url"
                placeholderTextColor={theme.textSecondary}
                style={inputStyle}
              />
            </AdminField>

            {isExternalEmbedLink && (
              <AdminBanner
                tone="info"
                text="Learners will see this tutorial video in Sign Guide & Type-to-Sign. Capture the recognition landmarks below via Webcam or a local .mp4 clip."
              />
            )}
          </Card>

          {/* ---------------- Step 2 · Capture Landmarks ---------------- */}
          <Card style={styles.card}>
            <Text style={[styles.heading, { color: theme.text }]}>
              Step 2 · Capture Landmarks
            </Text>
            <Text style={[styles.sub, { color: theme.textSecondary }]}>
              Record 3–5 natural takes on your webcam (recommended) or extract coordinates locally from a video clip.
            </Text>

            <AdminSegmentedFilter
              value={captureMode}
              onChange={setCaptureMode}
              options={[
                { id: 'webcam', label: 'Webcam Multi-Take', icon: 'videocam-outline' },
                { id: 'video', label: 'Video Clip', icon: 'film-outline' },
              ]}
            />

            {Platform.OS !== 'web' && captureMode === 'webcam' && !camPerm?.granted ? (
              <View style={styles.camGate}>
                <Ionicons name="camera-outline" size={32} color={theme.accentBlue} />
                <Text style={styles.camGateTitle}>Camera permission required</Text>
                <Text style={styles.camGateSub}>
                  {camPerm && !camPerm.canAskAgain
                    ? 'Camera access was denied in device settings. Open App Settings to enable Camera for VisuaLingo.'
                    : 'Grant camera access to record hand landmarks on-device. No video leaves your device.'}
                </Text>
                <ChunkyButton
                  title={camPerm && !camPerm.canAskAgain ? 'Open App Settings' : 'Allow Camera'}
                  variant="green"
                  compact
                  onPress={() => {
                    if (camPerm && !camPerm.canAskAgain) {
                      Linking.openSettings().catch(() => { });
                    } else {
                      requestCamPerm().catch(() => { });
                    }
                  }}
                />
              </View>
            ) : (
              <View style={[styles.trainerWrap, { height: captureMode === 'webcam' ? 420 : 450 }]}>
                {Platform.OS === 'android' && captureMode === 'webcam' && isNativeHandTrackerAvailable ? (
                  <NativeAdminSignTrainer
                    motion={motion}
                    signLabel={english.trim() || slug || 'New Sign'}
                    takeCount={takes.length}
                    targetTakes={RECOMMENDED_TAKES}
                    testPrototypes={vectors}
                    suspended={!isFocused || !appActive}
                    onCaptureTake={handleCaptureTake}
                  />
                ) : (
                  <MemoAdminSignTrainerDom
                    captureMode={captureMode}
                    motion={motion}
                    signLabel={english.trim() || slug || 'New Sign'}
                    takeCount={takes.length}
                    targetTakes={RECOMMENDED_TAKES}
                    testPrototypes={vectors}
                    initialVideoUrl={previewUrl.trim()}
                    suspended={!isFocused || !appActive}
                    onCaptureTake={handleCaptureTake}
                    dom={captureMode === 'video' ? TRAINER_VIDEO_DOM_PROPS : TRAINER_WEBCAM_DOM_PROPS}
                  />
                )}
              </View>
            )}
          </Card>

          {/* ---------------- Step 3 · Review & Publish ---------------- */}
          <Card style={styles.card}>
            <View style={styles.rowBetween}>
              <View style={styles.flexOne}>
                <Text style={[styles.heading, { color: theme.text }]}>
                  Step 3 · Review &amp; Publish
                </Text>
                <Text style={[styles.sub, { color: theme.textSecondary }]}>
                  {takes.length} of {RECOMMENDED_TAKES} recommended takes ·{' '}
                  {detectedHands === 2 ? '2 hands' : '1 hand'} · ~{approxKb} KB landmarks only
                </Text>
              </View>
              <StatusBadge
                tone={tierMeta.tone}
                label={
                  takes.length >= 2
                    ? `${Math.round(consistency.score * 100)}% · ${tierMeta.label}`
                    : tierMeta.label
                }
              />
            </View>

            <ProgressBar
              progress={Math.min(1, takes.length / RECOMMENDED_TAKES)}
              color={
                consistency.tier === 'excellent' || consistency.tier === 'good'
                  ? Palette.primary
                  : consistency.tier === 'low'
                    ? Palette.danger
                    : Palette.secondary
              }
              height={8}
            />

            <View
              style={[
                styles.checkBanner,
                {
                  borderColor: theme.border,
                  backgroundColor:
                    consistency.outlierIndices.length > 0
                      ? theme.orangeSoft
                      : consistency.tier === 'excellent' || consistency.tier === 'good'
                        ? theme.greenSoft
                        : theme.muted,
                },
              ]}>
              <Ionicons
                name={
                  consistency.outlierIndices.length > 0
                    ? 'warning-outline'
                    : consistency.tier === 'excellent' || consistency.tier === 'good'
                      ? 'checkmark-circle'
                      : 'analytics-outline'
                }
                size={18}
                color={
                  consistency.outlierIndices.length > 0
                    ? theme.accentOrange
                    : consistency.tier === 'excellent' || consistency.tier === 'good'
                      ? theme.accentGreen
                      : theme.accentBlue
                }
              />
              <Text style={[styles.checkBannerText, { color: theme.text }]}>
                {consistency.message}
              </Text>
            </View>

            {takes.length > 0 && (
              <View style={styles.takesList}>
                {takes.map((t, idx) => {
                  const isOutlier = consistency.outlierIndices.includes(idx);
                  const isMedoid = idx === consistency.medoidIndex && takes.length >= 2;
                  const scorePct =
                    takes.length >= 2 && consistency.perSampleScores[idx] !== undefined
                      ? Math.round(consistency.perSampleScores[idx] * 100)
                      : null;
                  return (
                    <View
                      key={t.id}
                      style={[
                        styles.takeRow,
                        {
                          borderColor: isOutlier
                            ? theme.accentOrange
                            : isMedoid
                              ? theme.tint
                              : theme.border,
                          backgroundColor: isOutlier ? theme.orangeSoft : theme.elevated,
                        },
                      ]}>
                      <View style={styles.flexOne}>
                        <Text style={[styles.takeTitle, { color: theme.text }]}>
                          Take #{idx + 1}{' '}
                          <Text style={{ fontWeight: '600', color: theme.textSecondary }}>
                            ({t.source === 'webcam' ? 'Webcam' : t.source === 'video' ? 'Video' : 'Saved'} · {t.hands}H)
                          </Text>
                        </Text>
                        <Text
                          style={[
                            styles.takeMeta,
                            { color: isOutlier ? theme.accentOrange : theme.textSecondary },
                          ]}>
                          {scorePct !== null
                            ? isOutlier
                              ? `Outlier (${scorePct}% match) — consider deleting & re-recording`
                              : isMedoid
                                ? `Best representative take (${scorePct}% consistency)`
                                : `${scorePct}% match with other takes`
                            : 'Capture more takes to score consistency'}
                        </Text>
                      </View>
                      <IconButton
                        icon="trash-outline"
                        label={`Remove take ${idx + 1}`}
                        tone="danger"
                        shape="rounded"
                        size={36}
                        onPress={() => removeTake(t.id)}
                      />
                    </View>
                  );
                })}
              </View>
            )}

            {activeDemo && (
              <View style={{ gap: 6 }}>
                <Text style={[styles.previewLabel, { color: theme.textSecondary }]}>
                  Saved hand preview (what learners see)
                </Text>
                <SignDemoPlayer
                  demo={activeDemo}
                  title={`${gloss || english || 'Custom Sign'} (FSL)`}
                  size={195}
                  compact
                />
              </View>
            )}

            <View style={[styles.switchBox, { backgroundColor: theme.elevated, borderColor: theme.border }]}>
              <View style={styles.switchRow}>
                <View style={styles.flexOne}>
                  <Text style={{ color: theme.text, fontWeight: '700', fontSize: 14 }}>
                    Publish live to all users immediately
                  </Text>
                  <Text style={{ color: theme.textSecondary, fontSize: 12, marginTop: 2 }}>
                    Appears automatically in Camera Recognition, Sign Guide, Type-to-Sign, and Practice.
                  </Text>
                </View>
                <Switch
                  value={isPublished}
                  onValueChange={setIsPublished}
                  trackColor={{ false: theme.border, true: Palette.primary }}
                />
              </View>
            </View>

            {takes.length > 0 && takes.length < MIN_RECOMMENDED_TAKES && (
              <Text style={{ color: theme.accentOrange, fontSize: 12, fontWeight: '700' }}>
                Tip: You have {takes.length} take{takes.length === 1 ? '' : 's'}. Recording at least{' '}
                {MIN_RECOMMENDED_TAKES}–{RECOMMENDED_TAKES} takes improves live recognition accuracy.
              </Text>
            )}

            <View style={styles.saveRow}>
              <ChunkyButton
                title={
                  busy
                    ? 'Saving landmarks…'
                    : editId
                      ? 'Update Custom Sign'
                      : isPublished
                        ? 'Save & Publish Sign'
                        : 'Save Draft Sign'
                }
                variant="green"
                icon="cloud-upload-outline"
                disabled={busy || takes.length === 0}
                onPress={handleSave}
                style={{ flexGrow: 1, flexBasis: 170 }}
              />
              {takes.length > 0 && (
                <ChunkyButton
                  title="Reset"
                  variant="outline"
                  onPress={resetForm}
                />
              )}
            </View>
          </Card>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: Spacing.md },
  flexOne: { flex: 1, minWidth: 0 },
  stackGap: { gap: Spacing.md },
  card: { gap: Spacing.md },
  heading: { fontSize: 16.5, fontWeight: '800', letterSpacing: -0.2 },
  sub: { fontSize: 12, lineHeight: 18, marginTop: 2, fontVariant: ['tabular-nums'] },
  rowBetween: {
    width: '100%',
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: Spacing.sm,
    flexWrap: 'wrap',
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs + 2,
    flexWrap: 'wrap',
    maxWidth: '100%',
    flexShrink: 1,
    minWidth: 0,
  },
  toolbarRowWide: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  stepperBar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm + 2,
    gap: Spacing.xs + 2,
  },
  stepPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  stepText: {
    fontSize: 12.5,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  stepDivider: {
    flex: 1,
    height: 1,
    minWidth: 8,
  },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs + 2 },
  twoCol: { flexDirection: 'row', gap: Spacing.sm },
  input: {
    borderWidth: 1,
    borderRadius: Radius.md,
    minHeight: 46,
    paddingHorizontal: Spacing.md,
    paddingVertical: 10,
    fontSize: 14.5,
    fontWeight: '600',
  },
  trainerWrap: {
    width: '100%',
    borderRadius: Radius.lg,
    overflow: 'hidden',
    backgroundColor: '#0E1318',
  },
  camGate: {
    borderRadius: Radius.lg,
    backgroundColor: '#151C23',
    padding: Spacing.xl,
    alignItems: 'center',
    gap: Spacing.sm,
  },
  camGateTitle: { color: '#F3F6F8', fontSize: 15, fontWeight: '700' },
  camGateSub: { color: '#94A3B8', fontSize: 13, textAlign: 'center', lineHeight: 19 },
  checkBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    borderWidth: 1,
    padding: Spacing.md,
    borderRadius: Radius.md,
  },
  checkBannerText: { flex: 1, fontSize: 13, lineHeight: 18, fontWeight: '600' },
  takesList: { gap: Spacing.xs + 2 },
  takeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    borderWidth: 1,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: 9,
  },
  takeTitle: { fontSize: 13, fontWeight: '700', fontVariant: ['tabular-nums'] },
  takeMeta: { fontSize: 11.5, marginTop: 2 },
  previewLabel: { fontSize: 12.5, fontWeight: '700' },
  switchBox: {
    borderWidth: 1,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.md,
    minHeight: 46,
  },
  saveRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: Spacing.sm },
  itemRowWrap: {
    paddingTop: Spacing.md,
    borderTopWidth: 1,
    gap: Spacing.xs + 2,
  },
  rowTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    minHeight: 44,
  },
  rowBottomMobile: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  rowControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs + 2,
  },
  leadingIconBox: {
    width: 38,
    height: 38,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  savedTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  savedName: { fontSize: 14.5, fontWeight: '700', flexShrink: 1 },
  listSub: { fontSize: 12, marginTop: 2, fontVariant: ['tabular-nums'] },
  emptyText: { fontSize: 13, textAlign: 'center', paddingVertical: Spacing.lg },
});
