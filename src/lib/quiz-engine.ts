import { isSignRecognizable } from '@/recognition/models';

import type { Lesson, LessonItem } from './types';

export interface QuizQuestion {
  id: string;
  type: 'multiple_choice' | 'sign_it';
  prompt: string;
  subtitle?: string | null;
  media_url?: string | null;
  options: string[];
  answer: string;
  /** Sign label if this question targets a specific sign. */
  signLabel?: string;
  /** Fallback multiple-choice question if the learner skips camera on a sign_it question. */
  fallbackMc?: {
    prompt: string;
    options: string[];
    answer: string;
  };
}

function shuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function pickDistractors(target: string, pool: string[], count = 3): string[] {
  const unique = Array.from(new Set(pool.filter((v) => v && v !== target)));
  return shuffle(unique).slice(0, count);
}

/**
 * Generates a Duolingo-style quiz for a lesson:
 * - Includes any admin-authored questions first.
 * - Auto-generates multiple-choice and live camera ("Sign it!") questions from lesson items
 *   so every lesson has an interactive quiz right away.
 */
export function buildQuiz(
  lesson: Lesson,
  allLanguageItems: LessonItem[],
  opts: { cameraEnabled: boolean; maxQuestions?: number },
): QuizQuestion[] {
  const activeLessonItems = lesson.items.filter((it) => it.is_published !== false);
  const activePool = allLanguageItems.filter((it) => it.is_published !== false);
  const maxQ = opts.maxQuestions ?? Math.min(8, Math.max(4, activeLessonItems.length));
  const out: QuizQuestion[] = [];

  for (const q of lesson.quiz_questions) {
    const canCamera = q.type === 'sign_it' && opts.cameraEnabled && isSignRecognizable(lesson.language, q.answer);
    if (q.type === 'sign_it' && !canCamera) continue;
    out.push({
      id: q.id,
      type: q.type,
      prompt: q.prompt,
      media_url: q.media_url,
      options: q.type === 'multiple_choice' ? shuffle(q.options) : [],
      answer: q.answer,
      signLabel: q.type === 'sign_it' ? q.answer : undefined,
    });
  }

  const sameCatPool = activePool.filter(
    (it) => it.lesson_id === lesson.id || it.sign_label.length === activeLessonItems[0]?.sign_label.length,
  );
  const distractorSource = sameCatPool.length >= 4 ? sameCatPool : activePool;
  const meaningPool = distractorSource.map((it) => it.meaning);
  const instrPool = distractorSource.map((it) => it.instructions).filter((x): x is string => Boolean(x));

  const items = shuffle(activeLessonItems);

  for (let i = 0; i < items.length && out.length < maxQ; i++) {
    const item = items[i];
    const hasUniqueInstr = Boolean(
      item.instructions &&
        !item.instructions.startsWith('Watch the demo video') &&
        instrPool.filter((x) => x !== item.instructions).length >= 2,
    );

    const canCamera =
      opts.cameraEnabled && item.recognizable && isSignRecognizable(lesson.language, item.sign_label);

    const makeMeaningMc = (): { prompt: string; options: string[]; answer: string } => {
      const distractors = pickDistractors(item.meaning, meaningPool, 3);
      return {
        prompt: item.instructions
          ? `Which sign matches this description?\n“${item.instructions}”`
          : `Which meaning matches the sign “${item.sign_label}”?`,
        options: shuffle([item.meaning, ...distractors]),
        answer: item.meaning,
      };
    };

    const makeHowToMc = (): { prompt: string; options: string[]; answer: string } => {
      const distractors = pickDistractors(item.instructions!, instrPool, 3);
      return {
        prompt: `How do you sign “${item.meaning}”?`,
        options: shuffle([item.instructions!, ...distractors]),
        answer: item.instructions!,
      };
    };

    // Mix camera challenges (~40% when available) with multiple choice.
    if (canCamera && (i % 2 === 0 || out.filter((q) => q.type === 'sign_it').length < 2)) {
      out.push({
        id: `auto-sign-${item.id}`,
        type: 'sign_it',
        prompt: `Show the sign for “${item.meaning}”`,
        subtitle: item.instructions,
        media_url: item.media_url,
        options: [],
        answer: item.sign_label,
        signLabel: item.sign_label,
        fallbackMc: hasUniqueInstr ? makeHowToMc() : makeMeaningMc(),
      });
    } else if (hasUniqueInstr && i % 2 === 1) {
      const mc = makeHowToMc();
      out.push({
        id: `auto-how-${item.id}`,
        type: 'multiple_choice',
        prompt: mc.prompt,
        media_url: item.media_url,
        options: mc.options,
        answer: mc.answer,
        signLabel: item.sign_label,
      });
    } else {
      const mc = makeMeaningMc();
      out.push({
        id: `auto-mean-${item.id}`,
        type: 'multiple_choice',
        prompt: mc.prompt,
        media_url: item.media_url,
        options: mc.options,
        answer: mc.answer,
        signLabel: item.sign_label,
      });
    }
  }

  return out;
}
