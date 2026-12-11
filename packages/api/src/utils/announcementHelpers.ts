import {
  AnnouncementAudience,
  AnnouncementScope,
  AnnouncementType,
  SystemAnnouncementDto,
} from '../types';

export const ANNOUNCEMENT_TYPES: readonly AnnouncementType[] = [
  'Info',
  'Reminder',
  'Warning',
  'Maintenance',
  'Emergency',
];

export const ANNOUNCEMENT_AUDIENCES: readonly AnnouncementAudience[] = [
  'All',
  'Staff',
  'Clients',
];

export const ANNOUNCEMENT_SCOPES: readonly AnnouncementScope[] = [
  'SystemWide',
  'Regional',
];

export function normalizeAnnouncementScope(
  scope?: string | null,
  tenantId?: string | null
): AnnouncementScope {
  if (typeof scope === 'string' && scope.trim().length > 0) {
    const lower = scope.trim().toLowerCase();
    if (lower === 'regional' || lower === 'tenant') {
      return 'Regional';
    }
    if (lower === 'systemwide' || lower === 'system' || lower === 'global') {
      return 'SystemWide';
    }
  }
  return typeof tenantId === 'string' && tenantId.trim().length > 0 ? 'Regional' : 'SystemWide';
}

export function normalizeAnnouncementAudience(rawAudience?: string | null): AnnouncementAudience {
  if (typeof rawAudience !== 'string' || rawAudience.trim().length === 0) {
    return 'All';
  }
  const lower = rawAudience.trim().toLowerCase();
  if (lower === 'all' || lower.includes('all')) {
    return 'All';
  }
  if (
    lower === 'staff' ||
    lower.includes('staff') ||
    lower.includes('officer') ||
    lower.includes('employee') ||
    lower.includes('internal')
  ) {
    return 'Staff';
  }
  if (
    lower === 'clients' ||
    lower.includes('client') ||
    lower.includes('applicant') ||
    lower.includes('public')
  ) {
    return 'Clients';
  }
  return 'All';
}

export function normalizeAnnouncementType(rawType?: string | null): AnnouncementType {
  if (typeof rawType !== 'string' || rawType.trim().length === 0) {
    return 'Info';
  }
  const lower = rawType.trim().toLowerCase();
  if (lower === 'reminder') return 'Reminder';
  if (lower === 'warning') return 'Warning';
  if (lower === 'maintenance') return 'Maintenance';
  if (lower === 'emergency' || lower === 'critical') return 'Emergency';
  return 'Info';
}

export function getAnnouncementAudienceLabel(
  audience?: string | null,
  scope?: string | null
): string {
  const normAudience = normalizeAnnouncementAudience(audience);
  const normScope = normalizeAnnouncementScope(scope, null);

  if (normScope === 'Regional') {
    if (normAudience === 'Staff') return 'Regional Officers & Employees';
    if (normAudience === 'Clients') return 'Clients with Transactions in Region';
    return 'Regional Officers & Transacting Clients';
  }

  if (normAudience === 'Staff') return 'All Internal Officers & Employees';
  if (normAudience === 'Clients') return 'All Clients & Public Applicants';
  return 'All Users (Officers & Clients)';
}

export function getAnnouncementScopeLabel(announcement: Pick<SystemAnnouncementDto, 'scope' | 'tenantId' | 'tenantName' | 'tenantCode'>): string {
  const normScope = normalizeAnnouncementScope(announcement.scope, announcement.tenantId);
  if (normScope === 'Regional') {
    if (typeof announcement.tenantName === 'string' && announcement.tenantName.trim().length > 0) {
      return announcement.tenantName.trim();
    }
    if (typeof announcement.tenantCode === 'string' && announcement.tenantCode.trim().length > 0) {
      return announcement.tenantCode.trim();
    }
    return 'Regional Office';
  }
  return 'NTC System-Wide';
}

export type AnnouncementScheduleStatus = 'Published' | 'Scheduled' | 'Expired' | 'Draft';

export function getAnnouncementScheduleStatus(
  announcement: Pick<SystemAnnouncementDto, 'isActive' | 'startDate' | 'endDate'>,
  now: Date = new Date()
): AnnouncementScheduleStatus {
  if (!announcement.isActive) {
    return 'Draft';
  }
  if (typeof announcement.startDate === 'string' && announcement.startDate.trim().length > 0) {
    const start = new Date(announcement.startDate);
    if (!Number.isNaN(start.getTime()) && now < start) {
      return 'Scheduled';
    }
  }
  if (typeof announcement.endDate === 'string' && announcement.endDate.trim().length > 0) {
    const end = new Date(announcement.endDate);
    if (!Number.isNaN(end.getTime()) && now > end) {
      return 'Expired';
    }
  }
  return 'Published';
}

export function isAnnouncementVisibleNow(
  announcement: Pick<SystemAnnouncementDto, 'isActive' | 'startDate' | 'endDate'>,
  now: Date = new Date()
): boolean {
  return getAnnouncementScheduleStatus(announcement, now) === 'Published';
}
