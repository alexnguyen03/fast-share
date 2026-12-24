/** Ids for drafts and batches, in one place so every surface and plugin mints the same shape. */
export function newDraftId(): string {
  return `draft-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/** The computer de-duplicates by batch id, so a retry after a partial failure reuses it. */
export function newBatchId(): string {
  return typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `batch-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}
