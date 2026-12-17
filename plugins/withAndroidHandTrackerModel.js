const fs = require('node:fs');
const path = require('node:path');
const { withAndroidManifest, withAppBuildGradle, withDangerousMod } = require('expo/config-plugins');

const OPTIONAL_GPU_NATIVE_LIBS = [
  'libOpenCL.so',
  'libOpenCL-car.so',
  'libOpenCL-pixel.so',
  'libGLES_mali.so',
  'libPVROCL.so',
  'libGLESv3.so',
];

const MODEL_FILENAME = 'hand_landmarker.task';
const MODEL_URL =
  process.env.EXPO_PUBLIC_HAND_LANDMARKER_MODEL_URL ||
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
const MIN_VALID_BYTES = 5_000_000; // Official float16 model is ~7.8 MB
const NO_COMPRESS_MARKER = "noCompress += ['task', 'tflite']";

async function ensureCachedModel(projectRoot) {
  const candidates = [
    path.join(projectRoot, '.cache', MODEL_FILENAME),
    path.join(projectRoot, 'ml', 'models', MODEL_FILENAME),
    path.join(projectRoot, 'ml', MODEL_FILENAME),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).size >= MIN_VALID_BYTES) {
      return candidate;
    }
  }

  const cacheDir = path.join(projectRoot, '.cache');
  const target = path.join(cacheDir, MODEL_FILENAME);
  const tmp = `${target}.tmp`;
  fs.mkdirSync(cacheDir, { recursive: true });

  console.log(`[withAndroidHandTrackerModel] Downloading ${MODEL_FILENAME} for offline Android bundling...`);
  const res = await fetch(MODEL_URL);
  if (!res.ok) {
    throw new Error(
      `[withAndroidHandTrackerModel] Failed to download ${MODEL_URL}: HTTP ${res.status}`,
    );
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < MIN_VALID_BYTES) {
    throw new Error(
      `[withAndroidHandTrackerModel] Downloaded ${MODEL_FILENAME} is unexpectedly small (${buf.length} bytes).`,
    );
  }
  fs.writeFileSync(tmp, buf);
  fs.renameSync(tmp, target);
  console.log(
    `[withAndroidHandTrackerModel] Cached ${MODEL_FILENAME} (${(buf.length / (1024 * 1024)).toFixed(2)} MB).`,
  );
  return target;
}

/**
 * Bundles MediaPipe's `hand_landmarker.task` directly into `android/app/src/main/assets/`
 * (uncompressed so MediaPipe C++ can memory-map it with zero startup decompression cost).
 */
function withAndroidHandTrackerModel(config) {
  config = withAndroidManifest(config, (modConfig) => {
    const manifest = modConfig.modResults;
    const app = manifest.manifest.application?.[0];
    if (app) {
      app.$ = app.$ || {};
      app.$['android:hardwareAccelerated'] = 'true';
      app['uses-native-library'] = app['uses-native-library'] || [];
      const existingNames = new Set(
        app['uses-native-library'].map((entry) => entry.$?.['android:name']).filter(Boolean),
      );
      for (const libName of OPTIONAL_GPU_NATIVE_LIBS) {
        if (!existingNames.has(libName)) {
          app['uses-native-library'].push({
            $: {
              'android:name': libName,
              'android:required': 'false',
            },
          });
        }
      }
    }
    return modConfig;
  });

  config = withAppBuildGradle(config, (modConfig) => {
    if (
      modConfig.modResults.language === 'groovy' &&
      !modConfig.modResults.contents.includes(NO_COMPRESS_MARKER)
    ) {
      modConfig.modResults.contents = modConfig.modResults.contents.replace(
        '    androidResources {',
        `    androidResources {\n        ${NO_COMPRESS_MARKER}`,
      );
    }
    return modConfig;
  });

  config = withDangerousMod(config, [
    'android',
    async (modConfig) => {
      const projectRoot = modConfig.modRequest.projectRoot;
      const androidRoot = modConfig.modRequest.platformProjectRoot;
      const cachedPath = await ensureCachedModel(projectRoot);

      const assetsDir = path.join(androidRoot, 'app', 'src', 'main', 'assets');
      fs.mkdirSync(assetsDir, { recursive: true });
      const destPath = path.join(assetsDir, MODEL_FILENAME);
      fs.copyFileSync(cachedPath, destPath);
      return modConfig;
    },
  ]);

  return config;
}

module.exports = withAndroidHandTrackerModel;
