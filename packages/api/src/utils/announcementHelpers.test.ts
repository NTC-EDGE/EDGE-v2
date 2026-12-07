// @ts-expect-error - bun test runtime module
import { describe, it, expect } from 'bun:test';
import {
  normalizeAnnouncementAudience,
  normalizeAnnouncementScope,
  normalizeAnnouncementType,
  getAnnouncementAudienceLabel,
  getAnnouncementScopeLabel,
  getAnnouncementScheduleStatus,
  isAnnouncementVisibleNow,
} from './announcementHelpers';

describe('announcementHelpers', () => {
  it('normalizes scopes cleanly from explicit values or tenantId presence', () => {
    expect(normalizeAnnouncementScope('SystemWide', null)).toBe('SystemWide');
    expect(normalizeAnnouncementScope('Regional', 'tenant-1')).toBe('Regional');
    expect(normalizeAnnouncementScope(undefined, 'tenant-1')).toBe('Regional');
    expect(normalizeAnnouncementScope(undefined, null)).toBe('SystemWide');
  });

  it('normalizes legacy and canonical target audiences', () => {
    expect(normalizeAnnouncementAudience('All')).toBe('All');
    expect(normalizeAnnouncementAudience('All Users')).toBe('All');
    expect(normalizeAnnouncementAudience('Staff')).toBe('Staff');
    expect(normalizeAnnouncementAudience('Internal Officers')).toBe('Staff');
    expect(normalizeAnnouncementAudience('Clients')).toBe('Clients');
    expect(normalizeAnnouncementAudience('Applicants')).toBe('Clients');
  });

  it('normalizes announcement types including Reminder', () => {
    expect(normalizeAnnouncementType('Reminder')).toBe('Reminder');
    expect(normalizeAnnouncementType('reminder')).toBe('Reminder');
    expect(normalizeAnnouncementType('Critical')).toBe('Emergency');
    expect(normalizeAnnouncementType('Maintenance')).toBe('Maintenance');
    expect(normalizeAnnouncementType('Unknown')).toBe('Info');
  });

  it('produces clear scope-aware audience and origin labels', () => {
    expect(getAnnouncementAudienceLabel('Clients', 'Regional')).toBe('Clients with Transactions in Region');
    expect(getAnnouncementAudienceLabel('Staff', 'Regional')).toBe('Regional Officers & Employees');
    expect(getAnnouncementAudienceLabel('All', 'Regional')).toBe('Regional Officers & Transacting Clients');
    expect(getAnnouncementAudienceLabel('Staff', 'SystemWide')).toBe('All Internal Officers & Employees');

    expect(getAnnouncementScopeLabel({ scope: 'SystemWide', tenantId: null })).toBe('NTC System-Wide');
    expect(
      getAnnouncementScopeLabel({
        scope: 'Regional',
        tenantId: 't-1',
        tenantName: 'NTC Region IV-A',
        tenantCode: 'NTC-R4A',
      })
    ).toBe('NTC Region IV-A');
  });

  it('evaluates schedule status accurately for Draft, Scheduled, Published, and Expired', () => {
    const now = new Date('2026-12-10T12:00:00Z');
    expect(getAnnouncementScheduleStatus({ isActive: false }, now)).toBe('Draft');
    expect(
      getAnnouncementScheduleStatus({ isActive: true, startDate: '2026-12-11T00:00:00Z' }, now)
    ).toBe('Scheduled');
    expect(
      getAnnouncementScheduleStatus({ isActive: true, endDate: '2026-12-09T23:59:59Z' }, now)
    ).toBe('Expired');
    expect(
      getAnnouncementScheduleStatus(
        {
          isActive: true,
          startDate: '2026-12-01T00:00:00Z',
          endDate: '2026-12-31T23:59:59Z',
        },
        now
      )
    ).toBe('Published');
    expect(
      isAnnouncementVisibleNow(
        {
          isActive: true,
          startDate: '2026-12-01T00:00:00Z',
          endDate: '2026-12-31T23:59:59Z',
        },
        now
      )
    ).toBe(true);
  });
});
