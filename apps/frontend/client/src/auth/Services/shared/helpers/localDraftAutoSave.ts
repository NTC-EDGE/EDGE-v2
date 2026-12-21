import { Platform } from "react-native";
import type { NTCService } from "../../data/servicesData";
import type { ApplicantData } from "../../accreditation/customer-premises";
import type { ExamApplicantData } from "../../exams/radio-operator";
import type { GeneralApplicantData } from "../types/generalApplicantTypes";

const AUTO_SAVE_KEY_PREFIX = "edge_form_draft_autosave_";
const LEGACY_SESSION_KEY = "edge_active_wizard_session";
const IDB_NAME = "edge_client_local_drafts";
const IDB_STORE = "blobs";
const IDB_VERSION = 1;
const SNAPSHOT_VERSION = 1;
const DRAFT_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

export type AutoSaveWizardKind = "cpe-accreditation" | "radio-operator-exam" | "general-service";

export interface AutoSavedWizardSnapshot {
  version: number;
  userId: string;
  savedAt: string;
  pendingServerSync: boolean;
  activeDraftId: string | null;
  selectedCategoryId: string | null;
  service: NTCService;
  activeWizardService: AutoSaveWizardKind;
  wizardStep: number;
  examWizardStep: number;
  selectedRegionId: string;
  selectedOfficeId: string;
  selectedScheduleId: string | null;
  appMode: "SINGLE" | "BULK" | "";
  bulkMethod: "MANUAL" | "EXCEL";
  currentApplicantIndex: number;
  currentExamApplicantIndex: number;
  currentGeneralApplicantIndex: number;
  generalApplicants: GeneralApplicantData[];
  examApplicants: ExamApplicantData[];
  applicants: ApplicantData[];
}

interface StoredUploadRecord {
  name: string;
  uri: string;
  type?: string;
  storedFileId?: string;
  submittedRequirementId?: string;
  idbBlobKey?: string;
}

interface IndexedDbBlobEntry {
  key: string;
  userId: string;
  name: string;
  type: string;
  blob: Blob;
  savedAt: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isBlobLike(value: unknown): value is Blob {
  return typeof Blob !== "undefined" && value instanceof Blob;
}

function getStorageKey(userId: string): string {
  return `${AUTO_SAVE_KEY_PREFIX}${userId.trim()}`;
}

function hasLocalStorage(): boolean {
  try {
    return Platform.OS === "web" && typeof window !== "undefined" && typeof window.localStorage !== "undefined";
  } catch {
    return false;
  }
}

function hasIndexedDb(): boolean {
  try {
    return Platform.OS === "web" && typeof window !== "undefined" && typeof window.indexedDB !== "undefined";
  } catch {
    return false;
  }
}

function openBlobDatabase(): Promise<IDBDatabase | null> {
  if (!hasIndexedDb()) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const request = window.indexedDB.open(IDB_NAME, IDB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          const store = db.createObjectStore(IDB_STORE, { keyPath: "key" });
          store.createIndex("userId", "userId", { unique: false });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function putBlobsToIndexedDb(entries: IndexedDbBlobEntry[]): Promise<void> {
  if (entries.length === 0) return;
  const db = await openBlobDatabase();
  if (db === null) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, "readwrite");
      const store = tx.objectStore(IDB_STORE);
      for (const entry of entries) {
        store.put(entry);
      }
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
      tx.onabort = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

async function loadBlobsForUserFromIndexedDb(userId: string): Promise<Map<string, IndexedDbBlobEntry>> {
  const result = new Map<string, IndexedDbBlobEntry>();
  const db = await openBlobDatabase();
  if (db === null) return result;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, "readonly");
      const store = tx.objectStore(IDB_STORE);
      const index = store.index("userId");
      const req = index.getAll(IDBKeyRange.only(userId));
      req.onsuccess = () => {
        const items = Array.isArray(req.result) ? req.result : [];
        for (const item of items) {
          if (
            isRecord(item) &&
            typeof item.key === "string" &&
            typeof item.userId === "string" &&
            typeof item.name === "string" &&
            typeof item.type === "string" &&
            isBlobLike(item.blob)
          ) {
            result.set(item.key, {
              key: item.key,
              userId: item.userId,
              name: item.name,
              type: item.type,
              blob: item.blob,
              savedAt: typeof item.savedAt === "number" ? item.savedAt : Date.now(),
            });
          }
        }
        db.close();
        resolve();
      };
      req.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
  return result;
}

async function deleteBlobsForUserFromIndexedDb(userId: string): Promise<void> {
  const db = await openBlobDatabase();
  if (db === null) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, "readwrite");
      const store = tx.objectStore(IDB_STORE);
      const index = store.index("userId");
      const cursorReq = index.openKeyCursor(IDBKeyRange.only(userId));
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (cursor !== null) {
          store.delete(cursor.primaryKey);
          cursor.continue();
        }
      };
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

async function clearAllBlobsFromIndexedDb(): Promise<void> {
  const db = await openBlobDatabase();
  if (db === null) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, "readwrite");
      tx.objectStore(IDB_STORE).clear();
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

function sanitizeSingleUploadRecord(
  rawVal: unknown,
  blobKey: string,
  userId: string,
  blobsToStore: IndexedDbBlobEntry[]
): StoredUploadRecord | string | null {
  if (typeof rawVal === "string") {
    return !rawVal.startsWith("blob:") ? rawVal : null;
  }
  if (!isRecord(rawVal)) {
    return null;
  }

  const name = typeof rawVal.name === "string" ? rawVal.name : "document";
  const uri = typeof rawVal.uri === "string" ? rawVal.uri : "";
  const type = typeof rawVal.type === "string" ? rawVal.type : undefined;
  const storedFileId = typeof rawVal.storedFileId === "string" ? rawVal.storedFileId : undefined;
  const submittedRequirementId =
    typeof rawVal.submittedRequirementId === "string" ? rawVal.submittedRequirementId : undefined;
  const rawFile = rawVal.file;

  if (isBlobLike(rawFile)) {
    blobsToStore.push({
      key: blobKey,
      userId,
      name,
      type: type ?? (rawFile.type || "application/octet-stream"),
      blob: rawFile,
      savedAt: Date.now(),
    });
    return {
      name,
      uri: uri.startsWith("blob:") ? "" : uri,
      type,
      storedFileId,
      submittedRequirementId,
      idbBlobKey: blobKey,
    };
  }

  if (storedFileId !== undefined || (uri.length > 0 && !uri.startsWith("blob:"))) {
    return {
      name,
      uri: uri.startsWith("blob:") ? "" : uri,
      type,
      storedFileId,
      submittedRequirementId,
      idbBlobKey: typeof rawVal.idbBlobKey === "string" ? rawVal.idbBlobKey : undefined,
    };
  }

  return null;
}

function sanitizeUploadsForStorage(
  uploads: unknown,
  userId: string,
  bucketPrefix: string,
  applicantIndex: number,
  blobsToStore: IndexedDbBlobEntry[]
): Record<string, StoredUploadRecord | StoredUploadRecord[] | string> {
  const sanitized: Record<string, StoredUploadRecord | StoredUploadRecord[] | string> = {};
  if (!isRecord(uploads)) {
    return sanitized;
  }

  for (const [slotKey, rawVal] of Object.entries(uploads)) {
    if (Array.isArray(rawVal)) {
      const sanitizedList: StoredUploadRecord[] = [];
      for (let fileIdx = 0; fileIdx < rawVal.length; fileIdx++) {
        const blobKey = `${userId}:${bucketPrefix}:${applicantIndex}:${slotKey}:${fileIdx}`;
        const cleaned = sanitizeSingleUploadRecord(rawVal[fileIdx], blobKey, userId, blobsToStore);
        if (cleaned !== null) {
          if (typeof cleaned === "string") {
            sanitizedList.push({ name: cleaned, uri: "" });
          } else {
            sanitizedList.push(cleaned);
          }
        }
      }
      if (sanitizedList.length > 0) {
        sanitized[slotKey] = sanitizedList;
      }
      continue;
    }

    const blobKey = `${userId}:${bucketPrefix}:${applicantIndex}:${slotKey}`;
    const cleaned = sanitizeSingleUploadRecord(rawVal, blobKey, userId, blobsToStore);
    if (cleaned !== null) {
      sanitized[slotKey] = cleaned;
    }
  }

  return sanitized;
}

type RestoredUploadItem = {
  name: string;
  uri: string;
  type?: string;
  storedFileId?: string;
  submittedRequirementId?: string;
  file?: Blob;
};

function rehydrateSingleUploadRecord(
  rawVal: unknown,
  blobMap: Map<string, IndexedDbBlobEntry>
): RestoredUploadItem | string | null {
  if (typeof rawVal === "string") {
    return !rawVal.startsWith("blob:") ? rawVal : null;
  }
  if (!isRecord(rawVal)) {
    return null;
  }

  const name = typeof rawVal.name === "string" ? rawVal.name : "document";
  const storedUri = typeof rawVal.uri === "string" ? rawVal.uri : "";
  const type = typeof rawVal.type === "string" ? rawVal.type : undefined;
  const storedFileId = typeof rawVal.storedFileId === "string" ? rawVal.storedFileId : undefined;
  const submittedRequirementId =
    typeof rawVal.submittedRequirementId === "string" ? rawVal.submittedRequirementId : undefined;
  const idbBlobKey = typeof rawVal.idbBlobKey === "string" ? rawVal.idbBlobKey : undefined;

  if (idbBlobKey !== undefined) {
    const blobEntry = blobMap.get(idbBlobKey);
    if (blobEntry !== undefined) {
      const objectUrl =
        typeof URL !== "undefined" && typeof URL.createObjectURL === "function"
          ? URL.createObjectURL(blobEntry.blob)
          : storedUri;
      let restoredFile: Blob = blobEntry.blob;
      if (typeof File !== "undefined") {
        try {
          restoredFile = new File([blobEntry.blob], blobEntry.name, {
            type: blobEntry.type || blobEntry.blob.type,
          });
        } catch {
          restoredFile = blobEntry.blob;
        }
      }
      return {
        name: blobEntry.name,
        uri: objectUrl,
        type: type ?? blobEntry.type,
        storedFileId,
        submittedRequirementId,
        file: restoredFile,
      };
    }
  }

  if (storedFileId !== undefined || (storedUri.length > 0 && !storedUri.startsWith("blob:"))) {
    return {
      name,
      uri: storedUri,
      type,
      storedFileId,
      submittedRequirementId,
    };
  }

  return null;
}

function rehydrateUploadsFromStorage(
  uploads: unknown,
  blobMap: Map<string, IndexedDbBlobEntry>
): Record<string, RestoredUploadItem | RestoredUploadItem[] | string> {
  const restored: Record<string, RestoredUploadItem | RestoredUploadItem[] | string> = {};
  if (!isRecord(uploads)) {
    return restored;
  }

  for (const [slotKey, rawVal] of Object.entries(uploads)) {
    if (Array.isArray(rawVal)) {
      const restoredList: RestoredUploadItem[] = [];
      for (const entry of rawVal) {
        const item = rehydrateSingleUploadRecord(entry, blobMap);
        if (item !== null) {
          if (typeof item === "string") {
            restoredList.push({ name: item, uri: "" });
          } else {
            restoredList.push(item);
          }
        }
      }
      if (restoredList.length > 0) {
        restored[slotKey] = restoredList;
      }
      continue;
    }

    const item = rehydrateSingleUploadRecord(rawVal, blobMap);
    if (item !== null) {
      restored[slotKey] = item;
    }
  }

  return restored;
}

function isValidWizardKind(value: unknown): value is AutoSaveWizardKind {
  return value === "general-service" || value === "radio-operator-exam" || value === "cpe-accreditation";
}

function isValidService(value: unknown): value is NTCService {
  return isRecord(value) && typeof value.id === "string" && value.id.trim().length > 0 && typeof value.title === "string";
}

export function saveLocalAutoSavedDraft(
  userId: string,
  input: Omit<AutoSavedWizardSnapshot, "version" | "userId" | "savedAt">
): string | null {
  const cleanUserId = userId.trim();
  if (cleanUserId.length === 0 || !hasLocalStorage()) {
    return null;
  }

  const savedAt = new Date().toISOString();
  const blobsToStore: IndexedDbBlobEntry[] = [];

  const sanitizedGeneral = input.generalApplicants.map((app, idx) => ({
    ...app,
    uploads: sanitizeUploadsForStorage(app.uploads, cleanUserId, "gen", idx, blobsToStore),
  }));

  const sanitizedExam = input.examApplicants.map((app, idx) => ({
    ...app,
    uploads: sanitizeUploadsForStorage(app.uploads, cleanUserId, "exam", idx, blobsToStore),
  }));

  const sanitizedCpe = input.applicants.map((app, idx) => ({
    ...app,
    uploads: sanitizeUploadsForStorage(app.uploads, cleanUserId, "cpe", idx, blobsToStore),
  }));

  const payload = {
    version: SNAPSHOT_VERSION,
    userId: cleanUserId,
    savedAt,
    pendingServerSync: input.pendingServerSync,
    activeDraftId: input.activeDraftId,
    selectedCategoryId: input.selectedCategoryId,
    service: input.service,
    activeWizardService: input.activeWizardService,
    wizardStep: input.wizardStep,
    examWizardStep: input.examWizardStep,
    selectedRegionId: input.selectedRegionId,
    selectedOfficeId: input.selectedOfficeId,
    selectedScheduleId: input.selectedScheduleId,
    appMode: input.appMode,
    bulkMethod: input.bulkMethod,
    currentApplicantIndex: input.currentApplicantIndex,
    currentExamApplicantIndex: input.currentExamApplicantIndex,
    currentGeneralApplicantIndex: input.currentGeneralApplicantIndex,
    generalApplicants: sanitizedGeneral,
    examApplicants: sanitizedExam,
    applicants: sanitizedCpe,
  };

  try {
    window.localStorage.setItem(getStorageKey(cleanUserId), JSON.stringify(payload));
  } catch {
    return null;
  }

  if (blobsToStore.length > 0) {
    void putBlobsToIndexedDb(blobsToStore);
  }

  return savedAt;
}

export async function loadLocalAutoSavedDraft(userId: string): Promise<AutoSavedWizardSnapshot | null> {
  const cleanUserId = userId.trim();
  if (cleanUserId.length === 0 || !hasLocalStorage()) {
    return null;
  }

  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(getStorageKey(cleanUserId));
  } catch {
    return null;
  }
  if (raw === null || raw.trim().length === 0) {
    return null;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    void clearLocalAutoSavedDraft(cleanUserId);
    return null;
  }

  if (
    !isRecord(parsed) ||
    parsed.version !== SNAPSHOT_VERSION ||
    parsed.userId !== cleanUserId ||
    typeof parsed.savedAt !== "string" ||
    !isValidService(parsed.service) ||
    !isValidWizardKind(parsed.activeWizardService)
  ) {
    void clearLocalAutoSavedDraft(cleanUserId);
    return null;
  }

  const savedTs = Date.parse(parsed.savedAt);
  if (Number.isNaN(savedTs) || Date.now() - savedTs > DRAFT_TTL_MS) {
    void clearLocalAutoSavedDraft(cleanUserId);
    return null;
  }

  const blobMap = await loadBlobsForUserFromIndexedDb(cleanUserId);

  const generalApplicants: GeneralApplicantData[] = Array.isArray(parsed.generalApplicants)
    ? parsed.generalApplicants
        .filter((item): item is GeneralApplicantData => isRecord(item) && typeof item.id === "number")
        .map((item) => ({
          ...item,
          uploads: rehydrateUploadsFromStorage(item.uploads, blobMap),
        }))
    : [];

  const examApplicants: ExamApplicantData[] = Array.isArray(parsed.examApplicants)
    ? parsed.examApplicants
        .filter((item): item is ExamApplicantData => isRecord(item) && typeof item.id === "number")
        .map((item) => ({
          ...item,
          uploads: rehydrateUploadsFromStorage(item.uploads, blobMap),
        }))
    : [];

  const applicants: ApplicantData[] = Array.isArray(parsed.applicants)
    ? parsed.applicants
        .filter((item): item is ApplicantData => isRecord(item) && typeof item.id === "number")
        .map((item) => ({
          ...item,
          uploads: rehydrateUploadsFromStorage(item.uploads, blobMap),
        }))
    : [];

  const appMode =
    parsed.appMode === "SINGLE" || parsed.appMode === "BULK" || parsed.appMode === ""
      ? parsed.appMode
      : "SINGLE";
  const bulkMethod = parsed.bulkMethod === "EXCEL" ? "EXCEL" : "MANUAL";

  return {
    version: SNAPSHOT_VERSION,
    userId: cleanUserId,
    savedAt: parsed.savedAt,
    pendingServerSync: parsed.pendingServerSync === true,
    activeDraftId: typeof parsed.activeDraftId === "string" ? parsed.activeDraftId : null,
    selectedCategoryId: typeof parsed.selectedCategoryId === "string" ? parsed.selectedCategoryId : null,
    service: parsed.service,
    activeWizardService: parsed.activeWizardService,
    wizardStep: typeof parsed.wizardStep === "number" && parsed.wizardStep >= 1 ? parsed.wizardStep : 1,
    examWizardStep: typeof parsed.examWizardStep === "number" && parsed.examWizardStep >= 1 ? parsed.examWizardStep : 1,
    selectedRegionId: typeof parsed.selectedRegionId === "string" ? parsed.selectedRegionId : "",
    selectedOfficeId: typeof parsed.selectedOfficeId === "string" ? parsed.selectedOfficeId : "",
    selectedScheduleId: typeof parsed.selectedScheduleId === "string" ? parsed.selectedScheduleId : null,
    appMode,
    bulkMethod,
    currentApplicantIndex: typeof parsed.currentApplicantIndex === "number" ? parsed.currentApplicantIndex : 0,
    currentExamApplicantIndex: typeof parsed.currentExamApplicantIndex === "number" ? parsed.currentExamApplicantIndex : 0,
    currentGeneralApplicantIndex: typeof parsed.currentGeneralApplicantIndex === "number" ? parsed.currentGeneralApplicantIndex : 0,
    generalApplicants,
    examApplicants,
    applicants,
  };
}

export async function clearLocalAutoSavedDraft(userId: string | null | undefined): Promise<void> {
  if (hasLocalStorage()) {
    try {
      if (typeof userId === "string" && userId.trim().length > 0) {
        window.localStorage.removeItem(getStorageKey(userId));
      }
      if (typeof window.sessionStorage !== "undefined") {
        window.sessionStorage.removeItem(LEGACY_SESSION_KEY);
      }
    } catch {
      // ignore storage access errors
    }
  }

  if (typeof userId === "string" && userId.trim().length > 0) {
    await deleteBlobsForUserFromIndexedDb(userId.trim());
  }
}

export async function clearAllLocalAutoSavedDrafts(): Promise<void> {
  if (hasLocalStorage()) {
    try {
      const keysToRemove: string[] = [];
      for (let i = 0; i < window.localStorage.length; i++) {
        const key = window.localStorage.key(i);
        if (key !== null && key.startsWith(AUTO_SAVE_KEY_PREFIX)) {
          keysToRemove.push(key);
        }
      }
      for (const k of keysToRemove) {
        window.localStorage.removeItem(k);
      }
      if (typeof window.sessionStorage !== "undefined") {
        window.sessionStorage.removeItem(LEGACY_SESSION_KEY);
      }
    } catch {
      // ignore storage access errors
    }
  }
  await clearAllBlobsFromIndexedDb();
}
