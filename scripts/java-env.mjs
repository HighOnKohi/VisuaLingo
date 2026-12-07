/**
 * Shared JDK 17-21 auto-detection helper for VisuaLingo Android build scripts.
 *
 * Ensures Gradle, `expo run:android`, and Android SDK build-tools always use
 * an Android-compatible JDK (17-21) even when the system `JAVA_HOME` points to
 * a newer/unsupported JDK (such as JDK 25) or includes a trailing `\bin`.
 */
import fs from 'node:fs';
import path from 'node:path';

export function isWindows() {
  return process.platform === 'win32';
}

function hasJavaBinary(dir) {
  if (!dir) return false;
  return fs.existsSync(path.join(dir, 'bin', isWindows() ? 'java.exe' : 'java'));
}

export function normalizeJavaHome(rawDir) {
  if (!rawDir) return null;
  let cleaned = rawDir.trim().replace(/^["']|["']$/g, '').trim();
  cleaned = cleaned.replace(/[\\/]+$/, '');
  if (!cleaned) return null;

  if (hasJavaBinary(cleaned)) {
    return cleaned;
  }

  if (path.basename(cleaned).toLowerCase() === 'bin') {
    const parent = path.dirname(cleaned);
    if (hasJavaBinary(parent)) {
      return parent;
    }
  }

  return null;
}

export function readJdkMajorVersion(javaHome) {
  if (!javaHome) return null;
  const releaseFile = path.join(javaHome, 'release');
  if (!fs.existsSync(releaseFile)) return null;

  try {
    const content = fs.readFileSync(releaseFile, 'utf8');
    const match = content.match(/JAVA_VERSION="([^"]+)"/);
    if (!match) return null;
    const rawVersion = match[1];
    const parts = rawVersion.split('.');
    const first = Number.parseInt(parts[0], 10);
    if (Number.isNaN(first)) return null;
    if (first === 1 && parts.length > 1) {
      const legacy = Number.parseInt(parts[1], 10);
      return Number.isNaN(legacy) ? null : legacy;
    }
    return first;
  } catch {
    return null;
  }
}

export function collectCandidateJavaHomes() {
  const rawCandidates = [];

  if (process.env.JAVA_HOME) {
    rawCandidates.push(process.env.JAVA_HOME);
  }

  if (isWindows()) {
    rawCandidates.push('C:\\Program Files\\Android\\Android Studio\\jbr');
    for (const base of [
      'C:\\Program Files\\Eclipse Adoptium',
      'C:\\Program Files\\Java',
      'C:\\Program Files\\Microsoft',
    ]) {
      if (!fs.existsSync(base)) continue;
      for (const entry of fs.readdirSync(base, { withFileTypes: true })) {
        if (entry.isDirectory()) {
          rawCandidates.push(path.join(base, entry.name));
        }
      }
    }
  } else if (process.platform === 'darwin') {
    rawCandidates.push('/Applications/Android Studio.app/Contents/jbr/Contents/Home');
    const jvmBase = '/Library/Java/JavaVirtualMachines';
    if (fs.existsSync(jvmBase)) {
      for (const entry of fs.readdirSync(jvmBase, { withFileTypes: true })) {
        if (entry.isDirectory()) {
          rawCandidates.push(path.join(jvmBase, entry.name, 'Contents', 'Home'));
        }
      }
    }
  } else {
    const jvmBase = '/usr/lib/jvm';
    if (fs.existsSync(jvmBase)) {
      for (const entry of fs.readdirSync(jvmBase, { withFileTypes: true })) {
        if (entry.isDirectory()) {
          rawCandidates.push(path.join(jvmBase, entry.name));
        }
      }
    }
  }

  const unique = [];
  const seen = new Set();
  for (const raw of rawCandidates) {
    const normalized = normalizeJavaHome(raw);
    if (!normalized) continue;
    const key = isWindows() ? normalized.toLowerCase() : normalized;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(normalized);
  }

  return unique;
}

export function isAndroidCompatibleJdk(major) {
  return major !== null && major >= 17 && major <= 21;
}

function scoreJavaCandidate(javaHome, major) {
  let score = 0;
  if (major === 21) score += 1000;
  else if (major === 17) score += 900;
  else if (major !== null && major >= 18 && major <= 20) score += 700 + major;
  else if (major !== null) score += 100 + Math.min(major, 50);

  const lower = javaHome.toLowerCase();
  if (!lower.includes('graalvm')) score += 50;
  if (lower.includes('android studio\\jbr') || lower.includes('android studio.app')) score += 30;
  if (lower.includes('eclipse adoptium') || lower.includes('microsoft')) score += 20;
  return score;
}

export function resolveJavaHome({ requireAndroidCompatible = false } = {}) {
  const rawEnv = process.env.JAVA_HOME?.trim() || '';
  const envHome = normalizeJavaHome(rawEnv);

  if (envHome) {
    const envMajor = readJdkMajorVersion(envHome);
    if (!requireAndroidCompatible || isAndroidCompatibleJdk(envMajor)) {
      const overridden = envHome !== rawEnv;
      return {
        javaHome: envHome,
        major: envMajor,
        overridden,
        reason: overridden ? 'stripped trailing bin/invalid formatting from JAVA_HOME' : null,
      };
    }
  }

  const candidates = collectCandidateJavaHomes()
    .map((javaHome) => ({
      javaHome,
      major: readJdkMajorVersion(javaHome),
    }))
    .filter((item) => !requireAndroidCompatible || isAndroidCompatibleJdk(item.major))
    .sort((a, b) => scoreJavaCandidate(b.javaHome, b.major) - scoreJavaCandidate(a.javaHome, a.major));

  if (candidates.length === 0) {
    return null;
  }

  const chosen = candidates[0];
  let reason;
  if (!rawEnv) {
    reason = 'JAVA_HOME not set';
  } else if (!envHome) {
    reason = `JAVA_HOME "${rawEnv}" is invalid`;
  } else {
    const envMajor = readJdkMajorVersion(envHome);
    reason = `JAVA_HOME points to JDK ${envMajor}, which is outside Android's supported JDK 17-21 range`;
  }

  return {
    javaHome: chosen.javaHome,
    major: chosen.major,
    overridden: true,
    reason,
  };
}

export function buildJavaEnv(baseEnv, javaHome) {
  const env = { ...baseEnv };
  if (!javaHome) {
    return env;
  }

  env.JAVA_HOME = javaHome;
  const pathKey = Object.keys(env).find((key) => key.toLowerCase() === 'path') ?? 'PATH';
  const javaBin = path.join(javaHome, 'bin');
  const currentPath = env[pathKey] ?? '';
  env[pathKey] = currentPath ? `${javaBin}${path.delimiter}${currentPath}` : javaBin;
  return env;
}
