/**
 * Pure W3C WebRTC Perfect Negotiation & per-peer signaling coordination helpers.
 * Zero React Native / DOM runtime dependencies so unit tests run directly under bun test.
 */

export type PeerSignalingState =
  | 'stable'
  | 'have-local-offer'
  | 'have-remote-offer'
  | 'have-local-pranswer'
  | 'have-remote-pranswer'
  | 'closed';

/**
 * Deterministic UTF-16 code-unit tie-breaker (immune to browser locale differences).
 * Returns true if this client should act as the polite peer (yields on offer collision
 * and waits for the impolite peer's initial offer on join).
 */
export function isDeterministicPolitePeer(
  selfConnectionId: string,
  remoteConnectionId: string
): boolean {
  const selfTrimmed = selfConnectionId.trim();
  const remoteTrimmed = remoteConnectionId.trim();
  if (selfTrimmed.length === 0 || remoteTrimmed.length === 0) {
    // Fail-safe polite when own connectionId is not yet known so we never fire premature competing offers
    return true;
  }
  return selfTrimmed < remoteTrimmed;
}

/**
 * W3C Perfect Negotiation offer-collision predicate.
 * Returns true when an incoming remote offer collides with a local offer in flight.
 */
export function isOfferCollision(params: {
  makingOffer: boolean;
  signalingState: PeerSignalingState;
  isSettingRemoteAnswerPending: boolean;
}): boolean {
  const { makingOffer, signalingState, isSettingRemoteAnswerPending } = params;
  const readyForOffer =
    !makingOffer && (signalingState === 'stable' || isSettingRemoteAnswerPending);
  return !readyForOffer;
}

/**
 * Returns true when this peer should ignore an incoming colliding offer (impolite peer wins glare).
 */
export function shouldIgnoreIncomingOffer(params: {
  polite: boolean;
  makingOffer: boolean;
  signalingState: PeerSignalingState;
  isSettingRemoteAnswerPending: boolean;
}): boolean {
  return !params.polite && isOfferCollision(params);
}

/**
 * Per W3C WebRTC spec, explicit `setLocalDescription({ type: 'rollback' })` is ONLY valid
 * when `signalingState === 'have-local-offer'`. Calling rollback in `'stable'` throws InvalidStateError.
 */
export function needsExplicitRollback(signalingState: PeerSignalingState): boolean {
  return signalingState === 'have-local-offer';
}

/**
 * Serializes asynchronous WebRTC signaling operations per remote peerConnectionId so
 * concurrent offers, answers, ICE candidates, and track updates never interleave.
 */
export function enqueuePeerTask(
  queues: Map<string, Promise<void>>,
  peerId: string,
  task: () => Promise<void>
): Promise<void> {
  const previous = queues.get(peerId) ?? Promise.resolve();
  const next = previous
    .catch(() => {
      // Keep queue alive even if a previous signaling step failed
    })
    .then(task);

  queues.set(peerId, next);
  return next;
}

/**
 * Determines whether a device preference change actually requires reacquiring getUserMedia,
 * preventing self-sabotage when selectedDeviceId auto-populates to the already-active device.
 */
export function shouldReacquireMediaForDeviceChange(params: {
  currentTrackDeviceId?: string | null;
  requestedDeviceId?: string | null;
  hasActiveTrack: boolean;
}): boolean {
  const { currentTrackDeviceId, requestedDeviceId, hasActiveTrack } = params;
  const req = typeof requestedDeviceId === 'string' ? requestedDeviceId.trim() : '';
  const cur = typeof currentTrackDeviceId === 'string' ? currentTrackDeviceId.trim() : '';

  if (!hasActiveTrack) {
    return true;
  }
  if (req.length === 0) {
    return false;
  }
  return cur !== req;
}
