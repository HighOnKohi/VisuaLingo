/**
 * Benchmark pure-TypeScript inference latency and validate installed model files
 * (`assets/models/asl.json`, `assets/models/fsl.json`, `assets/models/asl-seq.json`,
 * `assets/models/fsl-seq.json`).
 *
 * Run: node --experimental-strip-types scripts/bench-models.ts
 */
import { readFileSync, statSync } from 'node:fs';
import { register } from 'node:module';
import { join } from 'node:path';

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

const { isUsableModel, mlpForward } = await import('../src/recognition/recognizer.ts');
const {
  FRAME_DIM,
  gruForward,
  isUsableGruModel,
  isUsableSeqModel,
  seqDimForFrames,
} = await import('../src/recognition/sequence.ts');

const modelsDir = join(process.cwd(), 'assets', 'models');

for (const name of ['asl.json', 'fsl.json', 'asl-seq.json', 'fsl-seq.json']) {
  const full = join(modelsDir, name);
  const sizeKib = (statSync(full).size / 1024).toFixed(1);
  const raw = JSON.parse(readFileSync(full, 'utf8'));

  if (isUsableModel(raw)) {
    const x = Array.from({ length: 63 }, (_, i) => Math.sin(i * 0.2) * 0.4);
    for (let i = 0; i < 50; i++) mlpForward(raw, x); // warmup
    const iters = 2000;
    const t0 = performance.now();
    for (let i = 0; i < iters; i++) mlpForward(raw, x);
    const ms = (performance.now() - t0) / iters;
    console.log(
      `${name.padEnd(14)} format=${raw.format}  labels=${raw.labels.length}  size=${sizeKib} KiB  ts_infer=${ms.toFixed(4)} ms/frame`,
    );
  } else if (isUsableGruModel(raw)) {
    const frames = raw.frames ?? 16;
    const x = Array.from({ length: seqDimForFrames(frames) }, (_, i) =>
      i === frames * FRAME_DIM ? 0.35 : Math.cos(i * 0.1) * 0.3,
    );
    for (let i = 0; i < 20; i++) gruForward(raw, x); // warmup
    const iters = 500;
    const t0 = performance.now();
    for (let i = 0; i < iters; i++) gruForward(raw, x);
    const ms = (performance.now() - t0) / iters;
    console.log(
      `${name.padEnd(14)} format=${raw.format}  labels=${raw.labels.length}  frames=${frames}  H=${raw.hidden_size}  size=${sizeKib} KiB  ts_infer=${ms.toFixed(4)} ms/seq`,
    );
  } else if (isUsableSeqModel(raw)) {
    const frames = raw.frames ?? 16;
    const x = Array.from({ length: seqDimForFrames(frames) }, (_, i) => Math.cos(i * 0.1) * 0.3);
    for (let i = 0; i < 20; i++) mlpForward({ format: 'visualingo-mlp-v1', labels: raw.labels, layers: raw.layers }, x);
    const iters = 500;
    const t0 = performance.now();
    for (let i = 0; i < iters; i++) {
      mlpForward({ format: 'visualingo-mlp-v1', labels: raw.labels, layers: raw.layers }, x);
    }
    const ms = (performance.now() - t0) / iters;
    console.log(
      `${name.padEnd(14)} format=${raw.format}  labels=${raw.labels.length}  frames=${frames}  size=${sizeKib} KiB  ts_infer=${ms.toFixed(4)} ms/seq`,
    );
  } else {
    console.log(`${name.padEnd(14)} placeholder (${sizeKib} KiB)`);
  }
}
