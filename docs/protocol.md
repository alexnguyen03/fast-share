# Protocol

Fast Share moves images and text from a phone to paired computers over the local Wi-Fi network, or optionally through a stateless self-hosted relay (`relay/`, see `relay.md`) when the LAN path is unavailable. The computer is the host. There is no hosted cloud service.

Identifiers are stable ids, not IP addresses. `DeviceId`, `PcId`, `BatchId`, `ImageId`, and `TextId` are distinct types.

## Identity and trust

Each device has one long-term X25519 key pair (see `e2e.md`). A device id is derived from its public key, so it cannot be claimed without the key. The computer keeps the public keys of the phones the user accepted. The phone keeps the public key of each computer it paired with. Forgetting a device deletes that key. The old per-phone secret does not exist any more.

## Transport

The computer listens on HTTPS (a self-signed certificate) on a private RFC1918 LAN IPv4 address, ignoring VPN, virtual, and link-local adapters, and advertises `_fastshare._tcp.local.` with TXT `id`, `name`, `fp` (certificate SHA-256) and `pk` (public key, standard base64). Mobile clients never start the listener or advertise mDNS. When the phone resolves a remembered `pcId` on the LAN it updates that computer's remembered host and port before checking readiness or sending.

- `GET /ready` answers `{ "ok": true }` so a remembered phone can see that the app is open.
- `GET /v2/identity` answers `{ pcId, name, pubKey, fingerprint }`. It is unauthenticated: it only lets a phone start pairing by typed address, and the pairing code is what makes that safe.
- `GET /v2/channel` upgrades to a WebSocket. Everything else travels inside it as encrypted frames. The phone also pins the certificate fingerprint as an extra layer; nothing depends on it. A computer that has a relay (see `relay.md`) also keeps an outbound WebSocket to it and serves the same channel for each phone the relay announces, so the same handshake runs over either path.

On the channel the phone runs a Noise `XK` handshake (`Noise_XK_25519_ChaChaPoly_SHA256`, prologue `fast-share/2` plus the computer's device id) with the computer's public key it already holds. Its first encrypted payload is a CBOR `Hello { pairingToken?, pair, name }`. After that each WebSocket binary frame is one Noise transport message carrying one CBOR `Msg` (at most 65 519 bytes of plaintext; blobs are split into chunks of 60 000 bytes). The full design and threat model are in `e2e.md`. Computer → phone pushes (a kept-alive session on the same channel) are designed, not shipped yet: see `pc-to-phone-push.md`.

## Pairing

The computer must accept a phone before any content is stored. A phone whose key is not on the computer's list can ask to pair (`Hello.pair = true`); a plain send from an unknown key is refused at once with `not-trusted`.

**A. QR code.** The computer shows a QR code with JSON version 2: `pcId`, `name`, `host` and `port` (a private IPv4 address on the LAN; loopback only on the same machine), `token` (one-time, expires 10 minutes after it is issued), `fingerprint` (certificate pin), `pubKey` (the computer's public key), optionally `relay` (`{ url, fingerprint?, token? }`) and `expiresAt`. The phone rejects the payload when the host is not a LAN address, the key is not 32 bytes, or it is expired. The phone sends the token in `Hello`; a wrong, used or expired token is refused. The computer then asks the user to accept.

**B. Nearby, no QR.** The phone takes the computer's key from mDNS (or from `/v2/identity` for a typed address). Because that key is not authenticated, both screens show a six-digit code computed from the handshake hash, and the user accepts on the computer only if the codes match. A mismatch means someone is in the middle: the user rejects and nothing is stored.

In both cases the computer sends `paired` (followed by `relay` when it has one, so the phone can reach it later from outside the Wi-Fi) or `rejected` over the same open channel; the phone waits up to two minutes. Requests that are not answered in two minutes are dropped. At most 5 requests wait at once, and each LAN source IP (and the relay path independently) may start at most 10 pairing attempts a minute.

The desktop Devices screen and the phone Devices screen both show this device's IPv4 address, `/24` subnet, and usable interface list so a subnet mismatch is visible before pairing. When a connection fails, the phone reports the specific cause:
- Different subnet / double NAT when the phone IPv4 and computer IPv4 are on different `/24` networks. The error names both addresses. Cellular / `rmnet` interfaces are ignored when choosing the phone's LAN IP.
- No server at the advertised `IP:port` when the connection is refused or reset, which means the desktop app is closed, asleep, or showing a different `IP:port` under the QR code.
- Guest Wi-Fi / AP isolation or Windows Firewall when both devices are on the same subnet (`192.168.1.x`) but the connection times out.
- Filtered multicast (IGMP snooping) when mDNS returns no hosts on Wi-Fi, prompting the user to enter the `IP:port` shown under the QR code.
- On Windows, if the active network profile is `Public` and no inbound firewall rule exists for Fast Share, the desktop UI warns the user and offers a one-click action to add the firewall rule.

Forgetting a device removes trust; the next visit needs a new pairing. Each wire session has one destination computer (`pcId`); when the user selects multiple paired computers in the phone UI, the phone sends over an independent encrypted session per computer. Switching destination does not move items already stored on a previous computer.

## Send a batch

The phone shares one or more images from Photos (or Android's share sheet / quick capture), edits them, then sends the edited bytes over the channel: `begin-images { batchId, count }`, then for each image `item { size }` and its `chunk` messages, then `end`. The computer answers with an ACK (see below) or `error { code }`.

The computer checks that the sender's key is trusted and the image count (1 through 20) before reading the bytes. It accepts the batch only when every image is at most 20 MiB, the batch is at most 100 MiB, neither dimension exceeds 8192 (up to 256 MiB decoded RGBA), and every image decodes. All limits are enforced after decryption. A repeated `batchId` from the same device is a no-op that is acknowledged without storing duplicates, overwriting the clipboard, or sending another notification. For a new batch it validates and re-encodes every image as PNG (`Rgb8` when opaque, `Rgba8` when translucent) before committing the batch, naming each file `image-{imageId}.png`.

### Delivery confirmation

A phone may include `delivery_receipt: true` in its encrypted CBOR `Hello` to request a detailed ACK. The field defaults to false if absent; older hosts ignore it. A host sends `delivery-receipt` only to an opted-in phone. Otherwise it sends the original `ack`. A new phone must accept both.

The receipt status is `copied` if this delivery was stored and its clipboard write succeeded, `stored` if it was stored without a successful clipboard write, or `received` if the batch was already stored. A legacy `ack` also means `received` to the phone; it provides no clipboard status. Repeated batches never overwrite the clipboard or notify again. A notification failure after storage does not fail the delivery. Receipts travel inside the same Noise session on LAN and relay.

## Send text

The phone can also send plain text (for example the clipboard): `begin-text { batchId, size }`, then `chunk` messages, then `end`. The computer requires `text` to be UTF-8, contain something other than whitespace and no NUL character, and be at most 1 MiB. A repeated `batchId` is a no-op. A new text is stored in the history (inline in `history.json`, as `texts` on the batch), copied to the computer clipboard when `autoCopyToClipboard` is on, and announced with a notification. Failing to write the clipboard never loses the text. Text items can be pinned (surviving retention purges and `delete_all`) and marked sensitive or non-sensitive in history.

Error codes: `not-trusted`, `expired`, `busy`, `too-large`, `invalid`, `internal`.

If the computer app is closed, asleep, or unreachable over both Wi-Fi and its configured relay, the send fails on the phone and can be retried. The phone does not keep a silent queue.

## After receive

The computer writes each image under its app data directory, outside Desktop and Documents, and records the batch in history before touching the OS clipboard so a locked or headless clipboard never drops a received batch.

A batch with one image is copied to the clipboard when `autoCopyToClipboard` is enabled. A batch with several images shows one notification and does not replace the clipboard. The user copies the selected history image.

The notification text is:

- `1 image from {phone}. Copied, ready to paste.` (single image when copied to the clipboard)
- `1 image from {phone}.` (single image when `autoCopyToClipboard` is off or the clipboard write failed)
- `{count} images from {phone}.` (multi-image batch)

The lock screen does not show the image contents. Choosing the notification opens that batch in history.

## Send from the Android capture bubble (native)

After a screenshot lands in the inbox, the Android quick-capture service shows an overlay bubble with **Edit** and **Send** instead of opening the app. **Send** reaches the Rust core through the JNI entry point `Java_com_alexnguyen03_fastshare_NativeBridge_sendInbox(dataDir, pcId)` in `src-tauri/src/android_bridge.rs`, so no Activity starts. Nothing about the wire changes: it is the same `send_batch` path, the same Noise channel, the same limits and the same receipt.

- The target is `pcId` when one is given. Otherwise it is the first computer the phone UI last sent to that is still paired (`phone-targets.json` in the app data directory, written by the `set_last_targets` command), otherwise the first paired computer.
- The inbox is read without removing it, sent, and cleared only after a successful delivery. A process-wide `INBOX_LOCK` serialises this with the webview's own `take_shared_images`, so the two never race over the same manifest and files. A failed send leaves the files for **Edit**.
- The bridge answers JSON: `{"ok":true,"receipt":"copied|stored|received","pcId":…,"pcName":…}` or `{"ok":false,"code":…}`. Its codes are its own, not the wire codes above: `no-host` (nothing paired, or an unknown `pcId`), `no-inbox` (nothing to send), `not-trusted`, `expired`, `busy`, `too-large`, `invalid`, `unreachable` (no route, different subnet, guest Wi-Fi / firewall, filtered multicast), `relay-refused`, `relay-unreachable`, `relay-pin`, `relay-offline`, `internal`.
- The service opens the app only for `no-host`, `not-trusted`, `expired`, and `internal`, because those are pairing or setup problems. A network or image failure keeps the files in the inbox and reports the result in the ongoing notification.

## Settings

Settings live in `settings.json` in the app data directory, separate from the image folder.

Each field has a default. An older file that lacks a new field still loads. A settings update is a partial patch. Unknown keys are rejected.

The first field is `historyRetentionDays` in the JSON file (`history_retention_days` in Rust). The default is 7. Allowed values are 1 through 90. Expired unpinned batches and items are purged when the store opens and periodically while the desktop host runs. Lowering the value deletes unpinned items older than the new limit immediately. Raising it deletes nothing. If `settings.json` on disk has an out-of-range value, loading clamps it back to 7 and rewrites the file.

`pcDisplayName` defaults to `My PC`. `theme` defaults to `emerald-light` (allowed palettes in `ALLOWED_THEMES`). Boolean settings include `autoStartWithOs` (default `false`), `closeToTray` (default `true`), and `autoCopyToClipboard` (default `true`). A patch may send any subset of these fields. Unknown keys are rejected. Loading an older file still fills missing fields from the defaults and ignores keys this version does not know.

## UI copy

User-facing strings default to English in `src/shared/locales/en.ts`. A later `vi.ts` adds Vietnamese without changing components.
