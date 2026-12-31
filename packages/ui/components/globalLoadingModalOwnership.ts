const mountedOwners: number[] = [];
const ownerListeners = new Set<() => void>();
let nextOwnerId = 1;

function notifyOwners(): void {
  ownerListeners.forEach((listener) => {
    listener();
  });
}

export function allocateLoadingModalOwnerId(): number {
  const id = nextOwnerId;
  nextOwnerId += 1;
  return id;
}

export function claimLoadingModalOwnership(ownerId: number): () => void {
  if (!mountedOwners.includes(ownerId)) {
    mountedOwners.push(ownerId);
    notifyOwners();
  }
  return () => {
    const idx = mountedOwners.indexOf(ownerId);
    if (idx !== -1) {
      mountedOwners.splice(idx, 1);
      notifyOwners();
    }
  };
}

export function isActiveLoadingModalOwner(ownerId: number): boolean {
  return mountedOwners.length > 0 && mountedOwners[0] === ownerId;
}

export function subscribeLoadingModalOwnership(listener: () => void): () => void {
  ownerListeners.add(listener);
  return () => {
    ownerListeners.delete(listener);
  };
}

export function resetLoadingModalOwnershipForTests(): void {
  mountedOwners.length = 0;
  ownerListeners.clear();
  nextOwnerId = 1;
}
