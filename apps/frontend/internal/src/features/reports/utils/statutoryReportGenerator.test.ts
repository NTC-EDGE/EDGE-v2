import {
  STATUTORY_REPORTS_LIST,
  countExpandedMisTransactions,
  expandMisTransactions,
  filterApplicationsForStatutoryReport,
  generateStatutoryCsv,
  generateStatutoryPrintableHtml,
  resolveApplicationSummaryRow,
  resolveEvaluatorName,
} from './statutoryReportGenerator';
import { ApplicationSummaryDto, TenantTransactionDto, FeedbackDto, OfficialReceiptDto } from '@edge/api';

describe('statutoryReportGenerator', () => {
  const sampleApps: ApplicationSummaryDto[] = [
    {
      id: 'app-1',
      applicationNumber: 'APP-2026-001',
      referenceNumber: 'REF-001',
      status: 'Approved',
      submissionMode: 'Online',
      office: 'NCR Regional Office',
      remarks: 'All requirements complete',
      isGuest: false,
      isPinned: false,
      isArchived: false,
      createdAt: '2026-03-10T08:00:00Z',
      serviceName: 'Radio Station Permit',
      serviceCategory: 'Permits',
      filingUser: {
        id: 'u-1',
        name: 'Juan Dela Cruz',
        email: 'juan@test.ph',
        accountType: 'Individual',
      },
      services: [],
      applicants: [],
    },
    {
      id: 'app-2',
      applicationNumber: 'APP-2026-002',
      status: 'Returned',
      submissionMode: 'Online',
      createdAt: '2026-03-12T08:00:00Z',
      serviceName: 'Ship Station License',
      serviceCategory: 'Licenses',
      filingUser: {
        id: 'u-2',
        name: 'Maritime Fleet Inc',
        email: 'fleet@marine.ph',
        accountType: 'Corporate',
      },
      services: [],
      applicants: [],
    },
  ];

  const sampleTx: TenantTransactionDto[] = [
    {
      id: 'tx-1',
      refNo: 'OR-2026-0001',
      applicantName: 'Juan Dela Cruz',
      serviceType: 'Radio Station Permit Fee',
      amount: 4500,
      paymentStatus: 'Paid',
      date: '2026-03-10T09:00:00Z',
    },
  ];

  const sampleFeedback: FeedbackDto[] = [
    {
      id: 'fb-1',
      senderName: 'Juan Dela Cruz',
      senderEmail: 'juan@test.ph',
      subject: 'Prompt Permit Processing',
      message: 'Processing was done within 24 hours.',
      rating: 5,
      status: 'Reviewed',
      isAnonymous: false,
      createdAt: '2026-03-11T10:00:00Z',
    },
  ];

  it('should have 11 official tenant statutory reports metadata including ARTA-CSM-EXT', () => {
    expect(STATUTORY_REPORTS_LIST).toHaveLength(11);
    const codes = STATUTORY_REPORTS_LIST.map((r) => r.code);
    expect(codes).toContain('NTC-MIS-OPS');
    expect(codes).toContain('NTC-COA-APP26-M');
    expect(codes).toContain('NTC-COA-APP26-D');
    expect(codes).toContain('NTC-BIR-DST-01');
    expect(codes).toContain('NTC-BTR-INC-01');
    expect(codes).toContain('NTC-APP-SUM-EVAL');
    expect(codes).toContain('NTC-APP-SUM-SVC');
    expect(codes).toContain('NTC-APP-SUM-ENT');
    expect(codes).toContain('NTC-APP-VOL-01');
    expect(codes).toContain('NTC-EXAM-MST-01');
    expect(codes).toContain('ARTA-CSM-EXT');
  });

  describe('generateStatutoryCsv', () => {
    it('should generate CSV with statutory headers for NTC-BAR-1', () => {
      const result = generateStatutoryCsv(
        'NTC-BAR-1',
        'NTC Region VII (Central Visayas)',
        'Q1 2026',
        sampleApps,
        sampleTx,
        sampleFeedback
      );

      expect(result.filename).toContain('NTC_BAR_No1');
      expect(result.content).toContain('MFO / Service Category');
      expect(result.content).toContain('APP-2026-001');
      expect(result.content).toContain('Radio Station Permit');
    });

    it('should generate COA Appendix 26 Monthly CSV for NTC-COA-APP26-M', () => {
      const result = generateStatutoryCsv(
        'NTC-COA-APP26-M',
        'NTC Region VII (Central Visayas)',
        'September 2026',
        sampleApps,
        sampleTx,
        sampleFeedback,
        { startDate: '2026-09-01', endDate: '2026-09-30' }
      );

      expect(result.filename).toContain('Appendix26_Monthly');
      expect(result.content).toContain('Entity Name: National Telecommunications Commission');
      expect(result.content).toContain('Fund Cluster: 101101');
      expect(result.content).toContain('2-02-01-050 Doc Stamps (SOA 4-01-04-010)');
      expect(result.content).toContain('4-02-01-060 Licensing Fees');
      expect(result.content).toContain('4-02-01-080 Spectrum Users Fees');
      expect(result.content).toContain('OR-2026-0001');
      expect(result.content).toContain('4500');
    });

    it('should generate BIR DST Remittance CSV for NTC-BIR-DST-01', () => {
      const result = generateStatutoryCsv(
        'NTC-BIR-DST-01',
        'NTC Region VII (Central Visayas)',
        'September 2026',
        sampleApps,
        sampleTx,
        sampleFeedback,
        { startDate: '2026-09-01', endDate: '2026-09-30' }
      );

      expect(result.filename).toContain('BIR_DST_Remittance');
      expect(result.content).toContain('MONTHLY REPORT OF DOCUMENTARY STAMP TAX');
      expect(result.content).toContain('NO. OF CERTIFICATIONS ISSUED');
      expect(result.content).toContain('OR-2026-0001');
      expect(result.content).toContain('30.00');
    });

    it('should generate Examination Masterlist CSV for NTC-EXAM-MST-01', () => {
      const result = generateStatutoryCsv(
        'NTC-EXAM-MST-01',
        'NTC Region VII (Central Visayas)',
        'September 20, 2025',
        sampleApps,
        sampleTx,
        sampleFeedback
      );

      expect(result.filename).toContain('Exam_Masterlist');
      expect(result.content).toContain('MASTERLIST FOR COMMERCIAL AND NON-COMMERCIAL RADIO OPERATOR EXAMINATION');
      expect(result.content).toContain('JUAN DELA CRUZ');
      expect(result.content).toContain('Signature');
    });

    it('should generate CSV with transaction records for NTC-BTr-COA-01', () => {
      const result = generateStatutoryCsv(
        'NTC-BTr-COA-01',
        'NTC Region VII (Central Visayas)',
        'Q1 2026',
        sampleApps,
        sampleTx,
        sampleFeedback
      );

      expect(result.filename).toContain('NTC_BTr_COA');
      expect(result.content).toContain('OR-2026-0001');
      expect(result.content).toContain('4500');
    });

    it('should generate CSV with feedback records for NTC-CSMR-8888', () => {
      const result = generateStatutoryCsv(
        'NTC-CSMR-8888',
        'NTC Region VII (Central Visayas)',
        'Q1 2026',
        sampleApps,
        sampleTx,
        sampleFeedback
      );

      expect(result.filename).toContain('NTC_CSMR');
      expect(result.content).toContain('Prompt Permit Processing');
      expect(result.content).toContain('Juan Dela Cruz');
    });

    it('should sanitize PII and mark anonymous citizen when isAnonymous is true per RA 10173', () => {
      const anonFeedback: FeedbackDto[] = [
        {
          id: 'fb-anon',
          senderName: 'Private Citizen',
          senderEmail: 'private@secret.ph',
          subject: 'Confidential Report',
          message: 'Anonymous feedback test',
          rating: 4,
          isAnonymous: true,
          status: 'Resolved',
          createdAt: '2026-03-15T08:00:00Z',
        },
      ];

      const result = generateStatutoryCsv(
        'NTC-CSMR-8888',
        'NTC Region VII (Central Visayas)',
        'Q1 2026',
        sampleApps,
        sampleTx,
        anonFeedback
      );

      expect(result.content).toContain('Anonymous Citizen');
      expect(result.content).toContain('[Redacted / Anonymous]');
      expect(result.content).not.toContain('Private Citizen');
      expect(result.content).not.toContain('private@secret.ph');
    });

    it('should generate 12-account NTC Sheet CSV for NTC-BTR-INC-01 when format is ntc-sheet', () => {
      const result = generateStatutoryCsv(
        'NTC-BTR-INC-01',
        'NTC Region VII (Central Visayas)',
        'March 2026',
        sampleApps,
        sampleTx,
        sampleFeedback,
        { startDate: '2026-03-01', endDate: '2026-03-31', format: 'ntc-sheet' }
      );

      expect(result.filename).toContain('NTCSheet');
      expect(result.content).toContain('4-06-01-010');
      expect(result.content).toContain('4-06-09-990');
    });

    it('should include only Completed applications and Reference Number first for NTC-APP-SUM-ENT in ntc-sheet format', () => {
      const completedApp: ApplicationSummaryDto = {
        ...sampleApps[0],
        id: 'app-completed',
        applicationNumber: 'APP-2026-999',
        status: 'Completed',
      };
      const result = generateStatutoryCsv(
        'NTC-APP-SUM-ENT',
        'NTC Region VII (Central Visayas)',
        'March 2026',
        [...sampleApps, completedApp],
        sampleTx,
        sampleFeedback,
        { startDate: '2026-03-01', endDate: '2026-03-31', format: 'ntc-sheet' }
      );

      expect(result.content).toContain('REFERENCE NUMBER,Application Type,STATUS(NEW/REN/DUP)');
      expect(result.content).toContain('APP-2026-999');
      expect(result.content).not.toContain('APP-2026-002');
    });

    it('should expose both standard and ntc-sheet format options on all 10 NTC sheet statutory reports', () => {
      const sheetReports = STATUTORY_REPORTS_LIST.filter((r) => r.code !== 'ARTA-CSM-EXT');
      expect(sheetReports).toHaveLength(10);
      for (const report of sheetReports) {
        expect(report.formatOptions?.map((o) => o.id)).toEqual(['standard', 'ntc-sheet']);
      }
    });

    it('should never stamp SuperAdmin or viewer fallback name into unassigned application evaluator', () => {
      const unassignedApp: ApplicationSummaryDto = {
        ...sampleApps[0],
        evaluatingOfficer: 'SuperAdmin',
        assignedOfficerName: undefined,
      };
      expect(resolveEvaluatorName(unassignedApp, 'SuperAdmin')).toBe('—');

      const realEvalApp: ApplicationSummaryDto = {
        ...sampleApps[0],
        evaluatingOfficer: 'Juan Reyes Dela Cruz',
      };
      expect(resolveEvaluatorName(realEvalApp, 'SuperAdmin')).toBe('Juan Reyes Dela Cruz');
    });
  });

  describe('generateStatutoryPrintableHtml', () => {
    it('should generate full HTML document with signatory blocks and official branding for NTC-MIS-OPS', () => {
      const report = STATUTORY_REPORTS_LIST.find((r) => r.code === 'NTC-MIS-OPS');
      if (report === undefined) throw new Error('Report NTC-MIS-OPS not found');
      const html = generateStatutoryPrintableHtml(
        report,
        'NTC National Capital Region',
        'Q1 2026',
        sampleApps,
        sampleTx,
        sampleFeedback
      );

      expect(html).toContain('<!DOCTYPE html>');
      expect(html).toContain('Republic of the Philippines');
      expect(html).toContain('NATIONAL TELECOMMUNICATIONS COMMISSION');
      expect(html).toContain('NTC National Capital Region');
      expect(html).toContain('Prepared by:');
      expect(html).toContain('Regional Director');
    });

    it('should generate exact template HTML for NTC-MIS-OPS with Physical Targets and MFOs', () => {
      const report = STATUTORY_REPORTS_LIST.find((r) => r.code === 'NTC-MIS-OPS');
      if (report === undefined) throw new Error('Report NTC-MIS-OPS not found');
      const html = generateStatutoryPrintableHtml(
        report,
        'NTC Region VII (Central Visayas)',
        'October 2026',
        sampleApps,
        sampleTx,
        sampleFeedback
      );

      expect(html).toContain('MANAGEMENT INFORMATION SYSTEM (MIS) OPERATIONS ACCOMPLISHMENT REPORT');
      expect(html).toContain('Major Final Output (MFO) / Regulatory Category');
      expect(html).toContain('Radio Permits');
      expect(html).toContain('Citizen Charter SLA');
      expect(html).toContain('Planning / MIS Officer');
    });

    it('should generate exact template HTML for NTC-COA-APP26-M with UACS columns and Certification', () => {
      const report = STATUTORY_REPORTS_LIST.find((r) => r.code === 'NTC-COA-APP26-M');
      if (report === undefined) throw new Error('Report NTC-COA-APP26-M not found');
      const html = generateStatutoryPrintableHtml(
        report,
        'NTC Region VII (Central Visayas)',
        'October 2026',
        sampleApps,
        sampleTx,
        sampleFeedback
      );

      expect(html).toContain('REPORT OF COLLECTIONS AND DEPOSITS');
      expect(html).toContain('Appendix 26');
      expect(html).toContain('4-02-01-060');
      expect(html).toContain('DOC. STAMPS');
      expect(html).toContain('CERTIFICATION');
      expect(html).toContain('Collecting Officer / Cashier');
    });

    it('should generate exact template HTML for NTC-BIR-DST-01 with TRAIN Law statement', () => {
      const report = STATUTORY_REPORTS_LIST.find((r) => r.code === 'NTC-BIR-DST-01');
      if (report === undefined) throw new Error('Report NTC-BIR-DST-01 not found');
      const html = generateStatutoryPrintableHtml(
        report,
        'NTC Region VII (Central Visayas)',
        'October 2026',
        sampleApps,
        sampleTx,
        sampleFeedback
      );

      expect(html).toContain('MONTHLY REPORT OF DOCUMENTARY STAMP TAX COLLECTION AND REMITTANCE');
      expect(html).toContain('BIR Form 2000-OT');
      expect(html).toContain('TRAIN Law RA 10963');
      expect(html).toContain('Regional Cashier / Collecting Officer');
    });

    it('should generate exact template HTML for NTC-BTR-INC-01 with Undeposited Balance calculation', () => {
      const report = STATUTORY_REPORTS_LIST.find((r) => r.code === 'NTC-BTR-INC-01');
      if (report === undefined) throw new Error('Report NTC-BTR-INC-01 not found');
      const html = generateStatutoryPrintableHtml(
        report,
        'NTC Region VII (Central Visayas)',
        'October 2026',
        sampleApps,
        sampleTx,
        sampleFeedback
      );

      expect(html).toContain('MONTHLY REPORT OF INCOME COLLECTED AND INCOME DEPOSITED WITH THE BUREAU OF THE TREASURY');
      expect(html).toContain('UNDEPOSITED COLLECTION');
      expect(html).toContain('4-02-01-010');
      expect(html).toContain('Permit Fees');
    });

    it('should generate exact template HTML for NTC-EXAM-MST-01 with physical proctor signature blocks', () => {
      const report = STATUTORY_REPORTS_LIST.find((r) => r.code === 'NTC-EXAM-MST-01');
      if (report === undefined) throw new Error('Report NTC-EXAM-MST-01 not found');
      const html = generateStatutoryPrintableHtml(
        report,
        'NTC Region VII (Central Visayas)',
        'October 2026',
        sampleApps,
        sampleTx,
        sampleFeedback
      );

      expect(html).toContain('MASTERLIST FOR COMMERCIAL AND NON-COMMERCIAL RADIO OPERATOR EXAMINATION');
      expect(html).toContain('EXAMINATION ROOM NO. 1');
      expect(html).toContain('Room Proctor Signature Over Printed Name');
      expect(html).toContain('Supervising Examination Officer');
    });
  });

  describe('Combination Transaction Expansion (MIS, Volume & Summary)', () => {
    const combinedRslApp: ApplicationSummaryDto = {
      id: 'app-comb-1',
      applicationNumber: 'APP-2026-900',
      referenceNumber: 'REF-900',
      status: 'Completed',
      submissionMode: 'Online',
      office: 'NTC Region X',
      createdAt: '2026-04-15T08:00:00Z',
      serviceName: 'Private Portable Radio Station License',
      serviceCategory: 'Licenses',
      serviceVariantType: 'Renewal',
      serviceVariantName: 'Renewal',
      includeModification: true,
      includeDuplicate: false,
      combinationLabel: 'Renewal + Modification',
      officialReceiptNumber: 'OR-2026-900',
      amountPaid: 1530,
      totalAmountDue: 1530,
      services: [],
      applicants: [],
      filingUser: {
        id: 'u-900',
        name: 'Acme Radio Corp',
        email: 'acme@test.ph',
        accountType: 'Corporate',
      },
    };

    const combinedTx: TenantTransactionDto[] = [
      {
        id: 'app-comb-1',
        refNo: 'OR-2026-900',
        applicantName: 'Acme Radio Corp',
        serviceType: 'Private Portable Radio Station License',
        amount: 1530,
        paymentStatus: 'Paid',
        date: '2026-04-15T08:00:00Z',
      },
    ];

    it('should expand Renewal + Modification into 2 separate transactions and match Modification serviceTypeFilter', () => {
      const expanded = expandMisTransactions([combinedRslApp]);
      expect(expanded).toHaveLength(2);
      expect(expanded.map((t) => t.actionKind)).toEqual(['REN', 'MOD']);
      expect(countExpandedMisTransactions([combinedRslApp])).toBe(2);

      const modFiltered = filterApplicationsForStatutoryReport('NTC-APP-SUM-SVC', [combinedRslApp], {
        serviceTypeFilter: 'Modification',
      });
      expect(modFiltered).toHaveLength(1);
    });

    it('should reflect 2 transactions in NTC-MIS-OPS CSV and HTML without doubling revenue', () => {
      const csv = generateStatutoryCsv('NTC-MIS-OPS', 'NTC Region X', 'April 2026', [combinedRslApp], combinedTx, []);
      expect(csv.content).toContain('"TOTAL",2,2,0,0,100%');

      const misReport = STATUTORY_REPORTS_LIST.find((r) => r.code === 'NTC-MIS-OPS');
      if (misReport === undefined) throw new Error('NTC-MIS-OPS not found');
      const html = generateStatutoryPrintableHtml(
        misReport,
        'NTC Region X',
        'April 2026',
        [combinedRslApp],
        combinedTx,
        []
      );
      expect(html).toContain('1 applications (2 transactions)');
      expect(html).toContain('1,530.00');
      expect(html).not.toContain('3,060.00');
    });

    it('should reflect 2 transactions in NTC-APP-VOL-01 and combined label in NTC-APP-SUM-SVC without doubling revenue', () => {
      const volCsv = generateStatutoryCsv('NTC-APP-VOL-01', 'NTC Region X', 'April 2026', [combinedRslApp], combinedTx, []);
      expect(volCsv.content).toContain('"Licenses"');
      expect(volCsv.content).toContain('1530.00');
      expect(volCsv.content).not.toContain('3060.00');

      const row = resolveApplicationSummaryRow(combinedRslApp, combinedTx, 'NTC Region X');
      expect(row.filingType).toBe('RENEWAL + MODIFICATION');
      expect(row.amount).toBe(1530);

      const sumCsv = generateStatutoryCsv(
        'NTC-APP-SUM-SVC',
        'NTC Region X',
        'April 2026',
        [combinedRslApp],
        combinedTx,
        [],
        { format: 'ntc-sheet' }
      );
      expect(sumCsv.content).toContain('"Private Portable Radio Station License (REN)",1');
      expect(sumCsv.content).toContain('"Private Portable Radio Station License (MOD)",1');
      expect(sumCsv.content).toContain('TOTAL,2');
    });
  });

  describe('ARTA Client Satisfaction Measurement (ARTA-CSM-EXT)', () => {
    it('should register ARTA-CSM-EXT in STATUTORY_REPORTS_LIST and export structured CSM CSV with ARTA percentages', () => {
      const csmReport = STATUTORY_REPORTS_LIST.find((r) => r.code === 'ARTA-CSM-EXT');
      expect(csmReport).toBeDefined();
      expect(csmReport?.category).toBe('CSAT');

      const csmFeedback: FeedbackDto[] = [
        {
          id: 'fb-csm-1',
          senderName: 'Elena Cruz',
          senderEmail: 'elena@example.ph',
          subject: 'NTC CSM Pre-Release Feedback',
          message: 'Very accommodating staff!',
          rating: 5,
          feedbackContext: 'PreRelease',
          serviceName: 'Amateur Radio Station License',
          status: 'Reviewed',
          isAnonymous: false,
          createdAt: '2026-01-18T09:00:00Z',
          surveyRatingsJson: JSON.stringify({
            clientType: 'Citizen',
            sex: 'Female',
            age: '29',
            cc1: 1,
            cc2: 1,
            cc3: 1,
            sqd0: 5,
            sqd1: 5,
            sqd2: 4,
            sqd3: 5,
            sqd4: 4,
            sqd5: 'NA',
            sqd6: 5,
            sqd7: 5,
            sqd8: 3,
            channel: 'Online',
          }),
        },
      ];

      const csv = generateStatutoryCsv(
        'ARTA-CSM-EXT',
        'NTC Region I',
        'January 2026',
        [],
        [],
        csmFeedback
      );

      expect(csv.filename).toContain('ARTA_CSM_External_');
      expect(csv.content).toContain('CLIENT SATISFACTION SURVEY (ARTA CSM — EXTERNAL SERVICES)');
      expect(csv.content).toContain('Age,"2. 20-34",1');
      expect(csv.content).toContain('Sex,"2. Female",1');
      expect(csv.content).toContain('Customer Type,"Citizen",1');
      expect(csv.content).toContain('"5. Costs",0,0,0,0,0,1,1,"N/A"');
      expect(csv.content).toContain('"Overall",4,2,1,0,0,1,8,"85.71%"');
      expect(csv.content).toContain('Very accommodating staff!');
    });
  });

  describe('SOA Account Code & Multi-Line OR Treasury CSV Reconciliation', () => {
    it('should split multi-line Official Receipt items into exact UACS NG accounts on NTC-BTR-INC-01 CSV', () => {
      const tx: TenantTransactionDto = {
        id: 'or-rec-1',
        refNo: 'OR-2026-9901',
        applicantName: 'Acme Radio Corp',
        serviceType: 'Private Radio Station License',
        amount: 5550,
        paymentStatus: 'Paid',
        date: '2026-04-20T09:00:00Z',
      };

      const receipts: OfficialReceiptDto[] = [
        {
          id: 'or-rec-1',
          tenantId: 'tenant-1',
          officialReceiptNumber: 'OR-2026-9901',
          payorName: 'Acme Radio Corp',
          amount: 5550,
          paymentMethod: 'Cash',
          status: 'Deposited',
          issuedAt: '2026-04-20T09:00:00Z',
          lineItems: [
            { id: 'l1', feeCode: 'PUR', description: 'Permit to Purchase', amount: 180 },
            { id: 'l2', feeCode: 'CPF', description: 'Construction Permit Fee', amount: 360 },
            { id: 'l3', feeCode: 'FF', description: 'Filing Fee', amount: 180 },
            { id: 'l4', feeCode: 'LF', description: 'Radio Station License', amount: 1200 },
            { id: 'l5', feeCode: 'IF', description: 'Inspection Fee', amount: 600 },
            { id: 'l6', feeCode: 'SUF', description: "Spectrum User's Fee (SUF)", amount: 2400 },
            { id: 'l7', feeCode: 'SUR', description: 'Late Renewal Surcharge', amount: 600 },
            { id: 'l8', feeCode: '4-01-04-010', description: 'Documentary Stamp Tax (DST)', amount: 30 },
          ],
        },
      ];

      const btrCsv = generateStatutoryCsv(
        'NTC-BTR-INC-01',
        'NTC Region I',
        'April 2026',
        [],
        [tx],
        [],
        { format: 'ntc-sheet', officialReceipts: receipts }
      );

      expect(btrCsv.content).toContain('"Permit Fees","4-02-01-010",540.00');
      expect(btrCsv.content).toContain('"Licensing Fees","4-02-01-060",1200.00');
      expect(btrCsv.content).toContain('"Spectrum Usage Fees (SUF)","4-02-01-080",2400.00,30.00,30.00,2400.00');
      expect(btrCsv.content).toContain('"Inspection Fees","4-02-01-100",600.00');
      expect(btrCsv.content).toContain('"Processing / Filing Fees","4-02-01-130",180.00');
      expect(btrCsv.content).toContain('"Fines and Penalties - Service Income","4-02-01-140",600.00');
      expect(btrCsv.content).toContain('"TOTAL","",5520.00,30.00,30.00,5520.00,5520.00,5520.00,0.00');
    });

    it('renders newly added DB UACS accounts and rolls remapped accounts into target rows on BTr CSV', () => {
      const customUacsId = 'uacs-custom-980';
      const otherUacsId = 'uacs-other-990';
      const seminarUacsId = 'uacs-sem-040';
      const dstUacsId = 'uacs-dst-050';

      const dynamicUacsAccounts = [
        {
          id: customUacsId,
          code: '4-02-01-980',
          title: 'Satellite Broadband Regulatory Fees',
          fundClusterLabel: 'BTr-NTC DICT-SAGF',
          accountCategory: 'ServiceIncome',
          ngcdsBucket: 'Suf',
          dailyReportColumn: 'Suf',
          effectiveTargetCode: '4-02-01-980',
          displayOrder: 10,
          isTax: false,
          isSystemSeeded: false,
          isActive: true,
          linkedFeeCount: 1,
          supersededAccountCount: 0,
        },
        {
          id: seminarUacsId,
          code: '4-02-02-040',
          title: 'Seminar / Training Fees',
          fundClusterLabel: 'BTr-NGAs Fees & Charges',
          accountCategory: 'BusinessIncome',
          ngcdsBucket: 'OtherFees',
          dailyReportColumn: 'MiscDup',
          mappedToUacsAccountId: otherUacsId,
          mappedToUacsAccountCode: '4-02-01-990',
          mappedToUacsAccountTitle: 'Other Service Income',
          effectiveTargetCode: '4-02-01-990',
          displayOrder: 20,
          isTax: false,
          isSystemSeeded: true,
          isActive: false,
          linkedFeeCount: 0,
          supersededAccountCount: 0,
        },
        {
          id: otherUacsId,
          code: '4-02-01-990',
          title: 'Other Service Income',
          fundClusterLabel: 'BTr-NGAs Fees & Charges',
          accountCategory: 'ServiceIncome',
          ngcdsBucket: 'OtherFees',
          dailyReportColumn: 'MiscDup',
          effectiveTargetCode: '4-02-01-990',
          displayOrder: 30,
          isTax: false,
          isSystemSeeded: true,
          isActive: true,
          linkedFeeCount: 0,
          supersededAccountCount: 1,
        },
        {
          id: dstUacsId,
          code: '2-02-01-050',
          title: 'Due to BIR — Documentary Stamp Tax',
          fundClusterLabel: 'BTr-BIR-Doc Stamp',
          accountCategory: 'TaxTrustLiability',
          ngcdsBucket: 'Dst',
          dailyReportColumn: 'Dst',
          soaDisplayCode: '4-01-04-010',
          legacyAliasCodes: '4-01-04-010,40101010',
          effectiveTargetCode: '2-02-01-050',
          displayOrder: 40,
          isTax: true,
          isSystemSeeded: true,
          isActive: true,
          linkedFeeCount: 1,
          supersededAccountCount: 0,
        },
      ];

      const dynamicFees = [
        {
          id: 'fee-sat',
          code: 'SAT_FEE',
          name: 'Satellite Broadband Annual Fee',
          isActive: true,
          uacsAccountId: customUacsId,
          uacsAccountCode: '4-02-01-980',
          uacsAccountTitle: 'Satellite Broadband Regulatory Fees',
        },
      ];

      const tx: TenantTransactionDto = {
        id: 'or-custom-1',
        refNo: 'OR-2026-9950',
        applicantName: 'StarLink Partner Corp',
        serviceType: 'Satellite Broadband Permit',
        amount: 3780,
        paymentStatus: 'Paid',
        date: '2026-04-21T10:00:00Z',
      };

      const receipts: OfficialReceiptDto[] = [
        {
          id: 'or-custom-1',
          tenantId: 'tenant-1',
          officialReceiptNumber: 'OR-2026-9950',
          payorName: 'StarLink Partner Corp',
          amount: 3780,
          paymentMethod: 'Cash',
          status: 'Deposited',
          issuedAt: '2026-04-21T10:00:00Z',
          lineItems: [
            { id: 'c1', feeCode: 'SAT_FEE', description: 'Satellite Broadband Annual Fee', amount: 3500 },
            { id: 'c2', feeCode: 'SEM', description: 'Seminar Fee', amount: 250 },
            { id: 'c3', feeCode: '4-01-04-010', description: 'Documentary Stamp Tax (DST)', amount: 30 },
          ],
        },
      ];

      const btrCsv = generateStatutoryCsv(
        'NTC-BTR-INC-01',
        'NTC Region I',
        'April 2026',
        [],
        [tx],
        [],
        {
          format: 'ntc-sheet',
          officialReceipts: receipts,
          uacsAccounts: dynamicUacsAccounts,
          fees: dynamicFees,
        }
      );

      expect(btrCsv.content).toContain('"Satellite Broadband Regulatory Fees","4-02-01-980",3500.00,30.00,30.00,3500.00');
      expect(btrCsv.content).toContain('"Other Service Income","4-02-01-990",250.00,0.00,0.00,250.00');
      expect(btrCsv.content).not.toContain('4-02-02-040');
      expect(btrCsv.content).toContain('"TOTAL","",3750.00,30.00,30.00,3750.00,3750.00,3750.00,0.00');
    });
  });
});
