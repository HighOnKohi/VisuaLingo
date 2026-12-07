const fs = require('node:fs');
const path = require('node:path');
const {
  withDangerousMod,
  withProjectBuildGradle,
} = require('expo/config-plugins');

const GRADLE_MARKER = '// VisuaLingo Android DOM WebView camera + HTTPS secure-origin support';
const PROGUARD_MARKER = '# VisuaLingo DOM WebView keep rules';

/**
 * Enhances Expo's `DomWebView.kt` (written into generated `android/dom-camera-override/`
 * without touching `node_modules/`) with:
 *  1. `androidx.webkit.WebViewAssetLoader` serving `file:///android_asset/...` bundles over
 *     `https://appassets.androidplatform.net/assets/...` so Chromium treats `'use dom'`
 *     components as a Secure Context (`navigator.mediaDevices.getUserMedia` works in release APKs).
 *  2. `WebChromeClient.onPermissionRequest()` granting `RESOURCE_VIDEO_CAPTURE` once the host
 *     app has Android's `CAMERA` runtime permission.
 *  3. `domStorageEnabled = true` and `mediaPlaybackRequiresUserGesture = false` defaults.
 */
function patchDomWebViewKotlin(source) {
  let out = source;

  if (!out.includes('import android.webkit.WebChromeClient')) {
    out = out.replace(
      'import android.webkit.WebViewClient',
      [
        'import android.Manifest',
        'import android.content.pm.PackageManager',
        'import android.webkit.PermissionRequest',
        'import android.webkit.WebChromeClient',
        'import android.webkit.WebResourceRequest',
        'import android.webkit.WebResourceResponse',
        'import android.webkit.WebSettings',
        'import android.webkit.WebViewClient',
        'import androidx.core.content.ContextCompat',
        'import androidx.webkit.WebViewAssetLoader',
      ].join('\n'),
    );
  }

  if (!out.includes('private val assetLoader:')) {
    out = out.replace(
      '  private var source: DomWebViewSource? = null',
      `  private var source: DomWebViewSource? = null
  private val assetLoader: WebViewAssetLoader by lazy {
    WebViewAssetLoader.Builder()
      .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(context))
      .build()
  }

  private fun resolveSourceUri(raw: String?): String? {
    if (raw == null) return null
    return if (raw.startsWith("file:///android_asset/")) {
      "https://appassets.androidplatform.net/assets/" + raw.removePrefix("file:///android_asset/")
    } else {
      raw
    }
  }`,
    );
  }

  out = out.replace(
    'val sourceUri = source?.uri',
    'val sourceUri = resolveSourceUri(source?.uri)',
  );

  out = out.replace(
    'source?.uri?.let { webView.loadUrl(it) }',
    'resolveSourceUri(source?.uri)?.let { webView.loadUrl(it) }',
  );

  // Guard against spurious WebView reloads when React Native re-applies identical injected scripts.
  if (out.includes('fun setInjectedJS(script: String?) {')) {
    out = out.replace(
      `  fun setInjectedJS(script: String?) {
    injectedJS = if (!script.isNullOrEmpty()) {
      "(function() { $script; })();true;"
    } else {
      null
    }
    needsResetupScripts = true
  }`,
      `  fun setInjectedJS(script: String?) {
    val next = if (!script.isNullOrEmpty()) {
      "(function() { $script; })();true;"
    } else {
      null
    }
    if (next == injectedJS) return
    injectedJS = next
    needsResetupScripts = true
  }`,
    );
    out = out.replace(
      `  fun setInjectedJSBeforeContentLoaded(script: String?) {
    injectedJSBeforeContentLoaded = if (!script.isNullOrEmpty()) {
      "(function() { $script; })();true;"
    } else {
      null
    }
    needsResetupScripts = true
  }`,
      `  fun setInjectedJSBeforeContentLoaded(script: String?) {
    val next = if (!script.isNullOrEmpty()) {
      "(function() { $script; })();true;"
    } else {
      null
    }
    if (next == injectedJSBeforeContentLoaded) return
    injectedJSBeforeContentLoaded = next
    needsResetupScripts = true
  }`,
    );
  }

  if (!out.includes('webChromeClient = createWebChromeClient()')) {
    out = out.replace(
      '      webViewClient = createWebViewClient()',
      [
        '      setLayerType(View.LAYER_TYPE_HARDWARE, null)',
        '      settings.domStorageEnabled = true',
        '      settings.cacheMode = WebSettings.LOAD_DEFAULT',
        '      settings.mediaPlaybackRequiresUserGesture = false',
        '      webViewClient = createWebViewClient()',
        '      webChromeClient = createWebChromeClient()',
      ].join('\n'),
    );
  }

  if (!out.includes('override fun shouldInterceptRequest(')) {
    out = out.replace(
      '  private fun createWebViewClient() = object : WebViewClient() {',
      `  private fun createWebChromeClient() = object : WebChromeClient() {
    override fun onPermissionRequest(request: PermissionRequest?) {
      if (request == null) return
      val granted = mutableListOf<String>()
      for (res in request.resources) {
        when (res) {
          PermissionRequest.RESOURCE_VIDEO_CAPTURE -> {
            if (ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
              granted.add(res)
            }
          }
          PermissionRequest.RESOURCE_AUDIO_CAPTURE -> {
            if (ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
              granted.add(res)
            }
          }
        }
      }
      webView.post {
        if (granted.isNotEmpty()) {
          request.grant(granted.toTypedArray())
        } else {
          request.deny()
        }
      }
    }
  }

  private fun createWebViewClient() = object : WebViewClient() {
    override fun shouldInterceptRequest(
      view: WebView?,
      request: WebResourceRequest?
    ): WebResourceResponse? {
      val url = request?.url ?: return super.shouldInterceptRequest(view, request)
      if (url.host == "appassets.androidplatform.net") {
        return assetLoader.shouldInterceptRequest(url)
      }
      return super.shouldInterceptRequest(view, request)
    }
`,
    );
  }

  if (
    !out.includes('WebViewAssetLoader') ||
    !out.includes('createWebChromeClient()') ||
    !out.includes('resolveSourceUri(source?.uri)')
  ) {
    throw new Error(
      '[withAndroidDomCamera] Failed to patch DomWebView.kt — upstream @expo/dom-webview source format may have changed.',
    );
  }

  return out;
}

const GRADLE_SNIPPET = `
${GRADLE_MARKER}
subprojects { proj ->
  if (proj.name == 'expo-dom-webview') {
    proj.plugins.withId('com.android.library') {
      proj.dependencies.add('implementation', 'androidx.webkit:webkit:1.14.0')
      proj.dependencies.add('implementation', 'androidx.core:core-ktx:1.15.0')
      def overrideDir = new File(rootDir, 'dom-camera-override')
      if (overrideDir.exists()) {
        proj.android.sourceSets.main.java.srcDirs = [overrideDir]
      }
    }
  }
}
`;

function withAndroidDomCamera(config) {
  config = withProjectBuildGradle(config, (modConfig) => {
    if (
      modConfig.modResults.language === 'groovy' &&
      !modConfig.modResults.contents.includes(GRADLE_MARKER)
    ) {
      modConfig.modResults.contents += `\n${GRADLE_SNIPPET}`;
    }
    return modConfig;
  });

  config = withDangerousMod(config, [
    'android',
    async (modConfig) => {
      const projectRoot = modConfig.modRequest.projectRoot;
      const androidRoot = modConfig.modRequest.platformProjectRoot;

      const srcDir = path.join(
        projectRoot,
        'node_modules',
        '@expo',
        'dom-webview',
        'android',
        'src',
        'main',
        'java',
        'expo',
        'modules',
        'webview',
      );
      if (!fs.existsSync(srcDir)) {
        throw new Error(`[withAndroidDomCamera] Could not find @expo/dom-webview Android sources at ${srcDir}`);
      }

      const overridePkgDir = path.join(
        androidRoot,
        'dom-camera-override',
        'expo',
        'modules',
        'webview',
      );
      fs.mkdirSync(overridePkgDir, { recursive: true });

      // Copy all sibling Kotlin files into overrideDir (replacing srcDirs cleanly avoids
      // duplicate-class conflicts with Kotlin Gradle Plugin 2.x) and patch DomWebView.kt.
      for (const entry of fs.readdirSync(srcDir)) {
        const srcFile = path.join(srcDir, entry);
        const destFile = path.join(overridePkgDir, entry);
        if (!fs.statSync(srcFile).isFile()) continue;
        if (entry === 'DomWebView.kt') {
          const original = fs.readFileSync(srcFile, 'utf8');
          fs.writeFileSync(destFile, patchDomWebViewKotlin(original), 'utf8');
        } else {
          fs.copyFileSync(srcFile, destFile);
        }
      }

      // Ensure R8 keeps @JavascriptInterface bridge classes inside expo.modules.webview
      const proguardPath = path.join(androidRoot, 'app', 'proguard-rules.pro');
      if (fs.existsSync(proguardPath)) {
        const pg = fs.readFileSync(proguardPath, 'utf8');
        if (!pg.includes(PROGUARD_MARKER)) {
          fs.writeFileSync(
            proguardPath,
            `${pg.trimEnd()}\n\n${PROGUARD_MARKER}\n-keep class expo.modules.webview.** { *; }\n`,
            'utf8',
          );
        }
      }

      return modConfig;
    },
  ]);

  return config;
}

withAndroidDomCamera.patchDomWebViewKotlin = patchDomWebViewKotlin;
module.exports = withAndroidDomCamera;
