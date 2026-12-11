import {
  resolveUserIdentifiers,
  matchesUserIdentifier,
  isGenericOfficer,
  computeOfficerEvaluationState,
  resolveApplicantAuditHistory,
  getApprovingEvaluator,
  canEvaluatorEditAttachment,
} from "./officerEvaluationHelper";
import { ApplicationData, ApplicantItem } from "../../../types/application";

function createMockApplicant(overrides: Partial<ApplicantItem> = {}): ApplicantItem {
  return {
    id: overrides.id ?? "app-1",
    name: overrides.name ?? "Applicant Name",
    applicantType: overrides.applicantType ?? "Individual",
    status: overrides.status ?? "Complete",
    evaluationRemarks: overrides.evaluationRemarks,
    contactNumber: overrides.contactNumber ?? "09170000000",
    email: overrides.email ?? "applicant@example.com",
    address: overrides.address ?? "123 Main St",
    barangay: overrides.barangay ?? "Barangay 1",
    city: overrides.city ?? "Manila",
    province: overrides.province ?? "Metro Manila",
    zipCode: overrides.zipCode ?? "1000",
    ...overrides,
  };
}

function createMockApp(overrides: Partial<ApplicationData> = {}): ApplicationData {
  return {
    id: overrides.id ?? "app-101",
    referenceNumber: overrides.referenceNumber ?? "REF-101",
    applicationNumber: overrides.applicationNumber ?? "APP-101",
    applicant: overrides.applicant ?? "Acme Corp",
    applicantType: overrides.applicantType ?? "Company",
    permitTitle: overrides.permitTitle ?? "Radio Station License",
    category: overrides.category ?? "Licenses",
    status: overrides.status ?? "Evaluating",
    queueTab: overrides.queueTab ?? "pending",
    createdAt: overrides.createdAt ?? "2026-09-20T10:00:00Z",
    dateLabel: overrides.dateLabel ?? "Sep 20, 2026",
    assignedTo: overrides.assignedTo ?? "Engr. Maria Santos",
    evaluatingOfficer: overrides.evaluatingOfficer ?? "Engr. Maria Santos",
    applicationType: overrides.applicationType ?? "SINGLE",
    isBeingViewed: overrides.isBeingViewed ?? false,
    isUrgent: overrides.isUrgent ?? false,
    isPinned: overrides.isPinned ?? false,
    address: overrides.address ?? {
      barangay: "Barangay 1",
      city: "Manila",
      province: "Metro Manila",
      zipCode: "1000",
    },
    contactDetails: overrides.contactDetails ?? {
      contactNumber: "09170000000",
      email: "contact@example.com",
    },
    basicInfo: overrides.basicInfo ?? {
      lastName: "Santos",
      firstName: "Maria",
      middleName: "",
      extensionName: "",
      dob: "1990-01-01",
      placeOfBirth: "Manila",
      sex: "Female",
      weight: 55,
      height: 165,
      nationality: "Filipino",
      employmentStatus: "Employed",
      occupation: "Engineer",
    },
    applicationDetails: overrides.applicationDetails ?? {
      noOfYears: 1,
      permitCategory: "Radio",
      formType: "Standard",
      submittedAt: "2026-09-20T10:00:00Z",
    },
    requirements: overrides.requirements ?? [],
    forms: overrides.forms ?? [],
    soaItems: overrides.soaItems ?? [],
    totalAmountDue: overrides.totalAmountDue ?? 1500,
    dueDate: overrides.dueDate ?? "2026-10-20",
    payment: overrides.payment ?? {
      amountReceived: 0,
      method: "cash",
      orNumber: "",
      checkNumber: "",
      checkName: "",
    },
    correctionAuditTrail: overrides.correctionAuditTrail ?? [],
    history: overrides.history ?? [],
    note: overrides.note ?? "",
    ...overrides,
  };
}

describe("officerEvaluationHelper", () => {
  describe("resolveUserIdentifiers", () => {
    it("consolidates unique lowercased identifiers from user, clerkUser, and currentUserName", () => {
      const user = {
        id: "USR-001",
        email: "Officer.One@NTC.gov.ph",
        name: "Officer One",
        username: "officer1",
        firstName: "Officer",
        lastName: "One",
      };
      const clerkUser = {
        id: "user_2aBcDeFg",
        primaryEmailAddress: { emailAddress: "officer.one@ntc.gov.ph" },
        fullName: "Officer One",
        username: "officer1",
      };

      const ids = resolveUserIdentifiers(user, clerkUser, "Officer One");
      expect(ids).toContain("usr-001");
      expect(ids).toContain("user_2abcdefg");
      expect(ids).toContain("officer.one@ntc.gov.ph");
      expect(ids).toContain("officer one");
      expect(ids).toContain("officer1");
      expect(ids).toContain("officer");
      expect(ids).toContain("one");
    });

    it("handles null and undefined properties gracefully without throwing", () => {
      const ids = resolveUserIdentifiers(null, null, undefined);
      expect(ids).toEqual([]);
    });
  });

  describe("matchesUserIdentifier", () => {
    const identifiers = ["usr-001", "evaluator.jane@ntc.gov.ph", "jane doe"];

    it("matches exact identity case-insensitively", () => {
      expect(matchesUserIdentifier("USR-001", identifiers)).toBe(true);
      expect(matchesUserIdentifier("Jane Doe", identifiers)).toBe(true);
      expect(matchesUserIdentifier("EVALUATOR.JANE@NTC.GOV.PH", identifiers)).toBe(true);
    });

    it("matches substring identity", () => {
      expect(matchesUserIdentifier("Engr. Jane Doe (Evaluator)", identifiers)).toBe(true);
    });

    it("returns false for non-matching identities or empty inputs", () => {
      expect(matchesUserIdentifier("John Smith", identifiers)).toBe(false);
      expect(matchesUserIdentifier("", identifiers)).toBe(false);
      expect(matchesUserIdentifier(null, identifiers)).toBe(false);
      expect(matchesUserIdentifier(undefined, identifiers)).toBe(false);
    });
  });

  describe("isGenericOfficer", () => {
    it("returns true for generic placeholders or empty names", () => {
      expect(isGenericOfficer("")).toBe(true);
      expect(isGenericOfficer(null)).toBe(true);
      expect(isGenericOfficer(undefined)).toBe(true);
      expect(isGenericOfficer("unassigned")).toBe(true);
      expect(isGenericOfficer("Officer")).toBe(true);
      expect(isGenericOfficer("Authorized Officer")).toBe(true);
      expect(isGenericOfficer("Evaluating Officer")).toBe(true);
      expect(isGenericOfficer("NTC Officer")).toBe(true);
      expect(isGenericOfficer("Admin")).toBe(true);
      expect(isGenericOfficer("System Admin")).toBe(true);
      expect(isGenericOfficer("CHIEF, EOD")).toBe(true);
      expect(isGenericOfficer("Chief of EOD")).toBe(true);
      expect(isGenericOfficer("Regional Director")).toBe(true);
      expect(isGenericOfficer("National Capital Region", "National Capital Region")).toBe(true);
    });

    it("returns false for specific person names", () => {
      expect(isGenericOfficer("Engr. Maria Santos", "National Capital Region")).toBe(false);
      expect(isGenericOfficer("Juan Dela Cruz", "Region VII")).toBe(false);
    });
  });

  describe("computeOfficerEvaluationState", () => {
    const baseApp = createMockApp();

    it("detects when application is evaluated by current user", () => {
      const state = computeOfficerEvaluationState({
        application: baseApp,
        identifiers: ["maria santos", "engr. maria santos"],
      });

      expect(state.isEvaluating).toBe(true);
      expect(state.isEvaluatedByMe).toBe(true);
      expect(state.isEvaluatedByOther).toBe(false);
    });

    it("detects when application is evaluated by another officer", () => {
      const state = computeOfficerEvaluationState({
        application: baseApp,
        identifiers: ["john doe"],
      });

      expect(state.isEvaluating).toBe(true);
      expect(state.isEvaluatedByMe).toBe(false);
      expect(state.isEvaluatedByOther).toBe(true);
    });

    it("treats generic/unassigned evaluating officer as unclaimed so officer must take application first", () => {
      const genericApp = createMockApp({
        assignedTo: "Authorized Officer",
        evaluatingOfficer: "Authorized Officer",
      });

      const state = computeOfficerEvaluationState({
        application: genericApp,
        identifiers: ["john doe"],
      });

      expect(state.isEvaluating).toBe(true);
      expect(state.isStageUnclaimed).toBe(true);
      expect(state.isEvaluatedByMe).toBe(false);
      expect(state.isEvaluatedByOther).toBe(false);
    });

    it("handles endorsement states correctly for officers vs admins", () => {
      const endorsedApp = createMockApp({
        endorsedTo: "Engr. Juan Dela Cruz",
      });

      const nonAdminState = computeOfficerEvaluationState({
        application: endorsedApp,
        identifiers: ["maria santos"],
        isAdmin: false,
      });
      expect(nonAdminState.isEndorsed).toBe(true);
      expect(nonAdminState.isEndorsedToMe).toBe(false);
      expect(nonAdminState.isEndorsedAwayFromMe).toBe(true);

      const adminState = computeOfficerEvaluationState({
        application: endorsedApp,
        identifiers: ["admin user"],
        isAdmin: true,
      });
      expect(adminState.isEndorsedAwayFromMe).toBe(false);
    });

    describe("Concurrent access & stage authority locking scenarios", () => {
      const officerAIdentifiers = ["officer-a@ntc.gov.ph", "engr. alice santos", "alice santos"];
      const officerBIdentifiers = ["officer-b@ntc.gov.ph", "engr. bob reyes", "bob reyes"];
      const adminIdentifiers = ["admin@ntc.gov.ph", "system administrator"];

      it("allows both Officer A and Officer B to see an application as unclaimed in Submitted state", () => {
        const submittedApp = createMockApp({
          status: "Submitted",
          assignedTo: "Authorized Officer",
          evaluatingOfficer: "Authorized Officer",
        });

        const stateA = computeOfficerEvaluationState({
          application: submittedApp,
          identifiers: officerAIdentifiers,
          isAdmin: false,
        });

        const stateB = computeOfficerEvaluationState({
          application: submittedApp,
          identifiers: officerBIdentifiers,
          isAdmin: false,
        });

        expect(stateA.isStageUnclaimed).toBe(true);
        expect(stateA.isStageClaimedByMe).toBe(false);
        expect(stateA.isStageClaimedByOther).toBe(false);

        expect(stateB.isStageUnclaimed).toBe(true);
        expect(stateB.isStageClaimedByMe).toBe(false);
        expect(stateB.isStageClaimedByOther).toBe(false);
      });

      it("locks out Officer B when Officer A claims the Evaluating stage", () => {
        // Officer A claims the application
        const claimedApp = createMockApp({
          status: "Evaluating",
          assignedTo: "Engr. Alice Santos",
          evaluatingOfficer: "Engr. Alice Santos",
        });

        // Officer A's perspective
        const stateA = computeOfficerEvaluationState({
          application: claimedApp,
          identifiers: officerAIdentifiers,
          isAdmin: false,
        });
        expect(stateA.isStageClaimedByMe).toBe(true);
        expect(stateA.isStageClaimedByOther).toBe(false);
        expect(stateA.isStageUnclaimed).toBe(false);
        expect(stateA.currentStageOfficer).toBe("Engr. Alice Santos");

        // Officer B concurrently views the same application
        const stateB = computeOfficerEvaluationState({
          application: claimedApp,
          identifiers: officerBIdentifiers,
          isAdmin: false,
        });
        expect(stateB.isStageClaimedByMe).toBe(false);
        expect(stateB.isStageClaimedByOther).toBe(true);
        expect(stateB.isStageUnclaimed).toBe(false);
        expect(stateB.currentStageOfficer).toBe("Engr. Alice Santos");
      });

      it("enforces stage locking during ForAccountant review", () => {
        const accountantA = ["accountant.ann@ntc.gov.ph", "ann accountant"];
        const accountantB = ["accountant.ben@ntc.gov.ph", "ben accountant"];

        // Unclaimed accountant review
        const unclaimedAcctApp = createMockApp({
          status: "ForAccountant",
          accountingOfficer: undefined,
          assignedTo: "Authorized Officer",
        });
        const unAcctState = computeOfficerEvaluationState({
          application: unclaimedAcctApp,
          identifiers: accountantA,
        });
        expect(unAcctState.isStageUnclaimed).toBe(true);
        expect(unAcctState.isStageClaimedByMe).toBe(false);
        expect(unAcctState.isStageClaimedByOther).toBe(false);

        // Previous application where assignedTo holds the previous evaluator/admin, but accountingOfficer is unassigned
        const legacyForAccountantApp = createMockApp({
          status: "ForAccountant",
          accountingOfficer: undefined,
          assignedTo: "Admin User",
          evaluatingOfficer: "Admin User",
        });
        const legacyAdminState = computeOfficerEvaluationState({
          application: legacyForAccountantApp,
          identifiers: ["admin user", "admin@ntc.gov.ph"],
          isAdmin: true,
        });
        expect(legacyAdminState.isStageUnclaimed).toBe(true);
        expect(legacyAdminState.isStageClaimedByMe).toBe(false);
        expect(legacyAdminState.isStageClaimedByOther).toBe(false);

        // Accountant A claims it
        const claimedAcctApp = createMockApp({
          status: "ForAccountant",
          accountingOfficer: "Ann Accountant",
          assignedTo: "Ann Accountant",
        });

        const stateAcctA = computeOfficerEvaluationState({
          application: claimedAcctApp,
          identifiers: accountantA,
        });
        expect(stateAcctA.isStageClaimedByMe).toBe(true);
        expect(stateAcctA.isStageClaimedByOther).toBe(false);

        const stateAcctB = computeOfficerEvaluationState({
          application: claimedAcctApp,
          identifiers: accountantB,
        });
        expect(stateAcctB.isStageClaimedByMe).toBe(false);
        expect(stateAcctB.isStageClaimedByOther).toBe(true);
        expect(stateAcctB.currentStageOfficer).toBe("Ann Accountant");
      });

      it("marks Returned status as claimed by its designated evaluating officer", () => {
        const returnedApp = createMockApp({
          status: "Returned",
          assignedTo: "Engr. Maria Santos",
          evaluatingOfficer: "Engr. Maria Santos",
        });

        const stateMaria = computeOfficerEvaluationState({
          application: returnedApp,
          identifiers: ["engr. maria santos", "maria santos"],
        });

        expect(stateMaria.isStageUnclaimed).toBe(false);
        expect(stateMaria.isStageClaimedByMe).toBe(true);
        expect(stateMaria.isStageClaimedByOther).toBe(false);

        const stateOther = computeOfficerEvaluationState({
          application: returnedApp,
          identifiers: ["engr. bob reyes", "bob reyes"],
        });

        expect(stateOther.isStageUnclaimed).toBe(false);
        expect(stateOther.isStageClaimedByMe).toBe(false);
        expect(stateOther.isStageClaimedByOther).toBe(true);
      });

      it("enforces stage locking during PendingPayment / Cashier review", () => {
        const cashierA = ["cashier.cathy@ntc.gov.ph", "cathy cashier"];
        const cashierB = ["cashier.dan@ntc.gov.ph", "dan cashier"];

        const claimedCashierApp = createMockApp({
          status: "PendingPayment",
          cashierOfficer: "Cathy Cashier",
          assignedTo: "Cathy Cashier",
        });

        const stateCashierA = computeOfficerEvaluationState({
          application: claimedCashierApp,
          identifiers: cashierA,
        });
        expect(stateCashierA.isStageClaimedByMe).toBe(true);
        expect(stateCashierA.isStageClaimedByOther).toBe(false);

        const stateCashierB = computeOfficerEvaluationState({
          application: claimedCashierApp,
          identifiers: cashierB,
        });
        expect(stateCashierB.isStageClaimedByMe).toBe(false);
        expect(stateCashierB.isStageClaimedByOther).toBe(true);
        expect(stateCashierB.currentStageOfficer).toBe("Cathy Cashier");
      });

      it("enforces stage locking during ForIssuance / Releasing stage", () => {
        const issuerA = ["issuer.irene@ntc.gov.ph", "irene issuer"];
        const issuerB = ["issuer.ian@ntc.gov.ph", "ian issuer"];

        const claimedIssuanceApp = createMockApp({
          status: "ForIssuance",
          issuingOfficer: "Irene Issuer",
          assignedTo: "Irene Issuer",
        });

        const stateIssuerA = computeOfficerEvaluationState({
          application: claimedIssuanceApp,
          identifiers: issuerA,
        });
        expect(stateIssuerA.isStageClaimedByMe).toBe(true);
        expect(stateIssuerA.isStageClaimedByOther).toBe(false);

        const stateIssuerB = computeOfficerEvaluationState({
          application: claimedIssuanceApp,
          identifiers: issuerB,
        });
        expect(stateIssuerB.isStageClaimedByMe).toBe(false);
        expect(stateIssuerB.isStageClaimedByOther).toBe(true);
        expect(stateIssuerB.currentStageOfficer).toBe("Irene Issuer");
      });

      it("recognizes stage locks held by other officers until claimed", () => {
        const lockedApp = createMockApp({
          status: "Evaluating",
          assignedTo: "Engr. Alice Santos",
          evaluatingOfficer: "Engr. Alice Santos",
        });

        const adminState = computeOfficerEvaluationState({
          application: lockedApp,
          identifiers: adminIdentifiers,
          isAdmin: true,
        });

        expect(adminState.isStageClaimedByMe).toBe(false);
        expect(adminState.isStageClaimedByOther).toBe(true);
      });

      it("returns application to unclaimed state if officer releases authority back to queue", () => {
        const releasedApp = createMockApp({
          status: "Evaluating",
          assignedTo: "Authorized Officer",
          evaluatingOfficer: "Authorized Officer",
        });

        const stateA = computeOfficerEvaluationState({
          application: releasedApp,
          identifiers: officerAIdentifiers,
          isAdmin: false,
        });

        expect(stateA.isStageUnclaimed).toBe(true);
        expect(stateA.isStageClaimedByMe).toBe(false);
        expect(stateA.isStageClaimedByOther).toBe(false);
      });

      it("returns application to unclaimed state if Accountant releases authority back to queue", () => {
        const releasedApp = createMockApp({
          status: "ForAccountant",
          assignedTo: "NTC Central Office",
          accountingOfficer: undefined,
          history: [
            {
              id: "h1",
              action: "Financial Review Released",
              staff: "Ann Accountant",
              role: "Accountant",
              timestamp: "Sep 21, 2026",
            },
          ],
        });

        const state = computeOfficerEvaluationState({
          application: releasedApp,
          identifiers: ["ann accountant", "accountant@ntc.gov.ph"],
          isAdmin: false,
        });

        expect(state.isStageUnclaimed).toBe(true);
        expect(state.isStageClaimedByMe).toBe(false);
        expect(state.isStageClaimedByOther).toBe(false);
      });

      it("returns application to unclaimed state if Cashier releases authority back to queue", () => {
        const releasedApp = createMockApp({
          status: "PendingPayment",
          assignedTo: "NTC Central Office",
          cashierOfficer: undefined,
          history: [
            {
              id: "h1",
              action: "Payment Verification Released",
              staff: "Carlos Cashier",
              role: "Cashier",
              timestamp: "Sep 21, 2026",
            },
          ],
        });

        const state = computeOfficerEvaluationState({
          application: releasedApp,
          identifiers: ["carlos cashier", "cashier@ntc.gov.ph"],
          isAdmin: false,
        });

        expect(state.isStageUnclaimed).toBe(true);
        expect(state.isStageClaimedByMe).toBe(false);
        expect(state.isStageClaimedByOther).toBe(false);
      });
    });
  });

  describe("resolveApplicantAuditHistory", () => {
    it("returns full application history for single applications", () => {
      const app = createMockApp({
        id: "app-single",
        referenceNumber: "REF-S-1",
        permitTitle: "RROC Certificate",
        status: "Submitted",
        applicant: "Alice Wonderland",
        applicantType: "Individual",
        category: "Certificates",
        totalAmountDue: 300,
        createdAt: "2026-09-21T08:00:00Z",
        history: [
          {
            id: "hist-1",
            action: "Application Submitted",
            staff: "Alice Wonderland",
            role: "Applicant",
            timestamp: "Sep 21, 2026",
          },
        ],
      });

      const history = resolveApplicantAuditHistory(
        app,
        createMockApplicant({
          id: "applicant-1",
          name: "Alice Wonderland",
          applicantType: "Individual",
          status: "Complete",
        })
      );

      expect(history.length).toBe(1);
      expect(history[0]?.action).toBe("Application Submitted");
    });

    it("generates structured audit entries for bulk applications with evaluation verdicts", () => {
      const candidateOne = createMockApplicant({
        id: "app-1",
        name: "Candidate One",
        applicantType: "Individual",
        status: "Incomplete",
        evaluationRemarks: "Missing 2x2 Photo",
      });
      const candidateTwo = createMockApplicant({
        id: "app-2",
        name: "Candidate Two",
        applicantType: "Individual",
        status: "Complete",
      });

      const app = createMockApp({
        id: "app-bulk",
        referenceNumber: "REF-B-1",
        permitTitle: "Bulk Operator Exam",
        status: "Evaluating",
        applicationType: "BULK",
        applicant: "Telecom Training Center",
        applicantType: "Company",
        category: "Exams",
        totalAmountDue: 3000,
        createdAt: "2026-09-22T09:00:00Z",
        applicantsList: [candidateOne, candidateTwo],
      });

      const history = resolveApplicantAuditHistory(app, candidateOne);

      expect(history.length).toBeGreaterThanOrEqual(2);
      expect(history[0]?.action).toContain("Candidate One");
      expect(history[1]?.status).toBe("Incomplete");
      expect(history[1]?.remarks).toBe("Missing 2x2 Photo");
    });
  });

  describe("getApprovingEvaluator", () => {
    it("resolves evaluating officer from handoff to accountant history entry", () => {
      const app = createMockApp({
        status: "ForIssuance",
        history: [
          {
            id: "h-1",
            action: "Application Submitted",
            staff: "Client Applicant",
            timestamp: "2026-09-20T10:00:00Z",
          },
          {
            id: "h-2",
            action: "Forwarded to Accountant",
            staff: "Engr. Roberto Cruz",
            role: "Evaluating Officer",
            status: "ForAccountant",
            timestamp: "2026-09-21T11:00:00Z",
          },
          {
            id: "h-3",
            action: "SOA Approved",
            staff: "Accountant Jane",
            role: "Accountant",
            status: "PendingPayment",
            timestamp: "2026-09-21T14:00:00Z",
          },
          {
            id: "h-4",
            action: "Payment Verified (OR-12345)",
            staff: "Cashier Bob",
            role: "Cashier",
            status: "ForIssuance",
            timestamp: "2026-09-22T09:00:00Z",
          },
        ],
      });

      const evaluator = getApprovingEvaluator(app);
      expect(evaluator).toBe("Engr. Roberto Cruz");
    });

    it("falls back to evaluatingOfficer field if not found in history", () => {
      const app = createMockApp({
        status: "ForIssuance",
        evaluatingOfficer: "Engr. Maria Santos",
        history: [],
      });

      const evaluator = getApprovingEvaluator(app);
      expect(evaluator).toBe("Engr. Maria Santos");
    });

    it("returns null when no specific evaluating officer exists or name is generic", () => {
      const app = createMockApp({
        status: "Submitted",
        evaluatingOfficer: "Authorized Officer",
        office: "National Capital Region",
        history: [],
      });

      const evaluator = getApprovingEvaluator(app);
      expect(evaluator).toBeNull();
    });

    it("correctly ignores downstream Accountant return entries and resolves the original evaluating officer", () => {
      const app = createMockApp({
        status: "Evaluating",
        evaluatingOfficer: "Engr. Maria Santos",
        history: [
          {
            id: "h-1",
            action: "Application Submitted",
            staff: "Applicant Name",
            role: "Filing Submitter",
            status: "Submitted",
            timestamp: "Sep 20, 2026, 10:00 AM",
          },
          {
            id: "h-2",
            action: "Evaluation Started by Engr. Maria Santos",
            staff: "Engr. Maria Santos",
            role: "Evaluating Officer",
            status: "Evaluating",
            timestamp: "Sep 20, 2026, 10:30 AM",
          },
          {
            id: "h-3",
            action: "Approved & Forwarded to Accountant",
            staff: "Engr. Maria Santos",
            role: "Evaluating Officer",
            status: "ForAccountant",
            timestamp: "Sep 20, 2026, 11:00 AM",
          },
          {
            id: "h-4",
            action: "SOA Returned to Evaluator",
            staff: "John Accountant",
            role: "Accountant",
            status: "Evaluating",
            remarks: "Returned by Accountant to Evaluator: Fee mismatch",
            timestamp: "Sep 20, 2026, 11:30 AM",
          },
        ],
      });

      const evaluator = getApprovingEvaluator(app);
      expect(evaluator).toBe("Engr. Maria Santos");

      // Verify that when Maria Santos logs in, evaluation is claimed by her and unblocked
      const mariaState = computeOfficerEvaluationState({
        application: app,
        identifiers: ["engr. maria santos", "maria santos", "maria.santos@ntc.gov.ph"],
        isAdmin: false,
      });
      expect(mariaState.isEvaluatedByMe).toBe(true);
      expect(mariaState.isEvaluatedByOther).toBe(false);

      // Verify that when John Accountant views it, it is claimed by other
      const acctState = computeOfficerEvaluationState({
        application: app,
        identifiers: ["john accountant", "john.accountant@ntc.gov.ph"],
        isAdmin: false,
      });
      expect(acctState.isEvaluatedByMe).toBe(false);
      expect(acctState.isEvaluatedByOther).toBe(true);
    });
  });

  describe("Officer Return Workflow & Mandatory Reason Validation", () => {
    it("strictly requires at least 5 characters for a return notice", () => {
      const isValidReason = (reason?: string | null): boolean => {
        if (!reason || typeof reason !== "string") return false;
        return reason.trim().length >= 5;
      };

      expect(isValidReason(null)).toBe(false);
      expect(isValidReason("")).toBe(false);
      expect(isValidReason("   ")).toBe(false);
      expect(isValidReason("bad")).toBe(false);
      expect(isValidReason("1234")).toBe(false);
      expect(isValidReason("12345")).toBe(true);
      expect(isValidReason("Missing photo attachment and unclear proof of billing.")).toBe(true);
    });

    it("allows Evaluator to return an application in Submitted status with notice", () => {
      const isReturnPermitted = (params: {
        status: string;
        isStageClaimedByMe: boolean;
        isStageUnclaimed: boolean;
        isEndorsedAway: boolean;
        isStageClaimedByOther: boolean;
        role: string;
      }): boolean => {
        const { status, isStageClaimedByMe, isStageUnclaimed, isEndorsedAway, isStageClaimedByOther, role } = params;
        if (isEndorsedAway || isStageClaimedByOther) return false;
        const isSubmitted = status.toLowerCase() === "submitted";
        const isEvaluating = status.toLowerCase() === "evaluating";
        const isEvaluator = role === "Evaluator" || role === "Admin" || role === "Chief";
        return (isSubmitted || isEvaluating) && (isStageClaimedByMe || isStageUnclaimed || isEvaluator);
      };

      expect(isReturnPermitted({
        status: "Submitted",
        isStageClaimedByMe: false,
        isStageUnclaimed: true,
        isEndorsedAway: false,
        isStageClaimedByOther: false,
        role: "Evaluator",
      })).toBe(true);

      expect(isReturnPermitted({
        status: "Submitted",
        isStageClaimedByMe: false,
        isStageUnclaimed: false,
        isEndorsedAway: true,
        isStageClaimedByOther: false,
        role: "Evaluator",
      })).toBe(false);
    });

    it("correctly evaluates evaluation state when application status is Returned", () => {
      const app = createMockApp({
        status: "Returned",
        evaluatingOfficer: "Engr. Carlos Santos",
        assignedTo: "Engr. Carlos Santos",
        office: "National Capital Region",
        history: [
          {
            id: "h-1",
            action: "Evaluation Started by Engr. Carlos Santos",
            staff: "Engr. Carlos Santos",
            role: "Evaluating Officer",
            status: "Evaluating",
            timestamp: "Sep 20, 2026, 10:30 AM",
          },
          {
            id: "h-2",
            action: "Approved & Forwarded to Accountant",
            staff: "Engr. Carlos Santos",
            role: "Evaluating Officer",
            status: "ForAccountant",
            timestamp: "Sep 20, 2026, 11:00 AM",
          },
          {
            id: "h-3",
            action: "SOA Returned to Evaluator",
            staff: "Accountant Jane",
            role: "Accountant",
            status: "Returned",
            remarks: "Returned by Accountant to Evaluator: Fee calculation check",
            timestamp: "Sep 20, 2026, 11:30 AM",
          },
        ],
      });

      // 1. Carlos Santos (original evaluator) views the returned application -> claimed and unlocked
      const carlosState = computeOfficerEvaluationState({
        application: app,
        identifiers: ["engr. carlos santos", "carlos santos", "carlos@ntc.gov.ph"],
        isAdmin: false,
      });
      expect(carlosState.isEvaluatedByMe).toBe(true);
      expect(carlosState.isEvaluatedByOther).toBe(false);
      expect(carlosState.isStageClaimedByMe).toBe(true);
      expect(carlosState.isStageClaimedByOther).toBe(false);

      // 2. Another evaluator (e.g. Maria) views the returned application -> designated to Carlos, not Maria
      const mariaState = computeOfficerEvaluationState({
        application: app,
        identifiers: ["engr. maria santos", "maria santos", "maria@ntc.gov.ph"],
        isAdmin: false,
      });
      expect(mariaState.isEvaluatedByMe).toBe(false);
      expect(mariaState.isEvaluatedByOther).toBe(true);
      expect(mariaState.isStageClaimedByMe).toBe(false);
      expect(mariaState.isStageClaimedByOther).toBe(true);

      // 3. Admin views the returned application -> designated to Carlos until Admin claims/takes it
      const adminState = computeOfficerEvaluationState({
        application: app,
        identifiers: ["admin", "admin@ntc.gov.ph"],
        isAdmin: true,
      });
      expect(adminState.isEvaluatedByMe).toBe(false);
      expect(adminState.isEvaluatedByOther).toBe(true);
      expect(adminState.isStageClaimedByMe).toBe(false);
      expect(adminState.isStageClaimedByOther).toBe(true);
    });
  });

  describe("canEvaluatorEditAttachment", () => {
    it("allows the active evaluating officer who claimed the application during Evaluating or Returned stage", () => {
      const app = createMockApp({
        status: "Evaluating",
        evaluatingOfficer: "Engr. Maria Santos",
        assignedTo: "Engr. Maria Santos",
        queueTab: "pending",
      });
      const evaluationState = computeOfficerEvaluationState({
        application: app,
        identifiers: ["engr. maria santos", "maria@ntc.gov.ph"],
      });

      expect(
        canEvaluatorEditAttachment({
          application: app,
          evaluationState,
          currentRole: "Evaluator",
          canEvaluateApplication: true,
        })
      ).toBe(true);
    });

    it("denies spectator evaluators viewing an application claimed by another evaluator", () => {
      const app = createMockApp({
        status: "Evaluating",
        evaluatingOfficer: "Engr. Maria Santos",
        assignedTo: "Engr. Maria Santos",
        queueTab: "pending",
      });
      const spectatorState = computeOfficerEvaluationState({
        application: app,
        identifiers: ["engr. juan dela cruz", "juan@ntc.gov.ph"],
      });

      expect(
        canEvaluatorEditAttachment({
          application: app,
          evaluationState: spectatorState,
          currentRole: "Evaluator",
          canEvaluateApplication: true,
        })
      ).toBe(false);
    });

    it("denies evaluators viewing an unclaimed Submitted or Evaluating application before claiming", () => {
      const submittedApp = createMockApp({
        status: "Submitted",
        evaluatingOfficer: "",
        assignedTo: "Unassigned",
        queueTab: "pending",
      });
      const submittedState = computeOfficerEvaluationState({
        application: submittedApp,
        identifiers: ["engr. maria santos"],
      });

      expect(
        canEvaluatorEditAttachment({
          application: submittedApp,
          evaluationState: submittedState,
          currentRole: "Evaluator",
          canEvaluateApplication: true,
        })
      ).toBe(false);

      const unclaimedEvaluatingApp = createMockApp({
        status: "Evaluating",
        evaluatingOfficer: "Authorized Officer",
        assignedTo: "Authorized Officer",
        queueTab: "pending",
      });
      const unclaimedEvalState = computeOfficerEvaluationState({
        application: unclaimedEvaluatingApp,
        identifiers: ["engr. maria santos"],
      });

      expect(
        canEvaluatorEditAttachment({
          application: unclaimedEvaluatingApp,
          evaluationState: unclaimedEvalState,
          currentRole: "Evaluator",
          canEvaluateApplication: true,
        })
      ).toBe(false);
    });

    it("denies evaluators when application is in Returned status or released back to queue without being re-taken", () => {
      const returnedApp = createMockApp({
        status: "Returned",
        evaluatingOfficer: "Engr. Maria Santos",
        assignedTo: "Engr. Maria Santos",
        queueTab: "pending",
      });
      const returnedState = computeOfficerEvaluationState({
        application: returnedApp,
        identifiers: ["engr. maria santos"],
      });

      expect(
        canEvaluatorEditAttachment({
          application: returnedApp,
          evaluationState: returnedState,
          currentRole: "Evaluator",
          canEvaluateApplication: true,
        })
      ).toBe(false);

      const releasedApp = createMockApp({
        status: "Evaluating",
        evaluatingOfficer: "Engr. Maria Santos",
        assignedTo: "Engr. Maria Santos",
        queueTab: "pending",
        history: [
          {
            id: "h-1",
            action: "Evaluation Started",
            staff: "Engr. Maria Santos",
            role: "Evaluating Officer",
            status: "Evaluating",
            timestamp: "Sep 20, 2026, 10:00 AM",
          },
          {
            id: "h-2",
            action: "Evaluation Released",
            staff: "Engr. Maria Santos",
            role: "Evaluating Officer",
            status: "Submitted",
            remarks: "Evaluation released by Engr. Maria Santos. Returned to queue.",
            timestamp: "Sep 20, 2026, 10:15 AM",
          },
        ],
      });
      const releasedState = computeOfficerEvaluationState({
        application: releasedApp,
        identifiers: ["engr. maria santos"],
      });

      expect(
        canEvaluatorEditAttachment({
          application: releasedApp,
          evaluationState: releasedState,
          currentRole: "Evaluator",
          canEvaluateApplication: true,
        })
      ).toBe(false);
    });

    it("does not allow a different evaluator sharing a surname or generic 'User' / 'Evaluator' token to edit or crop without taking the application", () => {
      const appClaimedByCarlos = createMockApp({
        status: "Evaluating",
        evaluatingOfficer: "Engr. Carlos Santos",
        assignedTo: "Engr. Carlos Santos",
        queueTab: "pending",
      });
      const mariaIdentifiers = resolveUserIdentifiers(
        {
          id: "usr-maria",
          name: "Maria Santos",
          firstName: "Maria",
          lastName: "Santos",
          email: "maria.santos@ntc.gov.ph",
        },
        null
      );
      const mariaState = computeOfficerEvaluationState({
        application: appClaimedByCarlos,
        identifiers: mariaIdentifiers,
      });

      expect(mariaState.isEvaluatedByMe).toBe(false);
      expect(mariaState.isStageClaimedByMe).toBe(false);
      expect(mariaState.isStageClaimedByOther).toBe(true);
      expect(
        canEvaluatorEditAttachment({
          application: appClaimedByCarlos,
          evaluationState: mariaState,
          currentRole: "Evaluator",
          canEvaluateApplication: true,
        })
      ).toBe(false);
    });

    it("denies Accountant and Cashier roles from rotating or cropping attachments in any stage", () => {
      const appForAccountant = createMockApp({
        status: "ForAccountant",
        accountingOfficer: "Accountant Jane",
        assignedTo: "Accountant Jane",
        queueTab: "pending",
      });
      const accountantState = computeOfficerEvaluationState({
        application: appForAccountant,
        identifiers: ["accountant jane"],
      });

      expect(
        canEvaluatorEditAttachment({
          application: appForAccountant,
          evaluationState: accountantState,
          currentRole: "Accountant",
          canEvaluateApplication: false,
        })
      ).toBe(false);

      const appForCashier = createMockApp({
        status: "PendingPayment",
        cashierOfficer: "Cashier Bob",
        assignedTo: "Cashier Bob",
        queueTab: "pending",
      });
      const cashierState = computeOfficerEvaluationState({
        application: appForCashier,
        identifiers: ["cashier bob"],
      });

      expect(
        canEvaluatorEditAttachment({
          application: appForCashier,
          evaluationState: cashierState,
          currentRole: "Cashier",
          canEvaluateApplication: false,
        })
      ).toBe(false);
    });

    it("denies editing when application is in history tab or already forwarded past evaluation", () => {
      const historyApp = createMockApp({
        status: "Evaluating",
        evaluatingOfficer: "Engr. Maria Santos",
        assignedTo: "Engr. Maria Santos",
        queueTab: "history",
      });
      const historyState = computeOfficerEvaluationState({
        application: historyApp,
        identifiers: ["engr. maria santos"],
      });

      expect(
        canEvaluatorEditAttachment({
          application: historyApp,
          evaluationState: historyState,
          currentRole: "Evaluator",
          canEvaluateApplication: true,
        })
      ).toBe(false);
    });

    it("retains evaluator ownership when an evaluator returns an application to client and client resubmits (Evaluating)", () => {
      const resubmittedApp = createMockApp({
        status: "Evaluating",
        evaluatingOfficer: "Engr. Maria Santos",
        assignedTo: "Engr. Maria Santos",
        queueTab: "pending",
        history: [
          {
            id: "h-1",
            action: "Evaluation Started",
            staff: "Engr. Maria Santos",
            role: "Evaluator",
            status: "Evaluating",
            timestamp: "Sep 20, 2026, 10:00 AM",
          },
          {
            id: "h-2",
            action: "Returned with Notice",
            staff: "Engr. Maria Santos",
            role: "Evaluator",
            status: "Returned",
            remarks: "Notice of Discrepancy: Please update blurry ID.",
            timestamp: "Sep 20, 2026, 10:15 AM",
          },
          {
            id: "h-3",
            action: "Application resubmitted by applicant",
            staff: "Juan Dela Cruz",
            role: "Applicant",
            status: "Evaluating",
            remarks: "Application updated and resubmitted by applicant.",
            timestamp: "Sep 20, 2026, 10:30 AM",
          },
        ],
      });

      const mariaState = computeOfficerEvaluationState({
        application: resubmittedApp,
        identifiers: ["engr. maria santos", "maria santos"],
      });

      expect(mariaState.isEvaluating).toBe(true);
      expect(mariaState.isEvaluatedByMe).toBe(true);
      expect(mariaState.isStageClaimedByMe).toBe(true);
      expect(mariaState.isStageUnclaimed).toBe(false);
      expect(mariaState.isStageClaimedByOther).toBe(false);

      const otherEvaluatorState = computeOfficerEvaluationState({
        application: resubmittedApp,
        identifiers: ["engr. bob reyes", "bob reyes"],
      });

      expect(otherEvaluatorState.isEvaluatedByMe).toBe(false);
      expect(otherEvaluatorState.isStageClaimedByMe).toBe(false);
      expect(otherEvaluatorState.isStageClaimedByOther).toBe(true);
    });

    it("prevents self-lockout when Clerk display name differs from DB full name by matching authoritative evaluatingOfficerId", () => {
      const evaluatorGuid = "11111111-2222-3333-4444-555555555555";
      const otherGuid = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";

      const app = createMockApp({
        status: "Evaluating",
        evaluatingOfficer: "Juan Santos Dela Cruz Jr.",
        evaluatingOfficerId: evaluatorGuid,
        assignedTo: "Juan Santos Dela Cruz Jr.",
      });

      // Clerk profile only has email (no firstName/lastName), while backend userId is the DB GUID
      const sameEvaluatorIdentifiers = resolveUserIdentifiers(
        { id: evaluatorGuid, email: "juan@ntc.gov.ph", name: "juan@ntc.gov.ph" },
        { id: "user_clerk_juan", primaryEmailAddress: { emailAddress: "juan@ntc.gov.ph" }, fullName: null }
      );

      const sameState = computeOfficerEvaluationState({
        application: app,
        identifiers: sameEvaluatorIdentifiers,
      });

      expect(sameState.isEvaluatedByMe).toBe(true);
      expect(sameState.isEvaluatedByOther).toBe(false);
      expect(sameState.isStageClaimedByMe).toBe(true);
      expect(sameState.isStageClaimedByOther).toBe(false);

      // Different evaluator with a different DB GUID must remain locked out even with identical display name
      const differentEvaluatorIdentifiers = resolveUserIdentifiers(
        { id: otherGuid, email: "other@ntc.gov.ph", name: "Juan Santos Dela Cruz Jr." },
        { id: "user_clerk_other", fullName: "Juan Santos Dela Cruz Jr." }
      );

      const differentState = computeOfficerEvaluationState({
        application: app,
        identifiers: differentEvaluatorIdentifiers,
      });

      expect(differentState.isEvaluatedByMe).toBe(false);
      expect(differentState.isEvaluatedByOther).toBe(true);
      expect(differentState.isStageClaimedByMe).toBe(false);
      expect(differentState.isStageClaimedByOther).toBe(true);
    });

    it("matches multi-word names when DB full name includes middle name/initial/suffix while blocking surname-only collisions", () => {
      const app = createMockApp({
        status: "Evaluating",
        evaluatingOfficer: "Engr. Juan Santos Dela Cruz Jr.",
        assignedTo: "Engr. Juan Santos Dela Cruz Jr.",
      });

      const clerkNoMiddleIds = resolveUserIdentifiers(
        { id: "user_clerk_1", name: "Juan Dela Cruz", firstName: "Juan", lastName: "Dela Cruz" },
        { id: "user_clerk_1", fullName: "Juan Dela Cruz" }
      );
      const sameNameState = computeOfficerEvaluationState({
        application: app,
        identifiers: clerkNoMiddleIds,
      });
      expect(sameNameState.isEvaluatedByMe).toBe(true);
      expect(sameNameState.isEvaluatedByOther).toBe(false);
      expect(sameNameState.isStageClaimedByMe).toBe(true);

      // Different officer sharing surname must NOT match
      const differentOfficerIds = resolveUserIdentifiers(
        { id: "user_clerk_2", name: "Maria Dela Cruz", firstName: "Maria", lastName: "Dela Cruz" },
        { id: "user_clerk_2", fullName: "Maria Dela Cruz" }
      );
      const differentNameState = computeOfficerEvaluationState({
        application: app,
        identifiers: differentOfficerIds,
      });
      expect(differentNameState.isEvaluatedByMe).toBe(false);
      expect(differentNameState.isEvaluatedByOther).toBe(true);
      expect(differentNameState.isStageClaimedByOther).toBe(true);
    });

    it("supports authoritative User ID matching across Accountant, Cashier, and Issuing stages", () => {
      const accountantGuid = "22222222-2222-2222-2222-222222222222";
      const cashierGuid = "33333333-3333-3333-3333-333333333333";
      const issuingGuid = "44444444-4444-4444-4444-444444444444";

      const accApp = createMockApp({
        status: "ForAccountant",
        accountingOfficer: "Maria Luisa Santos",
        accountingOfficerId: accountantGuid,
        history: [
          {
            id: "h-acc",
            action: "Financial Review Started",
            staff: "Maria Luisa Santos",
            role: "Accountant",
            status: "ForAccountant",
            timestamp: "Sep 20, 2026, 11:00 AM",
          },
        ],
      });
      const accState = computeOfficerEvaluationState({
        application: accApp,
        identifiers: resolveUserIdentifiers({ id: accountantGuid, email: "acc@ntc.gov.ph" }),
      });
      expect(accState.isStageClaimedByMe).toBe(true);
      expect(accState.isStageClaimedByOther).toBe(false);

      const cashierApp = createMockApp({
        status: "PendingPayment",
        cashierOfficer: "Carlos Miguel Reyes",
        cashierOfficerId: cashierGuid,
        history: [
          {
            id: "h-cash",
            action: "Payment Verification Started",
            staff: "Carlos Miguel Reyes",
            role: "Cashier",
            status: "PendingPayment",
            timestamp: "Sep 20, 2026, 12:00 PM",
          },
        ],
      });
      const cashierState = computeOfficerEvaluationState({
        application: cashierApp,
        identifiers: resolveUserIdentifiers({ id: cashierGuid, email: "cashier@ntc.gov.ph" }),
      });
      expect(cashierState.isStageClaimedByMe).toBe(true);
      expect(cashierState.isStageClaimedByOther).toBe(false);

      const issuingApp = createMockApp({
        status: "ForIssuance",
        issuingOfficer: "Elena Grace Navarro",
        issuingOfficerId: issuingGuid,
      });
      const issuingState = computeOfficerEvaluationState({
        application: issuingApp,
        identifiers: resolveUserIdentifiers({ id: issuingGuid, email: "issuer@ntc.gov.ph" }),
      });
      expect(issuingState.isStageClaimedByMe).toBe(true);
      expect(issuingState.isStageClaimedByOther).toBe(false);
    });
  });
});
