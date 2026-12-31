// @ts-expect-error - bun test runtime module
import { describe, it, expect } from 'bun:test';
import { ApplicationData } from '../../../types/application';
import { OfficerEvaluationState } from './officerEvaluationHelper';
import {
  normalizeRoleToken,
  isRoleEndorsementOnlyForEvaluation,
  canSelfTakeEvaluation,
  shouldShowEvaluationAppInActivitiesFeed,
} from './evaluationTakePolicy';

function createBaseApp(overrides: Partial<ApplicationData> = {}): ApplicationData {
  return {
    id: 'app-1',
    referenceNumber: 'NTC-2026-0001',
    applicationNumber: 'APP-2026-0001',
    applicant: 'Juan Dela Cruz',
    applicantType: 'Individual',
    permitTitle: 'Radio Operator Examination (NTC Form 1-01)',
    category: 'Exams',
    status: 'Submitted',
    queueTab: 'pending',
    createdAt: '2026-12-01T00:00:00Z',
    dateLabel: 'Dec 1, 2026',
    assignedTo: 'Unassigned',
    applicationType: 'SINGLE',
    isBeingViewed: false,
    isUrgent: false,
    isPinned: false,
    address: {
      barangay: 'Barangay 1',
      province: 'Misamis Oriental',
      city: 'Cagayan de Oro',
      zipCode: '9000',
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
      placeOfBirth: 'Cagayan de Oro',
      sex: 'Male',
      weight: 70,
      height: 170,
      nationality: 'Filipino',
      employmentStatus: 'Employed',
      occupation: 'Engineer',
    },
    applicationDetails: {
      noOfYears: 1,
      permitCategory: 'Exams',
      formType: 'NTC Form 1-01',
      submittedAt: '2026-12-01T00:00:00Z',
    },
    requirements: [],
    forms: [],
    soaItems: [],
    totalAmountDue: 0,
    dueDate: '2026-12-15',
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

function createEvalState(overrides: Partial<OfficerEvaluationState> = {}): OfficerEvaluationState {
  return {
    isEvaluating: false,
    isEndorsed: false,
    isEndorsedToMe: false,
    isEndorsedAwayFromMe: false,
    isEvaluatedByMe: false,
    isEvaluatedByOther: false,
    isStageClaimedByMe: false,
    isStageClaimedByOther: false,
    isStageUnclaimed: true,
    ...overrides,
  };
}

describe('evaluationTakePolicy', () => {
  it('normalizes prefixed role keys and display aliases', () => {
    expect(normalizeRoleToken('ntcr7.chief_eod')).toBe('chief_eod');
    expect(normalizeRoleToken('Chief of EOD')).toBe('chief_eod');
    expect(normalizeRoleToken('Regional Director')).toBe('regional_director');
    expect(normalizeRoleToken('RD')).toBe('regional_director');
    expect(normalizeRoleToken('Legal Officer')).toBe('legal');
    expect(normalizeRoleToken('ntcr10.senior_inspector')).toBe('senior_inspector');
  });

  it('defaults endorsement-only roles to RD, Chief of EOD, and Legal', () => {
    expect(isRoleEndorsementOnlyForEvaluation({ currentRole: 'Regional Director' })).toBe(true);
    expect(isRoleEndorsementOnlyForEvaluation({ currentRole: 'Chief of EOD' })).toBe(true);
    expect(isRoleEndorsementOnlyForEvaluation({ currentRole: 'Legal' })).toBe(true);
    expect(isRoleEndorsementOnlyForEvaluation({ currentRole: 'Evaluator' })).toBe(false);
    expect(isRoleEndorsementOnlyForEvaluation({ currentRole: 'Regional Director', isAdmin: true })).toBe(false);
  });

  it('respects custom tenant role lists and explicit empty list', () => {
    expect(
      isRoleEndorsementOnlyForEvaluation({
        currentRole: 'Senior Inspector',
        configuredRoles: ['senior_inspector'],
      })
    ).toBe(true);

    expect(
      isRoleEndorsementOnlyForEvaluation({
        currentRole: 'Regional Director',
        configuredRoles: ['chief_eod', 'legal'],
      })
    ).toBe(false);

    expect(
      isRoleEndorsementOnlyForEvaluation({
        currentRole: 'Regional Director',
        configuredRoles: [],
      })
    ).toBe(false);

    // Hyphenated custom role name ("Higher-Ups") matches legacy compact role key ("higherups") and userRoleKeys
    expect(
      isRoleEndorsementOnlyForEvaluation({
        currentRole: 'Evaluator',
        userRoles: ['Higher-Ups'],
        configuredRoles: ['higherups'],
      })
    ).toBe(true);

    expect(
      isRoleEndorsementOnlyForEvaluation({
        currentRole: 'Evaluator',
        userRoles: ['Division Chief'],
        userRoleKeys: ['div_head_r10'],
        configuredRoles: ['div_head_r10'],
      })
    ).toBe(true);
  });

  it('blocks RD/EOD/Legal from self-taking regular applications unless endorsed', () => {
    expect(
      canSelfTakeEvaluation({
        isEndorsementOnlyRole: true,
        isEndorsedToMe: false,
        isComplaintOrRequest: false,
        currentRole: 'Regional Director',
      })
    ).toBe(false);

    expect(
      canSelfTakeEvaluation({
        isEndorsementOnlyRole: true,
        isEndorsedToMe: true,
        isComplaintOrRequest: false,
        currentRole: 'Chief of EOD',
      })
    ).toBe(true);
  });

  it('allows Legal to self-take Complaints & Requests only when routing is DirectToLegal', () => {
    expect(
      canSelfTakeEvaluation({
        isEndorsementOnlyRole: true,
        isEndorsedToMe: false,
        isComplaintOrRequest: true,
        currentRole: 'Legal',
        requestAndComplaintRouting: 'DirectToLegal',
      })
    ).toBe(true);

    expect(
      canSelfTakeEvaluation({
        isEndorsementOnlyRole: true,
        isEndorsedToMe: false,
        isComplaintOrRequest: true,
        currentRole: 'Legal',
        requestAndComplaintRouting: 'DirectToEvaluator',
      })
    ).toBe(false);
  });

  it('keeps all applications visible in Activities feed for restricted RD/EOD/Legal roles while action permissions remain governed by canSelfTakeEvaluation', () => {
    const regularSubmitted = createBaseApp({ status: 'Submitted' });
    const regularForIssuance = createBaseApp({ status: 'ForIssuance' });
    const complaintSubmitted = createBaseApp({
      status: 'Submitted',
      category: 'Complaints and Request',
      permitTitle: 'NTC Form 1-24 Mobile Phone Blocking',
    });

    // Unendorsed regular submitted app remains visible in feed for RD/EOD/Legal (silent read-only)
    expect(
      shouldShowEvaluationAppInActivitiesFeed({
        application: regularSubmitted,
        evaluationState: createEvalState(),
        isEndorsementOnlyRole: true,
        currentRole: 'Regional Director',
      })
    ).toBe(true);

    // Endorsed regular submitted/evaluating app IS shown
    expect(
      shouldShowEvaluationAppInActivitiesFeed({
        application: regularSubmitted,
        evaluationState: createEvalState({ isEndorsed: true, isEndorsedToMe: true }),
        isEndorsementOnlyRole: true,
        currentRole: 'Chief of EOD',
      })
    ).toBe(true);

    // Non-evaluation stage (e.g. ForIssuance) IS shown
    expect(
      shouldShowEvaluationAppInActivitiesFeed({
        application: regularForIssuance,
        evaluationState: createEvalState(),
        isEndorsementOnlyRole: true,
        currentRole: 'Regional Director',
      })
    ).toBe(true);

    // Legal sees Complaints & Requests in feed under both DirectToLegal and DirectToEvaluator
    expect(
      shouldShowEvaluationAppInActivitiesFeed({
        application: complaintSubmitted,
        evaluationState: createEvalState(),
        isEndorsementOnlyRole: true,
        currentRole: 'Legal',
        requestAndComplaintRouting: 'DirectToLegal',
      })
    ).toBe(true);

    expect(
      shouldShowEvaluationAppInActivitiesFeed({
        application: complaintSubmitted,
        evaluationState: createEvalState(),
        isEndorsementOnlyRole: true,
        currentRole: 'Legal',
        requestAndComplaintRouting: 'DirectToEvaluator',
      })
    ).toBe(true);
  });
});
