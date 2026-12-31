// @ts-expect-error - bun test runtime module
import { describe, expect, it } from 'bun:test';
import {
  enqueuePeerTask,
  isDeterministicPolitePeer,
  isOfferCollision,
  needsExplicitRollback,
  shouldIgnoreIncomingOffer,
  shouldReacquireMediaForDeviceChange,
} from './webrtcNegotiationHelpers';

describe('webrtcNegotiationHelpers (W3C Perfect Negotiation & signaling serialization)', () => {
  it('assigns strict complementary polite/impolite roles between any two distinct connectionIds', () => {
    const connA = 'conn_Alpha_123';
    const connB = 'conn_beta_456';

    const aPolite = isDeterministicPolitePeer(connA, connB);
    const bPolite = isDeterministicPolitePeer(connB, connA);
    expect(aPolite).not.toBe(bPolite);

    // Unknown selfConnectionId always fails safe to polite so it never fires competing offers
    expect(isDeterministicPolitePeer('', connB)).toBe(true);
  });

  it('implements W3C offer collision and only requests rollback in have-local-offer', () => {
    // Stable + not making offer -> no collision
    expect(
      isOfferCollision({
        makingOffer: false,
        signalingState: 'stable',
        isSettingRemoteAnswerPending: false,
      })
    ).toBe(false);

    // Making offer while still stable -> collision, impolite ignores, polite does NOT call explicit rollback
    expect(
      shouldIgnoreIncomingOffer({
        polite: false,
        makingOffer: true,
        signalingState: 'stable',
        isSettingRemoteAnswerPending: false,
      })
    ).toBe(true);

    expect(
      shouldIgnoreIncomingOffer({
        polite: true,
        makingOffer: true,
        signalingState: 'stable',
        isSettingRemoteAnswerPending: false,
      })
    ).toBe(false);

    expect(needsExplicitRollback('stable')).toBe(false);
    expect(needsExplicitRollback('have-local-offer')).toBe(true);
    expect(needsExplicitRollback('have-remote-offer')).toBe(false);
  });

  it('serializes per-peer async tasks strictly in FIFO order even when a step throws', async () => {
    const queues = new Map<string, Promise<void>>();
    const log: string[] = [];

    const p1 = enqueuePeerTask(queues, 'peer-1', async () => {
      await new Promise((r) => setTimeout(r, 15));
      log.push('step-1');
    });
    const p2 = enqueuePeerTask(queues, 'peer-1', async () => {
      log.push('step-2-error');
      throw new Error('transient');
    });
    const p3 = enqueuePeerTask(queues, 'peer-1', async () => {
      log.push('step-3');
    });

    await p1;
    await p2.catch(() => {});
    await p3;

    expect(log).toEqual(['step-1', 'step-2-error', 'step-3']);
  });

  it('avoids redundant getUserMedia reacquisition when active track already matches selected device', () => {
    expect(
      shouldReacquireMediaForDeviceChange({
        currentTrackDeviceId: 'cam-1',
        requestedDeviceId: 'cam-1',
        hasActiveTrack: true,
      })
    ).toBe(false);

    expect(
      shouldReacquireMediaForDeviceChange({
        currentTrackDeviceId: 'cam-1',
        requestedDeviceId: 'cam-2',
        hasActiveTrack: true,
      })
    ).toBe(true);

    expect(
      shouldReacquireMediaForDeviceChange({
        currentTrackDeviceId: 'cam-1',
        requestedDeviceId: '',
        hasActiveTrack: true,
      })
    ).toBe(false);

    expect(
      shouldReacquireMediaForDeviceChange({
        currentTrackDeviceId: null,
        requestedDeviceId: '',
        hasActiveTrack: false,
      })
    ).toBe(true);
  });
});
