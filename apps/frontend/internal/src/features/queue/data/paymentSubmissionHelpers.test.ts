import { ApplicationData } from '../../../types/application';
import { hasClientSubmittedPayment } from './paymentSubmissionHelpers';

function createBasePendingPaymentApp(overrides: Partial<ApplicationData> = {}): ApplicationData {
  return {
    id: '11111111-1111-1111-1111-111111111111',
    referenceNumber: 'REF-2026-0001',
    applicationNumber: 'APP-2026-0001',
    applicant: 'Juan Dela Cruz',
    applicantType: 'Individual',
    category: 'Permits',
    permitTitle: 'Amateur Radio Operator Certificate',
    serviceName: 'Amateur Radio Operator Certificate',
    status: 'PendingPayment',
    queueTab: 'pending',
    createdAt: '2026-12-01T08:00:00Z',
    dateLabel: 'Dec 1, 2026',
    applicationType: 'SINGLE',
    mode: 'Single',
    assignedTo: 'Cashier Maria',
    office: 'NTC NCR',
    isBeingViewed: false,
    isUrgent: false,
    isPinned: false,
    address: {
      barangay: 'Central',
      province: 'Metro Manila',
      city: 'Quezon City',
      zipCode: '1100',
    },
    contactDetails: {
      contactNumber: '09171234567',
      email: 'juan@example.com',
    },
    basicInfo: {
      lastName: 'Dela Cruz',
      firstName: 'Juan',
      middleName: '',
      extensionName: '',
      dob: '1990-01-01',
      placeOfBirth: 'Manila',
      sex: 'Male',
      weight: 70,
      height: 170,
      nationality: 'Filipino',
      employmentStatus: 'Employed',
      occupation: 'Engineer',
    },
    applicationDetails: {
      noOfYears: 1,
      permitCategory: 'Permits',
      formType: 'NTC 1-01',
      submittedAt: '2026-12-01T08:00:00Z',
    },
    soaItems: [],
    totalAmountDue: 500,
    dueDate: '2026-12-31',
    payment: {
      method: 'cash',
      amountReceived: 0,
      orNumber: '',
      opNumber: 'OP-61-2026-0001',
      checkNumber: '',
      checkName: '',
      remarks: '',
    },
    opsList: [
      {
        id: 'op-1',
        statementOfAccountId: 'soa-1',
        opNumber: 'OP-61-2026-0001',
        status: 'Billed',
        amountDue: 500,
        amountReceived: 0,
      },
    ],
    requirements: [],
    forms: [],
    correctionAuditTrail: [],
    history: [
      {
        id: 'h-1',
        action: 'Application Submitted (Single)',
        staff: 'Juan Dela Cruz',
        role: 'Filing Submitter',
        timestamp: '2026-12-01 08:00 AM',
      },
      {
        id: 'h-2',
        action: 'SOA Approved by Accountant',
        staff: 'Accountant Ana',
        role: 'Accountant',
        timestamp: '2026-12-01 09:00 AM',
      },
    ],
    note: 'Payment verification started by Cashier Maria. Authority claimed.',
    ...overrides,
  };
}

describe('hasClientSubmittedPayment', () => {
  it('returns true when OP status is Processing even after Cashier takes application and overwrites app.note with amountReceived=0', () => {
    const app = createBasePendingPaymentApp({
      opsList: [
        {
          id: 'op-1',
          statementOfAccountId: 'soa-1',
          opNumber: 'OP-61-2026-0001',
          status: 'Processing',
          amountDue: 500,
          amountReceived: 0,
        },
      ],
      note: 'Payment verification started by Cashier Maria. Authority claimed.',
    });

    expect(hasClientSubmittedPayment(app)).toBe(true);
  });

  it('returns true when chronological history contains "Client submitted payment via ..." after "SOA Approved by Accountant"', () => {
    const app = createBasePendingPaymentApp({
      history: [
        {
          id: 'h-1',
          action: 'Application Submitted (Single)',
          staff: 'Juan Dela Cruz',
          role: 'Filing Submitter',
          timestamp: '2026-12-01 08:00 AM',
        },
        {
          id: 'h-2',
          action: 'SOA Approved by Accountant',
          staff: 'Accountant Ana',
          role: 'Accountant',
          timestamp: '2026-12-01 09:00 AM',
        },
        {
          id: 'h-3',
          action: 'Client submitted payment via Cash (Ref: WALK-IN). Awaiting Cashier verification.',
          staff: 'Juan Dela Cruz',
          role: 'Client',
          timestamp: '2026-12-01 10:00 AM',
        },
        {
          id: 'h-4',
          action: 'Payment Verification Started',
          staff: 'Cashier Maria',
          role: 'Cashier',
          timestamp: '2026-12-01 10:05 AM',
        },
      ],
      note: 'Payment verification started by Cashier Maria. Authority claimed.',
    });

    expect(hasClientSubmittedPayment(app)).toBe(true);
  });

  it('returns false when Cashier returned the application after a prior payment submission and OP is back to Billed', () => {
    const app = createBasePendingPaymentApp({
      history: [
        {
          id: 'h-1',
          action: 'SOA Approved by Accountant',
          staff: 'Accountant Ana',
          role: 'Accountant',
          timestamp: '2026-12-01 09:00 AM',
        },
        {
          id: 'h-2',
          action: 'Client submitted payment via Check. Awaiting Cashier verification.',
          staff: 'Juan Dela Cruz',
          role: 'Client',
          timestamp: '2026-12-01 10:00 AM',
        },
        {
          id: 'h-3',
          action: 'Returned to Accountant',
          staff: 'Cashier Maria',
          role: 'Cashier',
          timestamp: '2026-12-01 11:00 AM',
        },
      ],
      note: 'Returned by Cashier to Accountant',
    });

    expect(hasClientSubmittedPayment(app)).toBe(false);
  });

  it('returns false for a fresh walk-in PendingPayment application with no client online submission yet', () => {
    const app = createBasePendingPaymentApp();
    expect(hasClientSubmittedPayment(app)).toBe(false);
  });
});
