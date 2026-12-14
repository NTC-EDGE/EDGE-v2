import { describe, expect, test, beforeEach } from 'bun:test';
import axios from 'axios';
import {
  attachApiActivityInterceptor,
  beginManualActivity,
  getApiActivitySnapshot,
  matchesSwrKeyPrefix,
  resetApiActivityForTests,
  subscribeApiActivity,
} from './apiActivityTracker';

describe('apiActivityTracker', () => {
  beforeEach(() => {
    resetApiActivityForTests();
  });

  test('tracks mutations and foreground GETs while ignoring silent background polls and search typing', async () => {
    const client = axios.create({
      adapter: async (config) => ({
        data: { ok: true },
        status: 200,
        statusText: 'OK',
        headers: {},
        config,
      }),
    });
    attachApiActivityInterceptor(client);

    const seenMutations: number[] = [];
    const seenGets: number[] = [];
    const unsub = subscribeApiActivity(() => {
      const snap = getApiActivitySnapshot();
      seenMutations.push(snap.activeMutations);
      seenGets.push(snap.activeForegroundGets);
    });

    await client.post('/api/v2/applications/123/status', { status: 'Approved' });
    await client.get('/api/v2/applications/123');
    await client.get('/health');
    await client.get('/api/v2/system-config/public');
    await client.get('/api/v2/notifications/unread-count');
    await client.get('/api/v2/receipts?search=test');

    unsub();

    expect(seenMutations).toContain(1);
    expect(seenGets).toContain(1);
    expect(getApiActivitySnapshot().activeRequests).toBe(0);
    expect(getApiActivitySnapshot().isBusy).toBe(false);
  });

  test('never leaks counters when requests fail or are canceled', async () => {
    const client = axios.create({
      adapter: async (config) => {
        const err = new axios.AxiosError('Canceled', 'ERR_CANCELED', config);
        throw err;
      },
    });
    attachApiActivityInterceptor(client);

    try {
      await client.post('/api/v2/applications/123/return-soa', {});
    } catch {
      // expected
    }

    expect(getApiActivitySnapshot().activeMutations).toBe(0);
    expect(getApiActivitySnapshot().activeRequests).toBe(0);
  });

  test('tracks manual activity cleanly and is idempotent on double end()', () => {
    const end = beginManualActivity('Preparing document...');
    expect(getApiActivitySnapshot().manualBusyCount).toBe(1);
    expect(getApiActivitySnapshot().manualMessage).toBe('Preparing document...');
    expect(getApiActivitySnapshot().isBusy).toBe(true);

    end();
    end();
    expect(getApiActivitySnapshot().manualBusyCount).toBe(0);
    expect(getApiActivitySnapshot().manualMessage).toBeNull();
    expect(getApiActivitySnapshot().isBusy).toBe(false);
  });

  test('coordinates concurrent beginManualActivity and activeMutations without leaking counts', async () => {
    let resolveRequest: (() => void) | null = null;
    let markAdapterEntered: (() => void) | null = null;
    const adapterEntered = new Promise<void>((resolve) => {
      markAdapterEntered = resolve;
    });
    const client = axios.create({
      adapter: (config) =>
        new Promise((resolve) => {
          resolveRequest = () =>
            resolve({
              data: { ok: true },
              status: 200,
              statusText: 'OK',
              headers: {},
              config,
            });
          if (markAdapterEntered !== null) {
            markAdapterEntered();
          }
        }),
    });
    attachApiActivityInterceptor(client);

    const endManual = beginManualActivity('Submitting application...');
    const mutationPromise = client.post('/api/v2/applications', { serviceId: '1' });
    await adapterEntered;

    expect(getApiActivitySnapshot().manualBusyCount).toBe(1);
    expect(getApiActivitySnapshot().activeMutations).toBe(1);
    expect(getApiActivitySnapshot().activeRequests).toBe(2);
    expect(getApiActivitySnapshot().manualMessage).toBe('Submitting application...');
    expect(getApiActivitySnapshot().isBusy).toBe(true);

    if (resolveRequest !== null) {
      const trigger: () => void = resolveRequest;
      trigger();
    }
    await mutationPromise;

    expect(getApiActivitySnapshot().activeMutations).toBe(0);
    expect(getApiActivitySnapshot().manualBusyCount).toBe(1);
    expect(getApiActivitySnapshot().isBusy).toBe(true);

    endManual();
    expect(getApiActivitySnapshot().activeRequests).toBe(0);
    expect(getApiActivitySnapshot().manualBusyCount).toBe(0);
    expect(getApiActivitySnapshot().manualMessage).toBeNull();
    expect(getApiActivitySnapshot().isBusy).toBe(false);
  });

  test('matchesSwrKeyPrefix handles string keys, array tuple keys, and SWR v2 serialized keys', () => {
    const prefixes = ['/api/v2/applications', '/api/v2/receipts'];
    expect(matchesSwrKeyPrefix('/api/v2/applications?scope=queue', prefixes)).toBe(true);
    expect(matchesSwrKeyPrefix(['/api/v2/receipts/pending-payments', 'tenant-1', ''], prefixes)).toBe(true);
    expect(matchesSwrKeyPrefix('@"/api/v2/receipts/pending-payments","tenant-1",""', prefixes)).toBe(true);
    expect(matchesSwrKeyPrefix('/api/v2/users', prefixes)).toBe(false);
    expect(matchesSwrKeyPrefix(null, prefixes)).toBe(false);
  });
});
