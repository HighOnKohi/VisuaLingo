import type { HandLandmarker as HandLandmarkerInstance } from '@mediapipe/tasks-vision';

import type { Landmark } from './recognizer';
import type { HandObservation } from './sequence';

type VisionModule = typeof import('@mediapipe/tasks-vision');

export const DEFAULT_BUNDLE_URL =
  process.env.EXPO_PUBLIC_MEDIAPIPE_BUNDLE_URL ||
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.3.0/vision_bundle.mjs';
export const DEFAULT_WASM_URL =
  process.env.EXPO_PUBLIC_MEDIAPIPE_WASM_URL ||
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.3.0/wasm';
export const DEFAULT_MODEL_URL =
  process.env.EXPO_PUBLIC_HAND_LANDMARKER_MODEL_URL ||
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

export interface WebConnection {
  start: number;
  end: number;
}

export interface WebDetectResult {
  observations: HandObservation[];
  inferMs: number;
  captureTs: number;
  seq: number;
}

export interface WebGpuHandTracker {
  readonly connections: WebConnection[];
  readonly delegateLabel: string;
  readonly isWorker: boolean;
  isBusy: () => boolean;
  setNumHands: (numHands: 1 | 2) => Promise<void>;
  detectVideoFrame: (
    video: HTMLVideoElement,
    maxWidth: number,
    timestampMs?: number,
  ) => Promise<WebDetectResult | null>;
  dispose: () => void;
}

let visionModulePromise: Promise<VisionModule> | null = null;
let sharedTrackerPromise: Promise<WebGpuHandTracker> | null = null;
let sharedModelBytesPromise: Promise<ArrayBuffer | null> | null = null;
let imageLandmarkerPromise: Promise<{
  landmarker: HandLandmarkerInstance;
  delegateLabel: string;
}> | null = null;

// Global monotonic timestamp guard across both Worker and main-thread VIDEO tasks.
let lastGlobalDetectTs = 0;
export function nextMonotonicTs(now: number): number {
  const ts = Math.max(Math.floor(now), lastGlobalDetectTs + 1);
  lastGlobalDetectTs = ts;
  return ts;
}

export function isWebGpuTrackerWarm(): boolean {
  return sharedTrackerPromise !== null;
}

function loadVisionModule(): Promise<VisionModule> {
  if (!visionModulePromise) {
    // Native browser dynamic import avoids Metro trying to parse MediaPipe's internal import(t.toString()).
    const nativeImport = new Function('u', 'return import(u)') as (u: string) => Promise<VisionModule>;
    visionModulePromise = nativeImport(DEFAULT_BUNDLE_URL);
  }
  return visionModulePromise;
}

/**
 * Fetches `DEFAULT_MODEL_URL` once and shares cloned transferable ArrayBuffers across
 * workers so multi-worker startup incurs a single model download.
 */
function getSharedModelBytes(): Promise<ArrayBuffer | null> {
  if (typeof fetch !== 'function') return Promise.resolve(null);
  if (!sharedModelBytesPromise) {
    sharedModelBytesPromise = fetch(DEFAULT_MODEL_URL)
      .then((res) => (res.ok ? res.arrayBuffer() : null))
      .catch(() => {
        sharedModelBytesPromise = null;
        return null;
      });
  }
  return sharedModelBytesPromise;
}

function isSoftwareGlRenderer(renderer: string): boolean {
  return /swiftshader|llvmpipe|software|mesa offscreen|microsoft basic render/i.test(renderer);
}

function probeOffscreenWebGl2(): { supported: boolean; isSoftware: boolean } {
  if (typeof OffscreenCanvas === 'undefined') {
    return { supported: false, isSoftware: false };
  }
  try {
    const canvas = new OffscreenCanvas(1, 1);
    const gl = canvas.getContext('webgl2', {
      powerPreference: 'high-performance',
    }) as WebGL2RenderingContext | null;
    if (!gl) {
      return { supported: false, isSoftware: false };
    }
    let isSoftware = false;
    try {
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      if (dbg) {
        const renderer = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '');
        isSoftware = isSoftwareGlRenderer(renderer);
      }
    } catch {
      // Ignore masked renderer errors.
    }
    try {
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    } catch {
      // Ignore context cleanup errors.
    }
    return { supported: true, isSoftware };
  } catch {
    return { supported: false, isSoftware: false };
  }
}

function getTargetCpuPoolSize(): number {
  if (typeof navigator === 'undefined') return 1;
  const isMobileWebView =
    typeof window !== 'undefined' &&
    Boolean((window as unknown as { ReactNativeWebView?: unknown }).ReactNativeWebView);
  const isMobileUa = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '');
  const cores = typeof navigator.hardwareConcurrency === 'number' ? navigator.hardwareConcurrency : 4;
  if (isMobileWebView || isMobileUa || cores < 4) {
    return 1;
  }
  return cores >= 8 ? 3 : 2;
}

function createHighPerfGlCanvas(): {
  canvas: HTMLCanvasElement | OffscreenCanvas;
  gl: WebGL2RenderingContext | null;
  isSoftware: boolean;
} {
  const canvas: HTMLCanvasElement | OffscreenCanvas =
    typeof OffscreenCanvas !== 'undefined'
      ? new OffscreenCanvas(1, 1)
      : document.createElement('canvas');

  let gl: WebGL2RenderingContext | null = null;
  try {
    gl = canvas.getContext('webgl2', {
      powerPreference: 'high-performance',
    }) as WebGL2RenderingContext | null;
  } catch {
    gl = null;
  }

  let isSoftware = false;
  if (gl) {
    try {
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      if (dbg) {
        const renderer = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '');
        isSoftware = isSoftwareGlRenderer(renderer);
      }
    } catch {
      // Ignore masked renderer errors.
    }
  }

  return { canvas, gl, isSoftware };
}

function extractObservations(result: {
  landmarks?: Landmark[][];
  handedness?: { categoryName: string }[][];
  handednesses?: { categoryName: string }[][];
}): HandObservation[] {
  const rawHands = result.landmarks ?? [];
  const handedAll = result.handedness ?? result.handednesses ?? [];
  const observations: HandObservation[] = [];
  for (let i = 0; i < rawHands.length; i++) {
    const pts = rawHands[i];
    if (!pts || pts.length !== 21) continue;
    const handed = handedAll[i]?.[0]?.categoryName ?? 'Right';
    observations.push({ landmarks: pts, handedness: handed });
  }
  return observations;
}

function average(nums: number[]): number {
  if (nums.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < nums.length; i++) sum += nums[i];
  return sum / nums.length;
}

// Classic worker script: dynamic `import(bundleUrl)` loads MediaPipe ESM while global `importScripts`
// remains available so MediaPipe's internal `Nh()` can populate `self.ModuleFactory` cleanly.
const WORKER_SCRIPT = `
let landmarker = null;
let currentHands = 2;

function toPlainObs(result) {
  const rawHands = result.landmarks || [];
  const handedAll = result.handedness || result.handednesses || [];
  const obs = [];
  for (let i = 0; i < rawHands.length; i++) {
    const pts = rawHands[i];
    if (!pts || pts.length !== 21) continue;
    const handed = (handedAll[i] && handedAll[i][0] && handedAll[i][0].categoryName) || 'Right';
    const copyPts = new Array(21);
    for (let j = 0; j < 21; j++) {
      const p = pts[j];
      copyPts[j] = { x: p.x, y: p.y, z: p.z };
    }
    obs.push({ landmarks: copyPts, handedness: handed });
  }
  return obs;
}

self.onmessage = async (event) => {
  const msg = event.data;
  if (!msg) return;

  if (msg.type === 'init') {
    try {
      const requestedDelegate = msg.delegate === 'CPU' ? 'CPU' : 'GPU';
      const initialHands = msg.numHands === 1 ? 1 : 2;
      currentHands = initialHands;

      let glCanvas = null;
      let isSoftware = false;

      if (requestedDelegate === 'GPU') {
        if (typeof OffscreenCanvas === 'undefined') {
          throw new Error('OffscreenCanvas unavailable in worker');
        }
        glCanvas = new OffscreenCanvas(1, 1);
        const gl = glCanvas.getContext('webgl2', {
          powerPreference: 'high-performance',
        });
        if (!gl) {
          throw new Error('WebGL2 unavailable in worker');
        }
        glCanvas.addEventListener('webglcontextlost', () => {
          try {
            self.postMessage({ type: 'context-lost' });
          } catch {}
        });
        try {
          const dbg = gl.getExtension('WEBGL_debug_renderer_info');
          if (dbg) {
            const renderer = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '');
            isSoftware = /swiftshader|llvmpipe|software|mesa offscreen|microsoft basic render/i.test(renderer);
          }
        } catch {}
      }

      const mod = await import(msg.bundleUrl);
      const { FilesetResolver, HandLandmarker } = mod;
      const vision = await FilesetResolver.forVisionTasks(msg.wasmUrl);

      const baseOpts = msg.modelBuffer
        ? { modelAssetBuffer: new Uint8Array(msg.modelBuffer), delegate: requestedDelegate }
        : { modelAssetPath: msg.modelUrl, delegate: requestedDelegate };

      landmarker = await HandLandmarker.createFromOptions(vision, {
        baseOptions: baseOpts,
        runningMode: 'VIDEO',
        numHands: initialHands,
        minHandDetectionConfidence: 0.5,
        minHandPresenceConfidence: 0.4,
        minTrackingConfidence: 0.35,
        ...(glCanvas ? { canvas: glCanvas } : {}),
      });

      const delegateLabel =
        requestedDelegate === 'GPU'
          ? (isSoftware ? 'WebGL2 GPU (SW)' : 'WebGL2 GPU (Worker)')
          : 'WASM XNNPACK (Worker)';

      const connections = (HandLandmarker.HAND_CONNECTIONS || []).map((c) => ({
        start: c.start,
        end: c.end,
      }));
      self.postMessage({ type: 'ready', delegateLabel, isSoftware, connections });
    } catch (err) {
      self.postMessage({
        type: 'init-error',
        message: err && err.message ? err.message : String(err || 'Worker init failed'),
      });
    }
    return;
  }

  if (msg.type === 'setOptions') {
    if (landmarker && msg.numHands && msg.numHands !== currentHands) {
      currentHands = msg.numHands;
      try {
        await landmarker.setOptions({ numHands: msg.numHands });
      } catch {}
    }
    return;
  }

  if (msg.type === 'detect') {
    const bitmap = msg.bitmap;
    try {
      if (!landmarker || !bitmap) {
        self.postMessage({
          type: 'result',
          id: msg.id,
          captureTs: msg.captureTs,
          observations: [],
          inferMs: 0,
        });
        return;
      }
      const t0 = performance.now();
      const raw = landmarker.detectForVideo(bitmap, msg.timestampMs);
      const inferMs = performance.now() - t0;
      const observations = toPlainObs(raw);
      self.postMessage({
        type: 'result',
        id: msg.id,
        captureTs: msg.captureTs,
        observations,
        inferMs,
      });
    } catch (err) {
      self.postMessage({
        type: 'detect-error',
        id: msg.id,
        captureTs: msg.captureTs,
        message: err && err.message ? err.message : String(err || 'Worker inference error'),
      });
    } finally {
      if (bitmap && typeof bitmap.close === 'function') {
        try {
          bitmap.close();
        } catch {}
      }
    }
    return;
  }

  if (msg.type === 'dispose') {
    try {
      landmarker && landmarker.close && landmarker.close();
    } catch {}
    landmarker = null;
  }
};
`;

interface WorkerSlotResult {
  observations: HandObservation[];
  inferMs: number;
  captureTs: number;
  id: number;
}

interface WorkerSlot {
  readonly delegate: 'GPU' | 'CPU';
  readonly isSoftware: boolean;
  readonly connections: WebConnection[];
  readonly delegateLabel: string;
  busy: boolean;
  disposed: boolean;
  detect: (id: number, bitmap: ImageBitmap, captureTs: number) => Promise<WorkerSlotResult | null>;
  setNumHands: (numHands: 1 | 2) => void;
  disposeWhenIdle: () => void;
  forceDispose: () => void;
}

async function spawnWorkerSlot(
  delegate: 'GPU' | 'CPU',
  numHands: 1 | 2,
  modelBytes: ArrayBuffer | null,
  onFatalLoss?: (slot: WorkerSlot) => void,
): Promise<WorkerSlot> {
  const blob = new Blob([WORKER_SCRIPT], { type: 'application/javascript' });
  const blobUrl = URL.createObjectURL(blob);
  const worker = new Worker(blobUrl);

  return await new Promise<WorkerSlot>((resolve, reject) => {
    let settled = false;
    let disposed = false;
    let retiring = false;
    let lastWorkerTs = 0;
    let retireTimer: number | null = null;
    let pending: {
      id: number;
      resolve: (res: WorkerSlotResult | null) => void;
    } | null = null;
    let slotRef: WorkerSlot | null = null;

    const cleanup = () => {
      if (retireTimer !== null) {
        window.clearTimeout(retireTimer);
        retireTimer = null;
      }
      if (disposed) return;
      disposed = true;
      if (slotRef) {
        slotRef.disposed = true;
        slotRef.busy = false;
      }
      try {
        worker.postMessage({ type: 'dispose' });
      } catch {
        // Ignore
      }
      worker.terminate();
      URL.revokeObjectURL(blobUrl);
    };

    const resolvePending = (res: WorkerSlotResult | null) => {
      const p = pending;
      pending = null;
      if (slotRef) slotRef.busy = retiring || disposed;
      p?.resolve(res);
      if (retiring && !disposed) {
        cleanup();
      }
    };

    const timeoutId = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        cleanup();
        reject(new Error(`${delegate} worker initialization timed out.`));
      }
    }, 15000);

    worker.onerror = (ev) => {
      const msg = ev?.message || `${delegate} worker crashed.`;
      if (!settled) {
        settled = true;
        window.clearTimeout(timeoutId);
        cleanup();
        reject(new Error(msg));
      } else {
        resolvePending(null);
        cleanup();
        if (slotRef && onFatalLoss) onFatalLoss(slotRef);
      }
    };

    worker.onmessage = (event) => {
      const data = event.data;
      if (!data) return;

      if (data.type === 'ready' && !settled) {
        settled = true;
        window.clearTimeout(timeoutId);
        const connections: WebConnection[] = Array.isArray(data.connections) ? data.connections : [];
        const slot: WorkerSlot = {
          delegate,
          isSoftware: Boolean(data.isSoftware),
          connections,
          delegateLabel: String(
            data.delegateLabel || (delegate === 'GPU' ? 'WebGL2 GPU (Worker)' : 'WASM XNNPACK (Worker)'),
          ),
          busy: false,
          disposed: false,
          detect: (id: number, bitmap: ImageBitmap, captureTs: number) => {
            if (disposed || retiring) {
              bitmap.close();
              return Promise.resolve(null);
            }
            slot.busy = true;
            const workerTs = Math.max(Math.floor(captureTs), lastWorkerTs + 1);
            lastWorkerTs = workerTs;
            return new Promise<WorkerSlotResult | null>((resFrame) => {
              pending = { id, resolve: resFrame };
              try {
                worker.postMessage(
                  { type: 'detect', id, bitmap, timestampMs: workerTs, captureTs },
                  [bitmap],
                );
              } catch {
                bitmap.close();
                pending = null;
                slot.busy = retiring || disposed;
                resFrame(null);
              }
            });
          },
          setNumHands: (nextHands: 1 | 2) => {
            if (!disposed && !retiring) {
              worker.postMessage({ type: 'setOptions', numHands: nextHands });
            }
          },
          disposeWhenIdle: () => {
            if (disposed || retiring) return;
            retiring = true;
            slot.busy = true;
            if (!pending) {
              cleanup();
            } else {
              retireTimer = window.setTimeout(() => {
                resolvePending(null);
                cleanup();
              }, 1500);
            }
          },
          forceDispose: () => {
            retiring = true;
            resolvePending(null);
            cleanup();
          },
        };
        slotRef = slot;
        resolve(slot);
        return;
      }

      if (data.type === 'init-error' && !settled) {
        settled = true;
        window.clearTimeout(timeoutId);
        cleanup();
        reject(new Error(String(data.message || `${delegate} worker init failed.`)));
        return;
      }

      if (data.type === 'context-lost') {
        resolvePending(null);
        cleanup();
        if (slotRef && onFatalLoss) onFatalLoss(slotRef);
        return;
      }

      if (data.type === 'result') {
        if (pending && pending.id === data.id) {
          resolvePending({
            observations: Array.isArray(data.observations) ? data.observations : [],
            inferMs: typeof data.inferMs === 'number' ? data.inferMs : 0,
            captureTs: typeof data.captureTs === 'number' ? data.captureTs : performance.now(),
            id: data.id,
          });
        } else if (slotRef) {
          slotRef.busy = retiring || disposed;
        }
        return;
      }

      if (data.type === 'detect-error') {
        if (pending && pending.id === data.id) {
          resolvePending(null);
        } else if (slotRef) {
          slotRef.busy = retiring || disposed;
        }
      }
    };

    const bufCopy = modelBytes ? modelBytes.slice(0) : null;
    const initPayload = {
      type: 'init',
      delegate,
      numHands,
      bundleUrl: DEFAULT_BUNDLE_URL,
      wasmUrl: DEFAULT_WASM_URL,
      modelUrl: DEFAULT_MODEL_URL,
      modelBuffer: bufCopy,
    };
    if (bufCopy) {
      worker.postMessage(initPayload, [bufCopy]);
    } else {
      worker.postMessage(initPayload);
    }
  });
}

async function createAdaptiveWorkerTracker(): Promise<WebGpuHandTracker> {
  if (
    typeof Worker === 'undefined' ||
    typeof createImageBitmap !== 'function' ||
    typeof URL === 'undefined' ||
    typeof Blob === 'undefined'
  ) {
    throw new Error('Web Worker ImageBitmap pipeline unsupported in this browser.');
  }

  const cpuPoolSize = getTargetCpuPoolSize();
  const modelBytes = await getSharedModelBytes();
  const glProbe = probeOffscreenWebGl2();

  let disposed = false;
  let slots: WorkerSlot[] = [];
  let activeDelegate: 'GPU' | 'CPU' = 'GPU';
  let currentLabel = 'WebGL2 GPU (Worker)';
  let activeNumHands: 1 | 2 = 2;
  let nextSlotIdx = 0;
  let reqSeq = 0;
  let lastDeliveredSeq = 0;

  let supportsResizeBitmap: boolean | null = null;
  let captureCanvas: HTMLCanvasElement | null = null;
  let captureCtx: CanvasRenderingContext2D | null = null;

  // Adaptive promotion state (GPU -> parallel XNNPACK CPU pool when ANGLE stalls, with safety verify)
  let promotionAttempted = false;
  let promotionInFlight = false;
  let postPromoVerify = false;
  let prePromoGpuMs = 0;
  let gpuWarmupSkipped = 0;
  const gpuHandSamples: number[] = [];
  const cpuVerifySamples: number[] = [];

  const handleFatalLoss = (lostSlot: WorkerSlot) => {
    slots = slots.filter((s) => s !== lostSlot);
    if (slots.length === 0 && !disposed) {
      disposed = true;
      sharedTrackerPromise = null;
    }
  };

  const spawnCpuPool = async (count: number, numHands: 1 | 2): Promise<WorkerSlot[]> => {
    const loaders = Array.from({ length: count }, () =>
      spawnWorkerSlot('CPU', numHands, modelBytes, handleFatalLoss),
    );
    return await Promise.all(loaders);
  };

  // Start CPU pool immediately if WebGL2 is missing or software (e.g. SwiftShader/llvmpipe),
  // otherwise start fast on a single GPU worker and auto-promote if real 2-hand inference is slow.
  if (!glProbe.supported || glProbe.isSoftware) {
    slots = await spawnCpuPool(cpuPoolSize, activeNumHands);
    activeDelegate = 'CPU';
    currentLabel = cpuPoolSize > 1 ? `WASM XNNPACK ×${cpuPoolSize}` : 'WASM XNNPACK (Worker)';
    promotionAttempted = true;
  } else {
    try {
      const gpuSlot = await spawnWorkerSlot('GPU', activeNumHands, modelBytes, handleFatalLoss);
      if (gpuSlot.isSoftware && cpuPoolSize > 1) {
        gpuSlot.forceDispose();
        slots = await spawnCpuPool(cpuPoolSize, activeNumHands);
        activeDelegate = 'CPU';
        currentLabel = `WASM XNNPACK ×${cpuPoolSize}`;
        promotionAttempted = true;
      } else {
        slots = [gpuSlot];
        activeDelegate = 'GPU';
        currentLabel = gpuSlot.delegateLabel;
      }
    } catch {
      slots = await spawnCpuPool(cpuPoolSize, activeNumHands);
      activeDelegate = 'CPU';
      currentLabel = cpuPoolSize > 1 ? `WASM XNNPACK ×${cpuPoolSize}` : 'WASM XNNPACK (Worker)';
      promotionAttempted = true;
    }
  }

  const baseConnections = slots[0]?.connections ?? [];

  const startCpuPromotion = (gpuAvgMs: number) => {
    if (disposed || promotionAttempted || promotionInFlight || cpuPoolSize < 2) return;
    promotionAttempted = true;
    promotionInFlight = true;
    prePromoGpuMs = gpuAvgMs;

    spawnCpuPool(cpuPoolSize, activeNumHands)
      .then((newCpuSlots) => {
        if (disposed) {
          newCpuSlots.forEach((s) => s.forceDispose());
          return;
        }
        newCpuSlots.forEach((s) => s.setNumHands(activeNumHands));
        const oldSlots = slots;
        slots = newCpuSlots;
        nextSlotIdx = 0;
        activeDelegate = 'CPU';
        currentLabel = `WASM XNNPACK ×${newCpuSlots.length}`;
        promotionInFlight = false;
        postPromoVerify = true;
        cpuVerifySamples.length = 0;
        oldSlots.forEach((s) => s.disposeWhenIdle());
      })
      .catch(() => {
        promotionInFlight = false;
      });
  };

  const rollbackToGpu = () => {
    if (disposed || promotionInFlight) return;
    promotionInFlight = true;
    spawnWorkerSlot('GPU', activeNumHands, modelBytes, handleFatalLoss)
      .then((gpuSlot) => {
        if (disposed) {
          gpuSlot.forceDispose();
          return;
        }
        gpuSlot.setNumHands(activeNumHands);
        const oldSlots = slots;
        slots = [gpuSlot];
        nextSlotIdx = 0;
        activeDelegate = 'GPU';
        currentLabel = gpuSlot.delegateLabel;
        promotionInFlight = false;
        oldSlots.forEach((s) => s.disposeWhenIdle());
      })
      .catch(() => {
        promotionInFlight = false;
      });
  };

  const observeSample = (inferMs: number, handCount: number) => {
    if (handCount === 0 || disposed) return;

    if (activeDelegate === 'GPU' && !promotionAttempted && !promotionInFlight && cpuPoolSize >= 2) {
      if (gpuWarmupSkipped < 2) {
        gpuWarmupSkipped += 1;
        return;
      }
      gpuHandSamples.push(inferMs);
      if (gpuHandSamples.length > 5) gpuHandSamples.shift();
      const recent3 = gpuHandSamples.slice(-3);
      const recent3Avg = average(recent3);
      const rollingAvg = average(gpuHandSamples);
      if (
        (recent3.length >= 3 && recent3Avg >= 75) ||
        (gpuHandSamples.length >= 5 && rollingAvg >= 55)
      ) {
        startCpuPromotion(gpuHandSamples.length >= 5 ? rollingAvg : recent3Avg);
      }
      return;
    }

    if (activeDelegate === 'CPU' && postPromoVerify) {
      cpuVerifySamples.push(inferMs);
      if (cpuVerifySamples.length >= 6) {
        postPromoVerify = false;
        const effectivePoolMs = average(cpuVerifySamples) / Math.max(1, slots.length);
        if (effectivePoolMs > prePromoGpuMs * 0.95 && glProbe.supported && !glProbe.isSoftware) {
          rollbackToGpu();
        }
      }
    }
  };

  const pickIdleSlot = (): WorkerSlot | null => {
    if (disposed || slots.length === 0) return null;
    for (let k = 0; k < slots.length; k++) {
      const idx = (nextSlotIdx + k) % slots.length;
      const cand = slots[idx];
      if (!cand.busy && !cand.disposed) {
        nextSlotIdx = (idx + 1) % slots.length;
        return cand;
      }
    }
    return null;
  };

  const extractBitmap = async (
    video: HTMLVideoElement,
    maxWidth: number,
  ): Promise<ImageBitmap | null> => {
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    if (vw <= maxWidth) {
      return await createImageBitmap(video);
    }

    const dstW = maxWidth;
    const dstH = Math.max(1, Math.round((dstW * vh) / vw));
    if (supportsResizeBitmap !== false) {
      try {
        const resized = await createImageBitmap(video, {
          resizeWidth: dstW,
          resizeHeight: dstH,
          resizeQuality: 'low',
        });
        if (resized.width === dstW) {
          supportsResizeBitmap = true;
          return resized;
        }
        resized.close();
        supportsResizeBitmap = false;
      } catch {
        supportsResizeBitmap = false;
      }
    }

    if (!captureCanvas) {
      captureCanvas = document.createElement('canvas');
      captureCtx = captureCanvas.getContext('2d', {
        alpha: false,
        desynchronized: true,
      });
    }
    if (captureCanvas.width !== dstW || captureCanvas.height !== dstH) {
      captureCanvas.width = dstW;
      captureCanvas.height = dstH;
    }
    if (!captureCtx) return null;
    captureCtx.drawImage(video, 0, 0, dstW, dstH);
    return await createImageBitmap(captureCanvas);
  };

  return {
    connections: baseConnections,
    get delegateLabel() {
      return currentLabel;
    },
    isWorker: true,
    isBusy: () => disposed || slots.length === 0 || slots.every((s) => s.busy || s.disposed),
    setNumHands: async (numHands: 1 | 2) => {
      if (numHands !== activeNumHands && !disposed) {
        activeNumHands = numHands;
        for (let i = 0; i < slots.length; i++) {
          slots[i].setNumHands(numHands);
        }
      }
    },
    detectVideoFrame: async (video, maxWidth, timestampMs) => {
      if (disposed || video.readyState < 2 || !video.videoWidth || !video.videoHeight) {
        return null;
      }
      const slot = pickIdleSlot();
      if (!slot) return null;

      // Reserve slot synchronously across `await createImageBitmap` so concurrent frames use another slot.
      slot.busy = true;
      let bitmap: ImageBitmap | null = null;
      try {
        bitmap = await extractBitmap(video, maxWidth);
        if (!bitmap || disposed || slot.disposed) {
          bitmap?.close();
          slot.busy = false;
          return null;
        }

        const seq = ++reqSeq;
        const captureTs = nextMonotonicTs(timestampMs ?? performance.now());
        const res = await slot.detect(seq, bitmap, captureTs);
        bitmap = null;
        if (!res) return null;

        observeSample(res.inferMs, res.observations.length);

        // Enforce strict chronological output across parallel workers.
        if (res.id <= lastDeliveredSeq) {
          return null;
        }
        lastDeliveredSeq = res.id;
        return {
          observations: res.observations,
          inferMs: res.inferMs,
          captureTs: res.captureTs,
          seq: res.id,
        };
      } catch {
        bitmap?.close();
        if (!slot.disposed) slot.busy = false;
        return null;
      }
    },
    dispose: () => {
      if (disposed) return;
      disposed = true;
      const toClose = slots;
      slots = [];
      toClose.forEach((s) => s.forceDispose());
    },
  };
}

async function createMainThreadTracker(): Promise<WebGpuHandTracker> {
  const { FilesetResolver, HandLandmarker } = await loadVisionModule();
  const vision = await FilesetResolver.forVisionTasks(DEFAULT_WASM_URL);
  const { canvas: glCanvas, gl, isSoftware } = createHighPerfGlCanvas();

  glCanvas.addEventListener('webglcontextlost', () => {
    sharedTrackerPromise = null;
  });

  const createWith = (delegate: 'GPU' | 'CPU', withCanvas: boolean) =>
    HandLandmarker.createFromOptions(vision, {
      baseOptions: { modelAssetPath: DEFAULT_MODEL_URL, delegate },
      runningMode: 'VIDEO',
      numHands: 2,
      minHandDetectionConfidence: 0.5,
      minHandPresenceConfidence: 0.4,
      minTrackingConfidence: 0.35,
      ...(withCanvas ? { canvas: glCanvas } : {}),
    });

  let landmarker: HandLandmarkerInstance;
  let delegateLabel = gl ? (isSoftware ? 'WebGL2 GPU (SW)' : 'WebGL2 GPU') : 'WASM CPU';

  if (gl && !isSoftware) {
    try {
      landmarker = await createWith('GPU', true);
    } catch {
      try {
        landmarker = await createWith('GPU', false);
        delegateLabel = 'WebGL2 GPU';
      } catch {
        landmarker = await createWith('CPU', false);
        delegateLabel = 'WASM CPU';
      }
    }
  } else {
    try {
      landmarker = await createWith('CPU', false);
      delegateLabel = 'WASM CPU';
    } catch {
      landmarker = await createWith('GPU', false);
      delegateLabel = 'WebGL GPU';
    }
  }

  const connections: WebConnection[] = (HandLandmarker.HAND_CONNECTIONS ?? []).map((c) => ({
    start: c.start,
    end: c.end,
  }));

  let inFlight = false;
  let seq = 0;
  let activeHands: 1 | 2 = 2;
  let inferCanvas: HTMLCanvasElement | null = null;
  let inferCtx: CanvasRenderingContext2D | null = null;

  return {
    connections,
    delegateLabel,
    isWorker: false,
    isBusy: () => inFlight,
    setNumHands: async (numHands: 1 | 2) => {
      if (numHands !== activeHands) {
        activeHands = numHands;
        await landmarker.setOptions({ numHands }).catch(() => {});
      }
    },
    detectVideoFrame: async (video, maxWidth, timestampMs) => {
      if (inFlight) return null;
      const vw = video.videoWidth;
      const vh = video.videoHeight;
      if (!vw || !vh || video.readyState < 2) return null;

      inFlight = true;
      try {
        let detectInput: HTMLVideoElement | HTMLCanvasElement = video;
        if (vw > maxWidth) {
          const dstW = maxWidth;
          const dstH = Math.max(1, Math.round((dstW * vh) / vw));
          if (!inferCanvas) {
            inferCanvas = document.createElement('canvas');
            inferCtx = inferCanvas.getContext('2d', { alpha: false, desynchronized: true });
          }
          if (inferCanvas.width !== dstW || inferCanvas.height !== dstH) {
            inferCanvas.width = dstW;
            inferCanvas.height = dstH;
          }
          if (inferCtx) {
            inferCtx.drawImage(video, 0, 0, dstW, dstH);
            detectInput = inferCanvas;
          }
        }

        const captureTs = nextMonotonicTs(timestampMs ?? performance.now());
        const t0 = performance.now();
        const result = landmarker.detectForVideo(detectInput, captureTs);
        const inferMs = performance.now() - t0;
        return {
          observations: extractObservations(result),
          inferMs,
          captureTs,
          seq: ++seq,
        };
      } finally {
        inFlight = false;
      }
    },
    dispose: () => {
      try {
        landmarker.close();
      } catch {
        // Ignore
      }
    },
  };
}

/**
 * Shared singleton Web hand tracker reused across Camera Practice, Sign Guide, Lessons/Quizzes,
 * and Admin Sign Trainer. Starts on a dedicated WebGL2 Worker and auto-promotes to a parallel
 * XNNPACK WASM worker pool on desktops where browser ANGLE D3D11 stalls 2-hand WebGL2.
 */
export function getSharedWebGpuTracker(): Promise<WebGpuHandTracker> {
  if (!sharedTrackerPromise) {
    sharedTrackerPromise = createAdaptiveWorkerTracker()
      .catch(() => createMainThreadTracker())
      .catch((err) => {
        sharedTrackerPromise = null;
        throw err;
      });
  }
  return sharedTrackerPromise;
}

/**
 * Shared IMAGE-mode HandLandmarker with high-performance WebGL2 GPU context for
 * offline local video-clip extraction in Admin Studio.
 */
export function createGpuImageLandmarker(): Promise<{
  landmarker: HandLandmarkerInstance;
  delegateLabel: string;
}> {
  if (!imageLandmarkerPromise) {
    imageLandmarkerPromise = (async () => {
      const { FilesetResolver, HandLandmarker } = await loadVisionModule();
      const vision = await FilesetResolver.forVisionTasks(DEFAULT_WASM_URL);
      const { canvas: glCanvas, gl, isSoftware } = createHighPerfGlCanvas();
      glCanvas.addEventListener('webglcontextlost', () => {
        imageLandmarkerPromise = null;
      });

      const createWith = (delegate: 'GPU' | 'CPU', withCanvas: boolean) =>
        HandLandmarker.createFromOptions(vision, {
          baseOptions: { modelAssetPath: DEFAULT_MODEL_URL, delegate },
          runningMode: 'IMAGE',
          numHands: 2,
          minHandDetectionConfidence: 0.45,
          minHandPresenceConfidence: 0.4,
          minTrackingConfidence: 0.35,
          ...(withCanvas ? { canvas: glCanvas } : {}),
        });

      try {
        const landmarker = await createWith('GPU', Boolean(gl));
        return {
          landmarker,
          delegateLabel: gl ? (isSoftware ? 'WebGL2 GPU (SW)' : 'WebGL2 GPU') : 'WebGL GPU',
        };
      } catch {
        const landmarker = await createWith('CPU', false);
        return { landmarker, delegateLabel: 'WASM CPU' };
      }
    })().catch((err) => {
      imageLandmarkerPromise = null;
      throw err;
    });
  }
  return imageLandmarkerPromise;
}
