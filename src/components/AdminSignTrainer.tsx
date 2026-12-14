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
  View,
} from 'react-native';

import { isNativeHandTrackerAvailable } from '../../modules/visualingo-hand-tracker';
import { AdminBulkBar, AdminBulkTrigger, BulkCheckbox } from '@/components/AdminBulkBar';
import AdminSignTrainerDom, { type CapturedSignTake } from '@/components/AdminSignTrainerDom';
import { NativeAdminSignTrainer } from '@/components/NativeAdminSignTrainer';
import { SignDemoPlayer } from '@/components/SignDemoPlayer';
import { Card, Chip, ChunkyButton, ProgressBar } from '@/components/ui';
import { Palette, Radius, Spacing } from '@/constants/theme';
import { LANGUAGES } from '@/content/curriculum';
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
  style: { flex: 1, backgroundColor: '#131F24' },
};

const TRAINER_VIDEO_DOM_PROPS: import('expo/dom').DOMProps = {
  scrollEnabled: true,
  nestedScrollEnabled: true,
  allowsInlineMediaPlayback: true,
  mediaPlaybackRequiresUserAction: false,
  style: { flex: 1, backgroundColor: '#131F24' },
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

export function AdminSignTrainer() {
  const theme = useTheme();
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

  // Choose the medoid take's anonymized skeleton demo (most representative take)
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
      text: `Editing "${sign.english}" (${sign.prototypes.length} saved takes). You can record additional takes to boost accuracy!`,
      tone: 'info',
    });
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
      setStatusMsg({
        text: wasPublished
          ? `Saved & published "${savedName}" (${signLang.toUpperCase()})! All learners can now recognize and view it live.`
          : `Saved draft "${savedName}" (${signLang.toUpperCase()}). Toggle Published when ready to roll out.`,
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

  const filteredSigns = useMemo(
    () => customSigns.filter((s) => s.language === 'fsl'),
    [customSigns],
  );

  const tierColors: Record<typeof consistency.tier, { bg: string; fg: string; label: string }> = {
    insufficient: { bg: theme.muted, fg: theme.textSecondary, label: 'Need 3+ takes' },
    low: { bg: 'rgba(255, 75, 75, 0.16)', fg: Palette.redDark, label: 'Low consistency' },
    fair: { bg: 'rgba(255, 150, 0, 0.16)', fg: Palette.orangeDark, label: 'Fair consistency' },
    good: { bg: 'rgba(28, 176, 246, 0.16)', fg: Palette.blueDark, label: 'Good accuracy' },
    excellent: { bg: 'rgba(88, 204, 2, 0.16)', fg: Palette.greenDark, label: 'Excellent accuracy' },
  };
  const tierMeta = tierColors[consistency.tier];

  const isExternalEmbedLink =
    Boolean(previewUrl.trim()) &&
    /youtube\.com|youtu\.be|vimeo\.com|drive\.google\.com/i.test(previewUrl);

  const inputStyle = [
    styles.input,
    { color: theme.text, borderColor: theme.border, backgroundColor: theme.muted },
  ];

  return (
    <View style={styles.root}>
      {statusMsg && (
        <Card
          style={{
            borderColor:
              statusMsg.tone === 'ok'
                ? Palette.green
                : statusMsg.tone === 'err'
                  ? Palette.red
                  : Palette.blue,
            backgroundColor:
              statusMsg.tone === 'ok'
                ? 'rgba(88, 204, 2, 0.08)'
                : statusMsg.tone === 'err'
                  ? 'rgba(255, 75, 75, 0.08)'
                  : 'rgba(28, 176, 246, 0.08)',
          }}>
          <Text style={{ color: theme.text, fontWeight: '700', fontSize: 13, lineHeight: 19 }}>
            {statusMsg.text}
          </Text>
        </Card>
      )}

      {/* ---------------- Step 1: Sign Identity & Metadata ---------------- */}
      <Card style={styles.card}>
        <View style={styles.rowBetween}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.heading, { color: theme.text }]}>
              {editId ? `Edit Custom Sign: ${english || slug}` : 'Train & Publish New Sign'}
            </Text>
            <Text style={[styles.sub, { color: theme.textSecondary }]}>
              Capture 3–5 hand-landmark takes via webcam or a video clip. Zero video is stored in Supabase — only compact landmark coordinates.
            </Text>
          </View>
          {editId && (
            <Pressable onPress={resetForm}>
              <Text style={{ color: Palette.blue, fontWeight: '800', fontSize: 13 }}>New sign</Text>
            </Pressable>
          )}
        </View>

        <Text style={[styles.label, { color: theme.textSecondary }]}>Sign motion type</Text>
        <View style={styles.chipRow}>
          <Chip
            label="Movement (Dynamic)"
            icon="pulse"
            active={motion === 'dynamic'}
            color={Palette.purple}
            onPress={() => handleMotionChange('dynamic')}
          />
          <Chip
            label="Hold Steady (Static)"
            icon="hand-left"
            active={motion === 'static'}
            color={Palette.blue}
            onPress={() => handleMotionChange('static')}
          />
        </View>

        <Text style={[styles.label, { color: theme.textSecondary }]}>Sign word or phrase *</Text>
        <TextInput
          value={english}
          onChangeText={handleEnglishChange}
          placeholder="e.g. Kape, Magandang gabi, Paumanhin"
          placeholderTextColor={theme.textSecondary}
          style={inputStyle}
        />

        <View style={styles.twoCol}>
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={[styles.label, { color: theme.textSecondary }]}>Gloss</Text>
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
          </View>
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={[styles.label, { color: theme.textSecondary }]}>Slug ID</Text>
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
          </View>
        </View>

        <Text style={[styles.label, { color: theme.textSecondary }]}>Category</Text>
        <View style={styles.chipRow}>
          {CATEGORIES.map((c) => (
            <Chip
              key={c.id}
              label={c.label}
              active={category === c.id}
              color={Palette.blue}
              onPress={() => handleCategoryChange(c.id)}
            />
          ))}
        </View>

        <Text style={[styles.label, { color: theme.textSecondary }]}>
          Signing instructions (shown to learners)
        </Text>
        <TextInput
          value={instructions}
          onChangeText={setInstructions}
          placeholder="Describe handshape, starting location, and movement clearly…"
          placeholderTextColor={theme.textSecondary}
          multiline
          style={[inputStyle, { minHeight: 68 }]}
        />

        <Text style={[styles.label, { color: theme.textSecondary }]}>
          Optional tutorial video link (YouTube / MP4)
        </Text>
        <TextInput
          value={previewUrl}
          onChangeText={setPreviewUrl}
          placeholder="https://youtu.be/... or https://.../demo.mp4"
          autoCapitalize="none"
          keyboardType="url"
          placeholderTextColor={theme.textSecondary}
          style={inputStyle}
        />
        {isExternalEmbedLink && (
          <View style={[styles.infoStrip, { backgroundColor: theme.muted }]}>
            <Ionicons name="information-circle-outline" size={16} color={Palette.blue} />
            <Text style={[styles.infoStripText, { color: theme.textSecondary }]}>
              Learners will see this embedded tutorial video in Sign Guide &amp; FIL → Sign. Capture the recognition landmarks below with your Webcam or a local .mp4 clip.
            </Text>
          </View>
        )}
      </Card>

      {/* ---------------- Step 2: Capture Takes (Webcam or Video Clip) ---------------- */}
      <Card style={styles.card}>
        <Text style={[styles.heading, { color: theme.text }]}>
          Step 2 · Capture Multi-Take Landmarks
        </Text>
        <Text style={[styles.sub, { color: theme.textSecondary }]}>
          Perform the sign yourself 3–5 times on webcam (recommended) OR extract landmarks locally from a tutorial video clip.
        </Text>

        <View style={styles.chipRow}>
          <Chip
            label="Webcam (Manual Multi-Take)"
            icon="videocam"
            active={captureMode === 'webcam'}
            color={Palette.green}
            onPress={() => setCaptureMode('webcam')}
          />
          <Chip
            label="Extract From Video Clip"
            icon="film"
            active={captureMode === 'video'}
            color={Palette.purple}
            onPress={() => setCaptureMode('video')}
          />
        </View>

        {Platform.OS !== 'web' && captureMode === 'webcam' && !camPerm?.granted ? (
          <View style={styles.camGate}>
            <Ionicons name="camera-outline" size={32} color={Palette.blue} />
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

      {/* ---------------- Step 3: Multi-Take Accuracy Checks & Preview ---------------- */}
      <Card style={styles.card}>
        <View style={styles.rowBetween}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.heading, { color: theme.text }]}>
              Step 3 · Accuracy Check &amp; Publish
            </Text>
            <Text style={[styles.sub, { color: theme.textSecondary }]}>
              {takes.length} of {RECOMMENDED_TAKES} recommended takes · {detectedHands === 2 ? '2 hands' : '1 hand'} · ~{approxKb} KB landmarks only
            </Text>
          </View>
          <View style={[styles.tierBadge, { backgroundColor: tierMeta.bg }]}>
            <Text style={[styles.tierBadgeText, { color: tierMeta.fg }]}>
              {takes.length >= 2
                ? `${Math.round(consistency.score * 100)}% · ${tierMeta.label}`
                : tierMeta.label}
            </Text>
          </View>
        </View>

        <ProgressBar
          progress={Math.min(1, takes.length / RECOMMENDED_TAKES)}
          color={
            consistency.tier === 'excellent' || consistency.tier === 'good'
              ? Palette.green
              : consistency.tier === 'low'
                ? Palette.red
                : Palette.blue
          }
          height={10}
        />

        <View
          style={[
            styles.checkBanner,
            {
              backgroundColor:
                consistency.outlierIndices.length > 0
                  ? 'rgba(255, 150, 0, 0.12)'
                  : consistency.tier === 'excellent' || consistency.tier === 'good'
                    ? 'rgba(88, 204, 2, 0.1)'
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
                ? Palette.orangeDark
                : consistency.tier === 'excellent' || consistency.tier === 'good'
                  ? Palette.greenDark
                  : Palette.blue
            }
          />
          <Text style={[styles.checkBannerText, { color: theme.text }]}>
            {consistency.message}
          </Text>
        </View>

        {/* Captured takes list with per-take accuracy scores & outlier removal */}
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
                        ? Palette.orange
                        : isMedoid
                          ? Palette.green
                          : theme.border,
                      backgroundColor: isOutlier
                        ? 'rgba(255, 150, 0, 0.08)'
                        : theme.background,
                    },
                  ]}>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.takeTitle, { color: theme.text }]}>
                      Take #{idx + 1}{' '}
                      <Text style={{ fontWeight: '600', color: theme.textSecondary }}>
                        ({t.source === 'webcam' ? 'Webcam' : t.source === 'video' ? 'Video' : 'Saved'} · {t.hands}H)
                      </Text>
                    </Text>
                    <Text
                      style={[
                        styles.takeMeta,
                        { color: isOutlier ? Palette.orangeDark : theme.textSecondary },
                      ]}>
                      {scorePct !== null
                        ? isOutlier
                          ? `⚠️ Outlier (${scorePct}% match) — consider deleting & re-recording`
                          : isMedoid
                            ? `★ Best representative take (${scorePct}% consistency)`
                            : `${scorePct}% match with other takes`
                        : 'Capture more takes to score consistency'}
                    </Text>
                  </View>
                  <Pressable
                    onPress={() => removeTake(t.id)}
                    style={styles.deleteTakeBtn}
                    accessibilityLabel={`Remove take ${idx + 1}`}>
                    <Ionicons name="trash-outline" size={16} color={Palette.red} />
                  </Pressable>
                </View>
              );
            })}
          </View>
        )}

        {/* Anonymized 21-point medoid skeleton preview (zero video stored!) */}
        {activeDemo && (
          <View style={{ gap: 6 }}>
            <Text style={[styles.label, { color: theme.textSecondary }]}>
              Saved landmark preview (what learners see)
            </Text>
            <SignDemoPlayer
              demo={activeDemo}
              title={`${gloss || english || 'Custom Sign'} (${signLang.toUpperCase()})`}
              size={195}
              compact
            />
          </View>
        )}

        <View style={styles.switchRow}>
          <View style={{ flex: 1 }}>
            <Text style={{ color: theme.text, fontWeight: '800' }}>
              Publish live to all users immediately
            </Text>
            <Text style={{ color: theme.textSecondary, fontSize: 12 }}>
              Appears automatically in Camera Recognition, Sign Guide, FIL → Sign, and Practice.
            </Text>
          </View>
          <Switch value={isPublished} onValueChange={setIsPublished} />
        </View>

        {takes.length > 0 && takes.length < MIN_RECOMMENDED_TAKES && (
          <Text style={{ color: Palette.orangeDark, fontSize: 12, fontWeight: '700' }}>
            Tip: You have {takes.length} take{takes.length === 1 ? '' : 's'}. Recording at least {MIN_RECOMMENDED_TAKES}–{RECOMMENDED_TAKES} takes significantly improves live recognition accuracy.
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
            style={{ flex: 1 }}
          />
          {takes.length > 0 && (
            <ChunkyButton
              title="Reset"
              variant="outline"
              compact
              onPress={resetForm}
            />
          )}
        </View>
      </Card>

      {/* ---------------- Saved Custom Signs Directory ---------------- */}
      <Card style={styles.card}>
        <View style={styles.rowBetween}>
          <Text style={[styles.heading, { color: theme.text }]}>
            Saved FSL Custom Signs ({filteredSigns.length})
          </Text>
          {filteredSigns.length > 0 && (
            <AdminBulkTrigger
              active={selectMode}
              onPress={() => {
                setSelectMode((m) => !m);
                setSelectedSignIds([]);
              }}
            />
          )}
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
          <Text style={{ color: theme.textSecondary, fontSize: 13 }}>
            No custom signs saved yet. Record 3–5 takes above and tap “Save &amp; Publish Sign” to add one live for all users.
          </Text>
        ) : (
          filteredSigns.map((sign) => {
            const checked = selectedSignIds.includes(sign.id);
            return (
              <View key={sign.id} style={[styles.savedRow, { borderColor: theme.border }]}>
                {selectMode && (
                  <BulkCheckbox
                    checked={checked}
                    onPress={() =>
                      setSelectedSignIds((prev) =>
                        prev.includes(sign.id) ? prev.filter((x) => x !== sign.id) : [...prev, sign.id],
                      )
                    }
                    label={`Select ${sign.english}`}
                  />
                )}
                <Pressable
                  disabled={!selectMode}
                  onPress={() =>
                    setSelectedSignIds((prev) =>
                      prev.includes(sign.id) ? prev.filter((x) => x !== sign.id) : [...prev, sign.id],
                    )
                  }
                  style={{ flex: 1, gap: 2 }}>
                  <View style={styles.savedTitleRow}>
                    <Text style={[styles.savedName, { color: theme.text }]}>
                      {LANGUAGES[sign.language].flag} {sign.english}
                    </Text>
                    <View
                      style={[
                        styles.pubBadge,
                        {
                          backgroundColor: sign.is_published
                            ? 'rgba(88, 204, 2, 0.16)'
                            : 'rgba(255, 150, 0, 0.16)',
                        },
                      ]}>
                      <Text
                        style={[
                          styles.pubBadgeText,
                          { color: sign.is_published ? Palette.greenDark : Palette.orangeDark },
                        ]}>
                        {sign.is_published ? 'Live' : 'Draft'}
                      </Text>
                    </View>
                  </View>
                  <Text style={{ color: theme.textSecondary, fontSize: 12 }}>
                    {sign.gloss} · {sign.motion === 'dynamic' ? 'Motion' : 'Static'} · {sign.hands}H ·{' '}
                    {sign.sample_count} takes
                    {sign.consistency_score !== null
                      ? ` · ${Math.round(sign.consistency_score * 100)}% consistency`
                      : ''}
                  </Text>
                </Pressable>
                {!selectMode && (
                  <>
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
                            text: err instanceof Error ? err.message : 'Could not update sign status.',
                            tone: 'err',
                          });
                        } finally {
                          setTogglingId(null);
                        }
                      }}
                      trackColor={{ true: Palette.green }}
                    />
                    <Pressable onPress={() => loadForEdit(sign)} style={styles.iconBtn}>
                      <Ionicons name="create-outline" size={20} color={Palette.blue} />
                    </Pressable>
                    <Pressable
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
                      style={styles.iconBtn}>
                      <Ionicons name="trash-outline" size={20} color={Palette.red} />
                    </Pressable>
                  </>
                )}
              </View>
            );
          })
        )}
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: Spacing.md },
  card: { gap: Spacing.sm },
  heading: { fontSize: 17, fontWeight: '900' },
  sub: { fontSize: 12, lineHeight: 18, marginTop: 2 },
  label: { fontSize: 13, fontWeight: '700', marginTop: 4 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: Spacing.sm, flexWrap: 'wrap' },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs },
  twoCol: { flexDirection: 'row', gap: Spacing.sm },
  input: {
    borderWidth: 1,
    borderRadius: Radius.md,
    minHeight: 48,
    paddingHorizontal: Spacing.md,
    paddingVertical: 11,
    fontSize: 15,
    fontWeight: '600',
  },
  infoStrip: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    padding: Spacing.sm,
    borderRadius: Radius.md,
  },
  infoStripText: { flex: 1, fontSize: 12, lineHeight: 17 },
  trainerWrap: {
    width: '100%',
    borderRadius: Radius.lg,
    overflow: 'hidden',
    backgroundColor: '#131F24',
  },
  camGate: {
    borderRadius: Radius.lg,
    backgroundColor: '#1B2B32',
    padding: Spacing.xl,
    alignItems: 'center',
    gap: Spacing.sm,
  },
  camGateTitle: { color: '#F1F7FB', fontSize: 15, fontWeight: '800' },
  camGateSub: { color: '#A6B4BF', fontSize: 13, textAlign: 'center', lineHeight: 19 },
  tierBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radius.pill,
  },
  tierBadgeText: { fontSize: 11, fontWeight: '800' },
  checkBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    padding: Spacing.md,
    borderRadius: Radius.md,
  },
  checkBannerText: { flex: 1, fontSize: 13, lineHeight: 18, fontWeight: '600' },
  takesList: { gap: Spacing.xs },
  takeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    borderWidth: 1,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: 9,
  },
  takeTitle: { fontSize: 13, fontWeight: '800' },
  takeMeta: { fontSize: 11, marginTop: 2 },
  deleteTakeBtn: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.md,
    paddingVertical: 4,
  },
  saveRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  savedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    borderTopWidth: 1,
    paddingTop: Spacing.sm,
    marginTop: 2,
  },
  savedTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  savedName: { fontSize: 15, fontWeight: '800' },
  pubBadge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: Radius.pill },
  pubBadgeText: { fontSize: 10, fontWeight: '900', textTransform: 'uppercase' },
  iconBtn: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
