// Builds the Android app: npm run apk
//
// 1. Builds the phone app (every screen, the agent, the checker and the database in plain files).
// 2. Copies it into the Android project.
// 3. Builds a debug APK.
// 4. Opens the APK with Android's own tools and checks what is really inside it.
//
// Everything this writes stays in this project folder: Java comes from .cache/jdk, and
// Gradle, the Android plugin and Capacitor are each told to keep their files under .cache.
// The Android SDK is the one already on this Mac (ANDROID_HOME). It is only read: the build
// is told never to fetch a missing part, and stops with a message instead.
//
// This is not part of `npm run verify`, because it needs Java and the Android SDK.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { bin, root, toolEnv } from './env.mjs';

const cache = path.join(root, '.cache');
const jdkRoot = path.join(cache, 'jdk');
const javaHome = fs.existsSync(jdkRoot)
  ? fs
      .readdirSync(jdkRoot)
      .map((d) => path.join(jdkRoot, d, 'Contents', 'Home'))
      .find((d) => fs.existsSync(path.join(d, 'bin', 'java')))
  : undefined;
const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;

function stop(message) {
  console.error(`\nCan't build the APK: ${message}`);
  process.exit(1);
}
if (!javaHome) stop('Java 21 is not in .cache/jdk. Download a Java 21 kit for this Mac, check its checksum, and unpack it there.');
if (!sdk || !fs.existsSync(sdk)) stop('the Android SDK was not found. Set ANDROID_HOME to where Android Studio installed it.');
const BUILD_TOOLS = '36.0.0';
const aapt2 = path.join(sdk, 'build-tools', BUILD_TOOLS, 'aapt2');
if (!fs.existsSync(aapt2)) stop(`Android build tools ${BUILD_TOOLS} are not installed in the SDK. Install them in Android Studio. This build never fetches SDK parts by itself.`);

// Everything these tools would keep in the home folder goes into this project's cache instead.
const env = {
  ...toolEnv(),
  HOME: path.join(cache, 'home'),
  JAVA_HOME: javaHome,
  GRADLE_USER_HOME: path.join(cache, 'gradle'),
  ANDROID_USER_HOME: path.join(cache, 'android'),
  ANDROID_HOME: sdk,
  CAPACITOR_TELEMETRY: '0',
  CI: '1',
  PATH: `${path.join(javaHome, 'bin')}:${process.env.PATH}`,
};
fs.mkdirSync(env.HOME, { recursive: true });

function run(title, command, args, cwd = root) {
  console.log(`\n=== ${title} ===`);
  const out = spawnSync(command, args, { cwd, env, stdio: 'inherit' });
  if (out.status !== 0) stop(`"${title}" failed with exit code ${out.status}.`);
}
const read = (command, args) => {
  const out = spawnSync(command, args, { env, encoding: 'utf8', maxBuffer: 1 << 26 });
  if (out.status !== 0) stop(`${path.basename(command)} ${args[0]} failed: ${out.stderr}`);
  return out.stdout;
};

run('1/4 Build the phone app', bin('vite'), ['build', '--config', 'phone/vite.config.ts']);
run('2/4 Copy it into the Android project', bin('cap'), ['copy', 'android']);
// The SDK's place on this Mac. Written here, not committed: it holds a path in the home folder.
fs.writeFileSync(path.join(root, 'android', 'local.properties'), `sdk.dir=${sdk}\n`);
run('3/4 Build the APK', path.join(root, 'android', 'gradlew'), ['assembleDebug', '--no-daemon', '--console=plain', '-q'], path.join(root, 'android'));

console.log('\n=== 4/4 Look inside the APK ===');
const built = path.join(root, 'android', 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk');
if (!fs.existsSync(built)) stop('the build finished but no APK was written.');
const apk = path.join(root, 'night-shift-debug.apk');
fs.copyFileSync(built, apk);

const badging = read(aapt2, ['dump', 'badging', apk]);
const pick = (re) => re.exec(badging)?.[1] ?? null;
const declared = [...badging.matchAll(/uses-permission(?:-sdk-\d+)?: name='([^']+)'/g)].map((m) => m[1]);
const appId = /package: name='([^']+)'/.exec(badging)?.[1] ?? '';
// Android's own support library adds one permission named after the app itself. It only keeps other apps
// from sending this app messages; it gives the app no access to anything. Everything else is a real permission.
const permissions = declared.filter((p) => !p.startsWith(`${appId}.`));
const ownPermissions = declared.filter((p) => p.startsWith(`${appId}.`));
const files = read('/usr/bin/unzip', ['-Z1', apk]).split('\n').filter(Boolean);
const manifest = read(aapt2, ['dump', 'xmltree', apk, '--file', 'AndroidManifest.xml']);
const facts = {
  file: 'night-shift-debug.apk',
  bytes: fs.statSync(apk).size,
  sha256: createHash('sha256').update(fs.readFileSync(apk)).digest('hex'),
  appId: pick(/package: name='([^']+)'/),
  version: pick(/versionName='([^']+)'/),
  name: pick(/application-label:'([^']+)'/),
  minAndroid: Number(pick(/(?:sdkVersion|minSdkVersion):'(\d+)'/)),
  targetAndroid: Number(pick(/targetSdkVersion:'(\d+)'/)),
  permissions,
  ownPermissions,
  backupAllowed: /allowBackup\(0x[0-9a-f]+\)=(?:\(type 0x12\))?0xffffffff/i.test(manifest) || /allowBackup[^\n]*=true/i.test(manifest),
  debugBuild: /application-debuggable/.test(badging),
  has: {
    startPage: files.includes('assets/public/index.html'),
    database: files.some((f) => /^assets\/public\/assets\/pglite-.*\.wasm$/.test(f)) && files.some((f) => /^assets\/public\/assets\/pglite-.*\.data$/.test(f)),
    appCode: files.some((f) => /^assets\/public\/assets\/index-.*\.js$/.test(f)),
    artwork: files.includes('assets/public/art/moon-wave.svg'),
  },
  builtAt: new Date().toISOString(),
};
fs.mkdirSync(path.join(root, 'report'), { recursive: true });
fs.writeFileSync(path.join(root, 'report', 'apk-check.json'), JSON.stringify(facts, null, 2) + '\n');
console.log(JSON.stringify(facts, null, 2));

const problems = [];
if (facts.appId !== 'app.nightshift.simulation') problems.push(`the app id is ${facts.appId}`);
if (facts.name !== 'Night Shift') problems.push(`the app name is ${facts.name}`);
if (facts.permissions.length > 0) problems.push(`it asks for permissions: ${facts.permissions.join(', ')}`);
if (facts.backupAllowed) problems.push('backups of its data are allowed');
for (const [what, there] of Object.entries(facts.has)) if (!there) problems.push(`it does not contain the ${what}`);
// Nothing in the app's own code may be able to call a real AI model.
const code = files.filter((f) => /^assets\/public\/assets\/.*\.js$/.test(f));
for (const f of code) {
  const text = read('/usr/bin/unzip', ['-p', apk, f]);
  if (/anthropic|x-api-key/i.test(text)) problems.push(`${f} mentions the real-AI library`);
}
if (problems.length > 0) stop(`the APK is not what it should be: ${problems.join('; ')}.`);
console.log(`\nAPK ready: night-shift-debug.apk (${(facts.bytes / 1e6).toFixed(1)} MB). The facts above are saved in report/apk-check.json.`);
