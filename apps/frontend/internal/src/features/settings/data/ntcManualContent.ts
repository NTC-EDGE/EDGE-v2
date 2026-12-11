export type ManualRoleFilter =
  | 'ALL'
  | 'Evaluator'
  | 'Accountant'
  | 'Cashier'
  | 'Issuance'
  | 'Admin';

export interface ManualStepItem {
  title: string;
  detail: string;
}

export interface ManualChapter {
  id: string;
  number: string;
  title: string;
  summary: string;
  roles: Exclude<ManualRoleFilter, 'ALL'>[];
  icon:
    | 'shield'
    | 'inbox'
    | 'file-text'
    | 'credit-card'
    | 'check-circle'
    | 'award'
    | 'calendar'
    | 'bar-chart-2';
  steps: ManualStepItem[];
  tip: string;
}

export const MANUAL_ROLE_FILTERS: ReadonlyArray<{ id: ManualRoleFilter; label: string }> = [
  { id: 'ALL', label: 'All Roles' },
  { id: 'Evaluator', label: 'Evaluator' },
  { id: 'Accountant', label: 'Accountant' },
  { id: 'Cashier', label: 'Cashier' },
  { id: 'Issuance', label: 'Issuance' },
  { id: 'Admin', label: 'Regional Admin' },
];

export const NTC_EDGE_MANUAL_CHAPTERS: ReadonlyArray<ManualChapter> = [
  {
    id: 'account-security',
    number: '01',
    title: 'Account Profile, Security & Regional Scope',
    summary: 'Managing your staff profile, password security, workspace theme, and assigned NTC Field Office jurisdiction.',
    roles: ['Evaluator', 'Accountant', 'Cashier', 'Issuance', 'Admin'],
    icon: 'shield',
    steps: [
      {
        title: 'Verify Your Staff Assignment',
        detail: 'Open Manage Account -> Profile to review your official email, regional office assignment, division, and active workstation role. Contact your Regional Admin if your Field Office or role needs reassignment.',
      },
      {
        title: 'Maintain Strong Credentials',
        detail: 'Use Account Settings -> Security to rotate your password regularly. Passwords require at least 8 characters including uppercase, lowercase, numeric, and symbol characters.',
      },
      {
        title: 'Session Protection & Idle Auto-Lock',
        detail: 'Workstation sessions automatically refresh active tokens across tabs and prompt before idle sign-out to protect regulatory records under RA 10173 (Data Privacy Act).',
      },
    ],
    tip: 'If you experience missing menu permissions after a role change, sign out and sign back in once so fresh RBAC claims load immediately.',
  },
  {
    id: 'queue-evaluation',
    number: '02',
    title: 'Application Queue & Technical Evaluation',
    summary: 'Reviewing incoming single and bulk applications, verifying uploaded supporting documents, and handling discrepancies.',
    roles: ['Evaluator', 'Admin'],
    icon: 'inbox',
    steps: [
      {
        title: 'Filter Your Assigned Queue',
        detail: 'Navigate to Applications Queue and use the inbox tabs (For Evaluation, Returned, Assessed) or Field Office scope toggle to locate filings assigned to your jurisdiction.',
      },
      {
        title: 'Inspect Particulars & Uploaded Requirements',
        detail: 'Review applicant particulars, dynamic NTC form fields (NTC 1-01 through NTC 1-25), and each uploaded supporting requirement attachment. For Bulk filings, select individual applicants in the batch sidebar.',
      },
      {
        title: 'Return for Correction (Notice of Discrepancy)',
        detail: 'If requirements are incomplete or unreadable, click Return for Correction and enter clear deficiency remarks. The applicant can re-upload missing documents and resubmit directly back to your queue.',
      },
      {
        title: 'Pre-Assessment vs. Official Applications',
        detail: 'Pre-Assessment filings generate an official SOA estimate for client review without issuing an Order of Payment until the client converts it into an Official Application.',
      },
    ],
    tip: 'Always verify applicant photo clarity and documentary validity dates before forwarding an application to fee assessment.',
  },
  {
    id: 'soa-computation',
    number: '03',
    title: 'Fee Computation & Statement of Account (SOA)',
    summary: 'Computing statutory regulatory fees, validity years, spectrum/unit formulas, and generating the official SOA.',
    roles: ['Evaluator', 'Accountant', 'Admin'],
    icon: 'file-text',
    steps: [
      {
        title: 'Run Dynamic Fee Calculation',
        detail: 'Inside the Evaluation Review screen, verify the service variant, validity years, number of units/channels, and any applicable surcharges or DST line items.',
      },
      {
        title: 'Verify SOA Particulars & Notes',
        detail: 'Confirm that all computed line items match current NTC Memorandum Circular fee schedules and attach required SOA Notes before approving the assessment.',
      },
      {
        title: 'Generate & Forward SOA',
        detail: 'Approving the SOA assigns an official SOA Number and routes Official Applications to the Accountant queue for Order of Payment (OP) validation.',
      },
    ],
    tip: 'For Bulk applications, confirm which applicants are marked "Included in SOA" so rejected cohort entries are excluded from billing.',
  },
  {
    id: 'op-accountant-review',
    number: '04',
    title: 'Order of Payment (OP) & Accountant Review',
    summary: 'Validating Evaluator assessments, issuing or editing OP numbers, and managing cross-field-office access.',
    roles: ['Accountant', 'Admin'],
    icon: 'credit-card',
    steps: [
      {
        title: 'Audit SOA Line Items',
        detail: 'Open applications in the For Accountant queue and verify fee codes, unit counts, surcharges, and grand total payable against regulatory tariffs.',
      },
      {
        title: 'Approve & Generate Order of Payment',
        detail: 'Confirm or edit the sequential OP Number and approve the SOA to release the Order of Payment to the client portal for settlement.',
      },
      {
        title: 'Return SOA if Corrections Are Needed',
        detail: 'Use Return to Evaluator with specific billing remarks whenever fee line items or validity periods require recomputation.',
      },
    ],
    tip: 'Regional Admins can toggle Cross-Field-Office Cashier/Accountant access in Regional Settings when a centralized accounting unit serves multiple field offices.',
  },
  {
    id: 'cashiering-or',
    number: '05',
    title: 'Cashiering & Official Receipt (AF-51) Issuance',
    summary: 'Verifying client payments, managing Official Receipt booklets, printing Accountable Form 51, and handling cancellations.',
    roles: ['Cashier', 'Admin'],
    icon: 'check-circle',
    steps: [
      {
        title: 'Assign Active OR Booklets',
        detail: 'Ensure an active Official Receipt (AF-51) booklet series is assigned to your cashier account in Cashiering before verifying payments.',
      },
      {
        title: 'Verify Payment Proof & Issue OR',
        detail: 'Inspect client payment reference numbers and deposit proofs, confirm amount received, and issue one or multiple sequential Official Receipts.',
      },
      {
        title: 'Print Official Receipt (Landscape / Portrait)',
        detail: 'Open the Official Receipt preview to print on pre-printed AF-51 forms in either Landscape or Portrait orientation.',
      },
      {
        title: 'Cancel Receipt with Audit Reason',
        detail: 'If a receipt was issued erroneously, cancel it from the Receipts module with a mandatory reason so the payment status reverts cleanly with a complete audit trail.',
      },
    ],
    tip: 'Always confirm the physical AF-51 serial number in your printer tray matches the next system OR number before clicking Verify Payment.',
  },
  {
    id: 'issuance-calibration',
    number: '06',
    title: 'Permit / License Issuance & Form Calibration',
    summary: 'Issuing statutory certificates, permits, licenses, and calibrating millimeter overlays for pre-printed accountable forms.',
    roles: ['Issuance', 'Evaluator', 'Admin'],
    icon: 'award',
    steps: [
      {
        title: 'Review Paid Applications for Issuance',
        detail: 'Once Cashier verification completes, the application transitions to For Issuance. Verify Official Receipt confirmation and assigned signatory details.',
      },
      {
        title: 'Assign Document & License Numbers',
        detail: 'Use the recommended sequential Form Number and License Number, set issue/expiry validity dates, and confirm issuance to publish the official document to the client.',
      },
      {
        title: 'Calibrate Pre-Printed Accountable Forms',
        detail: 'In Account Settings / Regional Print Settings, adjust X/Y millimeter offsets and scale percentages using the interactive calibration canvas so text aligns accurately on physical forms.',
      },
    ],
    tip: 'Run a single test print on plain paper held against a blank accountable form before printing final statutory certificates.',
  },
  {
    id: 'schedules-qr-scanner',
    number: '07',
    title: 'Examination Schedules & Admission QR Scanner',
    summary: 'Publishing examination sessions, scanning Admission Slip QR codes via webcam or image upload, and recording attendance.',
    roles: ['Evaluator', 'Issuance', 'Admin'],
    icon: 'calendar',
    steps: [
      {
        title: 'Create & Publish Examination Schedules',
        detail: 'Under Schedules, configure the examination service, venue, filing window, exam date/time, and candidate slot capacity, then publish to make it live on the Client Portal.',
      },
      {
        title: 'Scan Admission Slip QR with Live Camera',
        detail: 'Click Scan Admission QR -> Use Camera and hold the examinee Admission Slip QR code (printed or mobile screen) in front of the camera. A green bounding box flashes when detected and auto-verifies the slip.',
      },
      {
        title: 'Alternative Check-In Methods',
        detail: 'If no webcam is attached, use a handheld USB QR scanner in the verification box, upload a QR photo via Scan QR Image, or check in directly from the Examinee Roster tab.',
      },
      {
        title: 'Record Proctor Admission',
        detail: 'Verify examinee identity and exam elements, enter optional seat/room remarks, click Admit Examinee to Exam, and click Scan Next Examinee for rapid queue check-in.',
      },
    ],
    tip: 'On devices with multiple cameras, use the Switch Camera button inside the scanner modal to toggle between built-in and external USB webcams.',
  },
  {
    id: 'reports-collaboration',
    number: '08',
    title: 'Operational Reports, Team Chat & Support Escalation',
    summary: 'Generating statutory regional reports, coordinating via internal chat/meetings, and escalating system issues to Central IT.',
    roles: ['Evaluator', 'Accountant', 'Cashier', 'Issuance', 'Admin'],
    icon: 'bar-chart-2',
    steps: [
      {
        title: 'Generate Statutory & Operational Reports',
        detail: 'Use the Reports module to filter collections, processed applications, SLA compliance rates, and CSAT feedback by month, quarter, or year, and export printable PDF summaries.',
      },
      {
        title: 'Collaborate via Team Chat & Meetings',
        detail: 'Coordinate inter-regional or intra-regional queries using the built-in Chat and Virtual Meeting rooms without leaving the EDGE workspace.',
      },
      {
        title: 'Escalate Technical Issues via Support Tickets',
        detail: 'For login issues, missing RBAC permissions, printer/PDF errors, or workflow bugs, open Manage Account -> Help & Support -> Submit Support Ticket so NTC Central IT can track and resolve your case.',
      },
    ],
    tip: 'Include the Application Reference Number, SOA/OP/OR number, and exact error message in support tickets for the fastest resolution.',
  },
];

export function filterManualChapters(
  chapters: ReadonlyArray<ManualChapter>,
  searchQuery: string,
  roleFilter: ManualRoleFilter
): ManualChapter[] {
  const normalizedQuery = searchQuery.trim().toLowerCase();
  return chapters.filter((chapter) => {
    const matchesRole = roleFilter === 'ALL' || chapter.roles.includes(roleFilter);
    if (!matchesRole) return false;
    if (normalizedQuery.length === 0) return true;

    if (
      chapter.title.toLowerCase().includes(normalizedQuery) ||
      chapter.summary.toLowerCase().includes(normalizedQuery) ||
      chapter.tip.toLowerCase().includes(normalizedQuery) ||
      chapter.number.includes(normalizedQuery)
    ) {
      return true;
    }

    return chapter.steps.some(
      (step) =>
        step.title.toLowerCase().includes(normalizedQuery) ||
        step.detail.toLowerCase().includes(normalizedQuery)
    );
  });
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

export function generatePrintableNtcManualHtml(
  chapters: ReadonlyArray<ManualChapter>,
  roleFilter: ManualRoleFilter = 'ALL'
): string {
  const generatedDate = new Date().toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
  const scopeLabel = roleFilter === 'ALL' ? 'All Workstation Roles' : `${roleFilter} Role Guide`;

  const chaptersHtml = chapters
    .map((chapter) => {
      const stepsHtml = chapter.steps
        .map(
          (step, idx) => `
          <li>
            <strong>${idx + 1}. ${escapeHtml(step.title)}:</strong>
            <span>${escapeHtml(step.detail)}</span>
          </li>`
        )
        .join('');

      return `
        <section class="chapter">
          <div class="chapter-head">
            <span class="chapter-num">CHAPTER ${escapeHtml(chapter.number)}</span>
            <span class="chapter-roles">${escapeHtml(chapter.roles.join(' • '))}</span>
          </div>
          <h2>${escapeHtml(chapter.title)}</h2>
          <p class="summary">${escapeHtml(chapter.summary)}</p>
          <ol class="steps">${stepsHtml}</ol>
          <div class="tip"><strong>Operational Tip:</strong> ${escapeHtml(chapter.tip)}</div>
        </section>`;
    })
    .join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>NTC EDGE Staff &amp; Workstation Operational Manual</title>
  <style>
    body { font-family: "Segoe UI", Arial, sans-serif; color: #0f172a; margin: 24px 32px; line-height: 1.5; }
    header { border-bottom: 2px solid #0f2c59; padding-bottom: 14px; margin-bottom: 22px; }
    .gov { font-size: 11px; letter-spacing: 0.8px; color: #475569; text-transform: uppercase; font-weight: 600; }
    h1 { margin: 4px 0 6px; font-size: 22px; color: #0f2c59; }
    .meta { font-size: 12px; color: #64748b; }
    .chapter { border: 1px solid #cbd5e1; border-radius: 8px; padding: 14px 18px; margin-bottom: 16px; page-break-inside: avoid; }
    .chapter-head { display: flex; justify-content: space-between; font-size: 11px; font-weight: 700; color: #1d4ed8; margin-bottom: 4px; }
    .chapter-roles { color: #475569; font-weight: 600; }
    h2 { margin: 0 0 6px; font-size: 16px; color: #0f172a; }
    .summary { margin: 0 0 10px; font-size: 13px; color: #475569; }
    .steps { margin: 0 0 10px; padding-left: 18px; font-size: 13px; }
    .steps li { margin-bottom: 6px; }
    .tip { background: #eff6ff; border-left: 3px solid #1d4ed8; padding: 8px 10px; font-size: 12px; color: #1e3a8a; border-radius: 4px; }
    footer { margin-top: 24px; padding-top: 10px; border-top: 1px solid #e2e8f0; font-size: 11px; color: #64748b; text-align: center; }
    @media print { body { margin: 12mm; } }
  </style>
</head>
<body>
  <header>
    <div class="gov">Republic of the Philippines • National Telecommunications Commission</div>
    <h1>NTC EDGE Staff &amp; Workstation Operational Manual</h1>
    <div class="meta">Scope: ${escapeHtml(scopeLabel)} • Generated: ${escapeHtml(generatedDate)} • Compliant with RA 11032 &amp; RA 10173</div>
  </header>
  ${chaptersHtml}
  <footer>NTC-EDGE Unified Regulatory Platform • Internal Technical Support Desk: edge-support@ntc.gov.ph</footer>
</body>
</html>`;
}
