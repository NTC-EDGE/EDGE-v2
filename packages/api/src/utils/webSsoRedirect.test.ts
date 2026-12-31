import { describe, expect, test } from 'bun:test';
import { isWebSsoCallbackSearch } from './webSsoRedirect';

describe('isWebSsoCallbackSearch', () => {
  test('returns false for Clerk invitation/sign-in ticket links so tickets are not hijacked as OAuth callbacks', () => {
    expect(isWebSsoCallbackSearch('?__clerk_ticket=tok_123&__clerk_status=sign_up')).toBe(false);
    expect(isWebSsoCallbackSearch('?__clerk_ticket=tok_456&__clerk_status=sign_in')).toBe(false);
    expect(isWebSsoCallbackSearch('?__clerk_ticket=tok_789')).toBe(false);
  });

  test('returns true for actual OAuth SSO callback URLs without __clerk_ticket', () => {
    expect(isWebSsoCallbackSearch('?sso_callback=1')).toBe(true);
    expect(isWebSsoCallbackSearch('?__clerk_handshake=abc123')).toBe(true);
    expect(isWebSsoCallbackSearch('?rotating_token_nonce=xyz')).toBe(true);
    expect(isWebSsoCallbackSearch('')).toBe(false);
  });
});
