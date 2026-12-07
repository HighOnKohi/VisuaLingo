#!/usr/bin/env node
/**
 * Runs `npx expo run:android` with an Android-compatible JDK (17-21).
 * Prevents Gradle/Kotlin failures when system JAVA_HOME points to JDK 22+.
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildJavaEnv, isWindows, resolveJavaHome } from './java-env.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

function main() {
  const extraArgs = process.argv.slice(2);
  const resolvedJava = resolveJavaHome({ requireAndroidCompatible: true });

  if (!resolvedJava) {
    console.error(
      '[VisuaLingo Android] Unable to locate a compatible JDK (version 17-21) for Android Gradle builds. Install JDK 17 or 21 (or Android Studio JBR) and set JAVA_HOME.',
    );
    process.exit(1);
  }

  if (resolvedJava.overridden) {
    console.log(
      `[VisuaLingo Android] Using JDK ${resolvedJava.major ?? 'unknown'} at ${resolvedJava.javaHome} (${resolvedJava.reason}).`,
    );
  }

  const env = buildJavaEnv(process.env, resolvedJava.javaHome);
  const npxCmd = isWindows() ? 'npx.cmd' : 'npx';
  const command = isWindows() ? 'cmd.exe' : npxCmd;
  const args = isWindows()
    ? ['/d', '/c', npxCmd, 'expo', 'run:android', ...extraArgs]
    : ['expo', 'run:android', ...extraArgs];

  const result = spawnSync(command, args, {
    cwd: ROOT_DIR,
    env,
    stdio: 'inherit',
  });

  if (result.error) {
    console.error(`[VisuaLingo Android] Failed to launch expo run:android: ${result.error.message}`);
    process.exit(1);
  }

  process.exit(result.status ?? 1);
}

main();
