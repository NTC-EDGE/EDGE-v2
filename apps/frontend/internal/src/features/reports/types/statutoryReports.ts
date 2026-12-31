export type StatutoryReportCode =
  | 'NTC-BAR-1'
  | 'NTC-BTr-COA-01'
  | 'ARTA-RA-11032'
  | 'NTC-SPECTRUM-INV'
  | 'NTC-CSMR-8888'
  | 'ARTA-CSM-EXT'
  | 'NTC-NOV-ENF'
  | 'NTC-MIS-OPS'
  | 'NTC-COA-APP26-M'
  | 'NTC-COA-APP26-D'
  | 'NTC-BIR-DST-01'
  | 'NTC-BTR-INC-01'
  | 'NTC-APP-SUM-EVAL'
  | 'NTC-STAFF-PROC'
  | 'NTC-APP-SUM-SVC'
  | 'NTC-APP-SUM-ENT'
  | 'NTC-APP-VOL-01'
  | 'NTC-EXAM-MST-01'
  | 'NTC-EXP-AUTH'
  | 'NTC-SOA-REG'
  | 'NTC-OP-REG';

export type SubmissionAgency =
  | 'DBM & NEDA'
  | 'Bureau of the Treasury & COA'
  | 'Commission on Audit (COA)'
  | 'Bureau of Internal Revenue (BIR)'
  | 'Anti-Red Tape Authority (ARTA)'
  | 'NTC Central Office (RSPD)'
  | 'Civil Service Commission & OP 8888'
  | 'Legal & Enforcement Branch'
  | 'National Telecommunications Commission (NTC)';

export type SubmissionFrequency = 'Daily' | 'Monthly' | 'Quarterly' | 'Semi-Annual' | 'Annual' | 'On-Demand';

export type StatutoryReportFormatId = 'standard' | 'ntc-sheet';

export interface StatutoryReportFormatOption {
  id: StatutoryReportFormatId;
  label: string;
  shortLabel: string;
  description: string;
}

export interface StatutoryReportMetadata {
  code: StatutoryReportCode;
  title: string;
  subTitle: string;
  agency: SubmissionAgency;
  frequency: SubmissionFrequency;
  legalBasis: string;
  description: string;
  category: 'Operations' | 'Finance' | 'Compliance' | 'Spectrum' | 'CSAT' | 'Enforcement';
  badgeColor: string;
  requiresDateRange?: boolean;
  filterType?: 'evaluator' | 'officer' | 'service' | 'entity' | 'schedule' | 'dateRange' | 'csmScope' | 'application-expiry' | 'soa-register' | 'op-register' | 'none';
  formatOptions?: StatutoryReportFormatOption[];
}

export interface StatutoryReportSummary {
  metadata: StatutoryReportMetadata;
  recordCount: number;
  complianceRate: number;
  totalAmount?: number;
  lastGeneratedDate?: string;
  status: 'Ready' | 'Needs Review' | 'Complete';
}
