# Product

<!-- impeccable:product-schema 1 -->

## Platform

adaptive

## Users

Primary users are general consumers who want to move annotated images or clipboard text between a phone and one or more computers quickly, with the content ready to paste on the destination computer.

A secondary, documented workflow is a developer or QA tester working on a phone who needs a marked-up screenshot on the PC they are working at (from the repository README).

## Product Purpose

Fast Share sends marked-up phone images and text to chosen paired computers on the same Wi-Fi (or through an optional user-hosted end-to-end encrypted relay) and makes them ready to paste. Each destination computer notifies the user, stores the files in local history, and can place a single image or text on the clipboard.

## Positioning

Fast Share starts where LocalSend ends: the image is annotated on the phone, then ready to paste on the destination PC. There is no hosted cloud service and no account.

## Operating Context

- Uses the local Wi-Fi network first; when LAN is unavailable or isolated, falls back to an optional stateless self-hosted relay (`relay/`) carrying the same Noise `XK` end-to-end encrypted channel.
- On iOS the entry points are the Photos share sheet (`share-extension/`) and Shortcuts / App Intents (`app-intents/`); Android runs the same phone UI, registers share-sheet targets (`ACTION_SEND` / `ACTION_SEND_MULTIPLE`), and offers a standard `SYSTEM_ALERT_WINDOW` edge handle, a Quick Settings tile (`TileService`), and a screenshot observer for quick capture without requiring `AccessibilityService`.
- The computer app is the host: it receives images and text, keeps history for a configurable number of days (with pinnable images and text), and can copy single-image batches and text to the clipboard.
- Pairing is via scanning a QR code shown by the computer or comparing a 6-digit SAS code over LAN discovery / manual `IP:port`.

## Capabilities and Constraints

- Clients: Windows, macOS, Linux desktop host; iPhone; and the same phone UI on Android.
- Built with Tauri v2 (Rust backend) and a React 19 + TypeScript + Tailwind CSS v4 frontend running in a webview, split by surface (`desktop`, `preview`, `phone`).
- The phone editor is a lazy-loaded plugin (`src/editor/plugins/<id>/index.tsx`, contract in `src/editor/types.ts`); adding an editor is adding a folder. See `docs/plugins.md`.
- No hosted cloud service, no account; optional self-hosted E2EE relay (`relay/`).
- MIT licensed.
- iOS share extension (`share-extension/`) and App Intents (`app-intents/`) are Swift source attached after `tauri ios init`.
- Android ships a signed sideload APK (locally via `npm run android:apk` and in CI as `fast-share-android`) with share-sheet targets and Accessibility quick capture wired up under `android/`.

## Brand Commitments

- Product name: Fast Share.
- Apple App Group: `group.com.alexnguyen03.fastshare`.
- No explicit brand voice, palette, or asset system is defined in the repository.

## Evidence on Hand

- `README.md`: product positioning, build/device instructions, and the testing workflow.
- `docs/protocol.md`, `docs/e2e.md`, `docs/relay.md`: wire protocol, Noise `XK` encryption, and optional self-hosted relay.
- `docs/pc-to-phone-push.md`: design (not implemented) for the computer pushing to the phone over a kept-alive session.
- `src/desktop/` (host: devices, history, preview, settings), `src/phone/` (devices, editor, send, settings), `src/shared/` (commands, lib, locales, ui).
- `share-extension/`, `app-intents/`, `android/`, `relay/`.

## Product Principles

- Be fast and local-first: direct LAN transfer by default with no hosted cloud and no account, plus optional self-hosted E2EE relay fallback.
- Land ready to use: the image arrives annotated and paste-ready on the destination computer.
- Keep the surface small and predictable: desktop host and phone UI do one job well.
- Adapt to each platform's conventions rather than forcing one look everywhere.
