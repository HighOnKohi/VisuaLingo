import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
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

import { AdminSignTrainer } from '@/components/AdminSignTrainer';
import { ResourceEmbed } from '@/components/ResourceEmbed';
import { Card, Centered, Chip, ChunkyButton } from '@/components/ui';
import { Palette, Radius, Spacing } from '@/constants/theme';
import { useApp } from '@/context/AppContext';
import { useTheme } from '@/hooks/use-theme';
import {
  deleteCategory,
  deleteResource,
  saveCategory,
  saveLessonItem,
  saveResource,
} from '@/lib/api';
import { detectResourceType, isSafeHttpUrl } from '@/lib/embeds';
import type {
  LessonItem,
  Resource,
  ResourceCategory,
  ResourceType,
  SignLanguage,
} from '@/lib/types';

type AdminTab = 'signs' | 'resources' | 'categories' | 'lessons';

const SWATCHES = ['#58CC02', '#1CB0F6', '#FF9600', '#FF4B4B', '#CE82FF', '#FFC800', '#00B894'];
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

export default function AdminScreen() {
  const theme = useTheme();
  const { isAdmin, supabaseEnabled, categories, resources, lessons, refreshAll, refreshResources } =
    useApp();
  const [tab, setTab] = useState<AdminTab>('resources');

  // Resource editor state
  const [resId, setResId] = useState<string | undefined>(undefined);
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const [description, setDescription] = useState('');
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [resourceType, setResourceType] = useState<ResourceType>('youtube');
  const [displayMode, setDisplayMode] = useState<'embed' | 'link'>('embed');
  const [resLang, setResLang] = useState<SignLanguage | null>(null);
  const [thumbnailUrl, setThumbnailUrl] = useState('');
  const [tagsText, setTagsText] = useState('');
  const [accentColor, setAccentColor] = useState<string>(SWATCHES[1]);
  const [isFeatured, setIsFeatured] = useState(false);
  const [isPublished, setIsPublished] = useState(true);
  const [orderIndex, setOrderIndex] = useState('0');
  const [showPreview, setShowPreview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // Category editor state
  const [catId, setCatId] = useState<string | undefined>(undefined);
  const [catName, setCatName] = useState('');
  const [catSlug, setCatSlug] = useState('');
  const [catDesc, setCatDesc] = useState('');
  const [catIcon, setCatIcon] = useState<string>('folder');
  const [catColor, setCatColor] = useState<string>(SWATCHES[0]);

  // Lesson item editor state
  const [selectedLessonId, setSelectedLessonId] = useState<string | null>(lessons[0]?.id ?? null);
  const [editingItem, setEditingItem] = useState<LessonItem | null>(null);
  const [itemInstr, setItemInstr] = useState('');
  const [itemMedia, setItemMedia] = useState('');
  const [itemRecog, setItemRecog] = useState(false);

  if (!supabaseEnabled || !isAdmin) {
    return (
      <ScrollView
        style={{ backgroundColor: theme.background }}
        contentContainerStyle={styles.scroll}>
        <Centered style={styles.content}>
          <Card style={styles.lockCard}>
            <Ionicons name="lock-closed" size={36} color={Palette.purple} />
            <Text style={[styles.lockTitle, { color: theme.text }]}>Admin access required</Text>
            <Text style={[styles.lockBody, { color: theme.textSecondary }]}>
              Sign in with a Supabase account marked as admin. To promote your account, run this in
              the Supabase SQL Editor:
            </Text>
            <View style={[styles.codeBox, { backgroundColor: theme.muted }]}>
              <Text style={[styles.codeText, { color: theme.text }]}>
                {`update public.profiles set is_admin = true\nwhere id = (select id from auth.users where email = 'you@example.com');`}
              </Text>
            </View>
          </Card>
        </Centered>
      </ScrollView>
    );
  }

  const resetResourceForm = () => {
    setResId(undefined);
    setTitle('');
    setUrl('');
    setDescription('');
    setCategoryId(categories[0]?.id ?? null);
    setResourceType('youtube');
    setDisplayMode('embed');
    setResLang(null);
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
    setResLang(r.language);
    setThumbnailUrl(r.thumbnail_url ?? '');
    setTagsText(r.tags.join(', '));
    setAccentColor(r.accent_color || SWATCHES[1]);
    setIsFeatured(r.is_featured);
    setIsPublished(r.is_published);
    setOrderIndex(String(r.order_index));
    setShowPreview(false);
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
      setStatusMsg('Enter a title and a valid http(s) URL.');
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
        language: resLang,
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
      setStatusMsg('Resource saved.');
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Could not save resource.');
    } finally {
      setBusy(false);
    }
  };

  const resetCategoryForm = () => {
    setCatId(undefined);
    setCatName('');
    setCatSlug('');
    setCatDesc('');
    setCatIcon('folder');
    setCatColor(SWATCHES[0]);
  };

  const loadCategoryIntoForm = (c: ResourceCategory) => {
    setCatId(c.id);
    setCatName(c.name);
    setCatSlug(c.slug);
    setCatDesc(c.description ?? '');
    setCatIcon(c.icon || 'folder');
    setCatColor(c.color || SWATCHES[0]);
  };

  const submitCategory = async () => {
    setStatusMsg(null);
    const slug = (catSlug.trim() || catName.trim())
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    if (!catName.trim() || !slug) {
      setStatusMsg('Category name is required.');
      return;
    }
    setBusy(true);
    try {
      await saveCategory({
        id: catId,
        name: catName.trim(),
        slug,
        description: catDesc.trim() || null,
        icon: catIcon,
        color: catColor,
        order_index: categories.length,
      });
      await refreshResources();
      resetCategoryForm();
      setStatusMsg('Category saved.');
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Could not save category.');
    } finally {
      setBusy(false);
    }
  };

  const startEditItem = (it: LessonItem) => {
    setEditingItem(it);
    setItemInstr(it.instructions ?? '');
    setItemMedia(it.media_url ?? '');
    setItemRecog(it.recognizable);
  };

  const submitItem = async () => {
    if (!editingItem) return;
    setBusy(true);
    setStatusMsg(null);
    try {
      await saveLessonItem({
        id: editingItem.id,
        lesson_id: editingItem.lesson_id,
        instructions: itemInstr.trim() || null,
        media_url: itemMedia.trim() || null,
        recognizable: itemRecog,
      });
      await refreshAll();
      setEditingItem(null);
      setStatusMsg('Lesson item updated.');
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Could not update lesson item.');
    } finally {
      setBusy(false);
    }
  };

  const inputStyle = [
    styles.input,
    { color: theme.text, borderColor: theme.border, backgroundColor: theme.muted },
  ];

  const activeLesson = lessons.find((l) => l.id === selectedLessonId) ?? lessons[0];

  return (
    <ScrollView
      style={{ backgroundColor: theme.background }}
      contentContainerStyle={styles.scroll}>
      <Centered style={styles.content}>
        {/* Tab switcher */}
        <View style={styles.tabRow}>
          <Chip
            label="Train Signs"
            icon="sparkles"
            active={tab === 'signs'}
            color={Palette.green}
            onPress={() => setTab('signs')}
          />
          <Chip
            label="Resources"
            icon="link"
            active={tab === 'resources'}
            color={Palette.purple}
            onPress={() => setTab('resources')}
          />
          <Chip
            label="Categories"
            icon="folder"
            active={tab === 'categories'}
            color={Palette.purple}
            onPress={() => setTab('categories')}
          />
          <Chip
            label="Lesson Media"
            icon="school"
            active={tab === 'lessons'}
            color={Palette.purple}
            onPress={() => setTab('lessons')}
          />
        </View>

        {/* ------------------- TRAIN SIGNS TAB ------------------- */}
        {tab === 'signs' && <AdminSignTrainer />}

        {statusMsg && (
          <Card style={{ borderColor: Palette.blue }}>
            <Text style={{ color: theme.text, fontWeight: '700' }}>{statusMsg}</Text>
          </Card>
        )}

        {/* ------------------- RESOURCES TAB ------------------- */}
        {tab === 'resources' && (
          <>
            <Card style={styles.formCard}>
              <View style={styles.rowBetween}>
                <Text style={[styles.heading, { color: theme.text }]}>
                  {resId ? 'Edit Resource' : 'Add Resource Link'}
                </Text>
                {resId && (
                  <Pressable onPress={resetResourceForm}>
                    <Text style={styles.linkText}>New resource</Text>
                  </Pressable>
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
                placeholder="ASL Fingerspelling Guide"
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

              <Text style={[styles.label, { color: theme.textSecondary }]}>Display Mode</Text>
              <View style={styles.chipWrap}>
                <Chip
                  label="Embed directly in app"
                  icon="browsers-outline"
                  active={displayMode === 'embed'}
                  color={Palette.green}
                  onPress={() => setDisplayMode('embed')}
                />
                <Chip
                  label="Open external link"
                  icon="open-outline"
                  active={displayMode === 'link'}
                  color={Palette.blue}
                  onPress={() => setDisplayMode('link')}
                />
              </View>

              <Text style={[styles.label, { color: theme.textSecondary }]}>Resource Type</Text>
              <View style={styles.chipWrap}>
                {RESOURCE_TYPES.map((t) => (
                  <Chip
                    key={t}
                    label={t}
                    active={resourceType === t}
                    color={Palette.purple}
                    onPress={() => setResourceType(t)}
                  />
                ))}
              </View>

              <Text style={[styles.label, { color: theme.textSecondary }]}>Target Language</Text>
              <View style={styles.chipWrap}>
                <Chip
                  label="Both (ASL & FSL)"
                  active={resLang === null}
                  onPress={() => setResLang(null)}
                />
                <Chip label="ASL only" active={resLang === 'asl'} onPress={() => setResLang('asl')} />
                <Chip label="FSL only" active={resLang === 'fsl'} onPress={() => setResLang('fsl')} />
              </View>

              <Text style={[styles.label, { color: theme.textSecondary }]}>
                Accent Color
              </Text>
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
                <Switch value={isFeatured} onValueChange={setIsFeatured} trackColor={{ true: Palette.yellow }} />
              </View>
              <View style={styles.switchRow}>
                <Text style={[styles.switchLabel, { color: theme.text }]}>Published</Text>
                <Switch value={isPublished} onValueChange={setIsPublished} trackColor={{ true: Palette.green }} />
              </View>

              {isSafeHttpUrl(url.trim()) && (
                <View style={{ gap: Spacing.sm }}>
                  <Pressable onPress={() => setShowPreview((p) => !p)}>
                    <Text style={styles.linkText}>
                      {showPreview ? 'Hide live embed preview' : 'Show live embed preview'}
                    </Text>
                  </Pressable>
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
                title={busy ? 'Saving…' : resId ? 'Update Resource' : 'Publish Resource'}
                variant="green"
                disabled={busy}
                onPress={submitResource}
              />
            </Card>

            {/* Existing resources list */}
            <Card style={styles.listCard}>
              <Text style={[styles.heading, { color: theme.text }]}>
                All Resources ({resources.length})
              </Text>
              {resources.map((r) => (
                <View key={r.id} style={[styles.listRow, { borderTopColor: theme.border }]}>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.listTitle, { color: theme.text }]}>{r.title}</Text>
                    <Text style={[styles.listSub, { color: theme.textSecondary }]} numberOfLines={1}>
                      {r.display_mode} · {r.resource_type}
                      {r.language ? ` · ${r.language.toUpperCase()}` : ''}
                      {!r.is_published ? ' · DRAFT' : ''}
                    </Text>
                  </View>
                  <Pressable onPress={() => loadResourceIntoForm(r)} style={styles.iconBtn}>
                    <Ionicons name="create-outline" size={20} color={Palette.blue} />
                  </Pressable>
                  <Pressable
                    onPress={() =>
                      confirmAction('Delete resource?', r.title, async () => {
                        await deleteResource(r.id);
                        await refreshResources();
                      })
                    }
                    style={styles.iconBtn}>
                    <Ionicons name="trash-outline" size={20} color={Palette.red} />
                  </Pressable>
                </View>
              ))}
            </Card>
          </>
        )}

        {/* ------------------- CATEGORIES TAB ------------------- */}
        {tab === 'categories' && (
          <>
            <Card style={styles.formCard}>
              <View style={styles.rowBetween}>
                <Text style={[styles.heading, { color: theme.text }]}>
                  {catId ? 'Edit Category' : 'New Category'}
                </Text>
                {catId && (
                  <Pressable onPress={resetCategoryForm}>
                    <Text style={styles.linkText}>New category</Text>
                  </Pressable>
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
                    <Ionicons name={ic} size={20} color={catIcon === ic ? catColor : theme.textSecondary} />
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

              <ChunkyButton
                title={busy ? 'Saving…' : catId ? 'Update Category' : 'Create Category'}
                variant="purple"
                disabled={busy}
                onPress={submitCategory}
              />
            </Card>

            <Card style={styles.listCard}>
              <Text style={[styles.heading, { color: theme.text }]}>
                Categories ({categories.length})
              </Text>
              {categories.map((c) => (
                <View key={c.id} style={[styles.listRow, { borderTopColor: theme.border }]}>
                  <View
                    style={[styles.catDot, { backgroundColor: c.color || Palette.blue }]}
                  />
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.listTitle, { color: theme.text }]}>{c.name}</Text>
                    <Text style={[styles.listSub, { color: theme.textSecondary }]}>/{c.slug}</Text>
                  </View>
                  <Pressable onPress={() => loadCategoryIntoForm(c)} style={styles.iconBtn}>
                    <Ionicons name="create-outline" size={20} color={Palette.blue} />
                  </Pressable>
                  <Pressable
                    onPress={() =>
                      confirmAction('Delete category?', c.name, async () => {
                        await deleteCategory(c.id);
                        await refreshResources();
                      })
                    }
                    style={styles.iconBtn}>
                    <Ionicons name="trash-outline" size={20} color={Palette.red} />
                  </Pressable>
                </View>
              ))}
            </Card>
          </>
        )}

        {/* ------------------- LESSON MEDIA TAB ------------------- */}
        {tab === 'lessons' && (
          <Card style={styles.formCard}>
            <Text style={[styles.heading, { color: theme.text }]}>Attach Demo Links to Signs</Text>
            <Text style={[styles.listSub, { color: theme.textSecondary }]}>
              Switch ASL/FSL in Profile to edit lessons for the other language.
            </Text>

            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipWrap}>
              {lessons.map((l) => (
                <Chip
                  key={l.id}
                  label={l.title}
                  active={activeLesson?.id === l.id}
                  color={Palette.green}
                  onPress={() => {
                    setSelectedLessonId(l.id);
                    setEditingItem(null);
                  }}
                />
              ))}
            </ScrollView>

            {editingItem && (
              <View style={[styles.itemEditor, { borderColor: Palette.blue, backgroundColor: theme.muted }]}>
                <Text style={[styles.listTitle, { color: theme.text }]}>
                  Editing: {editingItem.meaning} ({editingItem.sign_label})
                </Text>
                <Text style={[styles.label, { color: theme.textSecondary }]}>
                  Demo Media URL (YouTube, GIF, video, or image)
                </Text>
                <TextInput
                  value={itemMedia}
                  onChangeText={setItemMedia}
                  autoCapitalize="none"
                  placeholder="https://youtube.com/watch?v=..."
                  placeholderTextColor={theme.textSecondary}
                  style={inputStyle}
                />
                <Text style={[styles.label, { color: theme.textSecondary }]}>Instructions</Text>
                <TextInput
                  value={itemInstr}
                  onChangeText={setItemInstr}
                  multiline
                  style={[inputStyle, { minHeight: 68 }]}
                />
                <View style={styles.switchRow}>
                  <Text style={[styles.switchLabel, { color: theme.text }]}>
                    Recognizable by camera model
                  </Text>
                  <Switch value={itemRecog} onValueChange={setItemRecog} trackColor={{ true: Palette.green }} />
                </View>
                <View style={{ flexDirection: 'row', gap: Spacing.sm }}>
                  <ChunkyButton
                    title="Cancel"
                    variant="outline"
                    compact
                    onPress={() => setEditingItem(null)}
                    style={{ flex: 1 }}
                  />
                  <ChunkyButton
                    title={busy ? 'Saving…' : 'Save Sign'}
                    variant="green"
                    compact
                    disabled={busy}
                    onPress={submitItem}
                    style={{ flex: 1 }}
                  />
                </View>
              </View>
            )}

            {activeLesson?.items.map((it) => (
              <View key={it.id} style={[styles.listRow, { borderTopColor: theme.border }]}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.listTitle, { color: theme.text }]}>
                    {it.meaning} ({it.sign_label})
                  </Text>
                  <Text style={[styles.listSub, { color: theme.textSecondary }]} numberOfLines={1}>
                    {it.media_url ? `Media: ${it.media_url}` : 'No demo link attached'}
                  </Text>
                </View>
                <Pressable onPress={() => startEditItem(it)} style={styles.iconBtn}>
                  <Ionicons name="create-outline" size={20} color={Palette.blue} />
                </Pressable>
              </View>
            ))}
          </Card>
        )}
      </Centered>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { padding: Spacing.lg, paddingBottom: Spacing.xxl * 2 },
  content: { gap: Spacing.lg },
  tabRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  formCard: { gap: Spacing.md },
  listCard: { gap: Spacing.sm },
  heading: { fontSize: 18, fontWeight: '900' },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  label: { fontSize: 11, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.5 },
  input: {
    borderWidth: 2,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: 10,
    fontSize: 14,
    fontWeight: '600',
  },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  swatchRow: { flexDirection: 'row', gap: Spacing.sm, flexWrap: 'wrap' },
  swatch: { width: 32, height: 32, borderRadius: 16, borderWidth: 3 },
  iconPick: {
    width: 40,
    height: 40,
    borderRadius: Radius.md,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  twoCol: { flexDirection: 'row', gap: Spacing.sm },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  switchLabel: { fontSize: 14, fontWeight: '700' },
  linkText: { fontSize: 13, fontWeight: '800', color: Palette.blue },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingTop: Spacing.md,
    borderTopWidth: 1,
  },
  listTitle: { fontSize: 15, fontWeight: '800' },
  listSub: { fontSize: 12, marginTop: 2 },
  iconBtn: { padding: 6 },
  catDot: { width: 14, height: 14, borderRadius: 7 },
  itemEditor: { padding: Spacing.md, borderRadius: Radius.md, borderWidth: 2, gap: Spacing.sm },
  lockCard: { alignItems: 'center', gap: Spacing.md, paddingVertical: Spacing.xl },
  lockTitle: { fontSize: 20, fontWeight: '900' },
  lockBody: { fontSize: 14, textAlign: 'center', lineHeight: 20 },
  codeBox: { width: '100%', padding: Spacing.md, borderRadius: Radius.md },
  codeText: { fontFamily: 'monospace', fontSize: 12, lineHeight: 18 },
});
