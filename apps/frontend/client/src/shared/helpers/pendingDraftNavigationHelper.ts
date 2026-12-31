type PendingDraftListener = (draftId: string) => void;

let pendingDraftId: string | null = null;
const listeners = new Set<PendingDraftListener>();

export function openDraftInServices(draftId: string): void {
  if (listeners.size > 0) {
    pendingDraftId = null;
    for (const listener of listeners) {
      try {
        listener(draftId);
      } catch {
        // guard against faulty subscriber
      }
    }
  } else {
    pendingDraftId = draftId;
  }
}

export function consumePendingDraftId(): string | null {
  const id = pendingDraftId;
  pendingDraftId = null;
  return id;
}

export function subscribeToPendingDraft(listener: PendingDraftListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
