---
name: fast-share-architecture
description: Fast Share module boundaries and product invariants. Use before any feature, protocol change, folder addition, or review of this repository.
---

# Fast Share architecture

Read this before changing the app. The wire format lives in `docs/protocol.md` (with Noise `XK` details in `docs/e2e.md` and the optional self-hosted relay in `docs/relay.md`). Update those documents before changing pairing, transport, or uploads.

## Dependency direction

UI calls a Tauri command. The command calls one use case. The use case calls ports. Ports do not import UI.

```text
src (phone, desktop)
  -> commands
    -> use_cases
      -> ports
        -> adapters (OS)
```

## Folders

- `src/phone` is the editor, destination picker, and pairing screen. Pairing opens the device camera through the barcode-scanner plugin. The webview does not decode QR codes.
- `src/desktop` is history, full-screen preview, trusted phones, and settings.
- `src/shared` holds command types, settings types, sensitive-text heuristics, and `locales/en.ts`.
- `src-tauri/src/domain` holds ids, device state, validated images, validated text, QR/relay validation, and settings.
- `src-tauri/src/use_cases` holds one module per job: accept a device, ingest a batch, ingest text, copy an image, purge history, update settings.
- `src-tauri/src/ports` holds traits for the clipboard, notifier, clock, and file store.
- `src-tauri/src/adapters` holds the operating system implementations, the Noise `XK` channel, the pinned phone client, mDNS, and the share-extension inbox.
- `src-tauri/src/runtime.rs` is the composition root: it owns the store, the pairing ticket, the LAN server, and the outbound relay control loop. Commands lock that state and call use cases.
- `relay/` is the standalone stateless WebSocket relay binary (`fast-share-relay`); it forwards opaque Noise ciphertext frames and stores nothing on disk.
- `share-extension/`, `app-intents/`, and `android/` hold native mobile entry points. `src-tauri/gen` is generated; do not treat it as the source of truth.

## Invariants

- Each transport send targets one paired computer (`pcId`); when the user selects multiple computers in the phone UI, the phone delivers over an independent encrypted session per computer.
- An untrusted phone cannot store images or text.
- Upload bytes become a domain image only after the size check and a successful decode.
- Stored names are assigned by the computer.
- A one-image batch is copied to the clipboard when `autoCopyToClipboard` is enabled; a multi-image batch is never auto-copied. Clipboard failures never discard a received batch.
- History retention comes from settings. The default is 7 days, the range is 1 to 90, and lowering it purges unpinned items immediately; pinned images and pinned text survive retention purges and `delete_all`.
- There is no hosted cloud service and no account; only a user-configured self-hosted relay (`relay/`) may carry outbound traffic off the LAN, always inside Noise `XK`.
- English is the default UI locale. Add `vi.ts` later instead of hard-coding a second language in components.

## Patterns that belong here

Use a newtype for `DeviceId`, `PcId`, `BatchId`, `ImageId`, and `TextId`. Model device trust as an enum: unknown, pending acceptance, trusted, forgotten.

Editor tools are the union `Crop | Arrow | Text | Blur`. A new tool is a new variant, not an edit to the canvas core.

Rust host errors return `Result`. Do not `unwrap` on the receive path. Do not use `unsafe` without a safety comment.

Do not add a repository layer, a unit of work, an abstract factory, or extra clean-architecture tiers. History is a local file store.
