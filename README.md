# Fast Share

Send marked-up phone screenshots to a computer on the same Wi-Fi and paste them.

Fast Share is for the moment you are testing on a phone and need the picture on the PC you are working at. Share one or more images (or clipboard text) from your phone, crop or mark them, and send them to one or more chosen computers. Each destination computer notifies you, stores the files, and can place a single image or text on the clipboard.

[LocalSend](https://localsend.org) already moves files between nearby devices. Fast Share starts after that: the image is annotated on the phone, then ready to paste on the destination PC.

## Status

The Tauri app receives images and text on the computer, keeps history for a configurable number of days, and sends marked-up images or text from the phone UI. The iOS share extension is Swift source in `share-extension/`. Attach it again after generating the Xcode project.

Clients:

- iPhone, and the same phone UI on Android
- Windows, macOS, and Linux

The Photos share sheet is the iOS share extension. Android registers a share target too, and adds a slim edge handle (quick capture) that screenshots the screen and opens the editor. There is no hosted cloud service and no account; when Wi-Fi is isolated or remote, you can optionally point your computer at a stateless self-hosted end-to-end encrypted relay (`relay/`, see [`docs/relay.md`](docs/relay.md)).

## Build

Install [Rust](https://rustup.rs) (stable, MSVC on Windows) and Node.js 22, then from this repository:

```bash
npm install
```

`npm run typecheck` checks the TypeScript. `cargo test --manifest-path src-tauri/Cargo.toml` runs the host tests. Those two do not need a phone or a simulator.

The computer app is the host. `npm run tauri dev` and `npm run tauri build` follow the OS you are on. iOS and Android are separate targets and open the phone UI.

System packages match the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/).

### Desktop (Windows and Linux)

This version ships a portable program. It does not build an MSI, NSIS setup, `.dmg`, or `.deb`.

Windows needs the Microsoft C++ Build Tools with the “Desktop development with C++” workload, and the WebView2 runtime (already present on Windows 10 version 1803 and later).

On Debian or Ubuntu:

```bash
sudo apt update
sudo apt install libwebkit2gtk-4.1-dev build-essential curl wget file \
  libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev
```

Then:

```bash
npm run tauri dev
npm run tauri build -- --no-bundle
```

`tauri dev` opens the history panel and starts receiving on the LAN. The portable build writes `src-tauri/target/release/fast-share.exe` on Windows and `src-tauri/target/release/fast-share` on Linux. Run that file. Nothing is installed.

### macOS

Desktop-only development needs the Xcode Command Line Tools:

```bash
xcode-select --install
npm run tauri dev
npm run tauri build -- --no-bundle
```

The window is the same host panel as on Windows and Linux. The executable is `src-tauri/target/release/fast-share`.

Install full Xcode, and open it once, before an iOS build.

### iOS

iOS builds run on a Mac. Add the Rust targets and CocoaPods:

```bash
rustup target add aarch64-apple-ios x86_64-apple-ios aarch64-apple-ios-sim
brew install cocoapods
npm run tauri ios init
bash scripts/setup-ios-share-extension.sh
bash scripts/setup-ios-app-intents.sh
npm run tauri ios dev
```

`tauri ios init` regenerates `src-tauri/gen/apple`. Run both setup scripts again after every init. `setup-ios-share-extension.sh` copies `share-extension/` into the project, reattaches the share target, and points the main target at the app group; `setup-ios-app-intents.sh` copies `app-intents/SendImagesIntent.swift` into the main application target. The `fastshare` URL scheme comes from `src-tauri/Info.ios.plist`. Edit the Swift files in `app-intents/`, not under `gen/`.

On a device, pick your Apple team in Xcode. The App ID still needs the app group `group.com.alexnguyen03.fastshare` on [Apple Developer](https://developer.apple.com/account/resources). Share from Photos into Fast Share, mark the images, and send them to a computer on the same Wi-Fi that is running the desktop app.

#### App Intent for Shortcuts / AssistiveTouch

`app-intents/SendImagesIntent.swift` exposes a `Send Images to Fast Share` action with an `Images` parameter. It copies the supplied images into the existing Fast Share inbox, then opens the app in the editor. The computer is still selected in the editor and delivery is never implicit.

The generated Apple project does not accept Swift files directly from this repository. `scripts/setup-ios-app-intents.sh` copies `app-intents/SendImagesIntent.swift` into `src-tauri/gen/apple/AppIntents/` and attaches it to the **main Fast Share app target**. In CI, the build workflow does this automatically. The AppIntent requires the same signed app and App Group as the share extension.

On the iPhone, create and configure the shortcuts yourself; iOS does not let Fast Share enable system entry points silently:

- Fastest screenshot: `Get Latest Screenshots` (`Limit: 1`) → `Send Images to Fast Share`.
- From the Share Sheet: create `Fast Share Images` with only `Send Images to Fast Share`, select `Images` as the accepted type, then in Shortcut details turn on **Show in Share Sheet**.
- AssistiveTouch / the floating button: **Settings → Accessibility → Touch → AssistiveTouch → Customize Top Level Menu → + → Shortcuts**, then pick the shortcut above.

If the action is not listed, rebuild and reinstall the signed app after adding the Swift file; the app must contain the App Intent. Removing the App Group or re-signing the IPA removes its access to the Fast Share inbox.

`npm run tauri ios build` produces the release archive. Without a Mac, use the device build below.

### Android

Install Android Studio and, in the SDK Manager, the Android SDK Platform, Platform-Tools, Build-Tools, Command-line Tools, and the NDK (Side by side). Point `JAVA_HOME` at Android Studio’s `jbr`, and set `ANDROID_HOME` and `NDK_HOME`. Then:

```bash
rustup target add aarch64-linux-android armv7-linux-androideabi i686-linux-android x86_64-linux-android
npm run tauri android init
npm run tauri android dev
```

`tauri android dev` installs the phone UI on an emulator or a USB device. Use it to scan a computer QR code and confirm the computer is listed. The Android share sheet, Quick Settings tile, and quick-capture edge handle are native code in `android/`, not under `gen/`: `npm run android:setup` (also part of `android:apk`) copies it into `src-tauri/gen/android` after every `tauri android init`. To show the edge handle, open Settings in the app and allow **Display over other apps** (Fast Share does not use an `AccessibilityService`, so banking apps that block third-party accessibility services continue to work). You can also add the **Fast Share** Quick Settings tile to capture without keeping the handle on.

After a screenshot is captured, a small bubble appears with **Edit** and **Send** instead of opening the app. **Edit** opens the editor with that image. **Send** delivers the inbox to the computer the phone UI last sent to (the first paired computer when there is no such choice) straight from the background service, without starting the app. The result shows in the ongoing notification; a failed send keeps the images so **Edit** still works, and only a pairing or setup problem opens the app.

To put a sideload APK on a real phone:

```bash
npm run tauri android init
npm run android:apk
```

That signs an arm64 release APK with a persistent release keystore in `~/.fast-share/android-release.keystore` (auto-created on first run so the APK does not carry the `CN=Android Debug` certificate) and stamps it with the git hash and the build time. The file is copied to:

`dist-apk/fast-share-<version>-<git hash>-<YYYYMMDD-HHmm>.apk`

The same hash and time show in the app under Settings → Build, so an installed build can always be matched to a commit. A hash ending in `-dirty` means the build had uncommitted changes. The script also prints the size and SHA-256. `npm run android:apk -- --dry-run` shows the stamp and the file name without building. The unstamped original stays at `src-tauri/gen/android/app/build/outputs/apk/universal/release/app-universal-release.apk`.

Do not install `*-unsigned.apk` or the debug APK. A plain `tauri android build` without this script writes an unsigned package. The debug APK keeps unstripped JNI symbols and is hundreds of megabytes, so My Files on a phone often fails the install.

Copy `app-universal-release.apk` to the phone. On Samsung One UI there is no global Chrome “unknown sources” toggle: turn off Settings → Security and privacy → Auto Blocker, open the APK in My Files, and allow My Files to install unknown apps. Uninstall any earlier Fast Share build first if the signature does not match.

Run `npm run android:apk` again after `tauri android init`. The init regenerates `src-tauri/gen/android`, and the npm script reattaches signing.

#### Build and install over USB

With the phone plugged in you can skip copying the file:

1. On the phone, turn on Developer options (tap the build number 7 times), then USB debugging. On Xiaomi also turn on Install via USB. Set the USB mode to File transfer, and tap Always allow on the “Allow USB debugging?” prompt.
2. Check the phone is listed as `device`, not `unauthorized`. `adb` lives in `%LOCALAPPDATA%\Android\Sdk\platform-tools` and is usually not on `PATH`, so call it by full path or add that folder to `PATH`:

   ```powershell
   $adb = "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe"
   & $adb devices
   ```

3. Build, then install over the existing app (`-r` keeps its data):

   ```powershell
   npm run android:apk
   & $adb install -r src-tauri\gen\android\app\build\outputs\apk\universal\release\app-universal-release.apk
   ```

   With more than one device or emulator listed, `adb` stops with `more than one device/emulator`. Take the serial from `& $adb devices` (a phone looks like `911327dc`, an emulator like `emulator-5554`) and name the target:

   ```powershell
   & $adb -s 911327dc install -r src-tauri\gen\android\app\build\outputs\apk\universal\release\app-universal-release.apk
   ```

   `Success` means it is installed. If you see `INSTALL_FAILED_UPDATE_INCOMPATIBLE`, the earlier build was signed with a different key: uninstall it once (this deletes its data) and install again.

#### Build and install over Wi-Fi

Android 11 or later, with the phone and the computer on the same Wi-Fi. This replaces the cable in the USB steps above; the build and `adb install` commands are the same.

1. On the phone, turn on Developer options, then **Wireless debugging**.
2. Pair once: in Wireless debugging tap **Pair device with pairing code**. It shows `IP:PAIR_PORT` and a 6-digit code:

   ```powershell
   & $adb pair IP:PAIR_PORT
   ```

3. Connect with the `IP:PORT` shown on the main Wireless debugging screen. This port differs from the pairing port and changes when Wireless debugging is turned off and on again:

   ```powershell
   & $adb connect IP:PORT
   & $adb devices
   ```

   The phone must be listed as `device`. The serial is `IP:PORT`, so with more than one device use `& $adb -s IP:PORT install -r …`.
4. Build and install as in the USB steps: `npm run android:apk`, then `& $adb install -r src-tauri\gen\android\app\build\outputs\apk\universal\release\app-universal-release.apk`.

`npm run android:apk` needs `cargo` on `PATH`; if it stops with `cargo metadata … program not found`, add `%USERPROFILE%\.cargo\bin` to `PATH` and open a new terminal. For quick iteration use `npm run tauri android dev` instead: it installs a debug build, picks the device by the index it prints, and reloads the UI as you edit.

On HyperOS, `tauri android dev` may print `Injecting input events requires … INJECT_EVENTS` after the install. The app is still installed and started. Turn on USB debugging (Security settings) to silence it.

After installing over `adb`, turn off **USB debugging / Wireless debugging** if banking apps on your phone check developer debugging flags. On Xiaomi, turn on Autostart, set Battery saver to No restrictions, and lock the app card in Recents so swiping it away does not stop the quick-capture service.

## Device builds

GitHub Actions builds a portable Windows executable, a signed Android APK, and an unsigned iOS app for this version. The signed iOS app is built only after the four signing secrets below are set.

The workflow is [`.github/workflows/build.yml`](.github/workflows/build.yml). It runs on a push that changes the app, and from the Actions tab with **Run workflow** once that file is on the default branch. Download the artifacts from the run:

- `fast-share-windows` — `fast-share.exe`. Run it. It does not install.
- `fast-share-android` — `fast-share-*.apk` (signed with repository Android keystore secrets when configured, or a temporary debug key otherwise).
- `fast-share-ios-unsigned` — `FastShare-unsigned.ipa`. This file has no Apple signature.
- `fast-share-ios` — `FastShare.ipa`, only after the signing secrets exist.

`FastShare-unsigned.ipa` does not install by itself. On Windows, install [iTunes](https://www.apple.com/itunes/download/win64), connect the iPhone, and turn on Developer Mode under Settings → Privacy & Security. [Sideloadly](https://sideloadly.io/) then signs the IPA with a free Apple ID and installs it. That signature lasts about 7 days. A free profile often drops the app group, so Share from Photos may not hand images to the app. The signed IPA below is the build that keeps that path.

An iPhone installs the signed IPA only when Apple has signed it for that device. That needs the [Apple Developer Program](https://developer.apple.com/programs/) (USD 99 per year). There is no Mac requirement for creating the certificate: the signing files are made in the browser and with OpenSSL, then stored as GitHub Actions secrets.

1. Enroll in the Apple Developer Program. In [Certificates, Identifiers & Profiles](https://developer.apple.com/account/resources), register an App Group named `group.com.alexnguyen03.fastshare`.
2. Connect the iPhone. In iTunes, or in the Apple Devices app, open the phone summary and click the serial number until it changes to the UDID. Register that device under Devices.
3. Register two explicit App IDs, and enable App Groups on both, selecting the group above:
   - `com.alexnguyen03.fastshare`
   - `com.alexnguyen03.fastshare.share`
4. Create an **Apple Distribution** certificate. On Windows, Git’s OpenSSL can make the request:

   ```bash
   openssl genrsa -out ios-distribution.key 2048
   openssl req -new -key ios-distribution.key -out ios-distribution.csr -subj "/CN=Fast Share Distribution"
   ```

   Upload `ios-distribution.csr` when creating the certificate. Save the downloaded certificate as `ios_distribution.cer`, then:

   ```bash
   openssl x509 -in ios_distribution.cer -inform DER -out ios_distribution.pem
   openssl pkcs12 -export -legacy -out ios-distribution.p12 -inkey ios-distribution.key -in ios_distribution.pem
   ```

5. Create two **Ad Hoc** provisioning profiles, one per App ID. Select the distribution certificate and this iPhone. Download both `.mobileprovision` files.
6. In the GitHub repository, open Settings → Secrets and variables → Actions and add:

   | Secret | Value |
   | --- | --- |
   | `IOS_CERTIFICATE` | Base64 of `ios-distribution.p12` |
   | `IOS_CERTIFICATE_PASSWORD` | Password set when exporting the `.p12` |
   | `IOS_MOBILE_PROVISION` | Base64 of the app profile |
   | `IOS_SHARE_MOBILE_PROVISION` | Base64 of the share-extension profile |

   PowerShell, one line and no wrapping:

   ```powershell
   [Convert]::ToBase64String([IO.File]::ReadAllBytes("ios-distribution.p12"))
   ```

   Do the same for each `.mobileprovision` file. Do not commit the key, the certificate, or the profiles.

7. Push the branch again after the secrets exist. The next run builds `FastShare.ipa` as `fast-share-ios`. Runs without these secrets still publish `fast-share.exe` and `FastShare-unsigned.ipa`.

Adding another phone means editing both Ad Hoc profiles to include its UDID, updating the two profile secrets, and running the workflow again.

Install `FastShare.ipa` from `fast-share-ios` without re-signing it. A new signature would drop the app group, and the Photos share sheet would not open the app. Use Sideloadly only for `FastShare-unsigned.ipa`.

1. Install the classic [iTunes for Windows](https://www.apple.com/itunes/download/win64) so the Apple Mobile Device service is running. Connect the phone and tap Trust.
2. Install [Python](https://www.python.org/downloads/), then:

   ```bash
   pip install pymobiledevice3
   pymobiledevice3 usbmux list
   pymobiledevice3 apps install FastShare.ipa
   ```

   `usbmux list` should show the iPhone before `apps install`.

3. On the iPhone, open Settings → General → VPN & Device Management, and trust the developer certificate.
4. Start `fast-share.exe` on the computer. Join the same Wi-Fi. Share a photo into Fast Share.

The `.p12` password and the provisioning profiles are credentials. Keep them in GitHub secrets only.

## Anonymous feedback (Cloudflare Worker) & data privacy

TossIt has **no cloud backend, no accounts, and no telemetry**. All image and clipboard transfers stay on your local Wi-Fi (or your own self-hosted E2EE relay in [`relay/`](relay/)).

To let users without a GitHub account report bugs or suggest ideas from **Settings → Feedback & Bugs**, this repository includes an optional, auditable Cloudflare Worker in [`feedback-worker/`](feedback-worker/):

- **Strictly feedback-only:** The app never contacts the Worker in the background — only when you explicitly click **Send anonymously**.
- **No personal or transfer data:** Only the feedback text you typed plus app version, build stamp, OS platform, and language are sent. Images, clipboard contents, pairing keys, device names, and IP addresses are never logged or forwarded to GitHub.
- See [`feedback-worker/README.md`](feedback-worker/README.md) for the 1-minute deploy guide and [`SECURITY.md`](SECURITY.md) for the full privacy statement.

## License

[MIT](LICENSE)
