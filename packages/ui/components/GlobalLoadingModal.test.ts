import { beforeEach, describe, expect, it } from 'bun:test';
import { EDGE_LOGO_DARK_DATA_URI, EDGE_LOGO_LIGHT_DATA_URI } from './edgeLogoDataUri';
import {
  allocateLoadingModalOwnerId,
  claimLoadingModalOwnership,
  isActiveLoadingModalOwner,
  resetLoadingModalOwnershipForTests,
  subscribeLoadingModalOwnership,
} from './globalLoadingModalOwnership';

const PNG_DATA_URI_PREFIX = 'data:image/png;base64,';
const MAX_INLINE_LOGO_BYTES = 32 * 1024;

describe('GlobalLoadingModal inline EDGE logo data URIs', () => {
  it('provides valid compact base64 PNG data URIs for light and dark themes', () => {
    expect(EDGE_LOGO_LIGHT_DATA_URI.startsWith(PNG_DATA_URI_PREFIX)).toBe(true);
    expect(EDGE_LOGO_DARK_DATA_URI.startsWith(PNG_DATA_URI_PREFIX)).toBe(true);

    const lightBytes = Buffer.from(
      EDGE_LOGO_LIGHT_DATA_URI.slice(PNG_DATA_URI_PREFIX.length),
      'base64'
    );
    const darkBytes = Buffer.from(
      EDGE_LOGO_DARK_DATA_URI.slice(PNG_DATA_URI_PREFIX.length),
      'base64'
    );

    // Standard 8-byte PNG magic header: 89 50 4E 47 0D 0A 1A 0A
    expect(lightBytes.subarray(0, 4).toString('hex')).toBe('89504e47');
    expect(darkBytes.subarray(0, 4).toString('hex')).toBe('89504e47');

    // Must remain lightweight (< 32 KB) compared to the original 21.4 MB / 19.8 MB files
    expect(lightBytes.byteLength).toBeGreaterThan(500);
    expect(lightBytes.byteLength).toBeLessThan(MAX_INLINE_LOGO_BYTES);
    expect(darkBytes.byteLength).toBeGreaterThan(500);
    expect(darkBytes.byteLength).toBeLessThan(MAX_INLINE_LOGO_BYTES);
  });
});

describe('GlobalLoadingModal singleton ownership guard', () => {
  beforeEach(() => {
    resetLoadingModalOwnershipForTests();
  });

  it('allows only the first mounted GlobalLoadingModal instance to be active at a time', () => {
    const firstId = allocateLoadingModalOwnerId();
    const secondId = allocateLoadingModalOwnerId();

    const releaseFirst = claimLoadingModalOwnership(firstId);
    const releaseSecond = claimLoadingModalOwnership(secondId);

    expect(isActiveLoadingModalOwner(firstId)).toBe(true);
    expect(isActiveLoadingModalOwner(secondId)).toBe(false);

    let notifications = 0;
    const unsubscribe = subscribeLoadingModalOwnership(() => {
      notifications += 1;
    });

    // When the first instance unmounts, the second takes over cleanly
    releaseFirst();
    expect(notifications).toBe(1);
    expect(isActiveLoadingModalOwner(firstId)).toBe(false);
    expect(isActiveLoadingModalOwner(secondId)).toBe(true);

    unsubscribe();
    releaseSecond();
    expect(isActiveLoadingModalOwner(secondId)).toBe(false);
  });
});
