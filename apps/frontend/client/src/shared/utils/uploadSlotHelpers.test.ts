import {
  MAX_ATTACHMENTS_PER_REQUIREMENT,
  normalizeUploadSlot,
  appendUploadFiles,
  removeUploadFileAt,
  replaceUploadFileAt,
} from "./uploadSlotHelpers";

describe("uploadSlotHelpers", () => {
  it("normalizes legacy single objects, strings, and arrays", () => {
    expect(normalizeUploadSlot(undefined)).toEqual([]);
    expect(normalizeUploadSlot("  id.pdf ")).toEqual([{ name: "id.pdf" }]);
    expect(
      normalizeUploadSlot({ name: "doc.pdf", uri: "/api/files/1", storedFileId: "1" })
    ).toEqual([{ name: "doc.pdf", uri: "/api/files/1", storedFileId: "1" }]);
    expect(
      normalizeUploadSlot([
        { name: "p1.jpg", uri: "data:image/jpeg;base64,1" },
        { name: "p2.jpg", uri: "data:image/jpeg;base64,2" },
      ])
    ).toHaveLength(2);
  });

  it("appends files up to MAX_ATTACHMENTS_PER_REQUIREMENT and reports skipped count", () => {
    const initial = Array.from({ length: MAX_ATTACHMENTS_PER_REQUIREMENT - 1 }, (_, i) => ({
      name: `page_${i + 1}.jpg`,
      uri: `data:image/jpeg;base64,${i}`,
    }));
    const incoming = [
      { name: "page_15.jpg", uri: "data:image/jpeg;base64,15" },
      { name: "page_16.jpg", uri: "data:image/jpeg;base64,16" },
    ];

    const { next, skippedCount } = appendUploadFiles(initial, incoming);
    expect(next).toHaveLength(MAX_ATTACHMENTS_PER_REQUIREMENT);
    expect(skippedCount).toBe(1);
    expect(next[MAX_ATTACHMENTS_PER_REQUIREMENT - 1]?.name).toBe("page_15.jpg");
  });

  it("removes individual files and returns undefined when last file is removed", () => {
    const twoFiles = [
      { name: "p1.pdf", uri: "/f1" },
      { name: "p2.pdf", uri: "/f2" },
    ];
    const afterFirst = removeUploadFileAt(twoFiles, 0);
    expect(afterFirst).toEqual([{ name: "p2.pdf", uri: "/f2" }]);
    expect(removeUploadFileAt(afterFirst, 0)).toBeUndefined();
  });

  it("replaces only the targeted file index when editing a specific page", () => {
    const files = [
      { name: "p1.jpg", uri: "/f1" },
      { name: "p2.jpg", uri: "/f2" },
      { name: "p3.jpg", uri: "/f3" },
    ];
    const updated = replaceUploadFileAt(files, 1, { name: "p2_cropped.jpg", uri: "/f2-cropped" });
    expect(updated[0]?.name).toBe("p1.jpg");
    expect(updated[1]?.name).toBe("p2_cropped.jpg");
    expect(updated[2]?.name).toBe("p3.jpg");
  });
});
