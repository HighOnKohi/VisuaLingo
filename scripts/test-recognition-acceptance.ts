/**
 * Repeatable Recognition Acceptance & Benchmark Suite (Phase 7).
 *
 * Tests all 10 required acceptance scenarios against TemporalRecognitionEngine +
 * SignTranslationSession and measures recognition latency, false-positive rate,
 * stability, and mode isolation.
 *
 * Run: npm run test:recognition
 */
import assert from 'node:assert/strict';
import { register } from 'node:module';

register(
  `data:text/javascript,${encodeURIComponent(`
    import { existsSync } from 'node:fs';
    import { fileURLToPath } from 'node:url';
    export async function resolve(specifier, context, nextResolve) {
      try {
        return await nextResolve(specifier, context);
      } catch (err) {
        if ((specifier.startsWith('./') || specifier.startsWith('../')) && !/\\.\\w+$/.test(specifier) && context.parentURL) {
          const candidate = new URL(specifier + '.ts', context.parentURL);
          if (existsSync(fileURLToPath(candidate))) {
            return { url: candidate.href, shortCircuit: true };
          }
        }
        throw err;
      }
    }
  `)}`,
);

import type { Landmark } from '../src/recognition/recognizer.ts';
import type { HandObservation } from '../src/recognition/sequence.ts';
import type { TranslatorMode } from '../src/translation/sign-to-english.ts';

const { ASL_STARTER_DYNAMIC_LABELS, classifyStarterDynamicAsl } = await import(
  '../src/recognition/dynamic-starter.ts'
);
const { createRecognizer } = await import('../src/recognition/recognizer.ts');
const { TemporalRecognitionEngine } = await import('../src/recognition/temporal-engine.ts');
const { SignTranslationSession } = await import('../src/translation/sign-to-english.ts');

// Synthetic 21-landmark generator matching landmarks_v1 & starter heuristic geometry
function makeHand(
  wx: number,
  wy: number,
  scale: number,
  pose: 'open' | 'fist-A' | 'ily' | 'L',
): Landmark[] {
  const pts: Landmark[] = Array.from({ length: 21 }, () => ({ x: wx, y: wy, z: 0 }));
  // Finger indices: thumb[1..4], index[5..8], middle[9..12], ring[13..16], pinky[17..20]
  const fingerExt: Record<string, [boolean, boolean, boolean, boolean, boolean]> = {
    open: [true, true, true, true, true],
    'fist-A': [false, false, false, false, false],
    ily: [true, true, false, false, true],
    L: [true, true, false, false, false],
  };
  const ext = fingerExt[pose];
  const bases = [1, 5, 9, 13, 17];

  for (let fi = 0; fi < 5; fi++) {
    const base = bases[fi];
    const isThumb = fi === 0;
    const xBase = (fi - 2) * 0.22 * scale;
    for (let j = 0; j < 4; j++) {
      if (isThumb) {
        if (pose === 'fist-A') {
          // Thumb resting at side of index (thumbReach > 1.0 palmWidth -> 'A')
          pts[base + j] = { x: wx - (0.38 + j * 0.14) * scale, y: wy - (0.28 + j * 0.08) * scale, z: 0 };
        } else if (ext[0]) {
          // Thumb extended out wide (thumbReach > 1.35 palmWidth)
          pts[base + j] = { x: wx - (0.45 + j * 0.25) * scale, y: wy - (0.25 + j * 0.15) * scale, z: 0 };
        } else {
          pts[base + j] = { x: wx - 0.1 * scale, y: wy - 0.35 * scale, z: 0 };
        }
      } else {
        const mult = ext[fi] ? 0.35 + j * 0.24 : 0.36 + (j === 0 ? 0 : 0.04);
        pts[base + j] = { x: wx + xBase, y: wy - mult * scale, z: 0 };
      }
    }
  }
  return pts;
}

interface SimFrame {
  t: number;
  hands: HandObservation[];
}

function runScenario(mode: TranslatorMode, frames: SimFrame[], language: 'asl' | 'fsl' = 'asl') {
  const engine = new TemporalRecognitionEngine({
    language,
    mode,
    staticRecognizer: createRecognizer(null),
    dynamicClassifier:
      language === 'asl'
        ? {
            source: 'starter',
            labels: [...ASL_STARTER_DYNAMIC_LABELS],
            classify: classifyStarterDynamicAsl,
          }
        : {
            source: 'none',
            labels: [],
            classify: () => ({ label: null, confidence: 0, best: null, margin: 0 }),
          },
  });
  const session = new SignTranslationSession(language, { mode });
  let uncertainEvents = 0;
  let totalEvents = 0;
  let firstConfirmMs: number | null = null;
  const statesSeen = new Set<string>();

  const t0 = performance.now();
  for (const fr of frames) {
    const out = engine.tick(fr.t, fr.hands);
    statesSeen.add(out.state);
    if (out.event) {
      totalEvents++;
      if (out.event.kind === 'uncertain') uncertainEvents++;
      if (firstConfirmMs === null && out.event.label) firstConfirmMs = fr.t;
      session.pushEvent(out.event);
    }
  }
  const elapsedMs = performance.now() - t0;
  const snap = session.snapshot();
  return {
    tokens: snap.tokens.map((t) => t.id),
    translation: snap.translation,
    uncertainEvents,
    totalEvents,
    firstConfirmMs,
    msPerFrame: elapsedMs / Math.max(1, frames.length),
    statesSeen: Array.from(statesSeen),
  };
}

let passed = 0;
const report: string[] = [];
function check(name: string, fn: () => string) {
  const detail = fn();
  passed++;
  report.push(`  [PASS] ${name}: ${detail}`);
}

// 1. Static letter in Alphabet Mode
check('1. Static letter (Alphabet Mode)', () => {
  const frames: SimFrame[] = Array.from({ length: 40 }, (_, k) => ({
    t: k * 33,
    hands: [{ landmarks: makeHand(0.5, 0.5, 0.12, 'L'), handedness: 'Right' }],
  }));
  const res = runScenario('alphabet', frames);
  assert.deepEqual(res.tokens, ['L']);
  assert.equal(res.translation.kind, 'fingerspell');
  assert.equal(res.translation.english, 'L');
  return `tokens=${JSON.stringify(res.tokens)} confirmAt=${res.firstConfirmMs}ms (${res.msPerFrame.toFixed(3)}ms/f)`;
});

// 2. Static vocabulary sign in Word Mode (I-LOVE-YOU) — no alphabet leakage
check('2. Static vocabulary sign (Word Mode)', () => {
  const frames: SimFrame[] = Array.from({ length: 45 }, (_, k) => ({
    t: k * 33,
    hands: [{ landmarks: makeHand(0.5, 0.5, 0.12, 'ily'), handedness: 'Right' }],
  }));
  const res = runScenario('word', frames);
  assert.deepEqual(res.tokens, ['i-love-you']);
  assert.equal(res.translation.english, 'I love you');
  return `tokens=${JSON.stringify(res.tokens)} -> "${res.translation.english}"`;
});

// 3. Dynamic vocabulary signs (1-hand HELLO + 2-hand HELP) — ZERO stray letters!
check('3. Dynamic vocabulary sign (1-hand HELLO + 2-hand HELP, Word Mode)', () => {
  const helloFrames: SimFrame[] = Array.from({ length: 95 }, (_, k) => {
    let wx = 0.5;
    if (k >= 25 && k < 55) wx = 0.5 + 0.18 * Math.sin(((k - 25) / 30) * Math.PI * 2);
    return { t: k * 33, hands: [{ landmarks: makeHand(wx, 0.5, 0.12, 'open'), handedness: 'Right' }] };
  });
  const rHello = runScenario('word', helloFrames);
  assert.deepEqual(rHello.tokens, ['hello']);
  assert.equal(rHello.translation.english, 'Hello');

  const helpFrames: SimFrame[] = Array.from({ length: 90 }, (_, k) => {
    const u = k < 24 ? 0 : k < 48 ? (k - 24) / 24 : 1;
    return {
      t: k * 33,
      hands: [
        { landmarks: makeHand(0.5, 0.65 - 0.22 * u, 0.12, 'fist-A'), handedness: 'Right' },
        { landmarks: makeHand(0.52, 0.72 - 0.22 * u, 0.12, 'open'), handedness: 'Left' },
      ],
    };
  });
  const rHelp = runScenario('word', helpFrames);
  assert.deepEqual(rHelp.tokens, ['help']);
  assert.equal(rHelp.translation.english, 'Help');
  return `hello=${JSON.stringify(rHello.tokens)} help=${JSON.stringify(rHelp.tokens)} (0 stray letters!)`;
});

// 4. Multi-sign phrase in Phrase Mode: YES + PLEASE -> "Yes, please." (zero alphabet leakage)
check('4. Multi-sign phrase (Phrase Mode: YES + PLEASE)', () => {
  const frames: SimFrame[] = [];
  let t = 0;
  // Idle fist -> nod YES (2 cycles) -> rest + cooldown -> circle PLEASE -> rest
  for (let k = 0; k < 180; k++) {
    t = k * 33;
    if (k < 10) {
      frames.push({ t, hands: [{ landmarks: makeHand(0.5, 0.5, 0.12, 'fist-A'), handedness: 'Right' }] });
    } else if (k < 38) {
      const u = (k - 10) / 27;
      const wy = 0.5 + 0.09 * Math.sin(u * Math.PI * 4);
      frames.push({ t, hands: [{ landmarks: makeHand(0.5, wy, 0.12, 'fist-A'), handedness: 'Right' }] });
    } else if (k < 88) {
      // Rest + full cooldown between signs
      frames.push({ t, hands: [{ landmarks: makeHand(0.5, 0.5, 0.12, 'open'), handedness: 'Right' }] });
    } else if (k < 118) {
      const u = (k - 88) / 29;
      const wx = 0.5 + 0.09 * Math.cos(u * Math.PI * 2.2);
      const wy = 0.5 + 0.09 * Math.sin(u * Math.PI * 2.2);
      frames.push({ t, hands: [{ landmarks: makeHand(wx, wy, 0.12, 'open'), handedness: 'Right' }] });
    } else {
      frames.push({ t, hands: [{ landmarks: makeHand(0.59, 0.5, 0.12, 'open'), handedness: 'Right' }] });
    }
  }
  const res = runScenario('phrase', frames);
  assert.deepEqual(res.tokens, ['yes', 'please']);
  assert.equal(res.translation.kind, 'phrase');
  assert.equal(res.translation.english, 'Yes, please.');
  return `tokens=${JSON.stringify(res.tokens)} -> "${res.translation.english}"`;
});

// 5. Random hand movement -> NOT recognized (0 false positives)
check('5. Random hand movement (0 false positives)', () => {
  const frames: SimFrame[] = Array.from({ length: 75 }, (_, k) => ({
    t: k * 33,
    hands: [{ landmarks: makeHand(0.3 + k * 0.004, 0.6 - k * 0.003, 0.12, k < 35 ? 'open' : 'fist-A'), handedness: 'Right' }],
  }));
  const rWord = runScenario('word', frames);
  const rAlpha = runScenario('alphabet', frames);
  assert.deepEqual(rWord.tokens, []);
  assert.deepEqual(rAlpha.tokens, []);
  return `wordTokens=[] alphaTokens=[] (FPR=0.0%)`;
});

// 6. Incomplete gesture -> NOT prematurely recognized (aborts cleanly)
check('6. Incomplete gesture (no premature classification)', () => {
  const frames: SimFrame[] = Array.from({ length: 28 }, (_, k) => {
    const wx = k < 4 ? 0.5 : 0.5 + (k - 3) * 0.024;
    return { t: k * 33, hands: k < 11 ? [{ landmarks: makeHand(wx, 0.5, 0.12, 'open'), handedness: 'Right' }] : [] };
  });
  const res = runScenario('word', frames);
  assert.deepEqual(res.tokens, []);
  assert.equal(res.uncertainEvents, 0);
  return `tokens=[] uncertainEvents=0`;
});

// 7. Temporary tracking loss (2-frame & 4-frame dropout mid-wave and mid-hold)
check('7. Temporary tracking loss (bridges dropouts seamlessly)', () => {
  const wave: SimFrame[] = Array.from({ length: 95 }, (_, k) => {
    if (k === 36 || k === 37 || k === 38) return { t: k * 33, hands: [] }; // 3-frame (99ms) dropout mid-wave
    let wx = 0.5;
    if (k >= 25 && k < 55) wx = 0.5 + 0.18 * Math.sin(((k - 25) / 30) * Math.PI * 2);
    return { t: k * 33, hands: [{ landmarks: makeHand(wx, 0.5, 0.12, 'open'), handedness: 'Right' }] };
  });
  const rDyn = runScenario('word', wave);
  assert.deepEqual(rDyn.tokens, ['hello']);
  assert.equal(rDyn.uncertainEvents, 0);

  const staticHold: SimFrame[] = Array.from({ length: 42 }, (_, k) => {
    if (k === 14 || k === 15) return { t: k * 33, hands: [] }; // 2-frame dropout mid-hold
    return { t: k * 33, hands: [{ landmarks: makeHand(0.5, 0.5, 0.12, 'L'), handedness: 'Right' }] };
  });
  const rStatic = runScenario('alphabet', staticHold);
  assert.deepEqual(rStatic.tokens, ['L']);
  return `dynamicWith3FrameDrop=${JSON.stringify(rDyn.tokens)} staticWith2FrameDrop=${JSON.stringify(rStatic.tokens)}`;
});

// 8. Phrase in Phrase Mode -> ZERO alphabet output even when holding letters A/L
check('8. Phrase Mode strict isolation (no alphabet leakage)', () => {
  const frames: SimFrame[] = Array.from({ length: 60 }, (_, k) => ({
    t: k * 33,
    hands: [{ landmarks: makeHand(0.5, 0.5, 0.12, k < 30 ? 'fist-A' : 'L'), handedness: 'Right' }],
  }));
  const res = runScenario('phrase', frames);
  assert.deepEqual(res.tokens, []);
  return `held A & L in Phrase Mode -> tokens=[]`;
});

// 9. Alphabet in Alphabet Mode -> ZERO word/phrase output even when waving HELLO
check('9. Alphabet Mode strict isolation (no word/phrase leakage)', () => {
  const wave: SimFrame[] = Array.from({ length: 90 }, (_, k) => {
    const wx = k >= 20 && k < 55 ? 0.5 + 0.18 * Math.sin(((k - 20) / 35) * Math.PI * 2) : 0.5;
    return { t: k * 33, hands: [{ landmarks: makeHand(wx, 0.5, 0.12, 'open'), handedness: 'Right' }] };
  });
  const res = runScenario('alphabet', wave);
  assert.ok(!res.tokens.includes('hello'), 'Alphabet mode must never emit dynamic word "hello"');
  assert.ok(!res.tokens.includes('5'), 'Alphabet mode must never emit digit "5"');
  return `waved open hand in Alphabet Mode -> tokens=${JSON.stringify(res.tokens)}`;
});

// 10. Repeated / sustained sign -> no excessive duplicate output
check('10. Repeated / held sign (duplicate prevention)', () => {
  // Hold letter L continuously for 2.6 seconds (80 frames)
  const held: SimFrame[] = Array.from({ length: 80 }, (_, k) => ({
    t: k * 33,
    hands: [{ landmarks: makeHand(0.5, 0.5, 0.12, 'L'), handedness: 'Right' }],
  }));
  const rHeld = runScenario('alphabet', held);
  assert.deepEqual(rHeld.tokens, ['L']);
  assert.equal(rHeld.totalEvents, 1);

  // FSL separation check: ASL wave in FSL Word Mode must NOT falsely emit ASL 'hello'
  const fslWave: SimFrame[] = Array.from({ length: 90 }, (_, k) => {
    const wx = k >= 20 && k < 55 ? 0.5 + 0.18 * Math.sin(((k - 20) / 35) * Math.PI * 2) : 0.5;
    return { t: k * 33, hands: [{ landmarks: makeHand(wx, 0.5, 0.12, 'open'), handedness: 'Right' }] };
  });
  const rFsl = runScenario('word', fslWave, 'fsl');
  assert.deepEqual(rFsl.tokens, []);
  return `held 2.6s -> 1 emission; FSL wave isolation -> tokens=[]`;
});

// Performance benchmark: 1000 frames through full TemporalRecognitionEngine
const perfFrames: SimFrame[] = Array.from({ length: 1000 }, (_, k) => ({
  t: k * 33,
  hands: [
    { landmarks: makeHand(0.5 + 0.05 * Math.sin(k * 0.1), 0.5, 0.12, 'open'), handedness: 'Right' },
    { landmarks: makeHand(0.4, 0.55, 0.11, 'fist-A'), handedness: 'Left' },
  ],
}));
const perf = runScenario('word', perfFrames);
const maxEngineFps = Math.round(1000 / Math.max(0.001, perf.msPerFrame));

console.log(`\nRecognition Acceptance Suite: ${passed}/10 passed!`);
for (const line of report) console.log(line);
console.log(
  `Engine throughput (1000 dual-hand frames): ${perf.msPerFrame.toFixed(3)} ms/frame (~${maxEngineFps} fps ceiling)\n`,
);
