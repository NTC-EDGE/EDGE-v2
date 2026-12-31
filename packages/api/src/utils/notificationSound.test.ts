// @ts-expect-error - bun test runtime module
import { describe, it, expect, beforeEach } from 'bun:test';
import {
  normalizeSoundEvent,
  resetSoundCooldownsForTest,
  shouldPlayNotificationSound,
} from './notificationSound';

describe('Notification Sound Engine', () => {
  beforeEach(() => {
    resetSoundCooldownsForTest();
  });

  it('normalizes known sound events accurately and maps unknown values to none', () => {
    expect(normalizeSoundEvent('incoming_application')).toBe('incoming_application');
    expect(normalizeSoundEvent('endorsed_application')).toBe('endorsed_application');
    expect(normalizeSoundEvent('returned_application')).toBe('returned_application');
    expect(normalizeSoundEvent('chat_message')).toBe('chat_message');
    expect(normalizeSoundEvent('general')).toBe('general');
    expect(normalizeSoundEvent('none')).toBe('none');
    expect(normalizeSoundEvent('unknown_event')).toBe('none');
    expect(normalizeSoundEvent(null)).toBe('none');
  });

  it('coalesces rapid burst notifications of the same type within cooldown while allowing distinct types', () => {
    const t0 = 10_000;
    expect(shouldPlayNotificationSound('incoming_application', { nowMs: t0 })).toBe(true);
    // Immediate duplicate within 1200ms cooldown is suppressed
    expect(shouldPlayNotificationSound('incoming_application', { nowMs: t0 + 300 })).toBe(false);
    // Different event type plays immediately without waiting on incoming_application cooldown
    expect(shouldPlayNotificationSound('returned_application', { nowMs: t0 + 300 })).toBe(true);
    // Same event type plays again after cooldown expires
    expect(shouldPlayNotificationSound('incoming_application', { nowMs: t0 + 1300 })).toBe(true);
    // Test sound bypasses cooldown
    expect(shouldPlayNotificationSound('incoming_application', { nowMs: t0 + 1350, bypassCooldown: true })).toBe(true);
    // 'none' never plays
    expect(shouldPlayNotificationSound('none', { nowMs: t0 + 5000, bypassCooldown: true })).toBe(false);
  });
});
