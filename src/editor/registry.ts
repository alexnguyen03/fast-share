/// <reference types="vite/client" />
import type { EditorPlugin } from "./types";

export const DEFAULT_EDITOR_PLUGIN_ID = "default";

type EditorPluginModule = { default: EditorPlugin };
type EditorPluginLoader = () => Promise<EditorPlugin>;

// One lazy chunk per folder under ./plugins: adding an editor is adding a folder.
const modules = import.meta.glob<EditorPluginModule>("./plugins/*/index.tsx");

const loaders: Record<string, EditorPluginLoader> = Object.fromEntries(
  Object.entries(modules).map(([path, load]) => [
    path.split("/")[2],
    async () => (await load()).default,
  ]),
);

/** Ids of the editors that ship with the app, without loading any of them. */
export function editorPluginIds(): string[] {
  return Object.keys(loaders);
}

export function loadEditorPlugin(id: string = DEFAULT_EDITOR_PLUGIN_ID): Promise<EditorPlugin> {
  const load = loaders[id];
  if (!load) {
    return Promise.reject(new Error(`Unknown editor plugin: ${id}`));
  }
  return load();
}
