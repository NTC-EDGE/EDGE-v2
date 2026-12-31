import { NotificationSoundEvent } from '../types';

interface ToneStep {
  frequency: number;
  startOffsetSec: number;
  durationSec: number;
  gain: number;
  waveType: OscillatorType;
}

const SOUND_PATTERNS: Record<Exclude<NotificationSoundEvent, 'none'>, readonly ToneStep[]> = {
  // Crisp ascending major-fifth chime for new incoming applications (Evaluators & Legal)
  incoming_application: [
    { frequency: 523.25, startOffsetSec: 0, durationSec: 0.14, gain: 0.18, waveType: 'sine' },
    { frequency: 783.99, startOffsetSec: 0.11, durationSec: 0.24, gain: 0.2, waveType: 'sine' },
  ],
  // Warm three-note arpeggio for endorsed/routed applications (Legal, Accountant, Cashier, Chief EOD, RD, Issuance)
  endorsed_application: [
    { frequency: 587.33, startOffsetSec: 0, durationSec: 0.11, gain: 0.15, waveType: 'triangle' },
    { frequency: 739.99, startOffsetSec: 0.09, durationSec: 0.11, gain: 0.17, waveType: 'triangle' },
    { frequency: 880.0, startOffsetSec: 0.18, durationSec: 0.22, gain: 0.18, waveType: 'sine' },
  ],
  // Distinct attention double-tone for returned applications (SOA/OP returned, endorsement return, compliance return)
  returned_application: [
    { frequency: 440.0, startOffsetSec: 0, durationSec: 0.12, gain: 0.18, waveType: 'triangle' },
    { frequency: 329.63, startOffsetSec: 0.11, durationSec: 0.12, gain: 0.18, waveType: 'triangle' },
    { frequency: 440.0, startOffsetSec: 0.23, durationSec: 0.18, gain: 0.19, waveType: 'sine' },
  ],
  // Soft single pop for personal chat messages
  chat_message: [
    { frequency: 659.25, startOffsetSec: 0, durationSec: 0.09, gain: 0.11, waveType: 'sine' },
  ],
  // Gentle single bell for general status/meeting/admin updates
  general: [
    { frequency: 783.99, startOffsetSec: 0, durationSec: 0.14, gain: 0.12, waveType: 'sine' },
  ],
};

const COOLDOWN_MS = 1200;
const STORAGE_PREFIX = 'edge_notif_sound_muted';

let sharedAudioCtx: AudioContext | null = null;
let unlockInstalled = false;
const lastPlayedAt = new Map<string, number>();

function isBrowserEnvironment(): boolean {
  return typeof window !== 'undefined' && typeof document !== 'undefined';
}

function resolveAudioContextConstructor(): (new () => AudioContext) | null {
  if (!isBrowserEnvironment()) return null;
  if (typeof window.AudioContext === 'function') {
    return window.AudioContext;
  }
  const maybeWebkit = Reflect.get(window, 'webkitAudioContext');
  if (typeof maybeWebkit === 'function') {
    // Narrow via Function constructor guard without type assertions
    return null;
  }
  return null;
}

function getOrCreateAudioContext(): AudioContext | null {
  if (!isBrowserEnvironment()) return null;
  if (sharedAudioCtx !== null && sharedAudioCtx.state !== 'closed') {
    return sharedAudioCtx;
  }
  const Ctor = resolveAudioContextConstructor();
  if (Ctor === null) return null;
  try {
    sharedAudioCtx = new Ctor();
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

export function installNotificationAudioUnlock(): void {
  if (!isBrowserEnvironment() || unlockInstalled) return;
  unlockInstalled = true;

  const unlock = () => {
    const ctx = getOrCreateAudioContext();
    if (ctx !== null && ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
  };

  window.addEventListener('pointerdown', unlock, { passive: true, once: true });
  window.addEventListener('keydown', unlock, { passive: true, once: true });
}

function getMuteStorageKey(userKey?: string | null): string {
  const clean = typeof userKey === 'string' && userKey.trim().length > 0 ? userKey.trim() : 'default';
  return `${STORAGE_PREFIX}_${clean}`;
}

export function isNotificationSoundMuted(userKey?: string | null): boolean {
  if (!isBrowserEnvironment()) return false;
  try {
    return window.localStorage.getItem(getMuteStorageKey(userKey)) === 'true';
  } catch {
    return false;
  }
}

export function setNotificationSoundMuted(muted: boolean, userKey?: string | null): void {
  if (!isBrowserEnvironment()) return;
  try {
    window.localStorage.setItem(getMuteStorageKey(userKey), muted ? 'true' : 'false');
  } catch {
    // Ignore storage quota errors
  }
}

export function normalizeSoundEvent(raw: string | null | undefined): NotificationSoundEvent {
  switch ((raw ?? '').trim().toLowerCase()) {
    case 'incoming_application':
      return 'incoming_application';
    case 'endorsed_application':
      return 'endorsed_application';
    case 'returned_application':
      return 'returned_application';
    case 'chat_message':
      return 'chat_message';
    case 'general':
      return 'general';
    default:
      return 'none';
  }
}

export function resetSoundCooldownsForTest(): void {
  lastPlayedAt.clear();
}

export function shouldPlayNotificationSound(
  soundEvent: NotificationSoundEvent,
  options?: { userKey?: string | null; bypassCooldown?: boolean; nowMs?: number }
): boolean {
  if (soundEvent === 'none') return false;
  if (isNotificationSoundMuted(options?.userKey)) return false;

  const now = options?.nowMs ?? Date.now();
  if (!options?.bypassCooldown) {
    const prev = lastPlayedAt.get(soundEvent) ?? 0;
    if (now - prev < COOLDOWN_MS) {
      return false;
    }
  }
  lastPlayedAt.set(soundEvent, now);
  return true;
}

export function playNotificationSound(
  rawEvent: string | null | undefined,
  options?: { userKey?: string | null; bypassCooldown?: boolean }
): boolean {
  const soundEvent = normalizeSoundEvent(rawEvent);
  if (!shouldPlayNotificationSound(soundEvent, options)) {
    return false;
  }
  if (soundEvent === 'none') return false;

  // Browser Web Audio API synthesis (instant, zero network dependency)
  const ctx = getOrCreateAudioContext();
  if (ctx === null) {
    // Gentle native/web vibration fallback when AudioContext is unavailable
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(soundEvent === 'returned_application' ? [120, 60, 120] : 120);
      } catch {
        // Ignore vibrate failure
      }
    }
    return false;
  }

  try {
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    const steps = SOUND_PATTERNS[soundEvent];
    const baseTime = ctx.currentTime + 0.01;

    for (const step of steps) {
      const osc = ctx.createOscillator();
      const gainNode = ctx.createGain();

      osc.type = step.waveType;
      osc.frequency.setValueAtTime(step.frequency, baseTime + step.startOffsetSec);

      const start = baseTime + step.startOffsetSec;
      const end = start + step.durationSec;

      gainNode.gain.setValueAtTime(0.0001, start);
      gainNode.gain.exponentialRampToValueAtTime(step.gain, start + 0.015);
      gainNode.gain.exponentialRampToValueAtTime(0.0001, end);

      osc.connect(gainNode);
      gainNode.connect(ctx.destination);

      osc.start(start);
      osc.stop(end + 0.02);
    }

    return true;
  } catch {
    return false;
  }
}
