import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useMemo, useState } from 'react';
import {
  Alert,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AdminAccountManager } from '@/components/AdminAccountManager';
import { AdminBulkBar, AdminBulkTrigger, BulkCheckbox } from '@/components/AdminBulkBar';
import { AdminBuiltInSigns } from '@/components/AdminBuiltInSigns';
import { AdminSignTrainer } from '@/components/AdminSignTrainer';
import { ResourceEmbed } from '@/components/ResourceEmbed';
import { Card, Centered, Chip, ChunkyButton, IconButton, StatusBadge } from '@/components/ui';
import { getCategoryAccent, Palette, Radius, Spacing } from '@/constants/theme';
import {
  CATEGORIES,
  SEED_RESOURCE_CATEGORIES,
  SEED_RESOURCES,
} from '@/content/curriculum';
import { useApp } from '@/context/AppContext';
import { useTheme } from '@/hooks/use-theme';
import {
  bulkToggleCategoriesPublished,
  bulkToggleLessonItemsPublished,
  bulkToggleLessonsPublished,
  bulkToggleResourcesPublished,
  deleteCategory,
  deleteLesson,
  deleteLessonItem,
  deleteResource,
  restoreSeedCategories,
  restoreSeedResources,
  saveCategory,
  saveLesson,
  saveLessonItem,
  saveResource,
  toggleCategoryPublished,
  toggleLessonItemPublished,
  toggleLessonPublished,
  toggleResourceFeatured,
  toggleResourcePublished,
} from '@/lib/api';
import { detectResourceType, isSafeHttpUrl } from '@/lib/embeds';
import {
  getAllowedAdminTabs,
  getRoleLabel,
  type AdminTabKey,
} from '@/lib/permissions';
import type {
  Lesson,
  LessonCategory,
  LessonItem,
  Resource,
  ResourceCategory,
  ResourceType,
} from '@/lib/types';

type VisFilter = 'all' | 'visible' | 'hidden';

const SWATCHES = ['#0F766E', '#0369A1', '#D97706', '#DC2626', '#4F46E5', '#0D9488', '#64748B'];
const ICONS: (keyof typeof Ionicons.glyphMap)[] = [
  'play-circle',
  'hand-left',
  'book',
  'people',
  'videocam',
  'document-text',
  'school',
  'sparkles',
];
const RESOURCE_TYPES: ResourceType[] = ['youtube', 'video', 'image', 'article', 'pdf', 'link'];
const LESSON_CATEGORIES: LessonCategory[] = ['alphabet', 'numbers', 'words', 'phrases'];

const TAB_CONFIG: Record<
  AdminTabKey,
  { label: string; icon: keyof typeof Ionicons.glyphMap }
> = {
  resources: { label: 'Resources', icon: 'link' },
  categories: { label: 'Categories', icon: 'folder' },
  lessons: { label: 'Lessons', icon: 'school' },
  'builtin-signs': { label: 'Built-in signs', icon: 'hand-left' },
  signs: { label: 'Train signs', icon: 'sparkles' },
  accounts: { label: 'Accounts', icon: 'people-outline' },
};

function confirmAction(title: string, message: string, onConfirm: () => void) {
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

function toggleIdInList(list: string[], id: string): string[] {
  return list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
}

export default function AdminScreen() {
  const theme = useTheme();
  const {
    profile,
    isAppManager,
    hasAdminAccess,
    supabaseEnabled,
    categories,
    resources,
    lessons,
    refreshAll,
    refreshResources,
  } = useApp();

  const allowedTabs = useMemo(() => getAllowedAdminTabs(profile), [profile]);
  const roleLabel = getRoleLabel(profile);

  const [tab, setTab] = useState<AdminTabKey>('resources');
  const activeTab: AdminTabKey = allowedTabs.includes(tab)
    ? tab
    : (allowedTabs[0] ?? 'resources');

  const [statusMsg, setStatusMsg] = useState<{ text: string; tone: 'ok' | 'err' } | null>(null);
  const [busy, setBusy] = useState(false);
  const [togglingKey, setTogglingKey] = useState<string | null>(null);

  // Resource editor & bulk selection state
  const [resId, setResId] = useState<string | undefined>(undefined);
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const [description, setDescription] = useState('');
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [resourceType, setResourceType] = useState<ResourceType>('youtube');
  const [displayMode, setDisplayMode] = useState<'embed' | 'link'>('embed');
  const [thumbnailUrl, setThumbnailUrl] = useState('');
  const [tagsText, setTagsText] = useState('');
  const [accentColor, setAccentColor] = useState<string>(SWATCHES[1]);
  const [isFeatured, setIsFeatured] = useState(false);
  const [isPublished, setIsPublished] = useState(true);
  const [orderIndex, setOrderIndex] = useState('0');
  const [showPreview, setShowPreview] = useState(false);
  const [resFilter, setResFilter] = useState<VisFilter>('all');
  const [resSelectMode, setResSelectMode] = useState(false);
  const [selectedResIds, setSelectedResIds] = useState<string[]>([]);

  // Category editor & bulk selection state
  const [catId, setCatId] = useState<string | undefined>(undefined);
  const [catName, setCatName] = useState('');
  const [catSlug, setCatSlug] = useState('');
  const [catDesc, setCatDesc] = useState('');
  const [catIcon, setCatIcon] = useState<string>('folder');
  const [catColor, setCatColor] = useState<string>(SWATCHES[0]);
  const [catPublished, setCatPublished] = useState(true);
  const [catFilter, setCatFilter] = useState<VisFilter>('all');
  const [catSelectMode, setCatSelectMode] = useState(false);
  const [selectedCatIds, setSelectedCatIds] = useState<string[]>([]);

  // Lesson & lesson item editor & bulk selection state
  const [selectedLessonId, setSelectedLessonId] = useState<string | null>(lessons[0]?.id ?? null);
  const [lessonFilter, setLessonFilter] = useState<VisFilter>('all');
  const [lessonSelectMode, setLessonSelectMode] = useState(false);
  const [selectedLessonIds, setSelectedLessonIds] = useState<string[]>([]);
  const [lessonEditorOpen, setLessonEditorOpen] = useState(false);
  const [editLessonId, setEditLessonId] = useState<string | undefined>(undefined);
  const [lessonTitle, setLessonTitle] = useState('');
  const [lessonDesc, setLessonDesc] = useState('');
  const [lessonCat, setLessonCat] = useState<LessonCategory>('words');
  const [lessonXp, setLessonXp] = useState('15');
  const [lessonPass, setLessonPass] = useState('70');
  const [lessonOrder, setLessonOrder] = useState('0');
  const [lessonPublished, setLessonPublished] = useState(true);

  const [itemSelectMode, setItemSelectMode] = useState(false);
  const [selectedItemIds, setSelectedItemIds] = useState<string[]>([]);
  const [itemEditorOpen, setItemEditorOpen] = useState(false);
  const [editingItemId, setEditingItemId] = useState<string | undefined>(undefined);
  const [itemMeaning, setItemMeaning] = useState('');
  const [itemSignLabel, setItemSignLabel] = useState('');
  const [itemInstr, setItemInstr] = useState('');
  const [itemMedia, setItemMedia] = useState('');
  const [itemRecog, setItemRecog] = useState(false);
  const [itemPublished, setItemPublished] = useState(true);

  const catMap = useMemo(
    () => Object.fromEntries(categories.map((c) => [c.id, c])),
    [categories],
  );

  const resourceCountByCat = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of resources) {
      if (r.category_id) counts.set(r.category_id, (counts.get(r.category_id) ?? 0) + 1);
    }
    return counts;
  }, [resources]);

  const missingStarterResources = useMemo(() => {
    const existingUrls = new Set(resources.map((r) => r.url));
    return SEED_RESOURCES.filter((r) => !existingUrls.has(r.url)).length;
  }, [resources]);

  const missingStarterCategories = useMemo(() => {
    const existingSlugs = new Set(categories.map((c) => c.slug));
    return SEED_RESOURCE_CATEGORIES.filter((c) => !existingSlugs.has(c.slug)).length;
  }, [categories]);

  const filteredResources = useMemo(
    () =>
      resources.filter((r) => {
        if (resFilter === 'visible') return r.is_published;
        if (resFilter === 'hidden') return !r.is_published;
        return true;
      }),
    [resources, resFilter],
  );

  const filteredCategories = useMemo(
    () =>
      categories.filter((c) => {
        const pub = c.is_published !== false;
        if (catFilter === 'visible') return pub;
        if (catFilter === 'hidden') return !pub;
        return true;
      }),
    [categories, catFilter],
  );

  const filteredLessons = useMemo(
    () =>
      lessons.filter((l) => {
        if (lessonFilter === 'visible') return l.is_published;
        if (lessonFilter === 'hidden') return !l.is_published;
        return true;
      }),
    [lessons, lessonFilter],
  );

  const activeLesson = lessons.find((l) => l.id === selectedLessonId) ?? lessons[0];

  const handleBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(tabs)/settings');
    }
  };

  const renderTopBar = () => (
    <View
      style={[
        styles.topBar,
        { backgroundColor: theme.background, borderBottomColor: theme.border },
      ]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Back"
        onPress={handleBack}
        style={({ pressed }) => [
          styles.backBtn,
          {
            borderColor: theme.border,
            backgroundColor: theme.card,
            opacity: pressed ? 0.78 : 1,
          },
        ]}>
        <Ionicons name="arrow-back" size={18} color={theme.text} />
        <Text style={[styles.backBtnText, { color: theme.text }]}>Back</Text>
      </Pressable>

      <Text style={[styles.topBarTitle, { color: theme.text }]} numberOfLines={1}>
        Admin Studio
      </Text>

      <View style={styles.topBarRight}>
        {hasAdminAccess && (
          <StatusBadge label={roleLabel} tone={isAppManager ? 'info' : 'indigo'} />
        )}
      </View>
    </View>
  );

  if (!supabaseEnabled || !hasAdminAccess) {
    return (
      <SafeAreaView style={[styles.safe, { backgroundColor: theme.background }]} edges={['top']}>
        {renderTopBar()}
        <ScrollView contentContainerStyle={styles.scroll}>
          <Centered style={styles.content}>
            <Card style={styles.lockCard}>
              <View style={[styles.lockIconWrap, { backgroundColor: theme.purpleSoft }]}>
                <Ionicons name="lock-closed" size={28} color={theme.accentPurple} />
              </View>
              <Text style={[styles.lockTitle, { color: theme.text }]}>Admin access required</Text>
              <Text style={[styles.lockBody, { color: theme.textSecondary }]}>
                Sign in with an account granted Admin Studio permissions, or promote an App Manager
                directly in your Supabase SQL Editor:
              </Text>
              <View style={[styles.codeBox, { backgroundColor: theme.muted }]}>
                <Text style={[styles.codeText, { color: theme.text }]}>
                  {`update public.profiles set is_app_manager = true, is_admin = true\nwhere id = (select id from auth.users where email = 'you@example.com');`}
                </Text>
              </View>
            </Card>
          </Centered>
        </ScrollView>
      </SafeAreaView>
    );
  }

  // Resource handlers
  const resetResourceForm = () => {
    setResId(undefined);
    setTitle('');
    setUrl('');
    setDescription('');
    setCategoryId(categories[0]?.id ?? null);
    setResourceType('youtube');
    setDisplayMode('embed');
    setThumbnailUrl('');
    setTagsText('');
    setAccentColor(SWATCHES[1]);
    setIsFeatured(false);
    setIsPublished(true);
    setOrderIndex('0');
    setShowPreview(false);
  };

  const loadResourceIntoForm = (r: Resource) => {
    setResId(r.id);
    setTitle(r.title);
    setUrl(r.url);
    setDescription(r.description ?? '');
    setCategoryId(r.category_id);
    setResourceType(r.resource_type);
    setDisplayMode(r.display_mode);
    setThumbnailUrl(r.thumbnail_url ?? '');
    setTagsText(r.tags.join(', '));
    setAccentColor(r.accent_color || SWATCHES[1]);
    setIsFeatured(r.is_featured);
    setIsPublished(r.is_published);
    setOrderIndex(String(r.order_index));
    setShowPreview(false);
    setStatusMsg(null);
  };

  const handleUrlChange = (val: string) => {
    setUrl(val);
    if (isSafeHttpUrl(val)) {
      const detected = detectResourceType(val);
      setResourceType(detected.type);
      if (detected.thumbnailUrl && !thumbnailUrl) {
        setThumbnailUrl(detected.thumbnailUrl);
      }
    }
  };

  const submitResource = async () => {
    setStatusMsg(null);
    if (!title.trim() || !isSafeHttpUrl(url.trim())) {
      setStatusMsg({ text: 'Enter a title and a valid http(s) URL.', tone: 'err' });
      return;
    }
    setBusy(true);
    try {
      await saveResource({
        id: resId,
        title: title.trim(),
        url: url.trim(),
        description: description.trim() || null,
        category_id: categoryId,
        resource_type: resourceType,
        display_mode: displayMode,
        language: 'fsl',
        thumbnail_url: thumbnailUrl.trim() || null,
        tags: tagsText
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
        accent_color: accentColor,
        is_featured: isFeatured,
        is_published: isPublished,
        order_index: Number.parseInt(orderIndex, 10) || 0,
      });
      await refreshResources();
      resetResourceForm();
      setStatusMsg({ text: 'Resource saved.', tone: 'ok' });
    } catch (err) {
      setStatusMsg({
        text: err instanceof Error ? err.message : 'Could not save resource.',
        tone: 'err',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleToggleResourcePublished = async (r: Resource, next: boolean) => {
    setTogglingKey(`res:${r.id}`);
    setStatusMsg(null);
    try {
      await toggleResourcePublished(r.id, next);
      await refreshResources();
      if (resId === r.id) setIsPublished(next);
    } catch (err) {
      setStatusMsg({
        text: err instanceof Error ? err.message : 'Could not toggle resource visibility.',
        tone: 'err',
      });
    } finally {
      setTogglingKey(null);
    }
  };

  const handleBulkResources = async (next: boolean) => {
    if (selectedResIds.length === 0) return;
    setBusy(true);
    setStatusMsg(null);
    try {
      await bulkToggleResourcesPublished(selectedResIds, next);
      await refreshResources();
      setStatusMsg({
        text: `${next ? 'Shown' : 'Hidden'} ${selectedResIds.length} ${selectedResIds.length === 1 ? 'resource' : 'resources'}.`,
        tone: 'ok',
      });
      setSelectedResIds([]);
      setResSelectMode(false);
    } catch (err) {
      setStatusMsg({
        text: err instanceof Error ? err.message : 'Bulk resource update failed.',
        tone: 'err',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleToggleResourceFeatured = async (r: Resource) => {
    setTogglingKey(`feat:${r.id}`);
    setStatusMsg(null);
    try {
      await toggleResourceFeatured(r.id, !r.is_featured);
      await refreshResources();
      if (resId === r.id) setIsFeatured(!r.is_featured);
    } catch (err) {
      setStatusMsg({
        text: err instanceof Error ? err.message : 'Could not update featured status.',
        tone: 'err',
      });
    } finally {
      setTogglingKey(null);
    }
  };

  const handleRestoreStarterResources = async () => {
    setBusy(true);
    setStatusMsg(null);
    try {
      await restoreSeedCategories();
      await refreshResources();
      const added = await restoreSeedResources(categories);
      await refreshResources();
      setStatusMsg({
        text:
          added > 0
            ? `Added ${added} starter FSL ${added === 1 ? 'resource' : 'resources'}.`
            : 'All starter FSL resources are already present.',
        tone: 'ok',
      });
    } catch (err) {
      setStatusMsg({
        text: err instanceof Error ? err.message : 'Could not restore starter resources.',
        tone: 'err',
      });
    } finally {
      setBusy(false);
    }
  };

  // Category handlers
  const resetCategoryForm = () => {
    setCatId(undefined);
    setCatName('');
    setCatSlug('');
    setCatDesc('');
    setCatIcon('folder');
    setCatColor(SWATCHES[0]);
    setCatPublished(true);
  };

  const loadCategoryIntoForm = (c: ResourceCategory) => {
    setCatId(c.id);
    setCatName(c.name);
    setCatSlug(c.slug);
    setCatDesc(c.description ?? '');
    setCatIcon(c.icon || 'folder');
    setCatColor(c.color || SWATCHES[0]);
    setCatPublished(c.is_published !== false);
    setStatusMsg(null);
  };

  const submitCategory = async () => {
    setStatusMsg(null);
    const slug = (catSlug.trim() || catName.trim())
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    if (!catName.trim() || !slug) {
      setStatusMsg({ text: 'Category name is required.', tone: 'err' });
      return;
    }
    setBusy(true);
    try {
      const existing = categories.find((c) => c.id === catId);
      await saveCategory({
        id: catId,
        name: catName.trim(),
        slug,
        description: catDesc.trim() || null,
        icon: catIcon,
        color: catColor,
        is_published: catPublished,
        order_index: existing ? existing.order_index : categories.length,
      });
      await refreshResources();
      resetCategoryForm();
      setStatusMsg({ text: 'Category saved.', tone: 'ok' });
    } catch (err) {
      setStatusMsg({
        text: err instanceof Error ? err.message : 'Could not save category.',
        tone: 'err',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleToggleCategoryPublished = async (c: ResourceCategory, next: boolean) => {
    setTogglingKey(`cat:${c.id}`);
    setStatusMsg(null);
    try {
      await toggleCategoryPublished(c.id, next);
      await refreshResources();
      if (catId === c.id) setCatPublished(next);
    } catch (err) {
      setStatusMsg({
        text: err instanceof Error ? err.message : 'Could not toggle category.',
        tone: 'err',
      });
    } finally {
      setTogglingKey(null);
    }
  };

  const handleBulkCategories = async (next: boolean) => {
    if (selectedCatIds.length === 0) return;
    setBusy(true);
    setStatusMsg(null);
    try {
      await bulkToggleCategoriesPublished(selectedCatIds, next);
      await refreshResources();
      setStatusMsg({
        text: `${next ? 'Shown' : 'Hidden'} ${selectedCatIds.length} ${selectedCatIds.length === 1 ? 'category' : 'categories'}.`,
        tone: 'ok',
      });
      setSelectedCatIds([]);
      setCatSelectMode(false);
    } catch (err) {
      setStatusMsg({
        text: err instanceof Error ? err.message : 'Bulk category update failed.',
        tone: 'err',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleRestoreSeedCategories = async () => {
    setBusy(true);
    setStatusMsg(null);
    try {
      const added = await restoreSeedCategories();
      await refreshResources();
      setStatusMsg({
        text:
          added > 0
            ? `Restored ${added} default ${added === 1 ? 'category' : 'categories'}.`
            : 'All default categories are already present.',
        tone: 'ok',
      });
    } catch (err) {
      setStatusMsg({
        text: err instanceof Error ? err.message : 'Could not restore default categories.',
        tone: 'err',
      });
    } finally {
      setBusy(false);
    }
  };

  // Lesson handlers
  const openNewLessonEditor = () => {
    setEditLessonId(undefined);
    setLessonTitle('');
    setLessonDesc('');
    setLessonCat('words');
    setLessonXp('15');
    setLessonPass('70');
    setLessonOrder(String(lessons.length));
    setLessonPublished(true);
    setLessonEditorOpen(true);
    setStatusMsg(null);
  };

  const openEditLessonEditor = (l: Lesson) => {
    setEditLessonId(l.id);
    setLessonTitle(l.title);
    setLessonDesc(l.description ?? '');
    setLessonCat(l.category);
    setLessonXp(String(l.xp_reward));
    setLessonPass(String(l.pass_percent));
    setLessonOrder(String(l.order_index));
    setLessonPublished(l.is_published);
    setLessonEditorOpen(true);
    setStatusMsg(null);
  };

  const submitLesson = async () => {
    setStatusMsg(null);
    const trimmedTitle = lessonTitle.trim();
    if (!trimmedTitle) {
      setStatusMsg({ text: 'Lesson title is required.', tone: 'err' });
      return;
    }
    const existing = lessons.find((l) => l.id === editLessonId);
    const slug =
      existing?.slug ??
      `${lessonCat}-${trimmedTitle
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || Date.now()}`;
    const xpVal = Math.max(1, Number.parseInt(lessonXp, 10) || 10);
    const passVal = Math.min(100, Math.max(0, Number.parseInt(lessonPass, 10) || 70));
    const orderVal = Number.parseInt(lessonOrder, 10) || 0;

    setBusy(true);
    try {
      const saved = await saveLesson({
        id: editLessonId,
        slug,
        language: 'fsl',
        category: lessonCat,
        title: trimmedTitle,
        description: lessonDesc.trim() || null,
        order_index: orderVal,
        xp_reward: xpVal,
        pass_percent: passVal,
        is_published: lessonPublished,
      });
      await refreshAll();
      setSelectedLessonId(saved.id);
      setLessonEditorOpen(false);
      setStatusMsg({ text: `Saved "${saved.title}".`, tone: 'ok' });
    } catch (err) {
      setStatusMsg({
        text: err instanceof Error ? err.message : 'Could not save lesson.',
        tone: 'err',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleToggleLessonPublished = async (l: Lesson, next: boolean) => {
    setTogglingKey(`lesson:${l.id}`);
    setStatusMsg(null);
    try {
      await toggleLessonPublished(l.id, next);
      await refreshAll();
      if (editLessonId === l.id) setLessonPublished(next);
    } catch (err) {
      setStatusMsg({
        text: err instanceof Error ? err.message : 'Could not toggle lesson.',
        tone: 'err',
      });
    } finally {
      setTogglingKey(null);
    }
  };

  const handleBulkLessons = async (next: boolean) => {
    if (selectedLessonIds.length === 0) return;
    setBusy(true);
    setStatusMsg(null);
    try {
      await bulkToggleLessonsPublished(selectedLessonIds, next);
      await refreshAll();
      setStatusMsg({
        text: `${next ? 'Shown' : 'Hidden'} ${selectedLessonIds.length} ${selectedLessonIds.length === 1 ? 'lesson' : 'lessons'}.`,
        tone: 'ok',
      });
      setSelectedLessonIds([]);
      setLessonSelectMode(false);
    } catch (err) {
      setStatusMsg({
        text: err instanceof Error ? err.message : 'Bulk lesson update failed.',
        tone: 'err',
      });
    } finally {
      setBusy(false);
    }
  };

  // Lesson item handlers
  const startNewItem = () => {
    setEditingItemId(undefined);
    setItemMeaning('');
    setItemSignLabel('');
    setItemInstr('');
    setItemMedia('');
    setItemRecog(false);
    setItemPublished(true);
    setItemEditorOpen(true);
    setStatusMsg(null);
  };

  const startEditItem = (it: LessonItem) => {
    setEditingItemId(it.id);
    setItemMeaning(it.meaning);
    setItemSignLabel(it.sign_label);
    setItemInstr(it.instructions ?? '');
    setItemMedia(it.media_url ?? '');
    setItemRecog(it.recognizable);
    setItemPublished(it.is_published !== false);
    setItemEditorOpen(true);
    setStatusMsg(null);
  };

  const submitItem = async () => {
    if (!activeLesson) return;
    setStatusMsg(null);
    if (!itemMeaning.trim() || !itemSignLabel.trim()) {
      setStatusMsg({ text: 'Meaning and sign label are required.', tone: 'err' });
      return;
    }
    if (itemMedia.trim() && !isSafeHttpUrl(itemMedia.trim())) {
      setStatusMsg({ text: 'Enter a valid http(s) URL or leave Demo Media URL empty.', tone: 'err' });
      return;
    }

    setBusy(true);
    try {
      const existing = activeLesson.items.find((it) => it.id === editingItemId);
      await saveLessonItem({
        id: editingItemId,
        lesson_id: activeLesson.id,
        meaning: itemMeaning.trim(),
        sign_label: itemSignLabel.trim(),
        instructions: itemInstr.trim() || null,
        media_url: itemMedia.trim() || null,
        recognizable: itemRecog,
        is_published: itemPublished,
        order_index: existing ? existing.order_index : activeLesson.items.length,
      });
      await refreshAll();
      setItemEditorOpen(false);
      setEditingItemId(undefined);
      setStatusMsg({ text: 'Lesson sign saved.', tone: 'ok' });
    } catch (err) {
      setStatusMsg({
        text: err instanceof Error ? err.message : 'Could not save lesson sign.',
        tone: 'err',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleToggleItemPublished = async (it: LessonItem, next: boolean) => {
    setTogglingKey(`item:${it.id}`);
    setStatusMsg(null);
    try {
      await toggleLessonItemPublished(it.id, next);
      await refreshAll();
      if (editingItemId === it.id) setItemPublished(next);
    } catch (err) {
      setStatusMsg({
        text: err instanceof Error ? err.message : 'Could not toggle lesson sign.',
        tone: 'err',
      });
    } finally {
      setTogglingKey(null);
    }
  };

  const handleBulkItems = async (next: boolean) => {
    if (selectedItemIds.length === 0) return;
    setBusy(true);
    setStatusMsg(null);
    try {
      await bulkToggleLessonItemsPublished(selectedItemIds, next);
      await refreshAll();
      setStatusMsg({
        text: `${next ? 'Shown' : 'Hidden'} ${selectedItemIds.length} ${selectedItemIds.length === 1 ? 'sign' : 'signs'}.`,
        tone: 'ok',
      });
      setSelectedItemIds([]);
      setItemSelectMode(false);
    } catch (err) {
      setStatusMsg({
        text: err instanceof Error ? err.message : 'Bulk lesson sign update failed.',
        tone: 'err',
      });
    } finally {
      setBusy(false);
    }
  };

  const inputStyle = [
    styles.input,
    { color: theme.text, borderColor: theme.border, backgroundColor: theme.muted },
  ];

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.background }]} edges={['top']}>
      {renderTopBar()}

      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <Centered style={styles.content}>
          {/* Tab switcher (filtered by account permissions) */}
          <View style={styles.tabRow}>
            {allowedTabs.map((key) => {
              const cfg = TAB_CONFIG[key];
              return (
                <Chip
                  key={key}
                  label={cfg.label}
                  icon={cfg.icon}
                  active={activeTab === key}
                  color={Palette.primary}
                  onPress={() => {
                    setTab(key);
                    setStatusMsg(null);
                  }}
                />
              );
            })}
          </View>

          {statusMsg &&
            activeTab !== 'signs' &&
            activeTab !== 'builtin-signs' &&
            activeTab !== 'accounts' && (
              <Card
                style={{
                  borderColor: statusMsg.tone === 'err' ? theme.accentRed : theme.tint,
                  backgroundColor: statusMsg.tone === 'err' ? theme.redSoft : theme.greenSoft,
                }}>
                <View style={styles.statusRow}>
                  <Ionicons
                    name={
                      statusMsg.tone === 'err'
                        ? 'alert-circle-outline'
                        : 'checkmark-circle-outline'
                    }
                    size={18}
                    color={statusMsg.tone === 'err' ? theme.accentRed : theme.accentGreen}
                  />
                  <Text
                    style={{
                      flex: 1,
                      color: statusMsg.tone === 'err' ? theme.accentRed : theme.accentGreen,
                      fontWeight: '700',
                      fontSize: 13.5,
                      lineHeight: 19,
                    }}>
                    {statusMsg.text}
                  </Text>
                </View>
              </Card>
            )}

          {/* ------------------- RESOURCES TAB ------------------- */}
          {activeTab === 'resources' && (
            <>
              <Card style={styles.formCard}>
                <View style={styles.rowBetween}>
                  <Text style={[styles.heading, { color: theme.text }]}>
                    {resId ? 'Edit resource' : 'Add resource link'}
                  </Text>
                  {resId && (
                    <ChunkyButton
                      title="Cancel edit"
                      variant="outline"
                      compact
                      onPress={resetResourceForm}
                    />
                  )}
                </View>

                <Text style={[styles.label, { color: theme.textSecondary }]}>Resource URL *</Text>
                <TextInput
                  value={url}
                  onChangeText={handleUrlChange}
                  autoCapitalize="none"
                  placeholder="https://youtube.com/watch?v=... or image / PDF / article URL"
                  placeholderTextColor={theme.textSecondary}
                  style={inputStyle}
                />

                <Text style={[styles.label, { color: theme.textSecondary }]}>Title *</Text>
                <TextInput
                  value={title}
                  onChangeText={setTitle}
                  placeholder="FSL Fingerspelling Guide"
                  placeholderTextColor={theme.textSecondary}
                  style={inputStyle}
                />

                <Text style={[styles.label, { color: theme.textSecondary }]}>Description</Text>
                <TextInput
                  value={description}
                  onChangeText={setDescription}
                  multiline
                  placeholder="Short summary shown on the resource card"
                  placeholderTextColor={theme.textSecondary}
                  style={[inputStyle, { minHeight: 72 }]}
                />

                <Text style={[styles.label, { color: theme.textSecondary }]}>Category</Text>
                <View style={styles.chipWrap}>
                  <Chip
                    label="Uncategorized"
                    active={categoryId === null}
                    onPress={() => setCategoryId(null)}
                  />
                  {categories.map((c) => (
                    <Chip
                      key={c.id}
                      label={c.name}
                      active={categoryId === c.id}
                      color={c.color || Palette.blue}
                      onPress={() => setCategoryId(c.id)}
                    />
                  ))}
                </View>

                <Text style={[styles.label, { color: theme.textSecondary }]}>Display mode</Text>
                <View style={styles.chipWrap}>
                  <Chip
                    label="Embed in app"
                    icon="browsers-outline"
                    active={displayMode === 'embed'}
                    color={Palette.primary}
                    onPress={() => setDisplayMode('embed')}
                  />
                  <Chip
                    label="Open external link"
                    icon="open-outline"
                    active={displayMode === 'link'}
                    color={Palette.primary}
                    onPress={() => setDisplayMode('link')}
                  />
                </View>

                <Text style={[styles.label, { color: theme.textSecondary }]}>Resource type</Text>
                <View style={styles.chipWrap}>
                  {RESOURCE_TYPES.map((t) => (
                    <Chip
                      key={t}
                      label={t}
                      active={resourceType === t}
                      color={Palette.primary}
                      onPress={() => setResourceType(t)}
                    />
                  ))}
                </View>

                <Text style={[styles.label, { color: theme.textSecondary }]}>Accent color</Text>
                <View style={styles.swatchRow}>
                  {SWATCHES.map((hex) => (
                    <Pressable
                      key={hex}
                      onPress={() => setAccentColor(hex)}
                      style={[
                        styles.swatch,
                        {
                          backgroundColor: hex,
                          borderColor: accentColor === hex ? theme.text : 'transparent',
                        },
                      ]}
                    />
                  ))}
                </View>

                <Text style={[styles.label, { color: theme.textSecondary }]}>
                  Thumbnail URL (optional — auto-filled for YouTube)
                </Text>
                <TextInput
                  value={thumbnailUrl}
                  onChangeText={setThumbnailUrl}
                  autoCapitalize="none"
                  placeholder="https://..."
                  placeholderTextColor={theme.textSecondary}
                  style={inputStyle}
                />

                <View style={styles.twoCol}>
                  <View style={{ flex: 2 }}>
                    <Text style={[styles.label, { color: theme.textSecondary }]}>
                      Tags (comma separated)
                    </Text>
                    <TextInput
                      value={tagsText}
                      onChangeText={setTagsText}
                      placeholder="beginner, alphabet, video"
                      placeholderTextColor={theme.textSecondary}
                      style={inputStyle}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.label, { color: theme.textSecondary }]}>Order</Text>
                    <TextInput
                      value={orderIndex}
                      onChangeText={setOrderIndex}
                      keyboardType="numeric"
                      style={inputStyle}
                    />
                  </View>
                </View>

                <View style={styles.switchRow}>
                  <Text style={[styles.switchLabel, { color: theme.text }]}>Featured</Text>
                  <Switch
                    value={isFeatured}
                    onValueChange={setIsFeatured}
                    trackColor={{ false: theme.border, true: Palette.warning }}
                  />
                </View>
                <View style={styles.switchRow}>
                  <Text style={[styles.switchLabel, { color: theme.text }]}>
                    Visible to learners
                  </Text>
                  <Switch
                    value={isPublished}
                    onValueChange={setIsPublished}
                    trackColor={{ false: theme.border, true: Palette.primary }}
                  />
                </View>

                {isSafeHttpUrl(url.trim()) && (
                  <View style={{ gap: Spacing.sm, alignItems: 'flex-start' }}>
                    <ChunkyButton
                      title={showPreview ? 'Hide preview' : 'Preview embed'}
                      variant="outline"
                      compact
                      icon={showPreview ? 'eye-off-outline' : 'eye-outline'}
                      onPress={() => setShowPreview((p) => !p)}
                    />
                    {showPreview && (
                      <ResourceEmbed
                        url={url.trim()}
                        resourceType={resourceType}
                        displayMode={displayMode}
                        title={title || 'Preview'}
                        height={220}
                      />
                    )}
                  </View>
                )}

                <ChunkyButton
                  title={busy ? 'Saving…' : resId ? 'Update resource' : 'Save resource'}
                  variant="green"
                  disabled={busy}
                  onPress={submitResource}
                />
              </Card>

              {/* All Resources List */}
              <Card style={styles.listCard}>
                <View style={styles.rowBetween}>
                  <Text style={[styles.heading, { color: theme.text }]}>
                    All resources ({resources.length})
                  </Text>
                  <View style={styles.headerActions}>
                    {missingStarterResources > 0 && (
                      <ChunkyButton
                        title={`Restore starter (${missingStarterResources})`}
                        variant="outline"
                        compact
                        disabled={busy}
                        onPress={handleRestoreStarterResources}
                      />
                    )}
                    {filteredResources.length > 0 && (
                      <AdminBulkTrigger
                        active={resSelectMode}
                        onPress={() => {
                          setResSelectMode((m) => !m);
                          setSelectedResIds([]);
                        }}
                      />
                    )}
                  </View>
                </View>

                <View style={styles.chipWrap}>
                  {(
                    [
                      { id: 'all', label: 'All' },
                      { id: 'visible', label: 'Visible' },
                      { id: 'hidden', label: 'Hidden' },
                    ] as const
                  ).map((f) => (
                    <Chip
                      key={f.id}
                      label={f.label}
                      active={resFilter === f.id}
                      color={Palette.primary}
                      onPress={() => setResFilter(f.id)}
                    />
                  ))}
                </View>

                <AdminBulkBar
                  active={resSelectMode}
                  selectedCount={selectedResIds.length}
                  totalCount={filteredResources.length}
                  busy={busy}
                  enableLabel="Show"
                  disableLabel="Hide"
                  onSelectAll={() => setSelectedResIds(filteredResources.map((r) => r.id))}
                  onClear={() => setSelectedResIds([])}
                  onBulkEnable={() => handleBulkResources(true)}
                  onBulkDisable={() => handleBulkResources(false)}
                />

                {filteredResources.length === 0 ? (
                  <Text style={[styles.emptyText, { color: theme.textSecondary }]}>
                    {resources.length === 0
                      ? 'No resources yet. Add one above or restore starter FSL links.'
                      : 'No resources match this visibility filter.'}
                  </Text>
                ) : (
                  filteredResources.map((r) => {
                    const cat = r.category_id ? catMap[r.category_id] : null;
                    const checked = selectedResIds.includes(r.id);
                    return (
                      <View key={r.id} style={[styles.listRow, { borderTopColor: theme.border }]}>
                        {resSelectMode && (
                          <BulkCheckbox
                            checked={checked}
                            onPress={() => setSelectedResIds((prev) => toggleIdInList(prev, r.id))}
                            label={`Select ${r.title}`}
                          />
                        )}
                        <Pressable
                          disabled={!resSelectMode}
                          onPress={() => setSelectedResIds((prev) => toggleIdInList(prev, r.id))}
                          style={{ flex: 1, gap: 2 }}>
                          <View style={styles.titleBadgeRow}>
                            <Text style={[styles.listTitle, { color: theme.text }]} numberOfLines={1}>
                              {r.title}
                            </Text>
                            <StatusBadge
                              label={r.is_published ? 'Visible' : 'Hidden'}
                              tone={r.is_published ? 'success' : 'warning'}
                            />
                          </View>
                          <Text style={[styles.listSub, { color: theme.textSecondary }]} numberOfLines={1}>
                            {r.display_mode} · {r.resource_type}
                            {cat ? ` · ${cat.name}` : ''}
                          </Text>
                        </Pressable>
                        {!resSelectMode && (
                          <>
                            <Switch
                              value={r.is_published}
                              disabled={togglingKey === `res:${r.id}`}
                              onValueChange={(next) => handleToggleResourcePublished(r, next)}
                              trackColor={{ false: theme.border, true: Palette.primary }}
                            />
                            <IconButton
                              icon={r.is_featured ? 'star' : 'star-outline'}
                              label={r.is_featured ? 'Unfeature resource' : 'Feature resource'}
                              tone={r.is_featured ? 'warning' : 'neutral'}
                              shape="rounded"
                              size={38}
                              disabled={togglingKey === `feat:${r.id}`}
                              onPress={() => handleToggleResourceFeatured(r)}
                            />
                            <IconButton
                              icon="create-outline"
                              label={`Edit ${r.title}`}
                              tone="info"
                              shape="rounded"
                              size={38}
                              onPress={() => loadResourceIntoForm(r)}
                            />
                            <IconButton
                              icon="trash-outline"
                              label={`Delete ${r.title}`}
                              tone="danger"
                              shape="rounded"
                              size={38}
                              onPress={() =>
                                confirmAction('Delete resource?', r.title, async () => {
                                  try {
                                    await deleteResource(r.id);
                                    await refreshResources();
                                    if (resId === r.id) resetResourceForm();
                                    setStatusMsg({ text: `Deleted "${r.title}".`, tone: 'ok' });
                                  } catch (err) {
                                    setStatusMsg({
                                      text:
                                        err instanceof Error
                                          ? err.message
                                          : 'Could not delete resource.',
                                      tone: 'err',
                                    });
                                  }
                                })
                              }
                            />
                          </>
                        )}
                      </View>
                    );
                  })
                )}
              </Card>
            </>
          )}

          {/* ------------------- CATEGORIES TAB ------------------- */}
          {activeTab === 'categories' && (
            <>
              <Card style={styles.formCard}>
                <View style={styles.rowBetween}>
                  <Text style={[styles.heading, { color: theme.text }]}>
                    {catId ? 'Edit category' : 'New category'}
                  </Text>
                  {catId && (
                    <ChunkyButton
                      title="Cancel edit"
                      variant="outline"
                      compact
                      onPress={resetCategoryForm}
                    />
                  )}
                </View>

                <Text style={[styles.label, { color: theme.textSecondary }]}>Name *</Text>
                <TextInput
                  value={catName}
                  onChangeText={setCatName}
                  placeholder="FSL Video Tutorials"
                  placeholderTextColor={theme.textSecondary}
                  style={inputStyle}
                />

                <Text style={[styles.label, { color: theme.textSecondary }]}>Slug (optional)</Text>
                <TextInput
                  value={catSlug}
                  onChangeText={setCatSlug}
                  autoCapitalize="none"
                  placeholder="fsl-video-tutorials"
                  placeholderTextColor={theme.textSecondary}
                  style={inputStyle}
                />

                <Text style={[styles.label, { color: theme.textSecondary }]}>Description</Text>
                <TextInput
                  value={catDesc}
                  onChangeText={setCatDesc}
                  placeholder="Short category subtitle"
                  placeholderTextColor={theme.textSecondary}
                  style={inputStyle}
                />

                <Text style={[styles.label, { color: theme.textSecondary }]}>Icon</Text>
                <View style={styles.chipWrap}>
                  {ICONS.map((ic) => (
                    <Pressable
                      key={ic}
                      onPress={() => setCatIcon(ic)}
                      style={[
                        styles.iconPick,
                        {
                          borderColor: catIcon === ic ? catColor : theme.border,
                          backgroundColor: catIcon === ic ? `${catColor}20` : theme.card,
                        },
                      ]}>
                      <Ionicons
                        name={ic}
                        size={20}
                        color={catIcon === ic ? catColor : theme.textSecondary}
                      />
                    </Pressable>
                  ))}
                </View>

                <Text style={[styles.label, { color: theme.textSecondary }]}>Color</Text>
                <View style={styles.swatchRow}>
                  {SWATCHES.map((hex) => (
                    <Pressable
                      key={hex}
                      onPress={() => setCatColor(hex)}
                      style={[
                        styles.swatch,
                        {
                          backgroundColor: hex,
                          borderColor: catColor === hex ? theme.text : 'transparent',
                        },
                      ]}
                    />
                  ))}
                </View>

                <View style={styles.switchRow}>
                  <Text style={[styles.switchLabel, { color: theme.text }]}>
                    Visible to learners
                  </Text>
                  <Switch
                    value={catPublished}
                    onValueChange={setCatPublished}
                    trackColor={{ false: theme.border, true: Palette.primary }}
                  />
                </View>

                <ChunkyButton
                  title={busy ? 'Saving…' : catId ? 'Update category' : 'Create category'}
                  variant="green"
                  disabled={busy}
                  onPress={submitCategory}
                />
              </Card>

              <Card style={styles.listCard}>
                <View style={styles.rowBetween}>
                  <Text style={[styles.heading, { color: theme.text }]}>
                    Categories ({categories.length})
                  </Text>
                  <View style={styles.headerActions}>
                    {missingStarterCategories > 0 && (
                      <ChunkyButton
                        title={`Restore defaults (${missingStarterCategories})`}
                        variant="outline"
                        compact
                        disabled={busy}
                        onPress={handleRestoreSeedCategories}
                      />
                    )}
                    {filteredCategories.length > 0 && (
                      <AdminBulkTrigger
                        active={catSelectMode}
                        onPress={() => {
                          setCatSelectMode((m) => !m);
                          setSelectedCatIds([]);
                        }}
                      />
                    )}
                  </View>
                </View>

                <View style={styles.chipWrap}>
                  {(
                    [
                      { id: 'all', label: 'All' },
                      { id: 'visible', label: 'Visible' },
                      { id: 'hidden', label: 'Hidden' },
                    ] as const
                  ).map((f) => (
                    <Chip
                      key={f.id}
                      label={f.label}
                      active={catFilter === f.id}
                      color={Palette.primary}
                      onPress={() => setCatFilter(f.id)}
                    />
                  ))}
                </View>

                <AdminBulkBar
                  active={catSelectMode}
                  selectedCount={selectedCatIds.length}
                  totalCount={filteredCategories.length}
                  busy={busy}
                  enableLabel="Show"
                  disableLabel="Hide"
                  onSelectAll={() => setSelectedCatIds(filteredCategories.map((c) => c.id))}
                  onClear={() => setSelectedCatIds([])}
                  onBulkEnable={() => handleBulkCategories(true)}
                  onBulkDisable={() => handleBulkCategories(false)}
                />

                {filteredCategories.length === 0 ? (
                  <Text style={[styles.emptyText, { color: theme.textSecondary }]}>
                    No categories match this filter.
                  </Text>
                ) : (
                  filteredCategories.map((c) => {
                    const isVis = c.is_published !== false;
                    const count = resourceCountByCat.get(c.id) ?? 0;
                    const checked = selectedCatIds.includes(c.id);
                    return (
                      <View key={c.id} style={[styles.listRow, { borderTopColor: theme.border }]}>
                        {catSelectMode && (
                          <BulkCheckbox
                            checked={checked}
                            onPress={() => setSelectedCatIds((prev) => toggleIdInList(prev, c.id))}
                            label={`Select ${c.name}`}
                          />
                        )}
                        <View style={[styles.catDot, { backgroundColor: c.color || Palette.blue }]} />
                        <Pressable
                          disabled={!catSelectMode}
                          onPress={() => setSelectedCatIds((prev) => toggleIdInList(prev, c.id))}
                          style={{ flex: 1, gap: 2 }}>
                          <View style={styles.titleBadgeRow}>
                            <Text style={[styles.listTitle, { color: theme.text }]} numberOfLines={1}>
                              {c.name}
                            </Text>
                            <StatusBadge
                              label={isVis ? 'Visible' : 'Hidden'}
                              tone={isVis ? 'success' : 'warning'}
                            />
                          </View>
                          <Text style={[styles.listSub, { color: theme.textSecondary }]}>
                            /{c.slug} · {count} {count === 1 ? 'resource' : 'resources'}
                          </Text>
                        </Pressable>
                        {!catSelectMode && (
                          <>
                            <Switch
                              value={isVis}
                              disabled={togglingKey === `cat:${c.id}`}
                              onValueChange={(next) => handleToggleCategoryPublished(c, next)}
                              trackColor={{ false: theme.border, true: Palette.primary }}
                            />
                            <IconButton
                              icon="create-outline"
                              label={`Edit ${c.name}`}
                              tone="info"
                              shape="rounded"
                              size={38}
                              onPress={() => loadCategoryIntoForm(c)}
                            />
                            <IconButton
                              icon="trash-outline"
                              label={`Delete ${c.name}`}
                              tone="danger"
                              shape="rounded"
                              size={38}
                              onPress={() =>
                                confirmAction('Delete category?', c.name, async () => {
                                  try {
                                    await deleteCategory(c.id);
                                    await refreshResources();
                                    if (catId === c.id) resetCategoryForm();
                                    setStatusMsg({ text: `Deleted "${c.name}".`, tone: 'ok' });
                                  } catch (err) {
                                    setStatusMsg({
                                      text:
                                        err instanceof Error
                                          ? err.message
                                          : 'Could not delete category.',
                                      tone: 'err',
                                    });
                                  }
                                })
                              }
                            />
                          </>
                        )}
                      </View>
                    );
                  })
                )}
              </Card>
            </>
          )}

          {/* ------------------- LESSONS & LESSON SIGNS TAB ------------------- */}
          {activeTab === 'lessons' && (
            <>
              <Card style={styles.formCard}>
                <View style={styles.rowBetween}>
                  <Text style={[styles.heading, { color: theme.text }]}>
                    Lessons ({lessons.length})
                  </Text>
                  <View style={styles.headerActions}>
                    {filteredLessons.length > 0 && (
                      <AdminBulkTrigger
                        active={lessonSelectMode}
                        onPress={() => {
                          setLessonSelectMode((m) => !m);
                          setSelectedLessonIds([]);
                        }}
                      />
                    )}
                    <ChunkyButton
                      title={lessonEditorOpen ? 'Close' : 'New lesson'}
                      variant={lessonEditorOpen ? 'outline' : 'green'}
                      compact
                      icon={lessonEditorOpen ? 'close-outline' : 'add'}
                      onPress={() => {
                        if (lessonEditorOpen) setLessonEditorOpen(false);
                        else openNewLessonEditor();
                      }}
                    />
                  </View>
                </View>

                <View style={styles.chipWrap}>
                  {(
                    [
                      { id: 'all', label: 'All' },
                      { id: 'visible', label: 'Visible' },
                      { id: 'hidden', label: 'Hidden' },
                    ] as const
                  ).map((f) => (
                    <Chip
                      key={f.id}
                      label={f.label}
                      active={lessonFilter === f.id}
                      color={Palette.primary}
                      onPress={() => setLessonFilter(f.id)}
                    />
                  ))}
                </View>

                <AdminBulkBar
                  active={lessonSelectMode}
                  selectedCount={selectedLessonIds.length}
                  totalCount={filteredLessons.length}
                  busy={busy}
                  enableLabel="Show"
                  disableLabel="Hide"
                  onSelectAll={() => setSelectedLessonIds(filteredLessons.map((l) => l.id))}
                  onClear={() => setSelectedLessonIds([])}
                  onBulkEnable={() => handleBulkLessons(true)}
                  onBulkDisable={() => handleBulkLessons(false)}
                />

                {lessonEditorOpen && (
                  <View
                    style={[
                      styles.itemEditor,
                      { borderColor: theme.tint, backgroundColor: theme.muted },
                    ]}>
                    <Text style={[styles.listTitle, { color: theme.text }]}>
                      {editLessonId ? 'Edit lesson' : 'Create lesson'}
                    </Text>

                    <Text style={[styles.label, { color: theme.textSecondary }]}>Title *</Text>
                    <TextInput
                      value={lessonTitle}
                      onChangeText={setLessonTitle}
                      placeholder="Mga Pagbati sa Paaralan"
                      placeholderTextColor={theme.textSecondary}
                      style={[inputStyle, { backgroundColor: theme.card }]}
                    />

                    <Text style={[styles.label, { color: theme.textSecondary }]}>Description</Text>
                    <TextInput
                      value={lessonDesc}
                      onChangeText={setLessonDesc}
                      placeholder="Short lesson summary"
                      placeholderTextColor={theme.textSecondary}
                      style={[inputStyle, { backgroundColor: theme.card }]}
                    />

                    <Text style={[styles.label, { color: theme.textSecondary }]}>Unit category</Text>
                    <View style={styles.chipWrap}>
                      {LESSON_CATEGORIES.map((catKey) => (
                        <Chip
                          key={catKey}
                          label={CATEGORIES[catKey].title}
                          active={lessonCat === catKey}
                          color={getCategoryAccent(catKey, false).color}
                          onPress={() => setLessonCat(catKey)}
                        />
                      ))}
                    </View>

                    <View style={styles.threeCol}>
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.label, { color: theme.textSecondary }]}>XP reward</Text>
                        <TextInput
                          value={lessonXp}
                          onChangeText={setLessonXp}
                          keyboardType="numeric"
                          style={[inputStyle, { backgroundColor: theme.card }]}
                        />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.label, { color: theme.textSecondary }]}>Pass %</Text>
                        <TextInput
                          value={lessonPass}
                          onChangeText={setLessonPass}
                          keyboardType="numeric"
                          style={[inputStyle, { backgroundColor: theme.card }]}
                        />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.label, { color: theme.textSecondary }]}>Order</Text>
                        <TextInput
                          value={lessonOrder}
                          onChangeText={setLessonOrder}
                          keyboardType="numeric"
                          style={[inputStyle, { backgroundColor: theme.card }]}
                        />
                      </View>
                    </View>

                    <View style={styles.switchRow}>
                      <Text style={[styles.switchLabel, { color: theme.text }]}>
                        Visible to learners
                      </Text>
                      <Switch
                        value={lessonPublished}
                        onValueChange={setLessonPublished}
                        trackColor={{ false: theme.border, true: Palette.primary }}
                      />
                    </View>

                    <View style={{ flexDirection: 'row', gap: Spacing.sm }}>
                      <ChunkyButton
                        title="Cancel"
                        variant="outline"
                        compact
                        onPress={() => setLessonEditorOpen(false)}
                        style={{ flex: 1 }}
                      />
                      <ChunkyButton
                        title={busy ? 'Saving…' : editLessonId ? 'Update lesson' : 'Create lesson'}
                        variant="green"
                        compact
                        disabled={busy}
                        onPress={submitLesson}
                        style={{ flex: 1.3 }}
                      />
                    </View>
                  </View>
                )}

                {filteredLessons.length === 0 ? (
                  <Text style={[styles.emptyText, { color: theme.textSecondary }]}>
                    No lessons match this filter.
                  </Text>
                ) : (
                  filteredLessons.map((l) => {
                    const selected = activeLesson?.id === l.id;
                    const activeItemCount = l.items.filter((it) => it.is_published !== false).length;
                    const checked = selectedLessonIds.includes(l.id);
                    return (
                      <View
                        key={l.id}
                        style={[
                          styles.lessonSelectRow,
                          {
                            borderColor: selected ? theme.tint : theme.border,
                            backgroundColor: selected ? theme.greenSoft : theme.card,
                          },
                        ]}>
                        {lessonSelectMode && (
                          <BulkCheckbox
                            checked={checked}
                            onPress={() =>
                              setSelectedLessonIds((prev) => toggleIdInList(prev, l.id))
                            }
                            label={`Select ${l.title}`}
                          />
                        )}
                        <Pressable
                          onPress={() => {
                            if (lessonSelectMode) {
                              setSelectedLessonIds((prev) => toggleIdInList(prev, l.id));
                              return;
                            }
                            setSelectedLessonId(l.id);
                            setItemEditorOpen(false);
                            setEditingItemId(undefined);
                            setSelectedItemIds([]);
                            setItemSelectMode(false);
                          }}
                          style={{ flex: 1, gap: 2, paddingVertical: 4 }}>
                          <View style={styles.titleBadgeRow}>
                            <Text style={[styles.listTitle, { color: theme.text }]} numberOfLines={1}>
                              {l.title}
                            </Text>
                            <StatusBadge
                              label={l.is_published ? 'Visible' : 'Hidden'}
                              tone={l.is_published ? 'success' : 'warning'}
                            />
                          </View>
                          <Text style={[styles.listSub, { color: theme.textSecondary }]}>
                            {CATEGORIES[l.category]?.title ?? l.category} · {activeItemCount}/
                            {l.items.length} signs · +{l.xp_reward} XP
                          </Text>
                        </Pressable>
                        {!lessonSelectMode && (
                          <>
                            <Switch
                              value={l.is_published}
                              disabled={togglingKey === `lesson:${l.id}`}
                              onValueChange={(next) => handleToggleLessonPublished(l, next)}
                              trackColor={{ false: theme.border, true: Palette.primary }}
                            />
                            <IconButton
                              icon="create-outline"
                              label={`Edit ${l.title}`}
                              tone="info"
                              shape="rounded"
                              size={38}
                              onPress={() => openEditLessonEditor(l)}
                            />
                            <IconButton
                              icon="trash-outline"
                              label={`Delete ${l.title}`}
                              tone="danger"
                              shape="rounded"
                              size={38}
                              onPress={() =>
                                confirmAction(
                                  'Delete lesson?',
                                  `Remove "${l.title}" and all its lesson signs?`,
                                  async () => {
                                    try {
                                      await deleteLesson(l.id);
                                      await refreshAll();
                                      setStatusMsg({ text: `Deleted "${l.title}".`, tone: 'ok' });
                                    } catch (err) {
                                      setStatusMsg({
                                        text:
                                          err instanceof Error
                                            ? err.message
                                            : 'Could not delete lesson.',
                                        tone: 'err',
                                      });
                                    }
                                  },
                                )
                              }
                            />
                          </>
                        )}
                      </View>
                    );
                  })
                )}
              </Card>

              {activeLesson && (
                <Card style={styles.formCard}>
                  <View style={styles.rowBetween}>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.heading, { color: theme.text }]} numberOfLines={1}>
                        Signs in {activeLesson.title}
                      </Text>
                      <Text style={[styles.listSub, { color: theme.textSecondary }]}>
                        Edit media links, toggle sign visibility, or add signs to this lesson.
                      </Text>
                    </View>
                    <View style={styles.headerActions}>
                      {activeLesson.items.length > 0 && (
                        <AdminBulkTrigger
                          active={itemSelectMode}
                          onPress={() => {
                            setItemSelectMode((m) => !m);
                            setSelectedItemIds([]);
                          }}
                        />
                      )}
                      <ChunkyButton
                        title={itemEditorOpen && !editingItemId ? 'Close' : 'Add sign'}
                        variant={itemEditorOpen && !editingItemId ? 'outline' : 'green'}
                        compact
                        icon={itemEditorOpen && !editingItemId ? 'close-outline' : 'add'}
                        onPress={() => {
                          if (itemEditorOpen && !editingItemId) {
                            setItemEditorOpen(false);
                          } else {
                            startNewItem();
                          }
                        }}
                      />
                    </View>
                  </View>

                  <AdminBulkBar
                    active={itemSelectMode}
                    selectedCount={selectedItemIds.length}
                    totalCount={activeLesson.items.length}
                    busy={busy}
                    enableLabel="Show"
                    disableLabel="Hide"
                    onSelectAll={() => setSelectedItemIds(activeLesson.items.map((it) => it.id))}
                    onClear={() => setSelectedItemIds([])}
                    onBulkEnable={() => handleBulkItems(true)}
                    onBulkDisable={() => handleBulkItems(false)}
                  />

                  {itemEditorOpen && (
                    <View
                      style={[
                        styles.itemEditor,
                        { borderColor: theme.tint, backgroundColor: theme.muted },
                      ]}>
                      <Text style={[styles.listTitle, { color: theme.text }]}>
                        {editingItemId ? `Edit sign: ${itemMeaning}` : 'Add sign to lesson'}
                      </Text>

                      <Text style={[styles.label, { color: theme.textSecondary }]}>Meaning *</Text>
                      <TextInput
                        value={itemMeaning}
                        onChangeText={setItemMeaning}
                        placeholder="Kumusta / Hello"
                        placeholderTextColor={theme.textSecondary}
                        style={[inputStyle, { backgroundColor: theme.card }]}
                      />

                      <Text style={[styles.label, { color: theme.textSecondary }]}>
                        Sign label * (e.g. A, 1, hello, thank-you)
                      </Text>
                      <TextInput
                        value={itemSignLabel}
                        onChangeText={setItemSignLabel}
                        autoCapitalize="none"
                        placeholder="hello"
                        placeholderTextColor={theme.textSecondary}
                        style={[inputStyle, { backgroundColor: theme.card }]}
                      />

                      <Text style={[styles.label, { color: theme.textSecondary }]}>
                        Demo media URL (YouTube, GIF, video, or image)
                      </Text>
                      <TextInput
                        value={itemMedia}
                        onChangeText={setItemMedia}
                        autoCapitalize="none"
                        placeholder="https://youtube.com/watch?v=..."
                        placeholderTextColor={theme.textSecondary}
                        style={[inputStyle, { backgroundColor: theme.card }]}
                      />

                      <Text style={[styles.label, { color: theme.textSecondary }]}>Instructions</Text>
                      <TextInput
                        value={itemInstr}
                        onChangeText={setItemInstr}
                        multiline
                        style={[inputStyle, { minHeight: 68, backgroundColor: theme.card }]}
                      />

                      <View style={styles.switchRow}>
                        <Text style={[styles.switchLabel, { color: theme.text }]}>
                          Recognizable by camera model
                        </Text>
                        <Switch
                          value={itemRecog}
                          onValueChange={setItemRecog}
                          trackColor={{ false: theme.border, true: Palette.primary }}
                        />
                      </View>
                      <View style={styles.switchRow}>
                        <Text style={[styles.switchLabel, { color: theme.text }]}>
                          Visible to learners
                        </Text>
                        <Switch
                          value={itemPublished}
                          onValueChange={setItemPublished}
                          trackColor={{ false: theme.border, true: Palette.primary }}
                        />
                      </View>

                      <View style={{ flexDirection: 'row', gap: Spacing.sm }}>
                        <ChunkyButton
                          title="Cancel"
                          variant="outline"
                          compact
                          onPress={() => {
                            setItemEditorOpen(false);
                            setEditingItemId(undefined);
                          }}
                          style={{ flex: 1 }}
                        />
                        <ChunkyButton
                          title={busy ? 'Saving…' : 'Save sign'}
                          variant="green"
                          compact
                          disabled={busy}
                          onPress={submitItem}
                          style={{ flex: 1 }}
                        />
                      </View>
                    </View>
                  )}

                  {activeLesson.items.length === 0 ? (
                    <Text style={[styles.emptyText, { color: theme.textSecondary }]}>
                      No signs in this lesson yet. Tap &ldquo;+ Add sign&rdquo; above.
                    </Text>
                  ) : (
                    activeLesson.items.map((it) => {
                      const isVis = it.is_published !== false;
                      const checked = selectedItemIds.includes(it.id);
                      return (
                        <View key={it.id} style={[styles.listRow, { borderTopColor: theme.border }]}>
                          {itemSelectMode && (
                            <BulkCheckbox
                              checked={checked}
                              onPress={() => setSelectedItemIds((prev) => toggleIdInList(prev, it.id))}
                              label={`Select ${it.meaning}`}
                            />
                          )}
                          <Pressable
                            disabled={!itemSelectMode}
                            onPress={() => setSelectedItemIds((prev) => toggleIdInList(prev, it.id))}
                            style={{ flex: 1, gap: 2 }}>
                            <View style={styles.titleBadgeRow}>
                              <Text style={[styles.listTitle, { color: theme.text }]} numberOfLines={1}>
                                {it.meaning} ({it.sign_label})
                              </Text>
                              <StatusBadge
                                label={isVis ? 'Visible' : 'Hidden'}
                                tone={isVis ? 'success' : 'warning'}
                              />
                            </View>
                            <Text style={[styles.listSub, { color: theme.textSecondary }]} numberOfLines={1}>
                              {it.media_url ? `Media: ${it.media_url}` : 'Default demo preview'}
                            </Text>
                          </Pressable>
                          {!itemSelectMode && (
                            <>
                              <Switch
                                value={isVis}
                                disabled={togglingKey === `item:${it.id}`}
                                onValueChange={(next) => handleToggleItemPublished(it, next)}
                                trackColor={{ false: theme.border, true: Palette.primary }}
                              />
                              <IconButton
                                icon="create-outline"
                                label={`Edit ${it.meaning}`}
                                tone="info"
                                shape="rounded"
                                size={38}
                                onPress={() => startEditItem(it)}
                              />
                              <IconButton
                                icon="trash-outline"
                                label={`Delete ${it.meaning}`}
                                tone="danger"
                                shape="rounded"
                                size={38}
                                onPress={() =>
                                  confirmAction(
                                    'Delete sign?',
                                    `Remove "${it.meaning}" from ${activeLesson.title}?`,
                                    async () => {
                                      try {
                                        await deleteLessonItem(it.id);
                                        await refreshAll();
                                        if (editingItemId === it.id) {
                                          setItemEditorOpen(false);
                                          setEditingItemId(undefined);
                                        }
                                        setStatusMsg({ text: `Deleted "${it.meaning}".`, tone: 'ok' });
                                      } catch (err) {
                                        setStatusMsg({
                                          text:
                                            err instanceof Error
                                              ? err.message
                                              : 'Could not delete lesson sign.',
                                          tone: 'err',
                                        });
                                      }
                                    },
                                  )
                                }
                              />
                            </>
                          )}
                        </View>
                      );
                    })
                  )}
                </Card>
              )}
            </>
          )}

          {/* ------------------- BUILT-IN SIGNS TAB ------------------- */}
          {activeTab === 'builtin-signs' && <AdminBuiltInSigns />}

          {/* ------------------- TRAIN SIGNS TAB ------------------- */}
          {activeTab === 'signs' && <AdminSignTrainer />}

          {/* ------------------- ACCOUNTS TAB (APP MANAGER ONLY) ------------------- */}
          {activeTab === 'accounts' && <AdminAccountManager />}
        </Centered>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.sm + 2,
    borderBottomWidth: 1,
    minHeight: 56,
  },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 38,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderWidth: 1,
    borderRadius: Radius.md,
  },
  backBtnText: { fontSize: 13.5, fontWeight: '700' },
  topBarTitle: {
    flex: 1,
    fontSize: 17,
    fontWeight: '800',
    letterSpacing: -0.3,
    textAlign: 'center',
  },
  topBarRight: {
    minWidth: 74,
    alignItems: 'flex-end',
  },
  scroll: { padding: Spacing.lg, paddingBottom: Spacing.xxl * 2 },
  content: { gap: Spacing.lg },
  tabRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm,
  },
  formCard: { gap: Spacing.md },
  listCard: { gap: Spacing.sm },
  heading: { fontSize: 17, fontWeight: '800', letterSpacing: -0.2 },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
    flexWrap: 'wrap',
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs + 2,
    flexWrap: 'wrap',
  },
  label: { fontSize: 13, fontWeight: '700' },
  input: {
    borderWidth: 1,
    borderRadius: Radius.md,
    minHeight: 48,
    paddingHorizontal: Spacing.md,
    paddingVertical: 11,
    fontSize: 15,
    fontWeight: '600',
  },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  swatchRow: { flexDirection: 'row', gap: Spacing.sm, flexWrap: 'wrap' },
  swatch: { width: 38, height: 38, borderRadius: 19, borderWidth: 2 },
  iconPick: {
    width: 44,
    height: 44,
    borderRadius: Radius.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  twoCol: { flexDirection: 'row', gap: Spacing.sm },
  threeCol: { flexDirection: 'row', gap: Spacing.sm },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 44,
    gap: Spacing.md,
  },
  switchLabel: { flex: 1, fontSize: 14, fontWeight: '700' },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs + 2,
    paddingTop: Spacing.md,
    borderTopWidth: 1,
    minHeight: 56,
  },
  lessonSelectRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs + 2,
    borderWidth: 1,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    minHeight: 58,
  },
  titleBadgeRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  listTitle: { fontSize: 15, fontWeight: '700', flexShrink: 1 },
  listSub: { fontSize: 12, marginTop: 2 },
  catDot: { width: 14, height: 14, borderRadius: 7 },
  itemEditor: { padding: Spacing.md, borderRadius: Radius.lg, borderWidth: 1, gap: Spacing.sm },
  emptyText: { fontSize: 13, textAlign: 'center', paddingVertical: Spacing.md },
  lockCard: { alignItems: 'center', gap: Spacing.md, paddingVertical: Spacing.xl },
  lockIconWrap: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
  lockTitle: { fontSize: 19, fontWeight: '800' },
  lockBody: { fontSize: 14, textAlign: 'center', lineHeight: 20 },
  codeBox: { width: '100%', padding: Spacing.md, borderRadius: Radius.md },
  codeText: { fontFamily: 'monospace', fontSize: 12, lineHeight: 18 },
});
