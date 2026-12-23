import type { EditorPlugin } from "./types";

export const DEFAULT_EDITOR_PLUGIN_ID = "default";

type EditorPluginLoader = () => Promise<EditorPlugin>;

const loaders: Record<string, EditorPluginLoader> = {
  [DEFAULT_EDITOR_PLUGIN_ID]: async () => {
    const { defaultEditorPlugin } = await import("./plugins/default/editor");
    return defaultEditorPlugin;
  },
};

export function loadEditorPlugin(id: string = DEFAULT_EDITOR_PLUGIN_ID): Promise<EditorPlugin> {
  const load = loaders[id];
  if (!load) {
    throw new Error(`Unknown editor plugin: ${id}`);
  }
  return load();
}
