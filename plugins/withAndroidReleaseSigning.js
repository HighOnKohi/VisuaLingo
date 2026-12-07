const { withAppBuildGradle } = require('expo/config-plugins');

const SIGNING_HELPER_MARKER =
  '// VisuaLingo release signing (credentials/keystore.properties or VISUALINGO_UPLOAD_* env)';

const SIGNING_HELPER_BLOCK = `${SIGNING_HELPER_MARKER}
def visualingoSigningProps = new Properties()
def visualingoPropsFile = new File(rootDir.parentFile, "credentials/keystore.properties")
if (visualingoPropsFile.exists()) {
    visualingoPropsFile.withInputStream { stream ->
        visualingoSigningProps.load(stream)
    }
}
def visualingoReadSigningValue = { String key ->
    def fromFile = visualingoSigningProps.getProperty(key)
    if (fromFile != null && !fromFile.trim().isEmpty()) {
        return fromFile.trim()
    }
    def fromProp = findProperty(key)
    if (fromProp != null && !fromProp.toString().trim().isEmpty()) {
        return fromProp.toString().trim()
    }
    def fromEnv = System.getenv(key)
    return (fromEnv != null && !fromEnv.trim().isEmpty()) ? fromEnv.trim() : null
}
def visualingoStorePath = visualingoReadSigningValue("VISUALINGO_UPLOAD_STORE_FILE")
def visualingoStorePassword = visualingoReadSigningValue("VISUALINGO_UPLOAD_STORE_PASSWORD")
def visualingoKeyAlias = visualingoReadSigningValue("VISUALINGO_UPLOAD_KEY_ALIAS")
def visualingoKeyPassword = visualingoReadSigningValue("VISUALINGO_UPLOAD_KEY_PASSWORD")
def visualingoResolvedStoreFile = null
if (visualingoStorePath != null) {
    def candidateFromRoot = new File(rootDir.parentFile, visualingoStorePath)
    visualingoResolvedStoreFile = candidateFromRoot.exists() ? candidateFromRoot : file(visualingoStorePath)
}
def visualingoHasReleaseSigning = (
    visualingoResolvedStoreFile != null &&
    visualingoResolvedStoreFile.exists() &&
    visualingoStorePassword != null &&
    visualingoKeyAlias != null &&
    visualingoKeyPassword != null
)
`;

const RELEASE_SIGNING_CONFIG_BLOCK = `        release {
            if (visualingoHasReleaseSigning) {
                storeFile visualingoResolvedStoreFile
                storePassword visualingoStorePassword
                keyAlias visualingoKeyAlias
                keyPassword visualingoKeyPassword
            }
        }`;

const RELEASE_BUILD_TYPE_SIGNING = `if (visualingoHasReleaseSigning) {
                signingConfig signingConfigs.release
            } else {
                println("[VisuaLingo] WARNING: No release keystore configured (credentials/keystore.properties or VISUALINGO_UPLOAD_*). Signing release build with debug.keystore.")
                signingConfig signingConfigs.debug
            }`;

function applyReleaseSigning(buildGradle) {
  let updated = buildGradle;

  if (!updated.includes(SIGNING_HELPER_MARKER)) {
    updated = updated.replace(/\nandroid\s*\{/, `\n${SIGNING_HELPER_BLOCK}\nandroid {`);
  }

  if (!updated.includes('signingConfig signingConfigs.release')) {
    updated = updated.replace(
      /(signingConfigs\s*\{\s*debug\s*\{[\s\S]*?\})\s*(\})/,
      `$1\n${RELEASE_SIGNING_CONFIG_BLOCK}\n    $2`,
    );

    updated = updated.replace(
      /(buildTypes\s*\{\s*debug\s*\{[\s\S]*?\}\s*release\s*\{[\s\S]*?)signingConfig signingConfigs\.debug/,
      `$1${RELEASE_BUILD_TYPE_SIGNING}`,
    );
  }

  return updated;
}

/**
 * Expo config plugin configuring permanent Android release signing from
 * gitignored `credentials/keystore.properties` or `VISUALINGO_UPLOAD_*` env vars.
 */
function withAndroidReleaseSigning(config) {
  return withAppBuildGradle(config, (modConfig) => {
    if (modConfig.modResults.language === 'groovy') {
      modConfig.modResults.contents = applyReleaseSigning(modConfig.modResults.contents);
    }
    return modConfig;
  });
}

withAndroidReleaseSigning.applyReleaseSigning = applyReleaseSigning;
module.exports = withAndroidReleaseSigning;
