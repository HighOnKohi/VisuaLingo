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
      antialias: false,
      alpha: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: false,
      desynchronized: true,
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
        isSoftware = /swiftshader|llvmpipe|software|mesa offscreen/i.test(renderer);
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
      if (typeof OffscreenCanvas === 'undefined') {
        throw new Error('OffscreenCanvas unavailable in worker');
      }
      const glCanvas = new OffscreenCanvas(1, 1);
      const gl = glCanvas.getContext('webgl2', {
        powerPreference: 'high-performance',
        antialias: false,
        alpha: false,
        depth: false,
        stencil: false,
        preserveDrawingBuffer: false,
        desynchronized: true,
      });
      if (!gl) {
        throw new Error('WebGL2 unavailable in worker');
      }

      glCanvas.addEventListener('webglcontextlost', () => {
        try {
          self.postMessage({ type: 'context-lost' });
        } catch {}
      });

      let isSoftware = false;
      try {
        const dbg = gl.getExtension('WEBGL_debug_renderer_info');
        if (dbg) {
          const renderer = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '');
          isSoftware = /swiftshader|llvmpipe|software|mesa offscreen/i.test(renderer);
        }
      } catch {}

      const mod = await import(msg.bundleUrl);
      const { FilesetResolver, HandLandmarker } = mod;
      const vision = await FilesetResolver.forVisionTasks(msg.wasmUrl);

      const createWith = (delegate) =>
        HandLandmarker.createFromOptions(vision, {
          baseOptions: { modelAssetPath: msg.modelUrl, delegate },
          runningMode: 'VIDEO',
          numHands: 2,
          minHandDetectionConfidence: 0.5,
          minHandPresenceConfidence: 0.4,
          minTrackingConfidence: 0.35,
          canvas: glCanvas,
        });

      let delegateLabel = isSoftware ? 'WebGL2 GPU (SW)' : 'WebGL2 GPU (Worker)';
      try {
        landmarker = await createWith('GPU');
      } catch (gpuErr) {
        if (isSoftware) {
          landmarker = await createWith('CPU');
          delegateLabel = 'WASM CPU (Worker)';
        } else {
          throw gpuErr;
        }
      }

      const connections = (HandLandmarker.HAND_CONNECTIONS || []).map((c) => ({
        start: c.start,
        end: c.end,
      }));
      self.postMessage({ type: 'ready', delegateLabel, connections });
    } catch (err) {
      self.postMessage({
        type: 'init-error',
        message: err && err.message ? err.message : String(err || 'Worker GPU init failed'),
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
        self.postMessage({ type: 'result', id: msg.id, observations: [], inferMs: 0 });
        return;
      }
      const t0 = performance.now();
      const raw = landmarker.detectForVideo(bitmap, msg.timestampMs);
      const inferMs = performance.now() - t0;
      const observations = toPlainObs(raw);
      self.postMessage({ type: 'result', id: msg.id, observations, inferMs });
    } catch (err) {
      self.postMessage({
        type: 'detect-error',
        id: msg.id,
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

async function createWorkerTracker(): Promise<WebGpuHandTracker> {
  if (
    typeof Worker === 'undefined' ||
    typeof OffscreenCanvas === 'undefined' ||
    typeof createImageBitmap !== 'function' ||
    typeof URL === 'undefined' ||
    typeof Blob === 'undefined'
  ) {
    throw new Error('WebGL2 OffscreenCanvas Worker unsupported in this browser.');
  }

  const blob = new Blob([WORKER_SCRIPT], { type: 'application/javascript' });
  const blobUrl = URL.createObjectURL(blob);
  const worker = new Worker(blobUrl);

  return await new Promise<WebGpuHandTracker>((resolve, reject) => {
    let settled = false;
    let disposed = false;
    let inFlight = false;
    let reqSeq = 0;
    let supportsResizeBitmap: boolean | null = null;
    let captureCanvas: HTMLCanvasElement | null = null;
    let captureCtx: CanvasRenderingContext2D | null = null;
    let pending: {
      id: number;
      resolve: (res: WebDetectResult | null) => void;
    } | null = null;

    const cleanup = () => {
      try {
        worker.postMessage({ type: 'dispose' });
      } catch {
        // Ignore
      }
      worker.terminate();
      URL.revokeObjectURL(blobUrl);
    };

    const timeoutId = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        cleanup();
        reject(new Error('GPU worker initialization timed out.'));
      }
    }, 12000);

    const resolvePending = (res: WebDetectResult | null) => {
      inFlight = false;
      const p = pending;
      pending = null;
      p?.resolve(res);
    };

    worker.onerror = (ev) => {
      const msg = ev?.message || 'GPU worker crashed.';
      if (!settled) {
        settled = true;
        window.clearTimeout(timeoutId);
        cleanup();
        reject(new Error(msg));
      } else {
        disposed = true;
        sharedTrackerPromise = null;
        resolvePending(null);
        cleanup();
      }
    };

    worker.onmessage = (event) => {
      const data = event.data;
      if (!data) return;

      if (data.type === 'ready' && !settled) {
        settled = true;
        window.clearTimeout(timeoutId);

        const tracker: WebGpuHandTracker = {
          connections: Array.isArray(data.connections) ? data.connections : [],
          delegateLabel: String(data.delegateLabel || 'WebGL2 GPU (Worker)'),
          isWorker: true,
          isBusy: () => inFlight || disposed,
          setNumHands: async (numHands: 1 | 2) => {
            if (!disposed) {
              worker.postMessage({ type: 'setOptions', numHands });
            }
          },
          detectVideoFrame: async (video, maxWidth, timestampMs) => {
            if (inFlight || disposed) return null;
            const vw = video.videoWidth;
            const vh = video.videoHeight;
            if (!vw || !vh || video.readyState < 2) return null;

            inFlight = true;
            let bitmap: ImageBitmap | null = null;
            try {
              if (vw <= maxWidth) {
                bitmap = await createImageBitmap(video);
              } else {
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
                      bitmap = resized;
                    } else {
                      resized.close();
                      supportsResizeBitmap = false;
                    }
                  } catch {
                    supportsResizeBitmap = false;
                  }
                }
                if (!bitmap) {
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
                  if (!captureCtx) {
                    inFlight = false;
                    return null;
                  }
                  captureCtx.drawImage(video, 0, 0, dstW, dstH);
                  bitmap = await createImageBitmap(captureCanvas);
                }
              }

              if (disposed) {
                bitmap.close();
                inFlight = false;
                return null;
              }

              const id = ++reqSeq;
              const ts = nextMonotonicTs(timestampMs ?? performance.now());
              return await new Promise<WebDetectResult | null>((resFrame) => {
                pending = { id, resolve: resFrame };
                try {
                  worker.postMessage({ type: 'detect', id, bitmap, timestampMs: ts }, [bitmap!]);
                } catch {
                  bitmap?.close();
                  pending = null;
                  inFlight = false;
                  resFrame(null);
                }
              });
            } catch {
              bitmap?.close();
              inFlight = false;
              return null;
            }
          },
          dispose: () => {
            if (disposed) return;
            disposed = true;
            resolvePending(null);
            cleanup();
          },
        };

        resolve(tracker);
        return;
      }

      if (data.type === 'init-error' && !settled) {
        settled = true;
        window.clearTimeout(timeoutId);
        cleanup();
        reject(new Error(String(data.message || 'Worker GPU initialization failed.')));
        return;
      }

      if (data.type === 'context-lost') {
        disposed = true;
        sharedTrackerPromise = null;
        resolvePending(null);
        cleanup();
        return;
      }

      if (data.type === 'result') {
        if (pending && pending.id === data.id) {
          resolvePending({
            observations: Array.isArray(data.observations) ? data.observations : [],
            inferMs: typeof data.inferMs === 'number' ? data.inferMs : 0,
          });
        } else {
          inFlight = false;
        }
        return;
      }

      if (data.type === 'detect-error') {
        if (pending && pending.id === data.id) {
          resolvePending(null);
        } else {
          inFlight = false;
        }
      }
    };

    worker.postMessage({
      type: 'init',
      bundleUrl: DEFAULT_BUNDLE_URL,
      wasmUrl: DEFAULT_WASM_URL,
      modelUrl: DEFAULT_MODEL_URL,
    });
  });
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

  if (gl) {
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
      landmarker = await createWith('GPU', false);
      delegateLabel = 'WebGL GPU';
    } catch {
      landmarker = await createWith('CPU', false);
      delegateLabel = 'WASM CPU';
    }
  }

  const connections: WebConnection[] = (HandLandmarker.HAND_CONNECTIONS ?? []).map((c) => ({
    start: c.start,
    end: c.end,
  }));

  let inFlight = false;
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

        const ts = nextMonotonicTs(timestampMs ?? performance.now());
        const t0 = performance.now();
        const result = landmarker.detectForVideo(detectInput, ts);
        const inferMs = performance.now() - t0;
        return {
          observations: extractObservations(result),
          inferMs,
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
 * Shared singleton WebGL2 GPU hand tracker reused across Camera Practice, Sign Guide,
 * Lessons/Quizzes, and Admin Sign Trainer. Prefers a dedicated WebGL2 Worker so 2-hand
 * inference never stalls the UI thread, with automatic high-performance main-thread fallback.
 */
export function getSharedWebGpuTracker(): Promise<WebGpuHandTracker> {
  if (!sharedTrackerPromise) {
    sharedTrackerPromise = createWorkerTracker()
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
