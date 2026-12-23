import type { Mark } from "../shared/tools";

export type Draft = {
  id: string;
  pngBase64: string;
  marks: Mark[];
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
  onSend: (batchId: string, images: string[]) => Promise<void>;
};

export type EditorPlugin = {
  id: string;
  mount: (root: HTMLElement, options: EditorMountOptions) => void;
};
