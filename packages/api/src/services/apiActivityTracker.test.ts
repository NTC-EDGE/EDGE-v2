import { beforeEach, describe, expect, it } from 'bun:test';
import axios from 'axios';
import {
  attachApiActivityInterceptor,
  beginManualActivity,
  getApiActivitySnapshot,
  resetApiActivityForTests,
} from './apiActivityTracker';

function createTestClient() {
  const instance = axios.create({ baseURL: 'http://localhost:5000' });
  attachApiActivityInterceptor(instance);
  return instance;
}

describe('apiActivityTracker non-blocking read & silent mutation rules', () => {
  beforeEach(() => {
    resetApiActivityForTests();
  });

  it('keeps normal GET requests non-blocking so SWR refreshes never trigger the modal', async () => {
    const client = createTestClient();
    let seenBusyDuringGet = false;

    await client.get('/api/v2/applications', {
      adapter: async (config) => {
        seenBusyDuringGet = getApiActivitySnapshot().isBusy;
        return {
          data: { items: [] },
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
        };
      },
    });

    expect(seenBusyDuringGet).toBe(false);
    expect(getApiActivitySnapshot().activeForegroundGets).toBe(0);
    expect(getApiActivitySnapshot().isBusy).toBe(false);
  });

  it('tracks opt-in blocking GET requests and strips the internal X-EDGE-Blocking header', async () => {
    const client = createTestClient();
    let activeGetsDuringReq = 0;
    let headerStillPresent = true;

    await client.get('/api/v2/reports/export', {
      headers: { 'X-EDGE-Blocking': 'true' },
      adapter: async (config) => {
        activeGetsDuringReq = getApiActivitySnapshot().activeForegroundGets;
        headerStillPresent = Boolean(config.headers.get('X-EDGE-Blocking'));
        return {
          data: { ok: true },
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
        };
      },
    });

    expect(activeGetsDuringReq).toBe(1);
    expect(headerStillPresent).toBe(false);
    expect(getApiActivitySnapshot().activeForegroundGets).toBe(0);
    expect(getApiActivitySnapshot().isBusy).toBe(false);
  });

  it('tracks real user mutations and decrements cleanly on completion or error', async () => {
    const client = createTestClient();
    let activeMutationsDuringPost = 0;

    await client.post(
      '/api/v2/applications',
      { name: 'Test' },
      {
        adapter: async (config) => {
          activeMutationsDuringPost = getApiActivitySnapshot().activeMutations;
          return {
            data: { id: 'app-1' },
            status: 201,
            statusText: 'Created',
            headers: {},
            config,
          };
        },
      }
    );

    expect(activeMutationsDuringPost).toBe(1);
    expect(getApiActivitySnapshot().activeMutations).toBe(0);
    expect(getApiActivitySnapshot().isBusy).toBe(false);
  });

  it('keeps passive background mutations (read receipts, reactions, X-EDGE-Silent) non-blocking', async () => {
    const client = createTestClient();
    const silentUrls = [
      { method: 'patch' as const, url: '/api/v2/notifications/notif-1/read' },
      { method: 'patch' as const, url: '/api/v2/notifications/read-all?tenantId=t1' },
      { method: 'post' as const, url: '/api/v2/chat/conversations/c1/read' },
      { method: 'post' as const, url: '/api/v2/chat/conversations/c1/messages/m1/reactions' },
      { method: 'post' as const, url: '/api/v2/auth/verify-staff-session' },
    ];

    for (const item of silentUrls) {
      let busyDuringCall = false;
      await client.request({
        method: item.method,
        url: item.url,
        adapter: async (config) => {
          busyDuringCall = getApiActivitySnapshot().isBusy;
          return {
            data: { success: true },
            status: 200,
            statusText: 'OK',
            headers: {},
            config,
          };
        },
      });
      expect(busyDuringCall).toBe(false);
    }

    let silentHeaderBusy = false;
    let silentHeaderPresent = true;
    await client.post(
      '/api/v2/applications/draft-autosave',
      {},
      {
        headers: { 'X-EDGE-Silent': 'true' },
        adapter: async (config) => {
          silentHeaderBusy = getApiActivitySnapshot().isBusy;
          silentHeaderPresent = Boolean(config.headers.get('X-EDGE-Silent'));
          return {
            data: { ok: true },
            status: 200,
            statusText: 'OK',
            headers: {},
            config,
          };
        },
      }
    );
    expect(silentHeaderBusy).toBe(false);
    expect(silentHeaderPresent).toBe(false);
  });

  it('supports manual blocking activity with custom message and idempotent release', () => {
    const stop = beginManualActivity('Generating SOA PDF...');
    expect(getApiActivitySnapshot().manualBusyCount).toBe(1);
    expect(getApiActivitySnapshot().manualMessage).toBe('Generating SOA PDF...');
    expect(getApiActivitySnapshot().isBusy).toBe(true);

    stop();
    stop(); // idempotent
    expect(getApiActivitySnapshot().manualBusyCount).toBe(0);
    expect(getApiActivitySnapshot().manualMessage).toBeNull();
    expect(getApiActivitySnapshot().isBusy).toBe(false);
  });
});
