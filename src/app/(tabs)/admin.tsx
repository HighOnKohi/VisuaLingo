import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useMemo, useRef, useState } from 'react';
import {
  Alert,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AdminAccountManager } from '@/components/AdminAccountManager';
import { AdminBuiltInSigns } from '@/components/AdminBuiltInSigns';
import { AdminBulkBar, AdminBulkTrigger, BulkCheckbox } from '@/components/AdminBulkBar';
import {
  AdminActionFooter,
  AdminBanner,
  AdminEditorSheet,
  AdminField,
  AdminSearchBar,
  AdminSegmentedFilter,
  AdminStatStrip,
} from '@/components/AdminPrimitives';
import { AdminSignTrainer } from '@/components/AdminSignTrainer';
import { ResourceEmbed } from '@/components/ResourceEmbed';
import { Card, Centered, Chip, ChunkyButton, IconButton, StatusBadge } from '@/components/ui';
import { Fonts, getCategoryAccent, Palette, Radius, Spacing } from '@/constants/theme';
import {
  CATEGORIES,
  SEED_RESOURCE_CATEGORIES,
  SEED_RESOURCES,
} from '@/content/curriculum';
import { getRawBuiltInVocabulary } from '@/content/vocabulary';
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
  { label: string; subtitle: string; icon: keyof typeof Ionicons.glyphMap }
> = {
  resources: {
    label: 'Resources',
    subtitle: 'Curated external videos, guides, and embeddable links',
    icon: 'link-outline',
  },
  categories: {
    label: 'Categories',
    subtitle: 'Library topic groups, icons, and visibility',
    icon: 'folder-outline',
  },
  lessons: {
    label: 'Lessons',
    subtitle: 'Units, XP goals, and individual sign demo media',
    icon: 'school-outline',
  },
  'builtin-signs': {
    label: 'Built-in signs',
    subtitle: 'Toggle or customize pre-built FSL dictionary signs',
    icon: 'hand-left-outline',
  },
  signs: {
    label: 'Train signs',
    subtitle: 'Record multi-take landmark models and live test',
    icon: 'sparkles-outline',
  },
  accounts: {
    label: 'Accounts',
    subtitle: 'Manage staff roles and Admin Studio tool permissions',
    icon: 'people-outline',
  },
};

function getResourceIcon(type: ResourceType): keyof typeof Ionicons.glyphMap {
  switch (type) {
    case 'youtube':
      return 'logo-youtube';
    case 'video':
      return 'videocam-outline';
    case 'image':
      return 'image-outline';
    case 'pdf':
      return 'document-text-outline';
    case 'article':
      return 'newspaper-outline';
    default:
      return 'link-outline';
  }
}

function getSafeCategoryIcon(iconName?: string | null): keyof typeof Ionicons.glyphMap {
  if (iconName && (ICONS as string[]).includes(iconName)) {
    return iconName as keyof typeof Ionicons.glyphMap;
  }
  if (iconName === 'folder') return 'folder-outline';
  return 'folder-outline';
}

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
  const { width } = useWindowDimensions();
  const isWide = width >= 920;
  const isCompactRow = width < 600;
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView> | null>(null);

  const scrollToTop = () => {
    scrollRef.current?.scrollTo({ y: 0, animated: true });
  };

  const {
    profile,
    isAppManager,
    hasAdminAccess,
    supabaseEnabled,
    categories,
    resources,
    lessons,
    customSigns,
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

  // Resource editor & directory state
  const [resEditorOpen, setResEditorOpen] = useState(false);
  const [resShowAdvanced, setResShowAdvanced] = useState(false);
  const [resSearch, setResSearch] = useState('');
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

  // Category editor & directory state
  const [catEditorOpen, setCatEditorOpen] = useState(false);
  const [catSearch, setCatSearch] = useState('');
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
  const [lessonSearch, setLessonSearch] = useState('');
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

  const builtInCount = useMemo(() => getRawBuiltInVocabulary('fsl').length, []);
  const customSignCount = useMemo(
    () => customSigns.filter((s) => s.language === 'fsl').length,
    [customSigns],
  );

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

  const resStats = useMemo(() => {
    let visible = 0;
    let featured = 0;
    for (const r of resources) {
      if (r.is_published) visible += 1;
      if (r.is_featured) featured += 1;
    }
    return {
      total: resources.length,
      visible,
      hidden: resources.length - visible,
      featured,
    };
  }, [resources]);

  const filteredResources = useMemo(() => {
    const q = resSearch.trim().toLowerCase();
    return resources.filter((r) => {
      if (resFilter === 'visible' && !r.is_published) return false;
      if (resFilter === 'hidden' && r.is_published) return false;
      if (!q) return true;
      const catName = r.category_id ? catMap[r.category_id]?.name ?? '' : '';
      return (
        r.title.toLowerCase().includes(q) ||
        r.url.toLowerCase().includes(q) ||
        catName.toLowerCase().includes(q) ||
        r.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [resources, resFilter, resSearch, catMap]);

  const catStats = useMemo(() => {
    let visible = 0;
    for (const c of categories) {
      if (c.is_published !== false) visible += 1;
    }
    return {
      total: categories.length,
      visible,
      hidden: categories.length - visible,
      linkedResources: resources.filter((r) => r.category_id !== null).length,
    };
  }, [categories, resources]);

  const filteredCategories = useMemo(() => {
    const q = catSearch.trim().toLowerCase();
    return categories.filter((c) => {
      const pub = c.is_published !== false;
      if (catFilter === 'visible' && !pub) return false;
      if (catFilter === 'hidden' && pub) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.slug.toLowerCase().includes(q) ||
        (c.description ?? '').toLowerCase().includes(q)
      );
    });
  }, [categories, catFilter, catSearch]);

  const lessonStats = useMemo(() => {
    let visible = 0;
    let totalSigns = 0;
    for (const l of lessons) {
      if (l.is_published) visible += 1;
      totalSigns += l.items.length;
    }
    return {
      total: lessons.length,
      visible,
      hidden: lessons.length - visible,
      totalSigns,
    };
  }, [lessons]);

  const filteredLessons = useMemo(() => {
    const q = lessonSearch.trim().toLowerCase();
    return lessons.filter((l) => {
      if (lessonFilter === 'visible' && !l.is_published) return false;
      if (lessonFilter === 'hidden' && l.is_published) return false;
      if (!q) return true;
      const catTitle = CATEGORIES[l.category]?.title ?? l.category;
      return (
        l.title.toLowerCase().includes(q) ||
        catTitle.toLowerCase().includes(q) ||
        (l.description ?? '').toLowerCase().includes(q)
      );
    });
  }, [lessons, lessonFilter, lessonSearch]);

  const activeLesson = lessons.find((l) => l.id === selectedLessonId) ?? lessons[0];

  const getTabCount = (key: AdminTabKey): number | null => {
    switch (key) {
      case 'resources':
        return resources.length;
      case 'categories':
        return categories.length;
      case 'lessons':
        return lessons.length;
      case 'builtin-signs':
        return builtInCount;
      case 'signs':
        return customSignCount;
      case 'accounts':
        return null;
    }
  };

  const handleBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(tabs)/settings');
    }
  };

  const handleSwitchTab = (key: AdminTabKey) => {
    setTab(key);
    setStatusMsg(null);
    scrollToTop();
  };

  const activeTabInfo = TAB_CONFIG[activeTab];

  const renderTopBar = () => (
    <View
      style={[
        styles.topBar,
        { backgroundColor: theme.card, borderBottomColor: theme.border },
      ]}>
      <Centered style={styles.topBarInner}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back"
          onPress={handleBack}
          style={({ pressed }) => [
            styles.backBtn,
            {
              borderColor: theme.border,
              backgroundColor: theme.muted,
              opacity: pressed ? 0.78 : 1,
            },
          ]}>
          <Ionicons name="arrow-back" size={17} color={theme.text} />
          <Text style={[styles.backBtnText, { color: theme.text }]}>Back</Text>
        </Pressable>

        <View style={styles.topBarCenter}>
          <Text style={[styles.topBarTitle, { color: theme.text }]} numberOfLines={1}>
            Admin Studio
          </Text>
          {hasAdminAccess && (
            <Text style={[styles.topBarSub, { color: theme.textSecondary }]} numberOfLines={1}>
              {activeTabInfo.label}
            </Text>
          )}
        </View>

        <View style={styles.topBarRight}>
          {hasAdminAccess && (
            <StatusBadge
              label={roleLabel}
              icon={isAppManager ? 'shield-checkmark-outline' : undefined}
              tone={isAppManager ? 'info' : 'indigo'}
            />
          )}
        </View>
      </Centered>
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
                <Ionicons name="lock-closed-outline" size={26} color={theme.accentPurple} />
              </View>
              <Text style={[styles.lockTitle, { color: theme.text }]}>Admin access required</Text>
              <Text style={[styles.lockBody, { color: theme.textSecondary }]}>
                Sign in with an account granted Admin Studio permissions, or promote an App Manager
                directly in your Supabase SQL Editor:
              </Text>
              <View
                style={[
                  styles.codeBox,
                  { backgroundColor: theme.muted, borderColor: theme.border },
                ]}>
                <Text selectable style={[styles.codeText, { color: theme.text }]}>
                  {`update public.profiles set is_app_manager = true, is_admin = true\nwhere id = (select id from auth.users where email = 'you@example.com');`}
                </Text>
              </View>
              <ChunkyButton
                title="Back to Settings"
                variant="outline"
                compact
                icon="arrow-back"
                onPress={handleBack}
              />
            </Card>
          </Centered>
        </ScrollView>
      </SafeAreaView>
    );
  }

  // Resource handlers
  const resetResourceForm = (keepOpen = false) => {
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
    setResShowAdvanced(false);
    setResEditorOpen(keepOpen);
  };

  const openNewResourceEditor = () => {
    resetResourceForm(true);
    setStatusMsg(null);
    scrollToTop();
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
    setResShowAdvanced(Boolean(r.thumbnail_url || r.tags.length > 0 || r.order_index !== 0));
    setResEditorOpen(true);
    setStatusMsg(null);
    scrollToTop();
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
      resetResourceForm(false);
      setStatusMsg({ text: resId ? 'Resource updated.' : 'Resource saved.', tone: 'ok' });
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
  const resetCategoryForm = (keepOpen = false) => {
    setCatId(undefined);
    setCatName('');
    setCatSlug('');
    setCatDesc('');
    setCatIcon('folder');
    setCatColor(SWATCHES[0]);
    setCatPublished(true);
    setCatEditorOpen(keepOpen);
  };

  const openNewCategoryEditor = () => {
    resetCategoryForm(true);
    setStatusMsg(null);
    scrollToTop();
  };

  const loadCategoryIntoForm = (c: ResourceCategory) => {
    setCatId(c.id);
    setCatName(c.name);
    setCatSlug(c.slug);
    setCatDesc(c.description ?? '');
    setCatIcon(c.icon || 'folder');
    setCatColor(c.color || SWATCHES[0]);
    setCatPublished(c.is_published !== false);
    setCatEditorOpen(true);
    setStatusMsg(null);
    scrollToTop();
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
      resetCategoryForm(false);
      setStatusMsg({ text: catId ? 'Category updated.' : 'Category saved.', tone: 'ok' });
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
        .replace(/^-|-$/g, '') || Date.now()
      }`;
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
    { color: theme.text, borderColor: theme.border, backgroundColor: theme.card },
  ];

  // Reusable active lesson signs inspector panel (rendered side-by-side on desktop, below on mobile)
  const renderLessonSignsCard = () => {
    if (!activeLesson) return null;
    return (
      <Card style={[styles.listCard, isWide && styles.splitPaneRight]}>
        <View style={styles.rowBetween}>
          <View style={styles.flexOne}>
            <Text style={[styles.heading, { color: theme.text }]} numberOfLines={1}>
              Signs in {activeLesson.title}
            </Text>
            <Text style={[styles.subText, { color: theme.textSecondary }]}>
              {activeLesson.items.length} signs · +{activeLesson.xp_reward} XP ·{' '}
              {activeLesson.pass_percent}% pass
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
          <AdminEditorSheet
            title={editingItemId ? `Edit sign: ${itemMeaning}` : 'Add sign to lesson'}
            subtitle={activeLesson.title}
            badge={editingItemId ? { label: 'Editing', tone: 'info' } : undefined}
            onClose={() => {
              setItemEditorOpen(false);
              setEditingItemId(undefined);
            }}>
            <AdminField label="Meaning" required>
              <TextInput
                value={itemMeaning}
                onChangeText={setItemMeaning}
                placeholder="Kumusta / Hello"
                placeholderTextColor={theme.textSecondary}
                style={inputStyle}
              />
            </AdminField>

            <AdminField label="Sign label" required hint="e.g. A, 1, hello, thank-you">
              <TextInput
                value={itemSignLabel}
                onChangeText={setItemSignLabel}
                autoCapitalize="none"
                placeholder="hello"
                placeholderTextColor={theme.textSecondary}
                style={inputStyle}
              />
            </AdminField>

            <AdminField label="Demo media URL" hint="YouTube, GIF, video, or image">
              <TextInput
                value={itemMedia}
                onChangeText={setItemMedia}
                autoCapitalize="none"
                placeholder="https://youtube.com/watch?v=..."
                placeholderTextColor={theme.textSecondary}
                style={inputStyle}
              />
            </AdminField>

            <AdminField label="Instructions">
              <TextInput
                value={itemInstr}
                onChangeText={setItemInstr}
                multiline
                placeholder="Describe handshape and movement cues…"
                placeholderTextColor={theme.textSecondary}
                style={[inputStyle, { minHeight: 68 }]}
              />
            </AdminField>

            <View style={[styles.switchBox, { backgroundColor: theme.card, borderColor: theme.border }]}>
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
              <View style={[styles.switchRow, { borderTopWidth: 1, borderTopColor: theme.border }]}>
                <Text style={[styles.switchLabel, { color: theme.text }]}>
                  Visible to learners
                </Text>
                <Switch
                  value={itemPublished}
                  onValueChange={setItemPublished}
                  trackColor={{ false: theme.border, true: Palette.primary }}
                />
              </View>
            </View>

            <AdminActionFooter
              onCancel={() => {
                setItemEditorOpen(false);
                setEditingItemId(undefined);
              }}
              saveLabel={busy ? 'Saving…' : 'Save sign'}
              onSave={submitItem}
              disabled={busy}
            />
          </AdminEditorSheet>
        )}

        {activeLesson.items.length === 0 ? (
          <Text style={[styles.emptyText, { color: theme.textSecondary }]}>
            No signs in this lesson yet. Tap &ldquo;Add sign&rdquo; above.
          </Text>
        ) : (
          activeLesson.items.map((it) => {
            const isVis = it.is_published !== false;
            const checked = selectedItemIds.includes(it.id);
            return (
              <View key={it.id} style={[styles.itemRowWrap, { borderTopColor: theme.border }]}>
                <View style={styles.rowTop}>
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
                    style={styles.flexOne}>
                    <View style={styles.titleBadgeRow}>
                      <Text style={[styles.listTitle, { color: theme.text }]} numberOfLines={1}>
                        {it.meaning}
                      </Text>
                      <StatusBadge label={it.sign_label} tone="neutral" />
                      <StatusBadge
                        label={isVis ? 'Visible' : 'Hidden'}
                        tone={isVis ? 'success' : 'warning'}
                      />
                    </View>
                    {!isCompactRow && (
                      <Text style={[styles.listSub, { color: theme.textSecondary }]} numberOfLines={1}>
                        {it.media_url ? `Media: ${it.media_url}` : 'Default demo preview'}
                      </Text>
                    )}
                  </Pressable>

                  {!itemSelectMode && !isCompactRow && (
                    <View style={styles.rowControls}>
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
                    </View>
                  )}

                  {!itemSelectMode && isCompactRow && (
                    <Switch
                      value={isVis}
                      disabled={togglingKey === `item:${it.id}`}
                      onValueChange={(next) => handleToggleItemPublished(it, next)}
                      trackColor={{ false: theme.border, true: Palette.primary }}
                    />
                  )}
                </View>

                {!itemSelectMode && isCompactRow && (
                  <View style={styles.rowBottomMobile}>
                    <Text
                      style={[styles.listSub, styles.flexOne, { color: theme.textSecondary }]}
                      numberOfLines={1}>
                      {it.media_url ? it.media_url : 'Default demo preview'}
                    </Text>
                    <View style={styles.rowControls}>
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
                    </View>
                  </View>
                )}
              </View>
            );
          })
        )}
      </Card>
    );
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.background }]} edges={['top']}>
      {renderTopBar()}

      {/* Mobile & Tablet (< 920px): clean single-row scrollable tab strip */}
      {!isWide && (
        <View style={[styles.mobileNavWrap, { backgroundColor: theme.card, borderBottomColor: theme.border }]}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.mobileNavScroll}>
            {allowedTabs.map((key) => {
              const cfg = TAB_CONFIG[key];
              const active = activeTab === key;
              const count = getTabCount(key);
              return (
                <Pressable
                  key={key}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                  onPress={() => handleSwitchTab(key)}
                  style={({ pressed }) => [
                    styles.mobileNavTab,
                    {
                      backgroundColor: active ? theme.greenSoft : 'transparent',
                      borderColor: active ? theme.tint : 'transparent',
                      opacity: pressed ? 0.78 : 1,
                    },
                  ]}>
                  <Ionicons
                    name={cfg.icon}
                    size={16}
                    color={active ? theme.accentGreen : theme.textSecondary}
                  />
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.mobileNavText,
                      { color: active ? theme.accentGreen : theme.textSecondary },
                    ]}>
                    {cfg.label}
                  </Text>
                  {count !== null && (
                    <Text
                      style={[
                        styles.mobileNavCount,
                        {
                          color: active ? theme.accentGreen : theme.textSecondary,
                          backgroundColor: active ? theme.card : theme.muted,
                        },
                      ]}>
                      {count}
                    </Text>
                  )}
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      )}

      <View style={[styles.workspaceShell, isWide && styles.workspaceShellWide]}>
        {/* Desktop (>= 920px): left vertical navigation rail */}
        {isWide && (
          <View
            style={[
              styles.rail,
              { backgroundColor: theme.card, borderRightColor: theme.border },
            ]}>
            <Text style={[styles.railHeading, { color: theme.textSecondary }]}>
              Sections
            </Text>
            <View style={styles.railList}>
              {allowedTabs.map((key) => {
                const cfg = TAB_CONFIG[key];
                const active = activeTab === key;
                const count = getTabCount(key);
                return (
                  <Pressable
                    key={key}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: active }}
                    onPress={() => handleSwitchTab(key)}
                    style={({ pressed }) => [
                      styles.railItem,
                      {
                        backgroundColor: active ? theme.greenSoft : 'transparent',
                        borderColor: active ? theme.tint : 'transparent',
                        opacity: pressed ? 0.8 : 1,
                      },
                    ]}>
                    <Ionicons
                      name={cfg.icon}
                      size={18}
                      color={active ? theme.accentGreen : theme.textSecondary}
                    />
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.railLabel,
                        { color: active ? theme.accentGreen : theme.text },
                      ]}>
                      {cfg.label}
                    </Text>
                    {count !== null ? (
                      <View
                        style={[
                          styles.railCount,
                          { backgroundColor: active ? theme.card : theme.muted },
                        ]}>
                        <Text
                          style={[
                            styles.railCountText,
                            { color: active ? theme.accentGreen : theme.textSecondary },
                          ]}>
                          {count}
                        </Text>
                      </View>
                    ) : null}
                  </Pressable>
                );
              })}
            </View>
          </View>
        )}

        {/* Main Workspace Scroll Pane */}
        <ScrollView
          ref={scrollRef}
          style={styles.flexOne}
          contentContainerStyle={[styles.scroll, isWide && styles.scrollWide]}
          keyboardShouldPersistTaps="handled">
          <View style={[styles.workspaceInner, !isWide && styles.workspaceInnerNarrow]}>
            {/* Section Title Header */}
            <View style={styles.workspaceHeader}>
              <Text style={[styles.workspaceTitle, { color: theme.text }]}>
                {activeTabInfo.label}
              </Text>
              <Text style={[styles.workspaceSubtitle, { color: theme.textSecondary }]}>
                {activeTabInfo.subtitle}
              </Text>
            </View>

            {statusMsg &&
              activeTab !== 'signs' &&
              activeTab !== 'builtin-signs' &&
              activeTab !== 'accounts' && (
                <AdminBanner
                  tone={statusMsg.tone}
                  text={statusMsg.text}
                  onDismiss={() => setStatusMsg(null)}
                />
              )}

            {/* ------------------- RESOURCES TAB (DIRECTORY FIRST) ------------------- */}
            {activeTab === 'resources' && (
              <>
                {resEditorOpen && (
                  <AdminEditorSheet
                    title={resId ? `Edit "${title || 'resource'}"` : 'Add resource link'}
                    subtitle="Paste any YouTube, Vimeo, video, PDF, or web guide URL"
                    badge={resId ? { label: 'Editing', tone: 'info' } : undefined}
                    onClose={() => resetResourceForm(false)}>
                    <AdminField
                      label="Resource URL"
                      required
                      hint={
                        isSafeHttpUrl(url.trim())
                          ? `Detected: ${resourceType}`
                          : 'https://…'
                      }>
                      <TextInput
                        value={url}
                        onChangeText={handleUrlChange}
                        autoCapitalize="none"
                        placeholder="https://youtube.com/watch?v=... or image / PDF / article URL"
                        placeholderTextColor={theme.textSecondary}
                        style={inputStyle}
                      />
                    </AdminField>

                    <View style={isWide ? styles.twoCol : styles.stackGap}>
                      <AdminField label="Title" required style={isWide ? styles.flexOne : undefined}>
                        <TextInput
                          value={title}
                          onChangeText={setTitle}
                          placeholder="FSL Fingerspelling Guide"
                          placeholderTextColor={theme.textSecondary}
                          style={inputStyle}
                        />
                      </AdminField>

                      <AdminField label="Display mode" style={isWide ? { width: 250 } : undefined}>
                        <AdminSegmentedFilter
                          value={displayMode}
                          onChange={setDisplayMode}
                          options={[
                            { id: 'embed', label: 'Embed', icon: 'browsers-outline' },
                            { id: 'link', label: 'External', icon: 'open-outline' },
                          ]}
                        />
                      </AdminField>
                    </View>

                    <AdminField label="Description">
                      <TextInput
                        value={description}
                        onChangeText={setDescription}
                        multiline
                        placeholder="Short summary shown on the resource card"
                        placeholderTextColor={theme.textSecondary}
                        style={[inputStyle, { minHeight: 68 }]}
                      />
                    </AdminField>

                    <AdminField label="Category">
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
                    </AdminField>

                    <View style={[styles.switchBox, { backgroundColor: theme.card, borderColor: theme.border }]}>
                      <View style={styles.switchRow}>
                        <Text style={[styles.switchLabel, { color: theme.text }]}>Featured</Text>
                        <Switch
                          value={isFeatured}
                          onValueChange={setIsFeatured}
                          trackColor={{ false: theme.border, true: Palette.warning }}
                        />
                      </View>
                      <View style={[styles.switchRow, { borderTopWidth: 1, borderTopColor: theme.border }]}>
                        <Text style={[styles.switchLabel, { color: theme.text }]}>
                          Visible to learners
                        </Text>
                        <Switch
                          value={isPublished}
                          onValueChange={setIsPublished}
                          trackColor={{ false: theme.border, true: Palette.primary }}
                        />
                      </View>
                    </View>

                    <Pressable
                      accessibilityRole="button"
                      onPress={() => setResShowAdvanced((v) => !v)}
                      style={({ pressed }) => [
                        styles.drawerToggle,
                        {
                          backgroundColor: theme.card,
                          borderColor: theme.border,
                          opacity: pressed ? 0.78 : 1,
                        },
                      ]}>
                      <Ionicons
                        name={resShowAdvanced ? 'chevron-up' : 'options-outline'}
                        size={16}
                        color={theme.tint}
                      />
                      <Text style={[styles.drawerToggleText, { color: theme.text }]}>
                        {resShowAdvanced
                          ? 'Hide extra options'
                          : 'More options (type, color, thumbnail, tags, order)'}
                      </Text>
                    </Pressable>

                    {resShowAdvanced && (
                      <View style={styles.stackGap}>
                        <AdminField label="Resource type">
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
                        </AdminField>

                        <AdminField label="Accent color">
                          <View style={styles.swatchRow}>
                            {SWATCHES.map((hex) => (
                              <Pressable
                                key={hex}
                                accessibilityLabel={`Color ${hex}`}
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
                        </AdminField>

                        <AdminField label="Thumbnail URL" hint="Auto-filled for YouTube">
                          <TextInput
                            value={thumbnailUrl}
                            onChangeText={setThumbnailUrl}
                            autoCapitalize="none"
                            placeholder="https://..."
                            placeholderTextColor={theme.textSecondary}
                            style={inputStyle}
                          />
                        </AdminField>

                        <View style={styles.twoCol}>
                          <AdminField label="Tags" hint="Comma separated" style={{ flex: 2 }}>
                            <TextInput
                              value={tagsText}
                              onChangeText={setTagsText}
                              placeholder="beginner, alphabet, video"
                              placeholderTextColor={theme.textSecondary}
                              style={inputStyle}
                            />
                          </AdminField>
                          <AdminField label="Order" style={{ flex: 1 }}>
                            <TextInput
                              value={orderIndex}
                              onChangeText={setOrderIndex}
                              keyboardType="numeric"
                              style={[inputStyle, styles.tabularInput]}
                            />
                          </AdminField>
                        </View>
                      </View>
                    )}

                    {isSafeHttpUrl(url.trim()) && (
                      <View style={{ gap: Spacing.sm, width: '100%' }}>
                        <View style={{ alignSelf: 'flex-start' }}>
                          <ChunkyButton
                            title={showPreview ? 'Hide preview' : 'Preview embed'}
                            variant="outline"
                            compact
                            icon={showPreview ? 'eye-off-outline' : 'eye-outline'}
                            onPress={() => setShowPreview((p) => !p)}
                          />
                        </View>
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

                    <AdminActionFooter
                      onCancel={() => resetResourceForm(false)}
                      saveLabel={busy ? 'Saving…' : resId ? 'Update resource' : 'Save resource'}
                      onSave={submitResource}
                      disabled={busy}
                    />
                  </AdminEditorSheet>
                )}

                <AdminStatStrip
                  items={[
                    { label: 'Total links', value: resStats.total, tone: 'neutral' },
                    { label: 'Visible', value: resStats.visible, tone: 'success' },
                    { label: 'Hidden', value: resStats.hidden, tone: 'warning' },
                    { label: 'Featured', value: resStats.featured, tone: 'info' },
                  ]}
                />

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
                      <ChunkyButton
                        title={resEditorOpen && !resId ? 'Close' : 'Add resource'}
                        variant={resEditorOpen && !resId ? 'outline' : 'green'}
                        compact
                        icon={resEditorOpen && !resId ? 'close-outline' : 'add'}
                        onPress={() => {
                          if (resEditorOpen && !resId) {
                            resetResourceForm(false);
                          } else {
                            openNewResourceEditor();
                          }
                        }}
                      />
                    </View>
                  </View>

                  <View style={isWide ? styles.toolbarRowWide : styles.stackGap}>
                    <View style={isWide ? styles.flexOne : undefined}>
                      <AdminSearchBar
                        value={resSearch}
                        onChangeText={setResSearch}
                        placeholder="Search resources by title, URL, category, or tag…"
                        resultCountLabel={`${filteredResources.length}/${resources.length}`}
                      />
                    </View>
                    <AdminSegmentedFilter
                      value={resFilter}
                      onChange={setResFilter}
                      style={isWide ? { minWidth: 280 } : undefined}
                      options={[
                        { id: 'all', label: 'All', count: resStats.total },
                        { id: 'visible', label: 'Visible', count: resStats.visible },
                        { id: 'hidden', label: 'Hidden', count: resStats.hidden },
                      ]}
                    />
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
                        ? 'No resources yet. Tap "+ Add resource" or restore starter FSL links.'
                        : 'No resources match this search or visibility filter.'}
                    </Text>
                  ) : (
                    filteredResources.map((r) => {
                      const cat = r.category_id ? catMap[r.category_id] : null;
                      const checked = selectedResIds.includes(r.id);
                      const tint = r.accent_color || Palette.primary;
                      return (
                        <View key={r.id} style={[styles.itemRowWrap, { borderTopColor: theme.border }]}>
                          <View style={styles.rowTop}>
                            {resSelectMode && (
                              <BulkCheckbox
                                checked={checked}
                                onPress={() =>
                                  setSelectedResIds((prev) => toggleIdInList(prev, r.id))
                                }
                                label={`Select ${r.title}`}
                              />
                            )}
                            <View style={[styles.leadingIconBox, { backgroundColor: `${tint}1A` }]}>
                              <Ionicons
                                name={getResourceIcon(r.resource_type)}
                                size={18}
                                color={tint}
                              />
                            </View>
                            <Pressable
                              disabled={!resSelectMode}
                              onPress={() =>
                                setSelectedResIds((prev) => toggleIdInList(prev, r.id))
                              }
                              style={styles.flexOne}>
                              <View style={styles.titleBadgeRow}>
                                <Text style={[styles.listTitle, { color: theme.text }]} numberOfLines={1}>
                                  {r.title}
                                </Text>
                                <StatusBadge
                                  label={r.is_published ? 'Visible' : 'Hidden'}
                                  tone={r.is_published ? 'success' : 'warning'}
                                />
                                {r.is_featured && <StatusBadge label="Featured" tone="info" />}
                              </View>
                              {!isCompactRow && (
                                <Text style={[styles.listSub, { color: theme.textSecondary }]} numberOfLines={1}>
                                  {r.display_mode} · {r.resource_type}
                                  {cat ? ` · ${cat.name}` : ''}
                                </Text>
                              )}
                            </Pressable>

                            {!resSelectMode && !isCompactRow && (
                              <View style={styles.rowControls}>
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
                                        if (resId === r.id) resetResourceForm(false);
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
                              </View>
                            )}

                            {!resSelectMode && isCompactRow && (
                              <Switch
                                value={r.is_published}
                                disabled={togglingKey === `res:${r.id}`}
                                onValueChange={(next) => handleToggleResourcePublished(r, next)}
                                trackColor={{ false: theme.border, true: Palette.primary }}
                              />
                            )}
                          </View>

                          {!resSelectMode && isCompactRow && (
                            <View style={styles.rowBottomMobile}>
                              <Text
                                style={[styles.listSub, styles.flexOne, { color: theme.textSecondary }]}
                                numberOfLines={1}>
                                {r.display_mode} · {r.resource_type}
                                {cat ? ` · ${cat.name}` : ''}
                              </Text>
                              <View style={styles.rowControls}>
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
                                        if (resId === r.id) resetResourceForm(false);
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

            {/* ------------------- CATEGORIES TAB (DIRECTORY FIRST) ------------------- */}
            {activeTab === 'categories' && (
              <>
                {catEditorOpen && (
                  <AdminEditorSheet
                    title={catId ? `Edit "${catName || 'category'}"` : 'New category'}
                    subtitle="Organize Resources library cards with custom icon and accent color"
                    badge={catId ? { label: 'Editing', tone: 'info' } : undefined}
                    leading={
                      <View style={[styles.leadingIconBox, { backgroundColor: `${catColor}20` }]}>
                        <Ionicons
                          name={getSafeCategoryIcon(catIcon)}
                          size={19}
                          color={catColor}
                        />
                      </View>
                    }
                    onClose={() => resetCategoryForm(false)}>
                    <View style={isWide ? styles.twoCol : styles.stackGap}>
                      <AdminField label="Name" required style={isWide ? styles.flexOne : undefined}>
                        <TextInput
                          value={catName}
                          onChangeText={setCatName}
                          placeholder="FSL Video Tutorials"
                          placeholderTextColor={theme.textSecondary}
                          style={inputStyle}
                        />
                      </AdminField>

                      <AdminField
                        label="Slug"
                        hint="Optional auto-slug"
                        style={isWide ? styles.flexOne : undefined}>
                        <TextInput
                          value={catSlug}
                          onChangeText={setCatSlug}
                          autoCapitalize="none"
                          placeholder="fsl-video-tutorials"
                          placeholderTextColor={theme.textSecondary}
                          style={inputStyle}
                        />
                      </AdminField>
                    </View>

                    <AdminField label="Description">
                      <TextInput
                        value={catDesc}
                        onChangeText={setCatDesc}
                        placeholder="Short category subtitle"
                        placeholderTextColor={theme.textSecondary}
                        style={inputStyle}
                      />
                    </AdminField>

                    <View style={isWide ? styles.twoCol : styles.stackGap}>
                      <AdminField label="Icon" style={isWide ? styles.flexOne : undefined}>
                        <View style={styles.chipWrap}>
                          {ICONS.map((ic) => (
                            <Pressable
                              key={ic}
                              accessibilityLabel={`Select icon ${ic}`}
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
                                size={19}
                                color={catIcon === ic ? catColor : theme.textSecondary}
                              />
                            </Pressable>
                          ))}
                        </View>
                      </AdminField>

                      <AdminField label="Color" style={isWide ? styles.flexOne : undefined}>
                        <View style={styles.swatchRow}>
                          {SWATCHES.map((hex) => (
                            <Pressable
                              key={hex}
                              accessibilityLabel={`Select color ${hex}`}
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
                      </AdminField>
                    </View>

                    <View style={[styles.switchBox, { backgroundColor: theme.card, borderColor: theme.border }]}>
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
                    </View>

                    <AdminActionFooter
                      onCancel={() => resetCategoryForm(false)}
                      saveLabel={busy ? 'Saving…' : catId ? 'Update category' : 'Create category'}
                      onSave={submitCategory}
                      disabled={busy}
                    />
                  </AdminEditorSheet>
                )}

                <AdminStatStrip
                  items={[
                    { label: 'Total categories', value: catStats.total, tone: 'neutral' },
                    { label: 'Visible', value: catStats.visible, tone: 'success' },
                    { label: 'Hidden', value: catStats.hidden, tone: 'warning' },
                    { label: 'Mapped links', value: catStats.linkedResources, tone: 'info' },
                  ]}
                />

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
                      <ChunkyButton
                        title={catEditorOpen && !catId ? 'Close' : 'New category'}
                        variant={catEditorOpen && !catId ? 'outline' : 'green'}
                        compact
                        icon={catEditorOpen && !catId ? 'close-outline' : 'add'}
                        onPress={() => {
                          if (catEditorOpen && !catId) {
                            resetCategoryForm(false);
                          } else {
                            openNewCategoryEditor();
                          }
                        }}
                      />
                    </View>
                  </View>

                  <View style={isWide ? styles.toolbarRowWide : styles.stackGap}>
                    <View style={isWide ? styles.flexOne : undefined}>
                      <AdminSearchBar
                        value={catSearch}
                        onChangeText={setCatSearch}
                        placeholder="Search categories by name or slug…"
                        resultCountLabel={`${filteredCategories.length}/${categories.length}`}
                      />
                    </View>
                    <AdminSegmentedFilter
                      value={catFilter}
                      onChange={setCatFilter}
                      style={isWide ? { minWidth: 280 } : undefined}
                      options={[
                        { id: 'all', label: 'All', count: catStats.total },
                        { id: 'visible', label: 'Visible', count: catStats.visible },
                        { id: 'hidden', label: 'Hidden', count: catStats.hidden },
                      ]}
                    />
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
                      No categories match this search or filter.
                    </Text>
                  ) : (
                    filteredCategories.map((c) => {
                      const isVis = c.is_published !== false;
                      const count = resourceCountByCat.get(c.id) ?? 0;
                      const checked = selectedCatIds.includes(c.id);
                      const tint = c.color || Palette.blue;
                      return (
                        <View key={c.id} style={[styles.itemRowWrap, { borderTopColor: theme.border }]}>
                          <View style={styles.rowTop}>
                            {catSelectMode && (
                              <BulkCheckbox
                                checked={checked}
                                onPress={() =>
                                  setSelectedCatIds((prev) => toggleIdInList(prev, c.id))
                                }
                                label={`Select ${c.name}`}
                              />
                            )}
                            <View style={[styles.leadingIconBox, { backgroundColor: `${tint}1F` }]}>
                              <Ionicons
                                name={getSafeCategoryIcon(c.icon)}
                                size={18}
                                color={tint}
                              />
                            </View>
                            <Pressable
                              disabled={!catSelectMode}
                              onPress={() =>
                                setSelectedCatIds((prev) => toggleIdInList(prev, c.id))
                              }
                              style={styles.flexOne}>
                              <View style={styles.titleBadgeRow}>
                                <Text style={[styles.listTitle, { color: theme.text }]} numberOfLines={1}>
                                  {c.name}
                                </Text>
                                <StatusBadge
                                  label={isVis ? 'Visible' : 'Hidden'}
                                  tone={isVis ? 'success' : 'warning'}
                                />
                              </View>
                              {!isCompactRow && (
                                <Text style={[styles.listSub, { color: theme.textSecondary }]}>
                                  /{c.slug} · {count} {count === 1 ? 'resource' : 'resources'}
                                </Text>
                              )}
                            </Pressable>

                            {!catSelectMode && !isCompactRow && (
                              <View style={styles.rowControls}>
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
                                        if (catId === c.id) resetCategoryForm(false);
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
                              </View>
                            )}

                            {!catSelectMode && isCompactRow && (
                              <Switch
                                value={isVis}
                                disabled={togglingKey === `cat:${c.id}`}
                                onValueChange={(next) => handleToggleCategoryPublished(c, next)}
                                trackColor={{ false: theme.border, true: Palette.primary }}
                              />
                            )}
                          </View>

                          {!catSelectMode && isCompactRow && (
                            <View style={styles.rowBottomMobile}>
                              <Text
                                style={[styles.listSub, styles.flexOne, { color: theme.textSecondary }]}
                                numberOfLines={1}>
                                /{c.slug} · {count} {count === 1 ? 'resource' : 'resources'}
                              </Text>
                              <View style={styles.rowControls}>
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
                                        if (catId === c.id) resetCategoryForm(false);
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

            {/* ------------------- LESSONS & LESSON SIGNS TAB ------------------- */}
            {activeTab === 'lessons' && (
              <>
                <AdminStatStrip
                  items={[
                    { label: 'Lessons', value: lessonStats.total, tone: 'neutral' },
                    { label: 'Visible', value: lessonStats.visible, tone: 'success' },
                    { label: 'Hidden', value: lessonStats.hidden, tone: 'warning' },
                    { label: 'Total signs', value: lessonStats.totalSigns, tone: 'info' },
                  ]}
                />

                <View style={isWide ? styles.splitWrap : styles.stackGap}>
                  <Card style={[styles.listCard, isWide && styles.splitPaneLeft]}>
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

                    <AdminSearchBar
                      value={lessonSearch}
                      onChangeText={setLessonSearch}
                      placeholder="Search lessons or unit…"
                      resultCountLabel={`${filteredLessons.length}/${lessons.length}`}
                    />

                    <AdminSegmentedFilter
                      value={lessonFilter}
                      onChange={setLessonFilter}
                      options={[
                        { id: 'all', label: 'All', count: lessonStats.total },
                        { id: 'visible', label: 'Visible', count: lessonStats.visible },
                        { id: 'hidden', label: 'Hidden', count: lessonStats.hidden },
                      ]}
                    />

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
                      <AdminEditorSheet
                        title={editLessonId ? 'Edit lesson' : 'Create lesson'}
                        badge={editLessonId ? { label: 'Editing', tone: 'info' } : undefined}
                        onClose={() => setLessonEditorOpen(false)}>
                        <AdminField label="Title" required>
                          <TextInput
                            value={lessonTitle}
                            onChangeText={setLessonTitle}
                            placeholder="Mga Pagbati sa Paaralan"
                            placeholderTextColor={theme.textSecondary}
                            style={inputStyle}
                          />
                        </AdminField>

                        <AdminField label="Description">
                          <TextInput
                            value={lessonDesc}
                            onChangeText={setLessonDesc}
                            placeholder="Short lesson summary"
                            placeholderTextColor={theme.textSecondary}
                            style={inputStyle}
                          />
                        </AdminField>

                        <AdminField label="Unit category">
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
                        </AdminField>

                        <View style={styles.threeCol}>
                          <AdminField label="XP reward" style={styles.flexOne}>
                            <TextInput
                              value={lessonXp}
                              onChangeText={setLessonXp}
                              keyboardType="numeric"
                              style={[inputStyle, styles.tabularInput]}
                            />
                          </AdminField>
                          <AdminField label="Pass %" style={styles.flexOne}>
                            <TextInput
                              value={lessonPass}
                              onChangeText={setLessonPass}
                              keyboardType="numeric"
                              style={[inputStyle, styles.tabularInput]}
                            />
                          </AdminField>
                          <AdminField label="Order" style={styles.flexOne}>
                            <TextInput
                              value={lessonOrder}
                              onChangeText={setLessonOrder}
                              keyboardType="numeric"
                              style={[inputStyle, styles.tabularInput]}
                            />
                          </AdminField>
                        </View>

                        <View
                          style={[
                            styles.switchBox,
                            { backgroundColor: theme.card, borderColor: theme.border },
                          ]}>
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
                        </View>

                        <AdminActionFooter
                          onCancel={() => setLessonEditorOpen(false)}
                          saveLabel={busy ? 'Saving…' : editLessonId ? 'Update lesson' : 'Create lesson'}
                          onSave={submitLesson}
                          disabled={busy}
                        />
                      </AdminEditorSheet>
                    )}

                    {filteredLessons.length === 0 ? (
                      <Text style={[styles.emptyText, { color: theme.textSecondary }]}>
                        No lessons match this search or filter.
                      </Text>
                    ) : (
                      filteredLessons.map((l) => {
                        const selected = activeLesson?.id === l.id;
                        const activeItemCount = l.items.filter(
                          (it) => it.is_published !== false,
                        ).length;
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
                            <View style={styles.rowTop}>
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
                                style={[styles.flexOne, { paddingVertical: 2 }]}>
                                <View style={styles.titleBadgeRow}>
                                  <Text
                                    style={[styles.listTitle, { color: theme.text }]}
                                    numberOfLines={1}>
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

                              {!lessonSelectMode && !isCompactRow && (
                                <View style={styles.rowControls}>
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
                                            setStatusMsg({
                                              text: `Deleted "${l.title}".`,
                                              tone: 'ok',
                                            });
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
                                </View>
                              )}

                              {!lessonSelectMode && isCompactRow && (
                                <Switch
                                  value={l.is_published}
                                  disabled={togglingKey === `lesson:${l.id}`}
                                  onValueChange={(next) => handleToggleLessonPublished(l, next)}
                                  trackColor={{ false: theme.border, true: Palette.primary }}
                                />
                              )}
                            </View>

                            {!lessonSelectMode && isCompactRow && (
                              <View style={styles.rowBottomMobile}>
                                <Text style={[styles.listSub, styles.flexOne, { color: selected ? theme.tint : theme.textSecondary }]}>
                                  {selected ? 'Inspecting signs below' : 'Tap title to inspect signs'}
                                </Text>
                                <View style={styles.rowControls}>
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
                                            setStatusMsg({
                                              text: `Deleted "${l.title}".`,
                                              tone: 'ok',
                                            });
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
                                </View>
                              </View>
                            )}
                          </View>
                        );
                      })
                    )}
                  </Card>

                  {renderLessonSignsCard()}
                </View>
              </>
            )}

            {/* ------------------- BUILT-IN SIGNS TAB ------------------- */}
            {activeTab === 'builtin-signs' && (
              <AdminBuiltInSigns onRequestScrollTop={scrollToTop} />
            )}

            {/* ------------------- TRAIN SIGNS TAB ------------------- */}
            {activeTab === 'signs' && <AdminSignTrainer onRequestScrollTop={scrollToTop} />}

            {/* ------------------- ACCOUNTS TAB (APP MANAGER ONLY) ------------------- */}
            {activeTab === 'accounts' && <AdminAccountManager />}
          </View>
        </ScrollView>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  flexOne: { flex: 1, minWidth: 0 },
  stackGap: { gap: Spacing.md },
  topBar: {
    borderBottomWidth: 1,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.sm + 2,
  },
  topBarInner: {
    maxWidth: 1200,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
    minHeight: 40,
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
  topBarCenter: {
    flex: 1,
    minWidth: 0,
    alignItems: 'center',
  },
  topBarTitle: {
    fontSize: 16.5,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  topBarSub: {
    fontSize: 11.5,
    fontWeight: '600',
  },
  topBarRight: {
    flexShrink: 0,
    alignItems: 'flex-end',
  },
  mobileNavWrap: {
    borderBottomWidth: 1,
  },
  mobileNavScroll: {
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    gap: Spacing.xs + 2,
    alignItems: 'center',
  },
  mobileNavTab: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 38,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: Radius.pill,
    borderWidth: 1,
  },
  mobileNavText: {
    fontSize: 13,
    fontWeight: '700',
  },
  mobileNavCount: {
    fontSize: 11,
    fontWeight: '700',
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: Radius.pill,
    overflow: 'hidden',
    fontVariant: ['tabular-nums'],
  },
  workspaceShell: {
    flex: 1,
  },
  workspaceShellWide: {
    flexDirection: 'row',
    alignSelf: 'center',
    width: '100%',
    maxWidth: 1200,
  },
  rail: {
    width: 236,
    borderRightWidth: 1,
    padding: Spacing.md,
    gap: Spacing.sm,
  },
  railHeading: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    paddingHorizontal: Spacing.sm,
    paddingTop: Spacing.xs,
  },
  railList: {
    gap: 4,
  },
  railItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm + 2,
    minHeight: 42,
    paddingHorizontal: Spacing.md,
    paddingVertical: 8,
    borderRadius: Radius.md,
    borderWidth: 1,
  },
  railLabel: {
    flex: 1,
    fontSize: 13.5,
    fontWeight: '700',
  },
  railCount: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: Radius.pill,
  },
  railCountText: {
    fontSize: 11.5,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  scroll: {
    padding: Spacing.lg,
    paddingBottom: Spacing.xxl * 2,
  },
  scrollWide: {
    paddingHorizontal: Spacing.xl,
    paddingVertical: Spacing.xl,
  },
  workspaceInner: {
    width: '100%',
    maxWidth: 920,
    gap: Spacing.md,
  },
  workspaceInnerNarrow: {
    alignSelf: 'center',
    maxWidth: 780,
  },
  workspaceHeader: {
    gap: 2,
  },
  workspaceTitle: {
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: -0.4,
  },
  workspaceSubtitle: {
    fontSize: 13,
    lineHeight: 18,
  },
  content: { gap: Spacing.lg },
  listCard: { gap: Spacing.md },
  heading: { fontSize: 16.5, fontWeight: '800', letterSpacing: -0.2 },
  subText: { fontSize: 12, marginTop: 2 },
  rowBetween: {
    width: '100%',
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
    maxWidth: '100%',
    flexShrink: 1,
    minWidth: 0,
  },
  toolbarRowWide: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  input: {
    borderWidth: 1,
    borderRadius: Radius.md,
    minHeight: 46,
    paddingHorizontal: Spacing.md,
    paddingVertical: 10,
    fontSize: 14.5,
    fontWeight: '600',
  },
  tabularInput: {
    fontVariant: ['tabular-nums'],
  },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  swatchRow: { flexDirection: 'row', gap: Spacing.sm, flexWrap: 'wrap' },
  swatch: { width: 36, height: 36, borderRadius: 18, borderWidth: 2 },
  iconPick: {
    width: 42,
    height: 42,
    borderRadius: Radius.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  twoCol: { flexDirection: 'row', gap: Spacing.sm },
  threeCol: { flexDirection: 'row', gap: Spacing.sm },
  switchBox: {
    borderWidth: 1,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 46,
    gap: Spacing.md,
  },
  switchLabel: { flex: 1, fontSize: 14, fontWeight: '700' },
  drawerToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    minHeight: 42,
    paddingHorizontal: Spacing.md,
    paddingVertical: 8,
    borderRadius: Radius.md,
    borderWidth: 1,
  },
  drawerToggleText: {
    fontSize: 13,
    fontWeight: '700',
  },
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
    paddingLeft: 2,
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
  lessonSelectRow: {
    borderWidth: 1,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm + 2,
    gap: Spacing.xs + 2,
  },
  splitWrap: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.md,
  },
  splitPaneLeft: {
    flex: 0.95,
  },
  splitPaneRight: {
    flex: 1.15,
  },
  titleBadgeRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  listTitle: { fontSize: 14.5, fontWeight: '700', flexShrink: 1 },
  listSub: { fontSize: 12, marginTop: 2, fontVariant: ['tabular-nums'] },
  emptyText: { fontSize: 13, textAlign: 'center', paddingVertical: Spacing.lg },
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
  codeBox: {
    width: '100%',
    padding: Spacing.md,
    borderRadius: Radius.md,
    borderWidth: 1,
  },
  codeText: { fontFamily: Fonts?.mono ?? 'monospace', fontSize: 12, lineHeight: 18 },
});
