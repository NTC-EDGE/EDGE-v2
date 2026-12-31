const CANONICAL_ID_PHOTO_REQUIREMENT_IDS = new Set<string>([
  '70000000-0000-0000-0000-000000000003',
  '70000000-0000-0000-0000-000000000033',
  '70000000-0000-0000-0000-000000000503',
]);

const EXPLICIT_1X1_PATTERN = /\b(1\s*[x×]\s*1|1"\s*[x×]\s*1"|1\s*by\s*1|1x1)\b/i;
const ID_PHOTO_TITLE_PATTERN = /\b(id\s*picture|id\s*photo|passport\s*photo|passport\s*picture|examinee\s*photo|applicant\s*photo|1x1\s*pic)\b/i;
const NON_ID_PHOTO_DOCUMENT_PATTERN = /\b(photocopy|photo\s*copy|scanned\s*copy|xerox|receipt|affidavit|certificate|license|licence|permit|valid\s+id|government[\s-]*issued\s+id|id\s+card|school\s+id|company\s+id|prc\s+id|tin\s+id|national\s+id|umid|birth\s+cert|transcript|diploma|endorsement|clearance|application\s+form)\b/i;

export function isIdPhotoRequirement(
  id?: string | null,
  name?: string | null,
  description?: string | null
): boolean {
  if (typeof id === 'string') {
    const normalizedId = id.trim().toLowerCase();
    if (normalizedId !== '' && CANONICAL_ID_PHOTO_REQUIREMENT_IDS.has(normalizedId)) {
      return true;
    }
  }

  const nameText = typeof name === 'string' ? name.trim() : '';
  const descText = typeof description === 'string' ? description.trim() : '';

  if (nameText !== '') {
    if (NON_ID_PHOTO_DOCUMENT_PATTERN.test(nameText)) {
      return false;
    }
    if (EXPLICIT_1X1_PATTERN.test(nameText) || ID_PHOTO_TITLE_PATTERN.test(nameText)) {
      return true;
    }
    if (
      /\b(photo|picture|portrait)\b/i.test(nameText) &&
      descText !== '' &&
      !NON_ID_PHOTO_DOCUMENT_PATTERN.test(descText) &&
      (EXPLICIT_1X1_PATTERN.test(descText) || ID_PHOTO_TITLE_PATTERN.test(descText))
    ) {
      return true;
    }
    return false;
  }

  if (descText !== '') {
    if (NON_ID_PHOTO_DOCUMENT_PATTERN.test(descText)) {
      return false;
    }
    return EXPLICIT_1X1_PATTERN.test(descText) || ID_PHOTO_TITLE_PATTERN.test(descText);
  }

  return false;
}
