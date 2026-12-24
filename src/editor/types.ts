import type { Mark } from "../shared/tools";

/** The schema version the default editor writes; a plugin bumps its own when its marks change. */
export const CURRENT_DRAFT_SCHEMA = 1;

export type Draft = {
  id: string;
  pngBase64: string;
  marks: Mark[];
  /** Which editor wrote these marks, and the schema version it used. */
  editorId: string;
  schemaVersion: number;
};

export type EditorMountOptions = {
  drafts: Draft[];
  onClose: () => void;
  /** Drops this whole toss: every image and its edits. */
  onDiscardAll: () => void;
  /** Called with the full next state after every edit; the host persists it. */
  onChange: (next: Draft[]) => void;
  /** Asks which computers get the toss; false when the user backs out. */
  chooseTargets: () => Promise<boolean>;
  /** Sends the rendered images. The host owns the batch id, so a retry never stores twice. */
  onSend: (images: string[]) => Promise<void>;
};

export type EditorPlugin = {
  id: string;
  /** The `Draft.schemaVersion` this plugin writes. */
  schemaVersion: number;
  mount: (root: HTMLElement, options: EditorMountOptions) => void;
};
