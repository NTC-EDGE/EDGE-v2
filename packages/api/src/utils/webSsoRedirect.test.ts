// @ts-expect-error - bun test runtime module
import { describe, it, expect } from 'bun:test';
import {
  buildSameTabSsoUrls,
  isWebSsoCallbackSearch,
  startWebSameTabSso,
  stripSsoCallbackParams,
  toSameOriginRelativePath,
} from './webSsoRedirect';

describe('webSsoRedirect', () => {
  it('builds normalized same-origin callback and completion URLs', () => {
    const urls = buildSameTabSsoUrls('https://client.edge.ntc.gov.ph/', '/login', '/services');
    expect(urls.redirectCallbackUrl).toBe('https://client.edge.ntc.gov.ph/login?sso_callback=1');
    expect(urls.redirectUrl).toBe('https://client.edge.ntc.gov.ph/services');
  });

  it('detects all Clerk / OAuth callback query flags', () => {
    expect(isWebSsoCallbackSearch('?sso_callback=1')).toBe(true);
    expect(isWebSsoCallbackSearch('?__clerk_status=verified')).toBe(true);
    expect(isWebSsoCallbackSearch('?__clerk_handshake=abc')).toBe(true);
    expect(isWebSsoCallbackSearch('?rotating_token_nonce=xyz')).toBe(true);
    expect(isWebSsoCallbackSearch('?tab=pending')).toBe(false);
    expect(isWebSsoCallbackSearch('')).toBe(false);
  });

  it('strips SSO callback parameters while keeping unrelated query parameters', () => {
    expect(
      stripSsoCallbackParams(
        '/internal/login',
        '?sso_callback=1&__clerk_status=verified&rotating_token_nonce=123&redirect=%2Factivities'
      )
    ).toBe('/internal/login?redirect=%2Factivities');

    expect(stripSsoCallbackParams('/login', '?sso_callback=1')).toBe('/login');
  });

  it('invokes Clerk v3 resource.sso without a popup option', async () => {
    let capturedArgs: Record<string, unknown> | null = null;
    const mockSignIn = {
      async sso(args: Record<string, unknown>) {
        capturedArgs = args;
        return { error: null };
      },
    };

    const started = await startWebSameTabSso(mockSignIn, {
      strategy: 'oauth_google',
      redirectCallbackUrl: 'http://localhost:8081/login?sso_callback=1',
      redirectUrl: 'http://localhost:8081/services',
    });

    expect(started).toBe(true);
    expect(capturedArgs).not.toBeNull();
    expect(capturedArgs?.['strategy']).toBe('oauth_google');
    expect(capturedArgs?.['popup']).toBeUndefined();
    expect(capturedArgs?.['redirectCallbackUrl']).toBe('http://localhost:8081/login?sso_callback=1');
    expect(capturedArgs?.['redirectUrl']).toBe('http://localhost:8081/services');
  });

  it('falls back to legacy authenticateWithRedirect on Clerk legacy resources', async () => {
    let capturedArgs: Record<string, unknown> | null = null;
    const mockLegacySignIn = {
      async authenticateWithRedirect(args: Record<string, unknown>) {
        capturedArgs = args;
      },
    };

    const started = await startWebSameTabSso(mockLegacySignIn, {
      strategy: 'oauth_google',
      redirectCallbackUrl: 'http://localhost:8081/login?sso_callback=1',
      redirectUrl: 'http://localhost:8081/services',
    });

    expect(started).toBe(true);
    expect(capturedArgs).not.toBeNull();
    expect(capturedArgs?.['redirectUrl']).toBe('http://localhost:8081/login?sso_callback=1');
    expect(capturedArgs?.['redirectUrlComplete']).toBe('http://localhost:8081/services');
  });

  it('returns false when resource is not ready (preventing silent popup fallback)', async () => {
    expect(
      await startWebSameTabSso(null, {
        strategy: 'oauth_google',
        redirectCallbackUrl: 'http://localhost:8081/login?sso_callback=1',
        redirectUrl: 'http://localhost:8081/services',
      })
    ).toBe(false);
    expect(
      await startWebSameTabSso({}, {
        strategy: 'oauth_google',
        redirectCallbackUrl: 'http://localhost:8081/login?sso_callback=1',
        redirectUrl: 'http://localhost:8081/services',
      })
    ).toBe(false);
  });

  it('resolves same-origin URLs to relative paths and rejects cross-origin targets', () => {
    expect(toSameOriginRelativePath('/services', 'https://client.edge.ntc.gov.ph')).toBe('/services');
    expect(
      toSameOriginRelativePath('https://client.edge.ntc.gov.ph/my-applications?id=1', 'https://client.edge.ntc.gov.ph')
    ).toBe('/my-applications?id=1');
    expect(
      toSameOriginRelativePath('https://other-domain.example/sign-in', 'https://client.edge.ntc.gov.ph')
    ).toBeNull();
  });
});
