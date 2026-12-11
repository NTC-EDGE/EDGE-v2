import { deriveQueueTab, WorkflowCapabilities } from '../data/officerResolutionHelpers';
import { canEvaluatorEditAttachment, computeOfficerEvaluationState } from './officerEvaluationHelper';
import { ApplicationData } from '../../../types/application';

function buildMinimalApplication(overrides: Partial<ApplicationData> = {}): ApplicationData {
  return {
    id: 'app-1',
    referenceNumber: 'REF-001',
    applicationNumber: 'APP-001',
    applicant: 'Juan Applicant',
    applicantType: 'Individual',
    permitTitle: 'Radio Station License',
    category: 'Licenses',
    status: 'Evaluating',
    queueTab: 'pending',
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
    dateLabel: 'Dec 1, 2026',
    assignedTo: 'Multi Officer',
    evaluatingOfficer: 'Multi Officer',
    applicationType: 'SINGLE',
    isBeingViewed: false,
    isUrgent: false,
    isPinned: false,
    isArchived: false,
    office: 'Field Office 1',
    address: {
      barangay: 'Barangay 1',
      city: 'Batangas City',
      province: 'Batangas',
      zipCode: '4200',
    },
    contactDetails: {
      contactNumber: '09170000000',
      email: 'applicant@example.com',
    },
    basicInfo: {
      lastName: 'Applicant',
      firstName: 'Juan',
      middleName: '',
      extensionName: '',
      dob: '1990-01-01',
      placeOfBirth: 'Batangas',
      sex: 'Male',
      weight: 65,
      height: 170,
      nationality: 'Filipino',
      employmentStatus: 'Employed',
      occupation: 'Technician',
    },
    applicationDetails: {
      noOfYears: 1,
      permitCategory: 'Radio',
      formType: 'Standard',
      submittedAt: '2026-12-01T00:00:00Z',
    },
    requirements: [],
    forms: [],
    soaItems: [],
    totalAmountDue: 0,
    dueDate: '2026-12-31',
    payment: {
      amountReceived: 0,
      method: 'cash',
      orNumber: '',
      checkNumber: '',
      checkName: '',
    },
    correctionAuditTrail: [],
    history: [],
    note: '',
    ...overrides,
  };
}

describe('Combined Evaluator + Accountant + Cashier single-user workflow', () => {
  const fullCapabilities: WorkflowCapabilities = {
    canEvaluate: true,
    canAccountant: true,
    canCashier: true,
    canIssue: true,
  };

  it('maps Submitted, Evaluating, ForAccountant, and PendingPayment to pending for a combined-permission user regardless of display role', () => {
    expect(deriveQueueTab('Submitted', 'Evaluator', { capabilities: fullCapabilities })).toBe('pending');
    expect(deriveQueueTab('Evaluating', 'Accountant', { capabilities: fullCapabilities })).toBe('pending');
    expect(deriveQueueTab('ForAccountant', 'Evaluator', { capabilities: fullCapabilities })).toBe('pending');
    expect(deriveQueueTab('PendingPayment', 'Evaluator', { capabilities: fullCapabilities })).toBe('pending');
    expect(deriveQueueTab('ForIssuance', 'Cashier', { capabilities: fullCapabilities })).toBe('issuance');
    expect(deriveQueueTab('Completed', 'Evaluator', { capabilities: fullCapabilities })).toBe('history');
  });

  it('allows an Accountant/Cashier granted Evaluator permission to edit attachments while actively evaluating', () => {
    const app = buildMinimalApplication({
      status: 'Evaluating',
      evaluatingOfficer: 'Multi Officer',
      assignedTo: 'Multi Officer',
    });
    const evalState = computeOfficerEvaluationState({
      application: app,
      identifiers: ['multi officer', 'multi@ntc.gov.ph'],
    });

    expect(
      canEvaluatorEditAttachment({
        application: app,
        evaluationState: evalState,
        currentRole: 'Accountant',
        canEvaluateApplication: true,
      })
    ).toBe(true);

    expect(
      canEvaluatorEditAttachment({
        application: app,
        evaluationState: evalState,
        currentRole: 'Cashier',
        canEvaluateApplication: false,
      })
    ).toBe(false);
  });

  it('allows the same physical officer to sequentially claim ForAccountant and PendingPayment stages when stage roles are logged', () => {
    const identifiers = ['multi officer', 'multi@ntc.gov.ph'];

    // 1. After Evaluator forwards to Accountant, stage starts unclaimed until explicit Accountant claim
    const forAccountantClaimed = buildMinimalApplication({
      status: 'ForAccountant',
      evaluatingOfficer: 'Multi Officer',
      accountingOfficer: 'Multi Officer',
      history: [
        {
          id: 'h1',
          action: 'Forwarded to Accountant',
          staff: 'Multi Officer',
          role: 'Evaluator',
          timestamp: '2026-12-01T01:00:00Z',
        },
        {
          id: 'h2',
          action: 'Financial Review Started',
          staff: 'Multi Officer',
          role: 'Accountant',
          timestamp: '2026-12-01T01:05:00Z',
        },
      ],
    });
    const accountantState = computeOfficerEvaluationState({
      application: forAccountantClaimed,
      identifiers,
    });
    expect(accountantState.isStageClaimedByMe).toBe(true);
    expect(accountantState.isStageUnclaimed).toBe(false);

    // 2. After Accountant approves SOA -> PendingPayment, explicit Cashier claim locks stage to same user
    const pendingPaymentClaimed = buildMinimalApplication({
      status: 'PendingPayment',
      evaluatingOfficer: 'Multi Officer',
      accountingOfficer: 'Multi Officer',
      cashierOfficer: 'Multi Officer',
      history: [
        {
          id: 'h3',
          action: 'SOA Approved by Accountant',
          staff: 'Multi Officer',
          role: 'Accountant',
          timestamp: '2026-12-01T01:10:00Z',
        },
        {
          id: 'h4',
          action: 'Payment Verification Started',
          staff: 'Multi Officer',
          role: 'Cashier',
          timestamp: '2026-12-01T01:15:00Z',
        },
      ],
    });
    const cashierState = computeOfficerEvaluationState({
      application: pendingPaymentClaimed,
      identifiers,
    });
    expect(cashierState.isStageClaimedByMe).toBe(true);
    expect(cashierState.isStageUnclaimed).toBe(false);
  });
});
