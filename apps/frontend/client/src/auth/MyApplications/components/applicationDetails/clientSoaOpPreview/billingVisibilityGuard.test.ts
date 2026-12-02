import { SingleApplication } from '../../../data/applications/applicationModelTypes';
import {
  isAccountantApprovedForBilling,
  isApplicationUnderAccountantReview,
} from './billingVisibilityGuard';

function createBaseApplication(overrides: Partial<SingleApplication> = {}): SingleApplication {
  return {
    id: '11111111-1111-1111-1111-111111111111',
    referenceNumber: 'REF-2026-0001',
    serviceName: 'Amateur Radio Operator Certificate',
    serviceCategory: 'Permits',
    element: 'Class C',
    status: 'FOR_EVALUATION',
    rawStatus: 'Evaluating',
    submittedAt: '2026-12-01T00:00:00Z',
    mode: 'SINGLE',
    applicantName: 'Juan Dela Cruz',
    sex: 'Male',
    nationality: 'Filipino',
    streetAddress: '123 Rizal St',
    cityMunicipality: 'Quezon City',
    province: 'Metro Manila',
    region: 'NCR',
    mobileNumber: '09171234567',
    email: 'juan@example.com',
    examineeType: 'NEW',
    schedule: {
      date: '2026-12-15',
      venue: 'NTC NCR',
      time: '08:00 AM',
    },
    ...overrides,
  };
}

describe('billingVisibilityGuard (Client SOA/OP Accountant Approval Gate)', () => {
  it('blocks SOA and OP viewing while application is Draft, Submitted, Evaluating, Returned, or ForAccountant even when draft SOA & OP records exist', () => {
    const preAccountantCases: Array<{
      rawStatus: string;
      status: SingleApplication['status'];
    }> = [
      { rawStatus: 'Draft', status: 'PENDING' },
      { rawStatus: 'Submitted', status: 'PENDING' },
      { rawStatus: 'Evaluating', status: 'FOR_EVALUATION' },
      { rawStatus: 'Returned', status: 'DECLINED' },
      { rawStatus: 'ForAccountant', status: 'FOR_EVALUATION' },
    ];

    for (const testCase of preAccountantCases) {
      const app = createBaseApplication({
        rawStatus: testCase.rawStatus,
        status: testCase.status,
        soaNumber: 'SOA-61-2026-0001',
        opNumber: 'OP-61-2026-0001',
        totalAmountDue: 500,
        soa: {
          id: 'soa-1',
          soaNumber: 'SOA-61-2026-0001',
          status: 'ForOrderOfPayment',
          totalAmount: 500,
          lineItems: [],
        },
        op: {
          id: 'op-1',
          opNumber: 'OP-61-2026-0001',
          status: 'Billed',
          amountDue: 500,
          amountReceived: 0,
        },
      });

      expect(isAccountantApprovedForBilling(app)).toBe(false);
    }

    const forAccountantApp = createBaseApplication({
      rawStatus: 'ForAccountant',
      status: 'FOR_EVALUATION',
      soaNumber: 'SOA-61-2026-0001',
      opNumber: 'OP-61-2026-0001',
      soa: {
        id: 'soa-1',
        soaNumber: 'SOA-61-2026-0001',
        status: 'ForOrderOfPayment',
        totalAmount: 500,
        lineItems: [],
      },
    });
    expect(isApplicationUnderAccountantReview(forAccountantApp)).toBe(true);
  });

  it('allows SOA and OP viewing once Accountant approves (PendingPayment, PaymentSubmitted, ForIssuance, Completed)', () => {
    const approvedCases: Array<{
      rawStatus: string;
      status: SingleApplication['status'];
    }> = [
      { rawStatus: 'PendingPayment', status: 'READY_FOR_PAYMENT' },
      { rawStatus: 'ForIssuance', status: 'FOR_APPROVAL' },
      { rawStatus: 'Completed', status: 'APPROVED' },
    ];

    for (const testCase of approvedCases) {
      const app = createBaseApplication({
        rawStatus: testCase.rawStatus,
        status: testCase.status,
        soaNumber: 'SOA-61-2026-0001',
        opNumber: 'OP-61-2026-0001',
        soa: {
          id: 'soa-1',
          soaNumber: 'SOA-61-2026-0001',
          status: 'Approved',
          totalAmount: 500,
          lineItems: [],
        },
        op: {
          id: 'op-1',
          opNumber: 'OP-61-2026-0001',
          status: 'Billed',
          amountDue: 500,
          amountReceived: 0,
        },
      });

      expect(isAccountantApprovedForBilling(app)).toBe(true);
      expect(isApplicationUnderAccountantReview(app)).toBe(false);
    }
  });

  it('allows AssessmentOnly SOA only when Evaluator completes the pre-assessment, and hides it while Evaluating', () => {
    const evaluatingAssessment = createBaseApplication({
      intent: 'AssessmentOnly',
      isAssessmentOnly: true,
      rawStatus: 'Evaluating',
      status: 'FOR_EVALUATION',
    });
    expect(isAccountantApprovedForBilling(evaluatingAssessment)).toBe(false);

    const completedAssessment = createBaseApplication({
      intent: 'AssessmentOnly',
      isAssessmentOnly: true,
      rawStatus: 'Completed',
      status: 'APPROVED',
      assessedAt: '2026-12-01T08:00:00Z',
    });
    expect(isAccountantApprovedForBilling(completedAssessment)).toBe(true);
    expect(isApplicationUnderAccountantReview(completedAssessment)).toBe(false);
  });
});
