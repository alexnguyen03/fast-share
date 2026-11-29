import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const gradle = join(root, "src-tauri/gen/android/app/build.gradle.kts");
const manifest = join(root, "src-tauri/gen/android/app/src/main/AndroidManifest.xml");
const mainActivity = join(
  root,
  "src-tauri/gen/android/app/src/main/java/com/alexnguyen03/fastshare/MainActivity.kt",
);
const ciKeystoreProps = join(root, "src-tauri/gen/android/keystore.properties");
const marker = 'apply(from = file("../../../../scripts/android-signing.gradle"))';

if (!existsSync(gradle)) {
  console.error("No generated Android project yet. Run `npm run tauri android init`, then run this script again.");
  process.exit(1);
}

function findKeytool() {
  const exe = process.platform === "win32" ? "keytool.exe" : "keytool";
  const candidates = [];
  if (process.env.JAVA_HOME) {
    candidates.push(join(process.env.JAVA_HOME, "bin", exe));
  }
  candidates.push("keytool");
  if (process.platform === "win32") {
    candidates.push("C:\\Program Files\\Android\\Android Studio\\jbr\\bin\\keytool.exe");
    if (process.env.LOCALAPPDATA) {
      candidates.push(
        join(process.env.LOCALAPPDATA, "Programs", "Android Studio", "jbr", "bin", "keytool.exe"),
      );
    }
  }
  for (const bin of candidates) {
    const check = spawnSync(bin, ["-help"], { stdio: "ignore" });
    if (check.status === 0) {
      return bin;
    }
  }
  return null;
}

function ensureLocalReleaseKeystore() {
  if (existsSync(ciKeystoreProps)) {
    return false;
  }
  const keyDir = join(homedir(), ".fast-share");
  const keystorePath = join(keyDir, "android-release.keystore");
  const propsPath = join(keyDir, "android-release.properties");
  if (existsSync(keystorePath) && existsSync(propsPath)) {
    return false;
  }
  const keytool = findKeytool();
  if (!keytool) {
    console.warn(
      "Note: `keytool` was not found (set JAVA_HOME to Android Studio's jbr to generate a dedicated release keystore).",
    );
    return false;
  }
  mkdirSync(keyDir, { recursive: true, mode: 0o700 });
  if (!existsSync(keystorePath)) {
    const password = randomBytes(16).toString("hex");
    const alias = "fastshare";
    const gen = spawnSync(
      keytool,
      [
        "-genkeypair",
        "-keystore",
        keystorePath,
        "-storepass",
        password,
        "-keypass",
        password,
        "-alias",
        alias,
        "-keyalg",
        "RSA",
        "-keysize",
        "2048",
        "-validity",
        "10000",
        "-dname",
        "CN=Fast Share,O=Fast Share,C=VN",
      ],
      { stdio: "inherit" },
    );
    if (gen.status !== 0) {
      console.warn("Warning: failed to generate ~/.fast-share/android-release.keystore.");
      return false;
    }
    const normalizedPath = keystorePath.replace(/\\/g, "/");
    writeFileSync(
      propsPath,
      `keyAlias=${alias}\npassword=${password}\nstoreFile=${normalizedPath}\n`,
      { encoding: "utf8", mode: 0o600 },
    );
    console.log(`Generated persistent release keystore at ${keystorePath}`);
    return true;
  }
  return false;
}

let changed = ensureLocalReleaseKeystore();

const gradleText = readFileSync(gradle, "utf8");
let nextGradle = gradleText;
if (!nextGradle.includes("android-signing.gradle")) {
  nextGradle = `${nextGradle.trimEnd()}\n\n${marker}\n`;
  changed = true;
}
if (/getByName\("release"\)[\s\S]*?enable = true/.test(nextGradle)) {
  nextGradle = nextGradle.replace(
    /(getByName\("release"\)[\s\S]*?)enable = true/,
    "$1enable = false",
  );
  changed = true;
}
if (nextGradle !== gradleText) {
  writeFileSync(gradle, nextGradle);
}

if (existsSync(manifest)) {
  let xml = readFileSync(manifest, "utf8");
  if (!xml.includes("http://schemas.android.com/tools")) {
    xml = xml.replace(
      'xmlns:android="http://schemas.android.com/apk/res/android"',
      'xmlns:android="http://schemas.android.com/apk/res/android"\n    xmlns:tools="http://schemas.android.com/tools"',
    );
    changed = true;
  }
  if (!xml.includes("android.permission.CAMERA")) {
    xml = xml.replace(
      '<uses-permission android:name="android.permission.INTERNET" />',
      `<uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.CAMERA" />
    <uses-permission android:name="android.permission.ACCESS_WIFI_STATE" />
    <uses-feature android:name="android.hardware.camera.any" android:required="false" tools:replace="android:required" />`,
    );
    changed = true;
  }
  writeFileSync(manifest, xml);
}

if (existsSync(mainActivity)) {
  let kotlin = readFileSync(mainActivity, "utf8");
  if (!kotlin.includes("Manifest.permission.CAMERA")) {
    const cameraBlock = `    if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
      needed.add(Manifest.permission.CAMERA)
    }
    if (needed.isNotEmpty()) {`;
    const next = kotlin.replace("    if (needed.isNotEmpty()) {", cameraBlock);
    if (next !== kotlin) {
      writeFileSync(mainActivity, next);
      changed = true;
    }
  }
}

console.log(
  changed
    ? "Attached Android release signing, camera permission, and barcode keep rules."
    : "Android sideload config already attached.",
);
