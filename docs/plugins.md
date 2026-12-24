# Editor plugins

The phone surface does not contain an editor. `src/phone/send/send.tsx` keeps the drafts, asks for
the destination, and calls an editor plugin; the plugin turns an image plus marks into bytes.

## Contract

`src/editor/types.ts`:

- `Draft { id, pngBase64, marks, editorId, schemaVersion }`
- `EditorPlugin { id, schemaVersion, mount(root, options) }`
- `EditorMountOptions { drafts, onClose, onDiscardAll, onChange(next), chooseTargets(), onSend(images) }`

The host owns persistence (`src/phone/draft-store.ts`), the batch id, and delivery. A plugin hands
rendered images to `onSend(images)`; it never calls `api.*` or `src/phone/*` itself.
`onChange(next)` is called with the full next draft list after every edit, and the host saves it.

## Adding an editor

1. Create `src/editor/plugins/<id>/index.tsx` with `export default` an `EditorPlugin`.
2. `mount(root, options)` renders into `root` and calls `options.onSend(images)` with base64 payloads.
3. `src/editor/registry.ts` discovers it through `import.meta.glob("./plugins/*/index.tsx")`, one
   lazy chunk per folder. No registry edit is needed.

The built-in plugin is `src/editor/plugins/default/`. Its canvas drawing and export live in
`render.ts`, so another surface (desktop, overlay) can reuse them without the UI.

## Rules

- Allowed imports: `src/shared/ui/*`, `src/shared/locales`, `src/shared/tools`, `src/shared/files`,
  `src/shared/draft`, and `src/editor/types`. Do not import `src/phone/*` (that would pull the
  Devices screen and the send flow into the plugin chunk), and do not call `api.*` directly.
- Marks live in `src/shared/tools.ts` today. A plugin with its own mark schema renders its own
  drafts and the host refuses drafts whose `editorId` it has no plugin for, keeping them saved.
- Drafts saved before the `editorId` and `schemaVersion` fields existed are normalised to
  `default` / `CURRENT_DRAFT_SCHEMA` by `draft-store.ts`.
- `EditorPlugin.schemaVersion` is informational for now; a host can compare it with
  `Draft.schemaVersion` before opening unknown drafts.
- The default editor is not rendered through `PhoneFrame`: the host returns to the Send screen with
  `mountPhone`. Back-button interception stays inside the plugin.

## Tools

The toolbar is a registry in the default plugin (`TOOL_REGISTRY` in `editor.tsx`): one entry per
tool (id, icon, label). Per-tool behaviour (`hitMark`, `moveMark`, `markGeometry`, `drawMark`) is
still `if`-dispatch inside the default plugin; turning it into `ToolDefinition` modules is a
follow-up.
