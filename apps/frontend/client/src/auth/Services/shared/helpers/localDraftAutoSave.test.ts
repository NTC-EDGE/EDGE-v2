import {
  saveLocalAutoSavedDraft,
  loadLocalAutoSavedDraft,
  clearLocalAutoSavedDraft,
  clearAllLocalAutoSavedDrafts,
} from "./localDraftAutoSave";
import { initialGeneralApplicant } from "../types/generalApplicantTypes";

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
  };
}

describe("localDraftAutoSave", () => {
  const sampleService = {
    id: "srv-license-1",
    title: "Radio Station License",
    category: "Licenses",
    code: "NTC-1-09",
    description: "License application",
    icon: "radio",
    serviceCategoryId: "cat-1",
    processingDays: 7,
    requirements: [],
    fee: "PHP 100.00",
    time: "7 days",
  };

  beforeEach(() => {
    const memStorage = createMemoryStorage();
    Object.defineProperty(globalThis, "window", {
      value: {
        localStorage: memStorage,
        sessionStorage: createMemoryStorage(),
      },
      configurable: true,
      writable: true,
    });
  });

  it("saves and restores user-scoped drafts while isolating other users", async () => {
    const applicant = {
      ...initialGeneralApplicant(1),
      firstName: "Maria",
      lastName: "Santos",
      uploads: {
        "req-1": { name: "id.pdf", uri: "/api/v2/tenants/t1/storage/files/f1", storedFileId: "f1" },
        "req-dead": { name: "stale.pdf", uri: "blob:http://localhost/dead-id" },
      },
    };

    const savedAt = saveLocalAutoSavedDraft("user_a", {
      pendingServerSync: true,
      activeDraftId: null,
      selectedCategoryId: "cat-1",
      service: sampleService,
      activeWizardService: "general-service",
      wizardStep: 3,
      examWizardStep: 1,
      selectedRegionId: "tenant-r7",
      selectedOfficeId: "office-cebu",
      selectedScheduleId: null,
      appMode: "SINGLE",
      bulkMethod: "MANUAL",
      currentApplicantIndex: 0,
      currentExamApplicantIndex: 0,
      currentGeneralApplicantIndex: 0,
      generalApplicants: [applicant],
      examApplicants: [],
      applicants: [],
    });

    expect(savedAt).not.toBeNull();

    // Another user on the same computer must NOT see user_a's draft
    const otherUserDraft = await loadLocalAutoSavedDraft("user_b");
    expect(otherUserDraft).toBeNull();

    // user_a gets their full draft back with stale blob: URIs stripped safely
    const restored = await loadLocalAutoSavedDraft("user_a");
    expect(restored).not.toBeNull();
    expect(restored?.service.id).toBe("srv-license-1");
    expect(restored?.wizardStep).toBe(3);
    expect(restored?.generalApplicants[0]?.firstName).toBe("Maria");
    expect(restored?.generalApplicants[0]?.uploads["req-1"]).toBeDefined();
    expect(restored?.generalApplicants[0]?.uploads["req-dead"]).toBeUndefined();
  });

  it("clears expired drafts older than 7 days and clears explicitly", async () => {
    saveLocalAutoSavedDraft("user_old", {
      pendingServerSync: false,
      activeDraftId: "draft-1",
      selectedCategoryId: null,
      service: sampleService,
      activeWizardService: "general-service",
      wizardStep: 2,
      examWizardStep: 1,
      selectedRegionId: "tenant-ncr",
      selectedOfficeId: "",
      selectedScheduleId: null,
      appMode: "SINGLE",
      bulkMethod: "MANUAL",
      currentApplicantIndex: 0,
      currentExamApplicantIndex: 0,
      currentGeneralApplicantIndex: 0,
      generalApplicants: [initialGeneralApplicant(1)],
      examApplicants: [],
      applicants: [],
    });

    // Backdate savedAt to 8 days ago
    const raw = window.localStorage.getItem("edge_form_draft_autosave_user_old");
    expect(raw).not.toBeNull();
    const expiredIso = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000).toISOString();
    if (raw !== null) {
      const parsed: unknown = JSON.parse(raw);
      if (typeof parsed === "object" && parsed !== null) {
        window.localStorage.setItem(
          "edge_form_draft_autosave_user_old",
          JSON.stringify({ ...parsed, savedAt: expiredIso })
        );
      }
    }

    const expiredResult = await loadLocalAutoSavedDraft("user_old");
    expect(expiredResult).toBeNull();

    saveLocalAutoSavedDraft("user_c", {
      pendingServerSync: false,
      activeDraftId: null,
      selectedCategoryId: null,
      service: sampleService,
      activeWizardService: "general-service",
      wizardStep: 2,
      examWizardStep: 1,
      selectedRegionId: "tenant-ncr",
      selectedOfficeId: "",
      selectedScheduleId: null,
      appMode: "SINGLE",
      bulkMethod: "MANUAL",
      currentApplicantIndex: 0,
      currentExamApplicantIndex: 0,
      currentGeneralApplicantIndex: 0,
      generalApplicants: [initialGeneralApplicant(1)],
      examApplicants: [],
      applicants: [],
    });

    await clearLocalAutoSavedDraft("user_c");
    expect(await loadLocalAutoSavedDraft("user_c")).toBeNull();

    await clearAllLocalAutoSavedDrafts();
  });
});
