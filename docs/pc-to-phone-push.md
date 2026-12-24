# Protocol v3: the computer pushes to the phone

Status: **design, not implemented.** `protocol.md` describes the shipped wire format (v2), which this extends. See `e2e.md` for the threat model and `channel.rs` (`src-tauri/src/adapters/channel.rs`) for the Noise/CBOR primitives referenced below.

## Problem

Every exchange today is phone-initiated: the phone dials the computer (direct on the LAN, or through the relay's `/m/{mailbox}/connect`), runs one Noise handshake, sends one batch or text, and the connection closes. The computer never dials the phone — it only answers. There is no way for the computer to tell the phone anything (a clipboard change, a notification) without the phone asking first.

## Why not a new wire format

The Noise `XK` pattern already produces a *bidirectional* transport once the handshake finishes: `Session::send`/`Session::recv` (`channel.rs`) have no notion of "whoever dialed speaks first." The computer already sends unprompted messages today — `Ack`, `Error`, `Paired`, `Relay`, `Rejected` all flow responder → initiator inside the existing handshake. So a push is not a new crypto primitive or a new `Msg` shape: it is an existing capability the code has never exercised, because every session is torn down right after its one exchange.

**Decision: v3 is a session-lifecycle change, not a wire-format change.** The phone keeps the channel open after pairing (or after its next send) instead of closing it; the computer writes new `Msg` values down that same open, already-authenticated session whenever it wants to push. (This was chosen over the alternative — a second relay mailbox keyed on the phone's public key, so the computer could dial *that* — because it reuses the one already-trusted session per pair instead of running two independent channels with two independent liveness problems.)

## What changes

### `Hello`

```rust
pub struct Hello {
    pairing_token: Option<String>,
    pair: bool,
    name: String,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    delivery_receipt: bool,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    keep_alive: bool,   // new, same optional-flag precedent as delivery_receipt
}
```

A phone sends `keep_alive: true` to mean "don't close this channel after your reply; I'm listening." An older phone (or an older computer) omits it and nothing changes — same precedent as `delivery_receipt`.

### Session lifecycle

- Phone connects (LAN or relay, same `open()` as today in `phone_client.rs`), sends `Hello { keep_alive: true, .. }`.
- Computer, seeing `keep_alive`, does **not** drop the connection after handling the phone's request (or after just the handshake, if the phone has nothing to send right now — an empty `Hello`-only connection whose sole purpose is listening).
- Either side may now send further `Msg` values at any time, in either direction, over the same `Session`.
- Both sides ping every 25s (matching the relay's own `PING_EVERY`) at the WebSocket level; a missed pong closes the socket.
- The phone reconnects with jittered exponential backoff (1s, 2s, 4s, … capped at ~30s) whenever the kept-alive connection drops, same as any other transient LAN/relay failure already handled by `open()`.

### New `Msg` variant

One addition, intentionally minimal:

```rust
Push { kind: String, text: Option<String> },
```

`kind` names what's being pushed (first use: `"clipboard"`); `text` carries it. Everything else a push might ever need (images, richer payloads) can reuse `BeginText`/`Item`/`Chunk`/`End` exactly as a phone-initiated send does today — the responder role was never restricted to `Ack`/`Error`, so the computer can run the exact same `BeginText → Chunk → End` sequence toward the phone. No new chunking or framing logic.

### Guard

The computer must only send `Push` on a session whose `Hello` carried `keep_alive: true`. A phone
that omitted the flag cannot decode an unknown `Msg` variant and drops the link, so a push must
never reach an older peer. The receiver validates every push after decryption with `validate_push`
(`src-tauri/src/domain/wire.rs`): `kind` is 1–32 characters of `[a-z0-9-]`, and `text`, when
present, must contain visible content, no NUL, and at most `MAX_TEXT_BYTES` (1 MiB), the same cap as
a phone-sent text. A push with no open session is not sent; there is no queue.

### Relay

Unchanged. The relay already pipes raw frames without inspecting them; a kept-alive pipe is just a pipe that lives longer. Its `idle_timeout` (300s) and `max_session` (1800s) already bound how long any one pipe survives — a kept-alive session must re-dial before `max_session` elapses, which is already true of the ping/reconnect behavior above.

### Rollout

- Old phone, old computer: unaffected, `keep_alive` is absent and defaults to `false`.
- New phone, old computer: the phone sends `keep_alive: true`; an old computer parses `Hello` fine (the field is optional with a default) but never checks it, so it closes the socket after its answer exactly as before. The phone's own reconnect-with-backoff makes this indistinguishable from "computer has nothing to push" — no new failure mode, just no benefit yet.
- New phone, new computer: push works.

## Explicitly out of scope

- Queuing a push while the phone is offline. The computer pushes only into a currently-open session; a push with no listener is simply not sent (same "no silent queue" rule `protocol.md` already states for phone → computer sends).
- Fan-out to more than one paired phone at once — each kept-alive session is already per-device, like every other session today.
- Any new UI. This doc and the spike below are Rust-only.

## Spike

`channel.rs` gained two tests (`#[cfg(test)]`, reusing its existing `MemFrames`/`pipe()` harness) that exercise exactly the two properties this design depends on, with zero changes to the handshake or `Msg` encoding:

1. A single handshake supports more than one send/receive exchange in either direction — proving the "keep it open" half of the design costs nothing already in place.
2. The **responder** (standing in for the computer) can send a message before the **initiator** (standing in for the phone) sends anything at all — proving the "push" direction itself needs no protocol change, only a caller willing to do it.

Both pass against the real `handshake_initiator`/`handshake_responder`/`Session` code, not a mock of the protocol.
