import {
  supportTicketSchema,
  SUPPORT_TICKET_CATEGORIES,
  SUPPORT_TICKET_PRIORITIES,
  SUPPORT_TICKET_MODULES,
} from './supportTicketSchema';
import {
  NTC_EDGE_MANUAL_CHAPTERS,
  filterManualChapters,
  generatePrintableNtcManualHtml,
} from '../data/ntcManualContent';

describe('supportTicketSchema', () => {
  it('accepts a valid support ticket submission', () => {
    const result = supportTicketSchema.safeParse({
      category: 'Queue & Workflow',
      priority: 'High',
      affectedModule: 'SOA / OP / Cashiering',
      subject: 'Unable to approve SOA for bulk application',
      description:
        'When clicking Approve SOA on bulk application #NTC-2026-0045, the confirmation dialog stays loading.',
    });

    expect(result.success).toBe(true);
  });

  it('rejects too-short subject and description', () => {
    const result = supportTicketSchema.safeParse({
      category: 'Login Issue',
      priority: 'Urgent',
      affectedModule: 'Account & Permissions',
      subject: 'Help',
      description: 'Broken',
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      const messages = result.error.issues.map((i) => i.message);
      expect(messages.some((m) => m.includes('at least 5 characters'))).toBe(true);
      expect(messages.some((m) => m.includes('at least 15 characters'))).toBe(true);
    }
  });

  it('exposes complete category, priority, and module option lists', () => {
    expect(SUPPORT_TICKET_CATEGORIES.length).toBeGreaterThanOrEqual(5);
    expect(SUPPORT_TICKET_PRIORITIES).toEqual(['Low', 'Medium', 'High', 'Urgent']);
    expect(SUPPORT_TICKET_MODULES).toContain('Exam Schedules & QR Scanner');
  });
});

describe('NTC EDGE Staff Manual helpers', () => {
  it('filters manual chapters by role and keyword', () => {
    const cashierChapters = filterManualChapters(NTC_EDGE_MANUAL_CHAPTERS, '', 'Cashier');
    expect(cashierChapters.length).toBeGreaterThan(0);
    expect(cashierChapters.every((c) => c.roles.includes('Cashier'))).toBe(true);

    const qrChapters = filterManualChapters(NTC_EDGE_MANUAL_CHAPTERS, 'QR', 'ALL');
    expect(qrChapters.some((c) => c.id === 'schedules-qr-scanner')).toBe(true);
  });

  it('generates clean printable HTML containing chapter headings and escaped content', () => {
    const html = generatePrintableNtcManualHtml(NTC_EDGE_MANUAL_CHAPTERS, 'ALL');
    expect(html).toContain('<!DOCTYPE html>');
    expect(html).toContain('NTC EDGE Staff &amp; Workstation Operational Manual');
    expect(html).toContain('CHAPTER 01');
    expect(html).toContain('CHAPTER 08');
    expect(html).toContain('edge-support@ntc.gov.ph');
  });
});
