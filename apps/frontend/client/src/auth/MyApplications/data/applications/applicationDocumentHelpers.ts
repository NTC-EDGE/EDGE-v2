import { ApplicationDocument, RawRequirement } from './applicationBaseTypes';
import { BulkApplicant, EnrichedBulkApplicant } from './applicationApplicantTypes';
import { Application } from './applicationModelTypes';

function resolveDocType(ext: string): 'PDF' | 'IMAGE' | 'DOCX' | 'ZIP' {
  if (['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'svg'].includes(ext)) return 'IMAGE';
  if (['zip', 'rar', '7z', 'tar', 'gz'].includes(ext)) return 'ZIP';
  if (['doc', 'docx'].includes(ext)) return 'DOCX';
  return 'PDF';
}

function formatFileSize(size: string | undefined, fileSizeBytes: number | undefined, fallback: string): string {
  if (size) return size;
  if (fileSizeBytes) {
    if (fileSizeBytes >= 1024 * 1024) {
      return `${(fileSizeBytes / (1024 * 1024)).toFixed(1)} MB`;
    }
    return `${Math.round(fileSizeBytes / 1024)} KB`;
  }
  return fallback;
}

function hasValidFileRef(urlStr: string, storedFileId?: string): boolean {
  const cleanUrl = urlStr.trim().toLowerCase();
  const cleanFileId = (storedFileId || '').trim().toLowerCase();
  return Boolean(
    (cleanUrl !== '' && cleanUrl !== 'none' && cleanUrl !== 'null') ||
      (cleanFileId !== '' && cleanFileId !== 'none' && cleanFileId !== 'null')
  );
}

export function isGeneratedPrintableDocument(
  doc: Pick<ApplicationDocument, 'id' | 'name' | 'category'>
): boolean {
  if (
    doc.category === 'ISSUED_PERMIT' ||
    doc.category === 'RECEIPT' ||
    doc.category === 'SOA' ||
    doc.category === 'ADMISSION_SLIP'
  ) {
    return true;
  }

  const idLower = (doc.id || '').toLowerCase();
  const nameLower = (doc.name || '').toLowerCase();
  return (
    idLower.startsWith('official-application-form-') ||
    idLower.startsWith('official-issued-license-') ||
    nameLower.startsWith('official_application_form_')
  );
}

function resolveDocCategory(rawCategory: string | undefined, rawName: string): ApplicationDocument['category'] {
  const catLower = (rawCategory || '').toLowerCase();
  const nameLower = rawName.toLowerCase();
  if (catLower === 'attachment') return 'ATTACHMENT';
  if (catLower.includes('admission') || nameLower.includes('admission_slip')) return 'ADMISSION_SLIP';
  if (catLower.includes('receipt') || nameLower.includes('official_receipt')) {
    return 'RECEIPT';
  }
  if (catLower.includes('soa') || nameLower.includes('statement_of_account')) {
    return 'SOA';
  }
  if (catLower.includes('issued') || catLower.includes('permit') || catLower.includes('license')) {
    return 'ISSUED_PERMIT';
  }
  return 'ATTACHMENT';
}

function mapRawRequirementsToDocuments(
  rawList: RawRequirement[],
  fallbackUploadedAt: string,
  fallbackApplicantId?: string,
  idPrefix: string = 'req-doc'
): ApplicationDocument[] {
  const grouped = new Map<string, ApplicationDocument>();
  const ordered: ApplicationDocument[] = [];

  rawList.forEach((req, idx) => {
    const reqDisplayName = req.requirementName || req.name || req.fileName || `Requirement_${idx + 1}`;
    const resolvedApplicantId = req.applicantId || fallbackApplicantId;
    const resolvedCategory = resolveDocCategory(req.category, req.fileName || reqDisplayName);

    const explicitAttachments: ApplicationDocument[] = [];
    if (Array.isArray(req.attachments) && req.attachments.length > 0) {
      req.attachments.forEach((att, attIdx) => {
        const attUrl = att.url || '';
        const attHasFile = hasValidFileRef(attUrl, att.storedFileId);
        const attName =
          att.fileName ||
          (attUrl ? attUrl.split('/').pop() : undefined) ||
          `${reqDisplayName}_Page_${attIdx + 1}.pdf`;
        const attExt = attName.toLowerCase().split('.').pop() || '';
        explicitAttachments.push({
          id: att.submittedRequirementId || att.storedFileId || `${idPrefix}-${idx + 1}-att-${attIdx + 1}`,
          name: attName,
          requirementName: reqDisplayName,
          applicantId: resolvedApplicantId,
          requirementId: req.requirementId,
          serviceVariantRequirementId: req.serviceVariantRequirementId,
          submittedRequirementId: att.submittedRequirementId,
          type: resolveDocType(attExt),
          size: formatFileSize(undefined, att.fileSizeBytes, attHasFile ? '350 KB' : ''),
          category: resolvedCategory,
          uploadedAt: att.uploadedAt || req.uploadedAt || fallbackUploadedAt,
          url: attHasFile ? att.url : undefined,
          storedFileId: attHasFile ? att.storedFileId : undefined,
        });
      });
    }

    const urlStr = req.url || '';
    const hasFile = hasValidFileRef(urlStr, req.storedFileId);
    const rawName =
      req.fileName ||
      req.requirementName ||
      req.name ||
      (urlStr ? urlStr.split('/').pop() : undefined) ||
      (hasFile ? `Attachment_${idx + 1}.pdf` : `Requirement_${idx + 1}`);
    const ext = rawName.toLowerCase().split('.').pop() || '';
    const submittedId = req.submittedRequirementId || (hasFile ? req.id : undefined);

    const primaryDoc: ApplicationDocument = {
      id: req.id || req.storedFileId || `${idPrefix}-${idx + 1}`,
      name: explicitAttachments[0]?.name || rawName,
      requirementName: reqDisplayName,
      applicantId: resolvedApplicantId,
      requirementId: req.requirementId,
      serviceVariantRequirementId: req.serviceVariantRequirementId,
      submittedRequirementId: explicitAttachments[0]?.submittedRequirementId || submittedId,
      type: explicitAttachments[0]?.type || resolveDocType(ext),
      size: explicitAttachments[0]?.size || formatFileSize(req.size, req.fileSizeBytes, hasFile ? '350 KB' : ''),
      category: resolvedCategory,
      uploadedAt: explicitAttachments[0]?.uploadedAt || req.uploadedAt || fallbackUploadedAt,
      url: explicitAttachments[0]?.url ?? (hasFile ? req.url : undefined),
      storedFileId: explicitAttachments[0]?.storedFileId ?? (hasFile ? req.storedFileId : undefined),
      attachments:
        explicitAttachments.length > 0
          ? explicitAttachments
          : hasFile
          ? [
              {
                id: submittedId || req.storedFileId || `${idPrefix}-${idx + 1}-att-1`,
                name: rawName,
                requirementName: reqDisplayName,
                applicantId: resolvedApplicantId,
                requirementId: req.requirementId,
                serviceVariantRequirementId: req.serviceVariantRequirementId,
                submittedRequirementId: submittedId,
                type: resolveDocType(ext),
                size: formatFileSize(req.size, req.fileSizeBytes, '350 KB'),
                category: resolvedCategory,
                uploadedAt: req.uploadedAt || fallbackUploadedAt,
                url: req.url,
                storedFileId: req.storedFileId,
              },
            ]
          : [],
    };

    const groupKey =
      resolvedCategory === 'ATTACHMENT' && (req.requirementId || req.serviceVariantRequirementId)
        ? `${resolvedApplicantId || 'all'}::${req.requirementId || req.serviceVariantRequirementId}`
        : null;

    if (groupKey !== null) {
      const existingGroup = grouped.get(groupKey);
      if (existingGroup !== undefined) {
        const incoming = primaryDoc.attachments ?? [];
        const existingAtts = existingGroup.attachments ?? [];
        for (const att of incoming) {
          const dup = existingAtts.some(
            (e) =>
              (att.submittedRequirementId && e.submittedRequirementId === att.submittedRequirementId) ||
              (att.storedFileId && e.storedFileId === att.storedFileId)
          );
          if (!dup) {
            existingAtts.push(att);
          }
        }
        existingGroup.attachments = existingAtts;
        if (!existingGroup.url && primaryDoc.url) existingGroup.url = primaryDoc.url;
        if (!existingGroup.storedFileId && primaryDoc.storedFileId) existingGroup.storedFileId = primaryDoc.storedFileId;
        return;
      }
      grouped.set(groupKey, primaryDoc);
    }

    ordered.push(primaryDoc);
  });

  return ordered;
}

export function getAppDocuments(app: Application): ApplicationDocument[] {
  const rawList: RawRequirement[] =
    app.requirements ||
    app.Requirements ||
    app.applicationRequirements ||
    app.ApplicationRequirements ||
    app.documents ||
    app.Documents ||
    [];

  if (rawList.length > 0) {
    return mapRawRequirementsToDocuments(rawList, app.submittedAt, undefined, 'req-doc');
  }

  const docs: ApplicationDocument[] = [];
  const rawApplicants = app.applicants || app.Applicants || [];
  for (let aIdx = 0; aIdx < rawApplicants.length; aIdx++) {
    const ap = rawApplicants[aIdx];
    const apReqs: RawRequirement[] = ap.requirements || ap.Requirements || [];
    docs.push(
      ...mapRawRequirementsToDocuments(apReqs, app.submittedAt, ap.id, `ap-${aIdx}-req`)
    );
  }

  return docs;
}

export function getApplicantDocuments(applicant: BulkApplicant): ApplicationDocument[] {
  const rawReqs: RawRequirement[] = applicant.requirements || applicant.Requirements || [];
  if (rawReqs.length === 0) return [];
  return mapRawRequirementsToDocuments(rawReqs, new Date().toISOString(), applicant.id, `${applicant.id}-req`);
}

export function getEnrichedApplicant(applicant: BulkApplicant, _serviceName: string): EnrichedBulkApplicant {
  const hash = (applicant.id + applicant.name)
    .split('')
    .reduce((acc: number, char: string) => acc + char.charCodeAt(0), 0);
  const sex = hash % 2 === 0 ? 'Female' : 'Male';
  const cities = ['Manila', 'Quezon City', 'Cebu City', 'Davao City', 'San Fernando'];
  const provinces = ['Metro Manila', 'Metro Manila', 'Cebu', 'Davao del Sur', 'Pampanga'];
  const regions = [
    'NCR – National Capital Region',
    'NCR – National Capital Region',
    'Region VII – Central Visayas',
    'Region XI – Davao Region',
    'Region III – Central Luzon',
  ];
  const index = hash % cities.length;

  return {
    id: applicant.id,
    name: applicant.name,
    applicationType: applicant.applicationType,
    status: applicant.status,
    includedInSOA: applicant.includedInSOA,
    sex: applicant.sex ?? sex,
    nationality: applicant.nationality ?? 'Filipino',
    streetAddress: applicant.streetAddress ?? `${100 + (hash % 900)} Rizal Avenue`,
    barangay: applicant.barangay ?? `Barangay ${100 + (hash % 800)}`,
    cityMunicipality: applicant.cityMunicipality ?? cities[index],
    province: applicant.province ?? provinces[index],
    region: applicant.region ?? regions[index],
    zipCode: applicant.zipCode ?? `${1000 + (hash % 8999)}`,
    mobileNumber: applicant.mobileNumber ?? `+63 917 ${100 + (hash % 900)} ${1000 + (hash % 8999)}`,
    email: applicant.email ?? `${applicant.name.toLowerCase().replace(/[^a-z0-9]/g, '')}@email.com`,
    schedule: applicant.schedule ?? {
      date: 'August 28, 2026',
      time: '09:00 AM',
      venue: `NTC Region ${index + 1} Office, ${cities[index]}`,
    },
  };
}
