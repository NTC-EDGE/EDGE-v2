import React, { useState, useEffect, useRef, useCallback } from "react";
import { View, Text, TouchableOpacity, Image, StyleSheet, Alert, Platform, useWindowDimensions } from "react-native";
import { Icon, EditedImageResult, ImageCropRotateModal, isIdPhotoRequirement } from "@edge/ui";
import { COLORS, TYPOGRAPHY } from "../theme/tokens";
import * as DocumentPicker from "expo-document-picker";
import * as ImagePicker from "expo-image-picker";
import { UploadChoiceDialog } from "../../auth/Services/shared/components/UploadChoiceDialog";
import { DocumentPreviewModal } from "./DocumentPreviewModal";
import { CameraCaptureModal, CapturedPhoto } from "./CameraCaptureModal";
import {
  UploadedFileItem,
  UploadSlotValue,
  MAX_ATTACHMENTS_PER_REQUIREMENT,
  normalizeUploadSlot,
  appendUploadFiles,
  removeUploadFileAt,
  replaceUploadFileAt,
} from "../utils/uploadSlotHelpers";

export interface DocumentRequirement {
  key: string;       // Unique lookup key in uploads object
  label: string;     // Display label
  required?: boolean;
  hint?: string;
  description?: string;
}

export type UploadedFile = UploadedFileItem;

interface MatchedUploadEntry {
  matchedKey: string;
  files: UploadedFileItem[];
}

function findUploadEntryForReq(
  uploads: Record<string, UploadSlotValue>,
  req: DocumentRequirement | undefined,
  index: number
): MatchedUploadEntry | null {
  if (!req) return null;
  const rawId = req.key.startsWith("req-") ? req.key.slice(4) : req.key;
  const cleanLabel = req.label.replace(/\*$/, "").trim();
  const candidateKeys = [
    req.key,
    rawId,
    `req-${index}`,
    `req-gen-${index}`,
    String(index),
    req.label,
    cleanLabel,
  ].filter((k) => k.length > 0);

  for (const k of candidateKeys) {
    const val = uploads[k];
    const files = normalizeUploadSlot(val);
    if (files.length > 0) {
      return { matchedKey: k, files };
    }
  }
  return null;
}

function isImageItem(item: UploadedFileItem): boolean {
  const fileUri = typeof item.uri === "string" ? item.uri : "";
  if (fileUri.trim() === "") return false;
  const nameOrUriLower = `${item.name || ""} ${fileUri}`.toLowerCase();
  const fileType = typeof item.type === "string" ? item.type.toLowerCase() : "";
  return (
    nameOrUriLower.includes(".png") ||
    nameOrUriLower.includes(".jpg") ||
    nameOrUriLower.includes(".jpeg") ||
    nameOrUriLower.includes(".webp") ||
    nameOrUriLower.includes(".gif") ||
    fileUri.startsWith("data:image") ||
    fileType.startsWith("image/")
  );
}

function readBlobAsDataUri(blob: Blob, fallbackUri: string): Promise<string> {
  return new Promise((resolve) => {
    if (typeof FileReader === "undefined") {
      resolve(fallbackUri);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      resolve(typeof reader.result === "string" ? reader.result : fallbackUri);
    };
    reader.onerror = () => {
      resolve(fallbackUri);
    };
    reader.readAsDataURL(blob);
  });
}

function resolveDomDropTarget(node: unknown): HTMLElement | null {
  if (typeof node !== "object" || node === null) return null;
  if ("addEventListener" in node && typeof node.addEventListener === "function") {
    if (typeof HTMLElement !== "undefined" && node instanceof HTMLElement) {
      return node;
    }
  }
  if ("children" in node && node.children !== null && typeof node.children === "object" && "0" in node.children) {
    const firstChild = node.children[0];
    if (typeof HTMLElement !== "undefined" && firstChild instanceof HTMLElement) {
      return firstChild;
    }
  }
  return null;
}

interface SharedDocumentUploadProps {
  requirements: DocumentRequirement[];
  uploads: Record<string, UploadSlotValue>;
  onUpload: (key: string, file: UploadedFileItem | UploadedFileItem[]) => void;
  onRemove: (key: string) => void;
  isWeb: boolean;
  errors?: Record<string, string>;
}

export function SharedDocumentUpload({
  requirements,
  uploads = {},
  onUpload,
  onRemove,
  isWeb,
  errors = {},
}: SharedDocumentUploadProps) {
  const { width } = useWindowDimensions();
  const isDesktop = width >= 768;
  const isWebLayout = isDesktop && isWeb !== false;
  const safeUploads = uploads ?? {};
  const [selectedReqIndex, setSelectedReqIndex] = useState(0);
  const [isSheetOpen, setIsSheetOpen] = useState(false);
  const [isCameraModalOpen, setIsCameraModalOpen] = useState(false);
  const [activeSlotKey, setActiveSlotKey] = useState<string | null>(null);
  const [activeReplaceIndex, setActiveReplaceIndex] = useState<number | null>(null);
  const [isDraggingOver, setIsDraggingOver] = useState(false);

  const [previewFile, setPreviewFile] = useState<{ name: string; uri?: string; type?: string } | string | null>(null);
  const [previewLabel, setPreviewLabel] = useState<string>("");
  const [previewIsIdPhoto, setPreviewIsIdPhoto] = useState<boolean>(false);
  const [previewFileIndex, setPreviewFileIndex] = useState<number>(0);
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const [imageLoadErrors, setImageLoadErrors] = useState<Record<string, boolean>>({});
  const [pendingIdCrop, setPendingIdCrop] = useState<{
    slotKey: string;
    uri: string;
    fileName: string;
    label: string;
    shouldRevokeUri: boolean;
  } | null>(null);

  const findRequirementWithIndex = useCallback(
    (slotKey?: string | null): { req: DocumentRequirement; index: number } | undefined => {
      if (!slotKey) return undefined;
      const idx = requirements.findIndex((r) => r.key === slotKey);
      if (idx >= 0) {
        return { req: requirements[idx], index: idx };
      }
      return undefined;
    },
    [requirements]
  );

  const isSlotIdPhoto = useCallback(
    (req?: DocumentRequirement): boolean => {
      if (!req) return false;
      const rawId = req.key.startsWith("req-") ? req.key.slice(4) : req.key;
      return isIdPhotoRequirement(rawId, req.label, req.description || req.hint);
    },
    []
  );

  const getSlotFiles = useCallback(
    (slotKey: string): { matchedKey: string; files: UploadedFileItem[] } => {
      const reqMatch = findRequirementWithIndex(slotKey);
      if (reqMatch !== undefined) {
        const found = findUploadEntryForReq(safeUploads, reqMatch.req, reqMatch.index);
        if (found !== null) {
          return found;
        }
      }
      return {
        matchedKey: slotKey,
        files: normalizeUploadSlot(safeUploads[slotKey]),
      };
    },
    [findRequirementWithIndex, safeUploads]
  );

  const commitIncomingFiles = useCallback(
    (
      slotKey: string,
      incoming: UploadedFileItem[],
      requiresIdPhoto: boolean,
      replaceIndex: number | null
    ) => {
      if (incoming.length === 0) return;
      const { matchedKey, files: existingFiles } = getSlotFiles(slotKey);

      setImageLoadErrors((prev) => {
        const next = { ...prev };
        Object.keys(next).forEach((errKey) => {
          if (errKey === slotKey || errKey.startsWith(`${slotKey}:`) || errKey.startsWith(`${matchedKey}:`)) {
            delete next[errKey];
          }
        });
        return next;
      });

      if (requiresIdPhoto) {
        onUpload(matchedKey, incoming[0]);
        return;
      }

      if (replaceIndex !== null && replaceIndex >= 0 && replaceIndex < existingFiles.length) {
        const nextFiles = replaceUploadFileAt(existingFiles, replaceIndex, incoming[0]);
        onUpload(matchedKey, nextFiles.length === 1 ? nextFiles[0] : nextFiles);
        return;
      }

      const { next, skippedCount } = appendUploadFiles(
        existingFiles,
        incoming,
        MAX_ATTACHMENTS_PER_REQUIREMENT
      );
      if (skippedCount > 0) {
        Alert.alert(
          "Attachment Limit Reached",
          `Up to ${MAX_ATTACHMENTS_PER_REQUIREMENT} files can be attached per requirement. ${skippedCount} file(s) were not added.`
        );
      }
      if (next.length > 0) {
        onUpload(matchedKey, next.length === 1 ? next[0] : next);
      }
    },
    [getSlotFiles, onUpload]
  );

  const openPendingIdCrop = useCallback(
    (slotKey: string, uri: string, fileName: string, label: string, shouldRevokeUri: boolean) => {
      setPendingIdCrop((prev) => {
        if (prev !== null && prev.shouldRevokeUri && prev.uri.startsWith("blob:") && typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function") {
          URL.revokeObjectURL(prev.uri);
        }
        return { slotKey, uri, fileName, label, shouldRevokeUri };
      });
    },
    []
  );

  const closePendingIdCrop = useCallback(() => {
    setPendingIdCrop((prev) => {
      if (prev !== null && prev.shouldRevokeUri && prev.uri.startsWith("blob:") && typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function") {
        URL.revokeObjectURL(prev.uri);
      }
      return null;
    });
  }, []);

  const handleApplyPendingIdCrop = useCallback(
    (result: EditedImageResult) => {
      if (pendingIdCrop === null) return;
      const targetKey = pendingIdCrop.slotKey;
      if (pendingIdCrop.shouldRevokeUri && pendingIdCrop.uri.startsWith("blob:") && typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function") {
        URL.revokeObjectURL(pendingIdCrop.uri);
      }
      setPendingIdCrop(null);
      commitIncomingFiles(
        targetKey,
        [
          {
            name: result.name || "id_photo_1x1.jpg",
            uri: result.uri,
            type: result.type || "image/jpeg",
            file: result.file ?? result.blob,
          },
        ],
        true,
        null
      );
    },
    [pendingIdCrop, commitIncomingFiles]
  );

  // Safely clamp selected index in case requirements list changes dynamically
  const activeIndex = Math.max(0, Math.min(selectedReqIndex, requirements.length - 1));
  const activeReq = requirements[activeIndex];
  const activeFoundUpload = activeReq ? findUploadEntryForReq(safeUploads, activeReq, activeIndex) : null;
  const activeFileCount = activeFoundUpload?.files.length ?? 0;
  const dropzoneRef = useRef<View | null>(null);

  const handleRemoveFileAt = useCallback(
    (slotKey: string, matchedKey: string, fileIndex: number) => {
      setIsPreviewOpen(false);
      setPreviewFile(null);
      const { files: currentFiles } = getSlotFiles(slotKey);
      const remaining = removeUploadFileAt(currentFiles, fileIndex);
      setImageLoadErrors((prev) => {
        const next = { ...prev };
        Object.keys(next).forEach((errKey) => {
          if (errKey === slotKey || errKey.startsWith(`${slotKey}:`) || errKey.startsWith(`${matchedKey}:`)) {
            delete next[errKey];
          }
        });
        return next;
      });
      if (remaining === undefined) {
        onRemove(slotKey);
        if (matchedKey !== slotKey) {
          onRemove(matchedKey);
        }
      } else {
        onUpload(matchedKey, remaining.length === 1 ? remaining[0] : remaining);
      }
    },
    [getSlotFiles, onRemove, onUpload]
  );

  const handleImageLoadFailure = useCallback((errorKey: string) => {
    setImageLoadErrors((prev) => ({ ...prev, [errorKey]: true }));
  }, []);

  // Proactively validate and clear only truly empty/ghost upload entries
  useEffect(() => {
    if (!uploads) return;
    Object.entries(uploads).forEach(([key, val]) => {
      if (val === undefined || val === null) return;
      if (typeof val === "string") {
        const trimmedLower = val.trim().toLowerCase();
        if (trimmedLower === "" || trimmedLower === "none" || trimmedLower === "null" || trimmedLower === "undefined") {
          onRemove(key);
        }
      } else if (Array.isArray(val)) {
        if (normalizeUploadSlot(val).length === 0) {
          onRemove(key);
        }
      } else if (typeof val === "object") {
        const uri = typeof val.uri === "string" ? val.uri.trim() : "";
        const storedId = typeof val.storedFileId === "string" ? val.storedFileId.trim() : "";
        const name = typeof val.name === "string" ? val.name.trim() : "";
        const hasFile = Boolean(val.file);
        if (!uri && !hasFile && !storedId && !name) {
          onRemove(key);
        }
      }
    });
  }, [uploads, onRemove]);

  // Prevent default browser behavior on web (opening dropped files in a new tab)
  useEffect(() => {
    if (Platform.OS !== "web" || typeof window === "undefined") return;

    const preventDefaultWindowDrop = (e: DragEvent) => {
      e.preventDefault();
    };

    window.addEventListener("dragover", preventDefaultWindowDrop);
    window.addEventListener("drop", preventDefaultWindowDrop);

    return () => {
      window.removeEventListener("dragover", preventDefaultWindowDrop);
      window.removeEventListener("drop", preventDefaultWindowDrop);
    };
  }, []);

  const handleFileDrop = useCallback(
    async (files: FileList | File[] | null | undefined, targetKey?: string) => {
      const slotKey = targetKey || activeReq?.key;
      if (!slotKey || !files || files.length === 0) return;

      const fileList = Array.from(files).filter((f): f is File => Boolean(f));
      if (fileList.length === 0) return;

      const targetReq = findRequirementWithIndex(slotKey)?.req ?? activeReq;
      const requiresIdPhoto = isSlotIdPhoto(targetReq);
      const imageExts = ["png", "jpg", "jpeg", "webp"];
      const validExts = ["pdf", ...imageExts];

      if (requiresIdPhoto) {
        const file = fileList[0];
        const fileName = file.name || "id_photo.jpg";
        const ext = fileName.toLowerCase().split(".").pop() || "";
        const rawType = typeof file.type === "string" ? file.type : "";
        const isImageFile = (rawType !== "" && rawType.startsWith("image/")) || imageExts.includes(ext);
        if (!isImageFile) {
          Alert.alert(
            "Image Required",
            "Please upload an image file (JPEG, PNG, or WEBP) for a 1×1 ID photo."
          );
          return;
        }
        const fileUri =
          typeof URL !== "undefined" && typeof URL.createObjectURL === "function"
            ? URL.createObjectURL(file)
            : "";
        openPendingIdCrop(
          slotKey,
          fileUri,
          fileName,
          targetReq?.label || "1×1 ID Photo",
          fileUri.startsWith("blob:")
        );
        return;
      }

      const validFiles: File[] = [];
      let unsupportedCount = 0;
      for (const file of fileList) {
        const fileName = file.name || "uploaded_document";
        const ext = fileName.toLowerCase().split(".").pop() || "";
        const rawType = typeof file.type === "string" ? file.type : "";
        const isImageOrPdf =
          (rawType !== "" && (rawType.startsWith("image/") || rawType === "application/pdf")) ||
          validExts.includes(ext);
        if (isImageOrPdf) {
          validFiles.push(file);
        } else {
          unsupportedCount += 1;
        }
      }

      if (validFiles.length === 0) {
        Alert.alert(
          "Unsupported Format",
          "Please upload clear scanned PDF documents or image files (PNG, JPEG, WEBP)."
        );
        return;
      }

      if (unsupportedCount > 0) {
        Alert.alert(
          "Some Files Skipped",
          `${unsupportedCount} unsupported file(s) were skipped. Only PDF, PNG, JPEG, and WEBP are supported.`
        );
      }

      const preparedItems = await Promise.all(
        validFiles.map(async (file): Promise<UploadedFileItem> => {
          const fallbackUri =
            typeof URL !== "undefined" && typeof URL.createObjectURL === "function"
              ? URL.createObjectURL(file)
              : "";
          const dataUri = await readBlobAsDataUri(file, fallbackUri);
          return {
            name: file.name || "uploaded_document",
            uri: dataUri,
            type: file.type || undefined,
            file,
          };
        })
      );

      commitIncomingFiles(slotKey, preparedItems, false, null);
    },
    [activeReq, findRequirementWithIndex, isSlotIdPhoto, openPendingIdCrop, commitIncomingFiles]
  );

  // Attach native drag and drop listeners to dropzone DOM element on Web
  useEffect(() => {
    if (Platform.OS !== "web") return;
    const target = resolveDomDropTarget(dropzoneRef.current);
    if (!target) return;

    const onDragOver = (e: DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.dataTransfer) {
        e.dataTransfer.dropEffect = "copy";
      }
      setIsDraggingOver(true);
    };

    const onDragEnter = (e: DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDraggingOver(true);
    };

    const onDragLeave = (e: DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDraggingOver(false);
    };

    const onDrop = (e: DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDraggingOver(false);
      if (e.dataTransfer && e.dataTransfer.files) {
        void handleFileDrop(e.dataTransfer.files, activeReq?.key);
      }
    };

    target.addEventListener("dragover", onDragOver);
    target.addEventListener("dragenter", onDragEnter);
    target.addEventListener("dragleave", onDragLeave);
    target.addEventListener("drop", onDrop);

    return () => {
      target.removeEventListener("dragover", onDragOver);
      target.removeEventListener("dragenter", onDragEnter);
      target.removeEventListener("dragleave", onDragLeave);
      target.removeEventListener("drop", onDrop);
    };
  }, [activeReq?.key, activeFileCount, handleFileDrop]);

  const triggerUpload = (key: string, replaceIndex: number | null = null) => {
    setActiveSlotKey(key);
    setActiveReplaceIndex(replaceIndex);
    setIsSheetOpen(true);
  };

  const handleDocumentPick = async () => {
    if (!activeSlotKey) return;
    const targetSlotKey = activeSlotKey;
    const replaceIdx = activeReplaceIndex;
    setIsSheetOpen(false);
    setActiveReplaceIndex(null);

    const targetReq = findRequirementWithIndex(targetSlotKey)?.req ?? activeReq;
    const requiresIdPhoto = isSlotIdPhoto(targetReq);
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: requiresIdPhoto ? ["image/*"] : ["application/pdf", "image/*"],
        multiple: !requiresIdPhoto && replaceIdx === null,
        copyToCacheDirectory: true,
      });
      if (result.canceled || !result.assets || result.assets.length === 0) return;

      if (requiresIdPhoto) {
        const asset = result.assets[0];
        if (!asset) return;
        const rawWebFile = "file" in asset && asset.file instanceof Blob ? asset.file : undefined;
        const resolvedName =
          asset.name ||
          (rawWebFile && "name" in rawWebFile && typeof rawWebFile.name === "string"
            ? rawWebFile.name
            : "id_photo.jpg");
        const resolvedType =
          (typeof asset.mimeType === "string" && asset.mimeType) ||
          (rawWebFile?.type ? rawWebFile.type : undefined);
        const ext = resolvedName.toLowerCase().split(".").pop() || "";
        const isImg =
          (typeof resolvedType === "string" && resolvedType.startsWith("image/")) ||
          ["png", "jpg", "jpeg", "webp"].includes(ext) ||
          (typeof asset.uri === "string" && asset.uri.startsWith("data:image"));
        if (!isImg) {
          Alert.alert("Image Required", "Please select an image file (JPEG, PNG, or WEBP) for a 1×1 ID photo.");
          return;
        }
        const previewUri =
          rawWebFile !== undefined && typeof URL !== "undefined" && typeof URL.createObjectURL === "function"
            ? URL.createObjectURL(rawWebFile)
            : asset.uri || "";
        openPendingIdCrop(
          targetSlotKey,
          previewUri,
          resolvedName,
          targetReq?.label || "1×1 ID Photo",
          rawWebFile !== undefined && previewUri.startsWith("blob:")
        );
        return;
      }

      const selectedAssets = replaceIdx !== null ? result.assets.slice(0, 1) : result.assets;
      const preparedItems = await Promise.all(
        selectedAssets.map(async (asset): Promise<UploadedFileItem> => {
          const rawWebFile = "file" in asset && asset.file instanceof Blob ? asset.file : undefined;
          const resolvedName =
            asset.name ||
            (rawWebFile && "name" in rawWebFile && typeof rawWebFile.name === "string"
              ? rawWebFile.name
              : "document");
          const resolvedType =
            (typeof asset.mimeType === "string" && asset.mimeType) ||
            (rawWebFile?.type ? rawWebFile.type : undefined);
          const resolvedUri =
            rawWebFile !== undefined
              ? await readBlobAsDataUri(rawWebFile, asset.uri || "")
              : asset.uri || "";
          return {
            name: resolvedName,
            uri: resolvedUri,
            type: resolvedType,
            file: rawWebFile,
          };
        })
      );

      commitIncomingFiles(targetSlotKey, preparedItems, false, replaceIdx);
    } catch (err) {
      console.error("Document picking error:", err);
      Alert.alert("Error", "Failed to select document.");
    }
  };

  const handleCameraCapture = (captured: CapturedPhoto) => {
    if (!activeSlotKey) return;
    const targetSlotKey = activeSlotKey;
    const replaceIdx = activeReplaceIndex;
    setActiveReplaceIndex(null);

    const targetReq = findRequirementWithIndex(targetSlotKey)?.req ?? activeReq;
    const requiresIdPhoto = isSlotIdPhoto(targetReq);
    const { files: existingFiles } = getSlotFiles(targetSlotKey);
    const pageSuffix = !requiresIdPhoto && replaceIdx === null && existingFiles.length > 0
      ? `_page${existingFiles.length + 1}`
      : "";

    commitIncomingFiles(
      targetSlotKey,
      [
        {
          name: captured?.name || `camera_photo${pageSuffix}_${Date.now()}.jpg`,
          uri: captured?.uri || "",
          type: captured?.type || "image/jpeg",
          file: captured?.file,
        },
      ],
      requiresIdPhoto,
      replaceIdx
    );
  };

  const handleSaveEditedDocument = (result: EditedImageResult) => {
    const targetKey = activeSlotKey || activeReq?.key;
    if (!targetKey) return;
    const targetReq = findRequirementWithIndex(targetKey)?.req ?? activeReq;
    const requiresIdPhoto = isSlotIdPhoto(targetReq);

    const editedItem: UploadedFileItem = {
      name: result?.name || "document.jpg",
      uri: result?.uri || "",
      type: result?.type || "image/jpeg",
      file: result?.file ?? result?.blob,
    };

    commitIncomingFiles(
      targetKey,
      [editedItem],
      requiresIdPhoto,
      requiresIdPhoto ? null : previewFileIndex
    );

    setPreviewFile({
      name: editedItem.name,
      uri: editedItem.uri,
      type: editedItem.type,
    });
  };

  const handleCameraLaunch = async () => {
    if (!activeSlotKey) return;
    const targetSlotKey = activeSlotKey;
    const replaceIdx = activeReplaceIndex;
    setIsSheetOpen(false);

    if (
      Platform.OS === "web" &&
      typeof navigator !== "undefined" &&
      navigator.mediaDevices &&
      typeof navigator.mediaDevices.getUserMedia === "function"
    ) {
      setIsCameraModalOpen(true);
      return;
    }

    setActiveReplaceIndex(null);
    try {
      const permissionResult = await ImagePicker.requestCameraPermissionsAsync();
      if (!permissionResult.granted) {
        Alert.alert("Permission Required", "Camera access is required to take photos of documents.");
        return;
      }
      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ["images"],
        quality: 0.8,
      });
      if (!result.canceled && result.assets && result.assets.length > 0) {
        const asset = result.assets[0];
        if (!asset) return;
        const fileName = asset.fileName || `scanned_doc_${Date.now()}.jpg`;
        const rawWebFile = "file" in asset && asset.file instanceof Blob ? asset.file : undefined;
        const resolvedType =
          (typeof asset.mimeType === "string" && asset.mimeType) ||
          (rawWebFile?.type ? rawWebFile.type : "image/jpeg");
        const targetReq = findRequirementWithIndex(targetSlotKey)?.req ?? activeReq;
        const requiresIdPhoto = isSlotIdPhoto(targetReq);
        if (requiresIdPhoto && typeof asset.uri === "string" && asset.uri.trim() !== "") {
          openPendingIdCrop(targetSlotKey, asset.uri, fileName, targetReq?.label || "1×1 ID Photo", false);
          return;
        }
        commitIncomingFiles(
          targetSlotKey,
          [
            {
              name: fileName,
              uri: asset.uri || "",
              type: resolvedType,
              file: rawWebFile,
            },
          ],
          false,
          replaceIdx
        );
      }
    } catch (err) {
      console.error("Camera error:", err);
      Alert.alert("Error", "Failed to launch camera.");
    }
  };

  const openPreviewForItem = (
    slotKey: string,
    label: string,
    item: UploadedFileItem,
    fileIndex: number,
    isIdPhoto: boolean
  ) => {
    setActiveSlotKey(slotKey);
    setPreviewFileIndex(fileIndex);
    setPreviewFile(item);
    setPreviewLabel(label);
    setPreviewIsIdPhoto(isIdPhoto);
    setIsPreviewOpen(true);
  };

  return (
    <View style={styles.container}>
      <Text style={styles.description}>
        Upload clear PDFs or images (JPEG/PNG). Multi-page requirements accept multiple files.
      </Text>

      {isWebLayout ? (
        /* WEB View: Side-by-Side Split Grid View */
        <View style={styles.webGrid}>
          {/* Left panel: List of requirements */}
          <View style={styles.leftPanel}>
            {requirements.map((req, i) => {
              const foundUpload = findUploadEntryForReq(safeUploads, req, i);
              const fileCount = foundUpload?.files.length ?? 0;
              const isUploaded = fileCount > 0;
              const isSelected = i === activeIndex;
              const hasReqError = Boolean(
                !isUploaded &&
                  errors &&
                  (errors[req.key] ||
                    errors[req.label] ||
                    errors[`req-${i}`] ||
                    errors[req.label.replace(/\*$/, "").trim()])
              );

              return (
                <TouchableOpacity
                  key={req.key}
                  onPress={() => setSelectedReqIndex(i)}
                  style={[
                    styles.reqTab,
                    isSelected && styles.reqTabSelected,
                    hasReqError && styles.reqTabError,
                  ]}
                >
                  <Text
                    style={[
                      styles.reqTabText,
                      isSelected && styles.reqTabTextSelected,
                      hasReqError && styles.reqTabTextError,
                    ]}
                  >
                    {i + 1}. {req.label}
                    {req.required && <Text style={styles.asterisk}>*</Text>}
                  </Text>
                  <View style={styles.reqTabStatusRow}>
                    {fileCount > 1 && (
                      <View style={styles.fileCountPill}>
                        <Text style={styles.fileCountPillText}>{fileCount}</Text>
                      </View>
                    )}
                    <Icon
                      name={isUploaded ? "check-circle" : hasReqError ? "alert-circle" : "circle"}
                      size={18}
                      color={isUploaded ? COLORS.semantic.success : hasReqError ? COLORS.semantic.error : COLORS.neutral[300]}
                    />
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>

          {/* Right panel: Drag-drop zone & multi-file previews */}
          <View style={styles.rightPanel}>
            {activeReq && (() => {
              const foundUpload = findUploadEntryForReq(safeUploads, activeReq, activeIndex);
              const files = foundUpload?.files ?? [];
              const matchedSlotKey = foundUpload?.matchedKey ?? activeReq.key;
              const isActiveIdPhoto = isSlotIdPhoto(activeReq);
              const canAddMore = !isActiveIdPhoto && files.length < MAX_ATTACHMENTS_PER_REQUIREMENT;

              const hasActiveReqError = Boolean(
                files.length === 0 &&
                  errors &&
                  (errors[activeReq.key] ||
                    errors[activeReq.label] ||
                    errors[`req-${activeIndex}`] ||
                    errors[activeReq.label.replace(/\*$/, "").trim()])
              );
              const activeErrorMessage =
                hasActiveReqError && errors
                  ? errors[activeReq.key] ||
                    errors[activeReq.label] ||
                    errors[`req-${activeIndex}`] ||
                    errors[activeReq.label.replace(/\*$/, "").trim()] ||
                    "This document is required."
                  : "";

              if (files.length === 0) {
                return (
                  <View style={styles.dropzoneContainer}>
                    <View ref={dropzoneRef} style={{ width: "100%" }}>
                      <TouchableOpacity
                        onPress={() => triggerUpload(activeReq.key)}
                        style={[
                          styles.dashedDropzone,
                          isDraggingOver && styles.dashedDropzoneDragOver,
                          hasActiveReqError && styles.dashedDropzoneError,
                        ]}
                        activeOpacity={0.85}
                      >
                        <Icon
                          name={isDraggingOver ? "download-cloud" : "upload-cloud"}
                          size={48}
                          color={hasActiveReqError ? COLORS.semantic.error : isDraggingOver ? "#2563EB" : COLORS.brand[700]}
                          style={{ marginBottom: 12 }}
                        />
                        <Text
                          style={[
                            styles.uploadTitleText,
                            isDraggingOver && { color: "#1D4ED8" },
                            hasActiveReqError && { color: COLORS.semantic.error },
                          ]}
                        >
                          {isDraggingOver
                            ? "Release to drop file(s) here"
                            : isActiveIdPhoto
                            ? "Drag & drop or Click to upload"
                            : "Drag & drop or Click to add files"}
                        </Text>
                        <Text
                          style={[
                            styles.uploadSubtext,
                            hasActiveReqError && { color: COLORS.semantic.error },
                          ]}
                        >
                          {isActiveIdPhoto
                            ? "JPEG, PNG, or WEBP · 1×1 crop frame opens before saving"
                            : `PDF, JPEG, PNG, or WEBP · Up to ${MAX_ATTACHMENTS_PER_REQUIREMENT} files per requirement`}
                        </Text>
                      </TouchableOpacity>
                    </View>
                    {hasActiveReqError && activeErrorMessage !== "" && (
                      <View style={styles.errorBanner}>
                        <Icon name="alert-circle" size={14} color={COLORS.semantic.error} style={{ marginRight: 6 }} />
                        <Text style={styles.errorText}>{activeErrorMessage}</Text>
                      </View>
                    )}
                  </View>
                );
              }

              // Single 1x1 ID photo view
              if (isActiveIdPhoto) {
                const photoItem = files[0];
                const errKey = `${activeReq.key}:0`;
                const isImg = isImageItem(photoItem);
                return (
                  <View style={styles.dropzoneContainer}>
                    <View style={styles.previewBox}>
                      {isImg && !imageLoadErrors[errKey] && photoItem.uri ? (
                        <Image
                          source={{ uri: photoItem.uri }}
                          style={styles.idPhotoSquarePreview}
                          onError={() => handleImageLoadFailure(errKey)}
                        />
                      ) : (
                        <View style={styles.pdfPreviewPlaceholder}>
                          <Icon name="image" size={48} color={COLORS.neutral[400]} />
                          <Text style={styles.pdfPlaceholderText}>Image Document Attached</Text>
                        </View>
                      )}
                      <Text style={styles.fileNameText} numberOfLines={1}>
                        {photoItem.name}
                      </Text>
                      <View style={styles.singleActionRow}>
                        <TouchableOpacity
                          onPress={() => openPreviewForItem(activeReq.key, activeReq.label, photoItem, 0, true)}
                          style={styles.actionPillBlue}
                          activeOpacity={0.7}
                        >
                          <Icon name="eye" size={15} color="#1D4ED8" style={{ marginRight: 6 }} />
                          <Text style={styles.actionPillBlueText}>View</Text>
                        </TouchableOpacity>

                        {isImg && typeof photoItem.uri === "string" && photoItem.uri.trim() !== "" && (
                          <TouchableOpacity
                            onPress={() => openPendingIdCrop(activeReq.key, photoItem.uri || "", photoItem.name || "id_photo.jpg", activeReq.label, false)}
                            style={styles.actionPillCyan}
                            activeOpacity={0.7}
                          >
                            <Icon name="crop" size={15} color="#0369A1" style={{ marginRight: 6 }} />
                            <Text style={styles.actionPillCyanText}>Crop 1×1</Text>
                          </TouchableOpacity>
                        )}

                        <TouchableOpacity
                          onPress={() => triggerUpload(activeReq.key, 0)}
                          style={styles.actionPillNeutral}
                          activeOpacity={0.7}
                        >
                          <Icon name="refresh-cw" size={15} color="#334155" style={{ marginRight: 6 }} />
                          <Text style={styles.actionPillNeutralText}>Replace</Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                          onPress={() => handleRemoveFileAt(activeReq.key, matchedSlotKey, 0)}
                          style={styles.removeBtn}
                        >
                          <Icon name="trash-2" size={15} color={COLORS.semantic.error} style={{ marginRight: 6 }} />
                          <Text style={styles.removeBtnText}>Remove</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  </View>
                );
              }

              // Multi-file list + persistent dropzone bar for standard requirements
              return (
                <View style={styles.dropzoneContainer}>
                  <View style={styles.multiHeaderRow}>
                    <View style={styles.multiHeaderTitleWrap}>
                      <Icon name="paperclip" size={15} color={COLORS.brand[700]} />
                      <Text style={styles.multiHeaderText}>
                        {files.length} {files.length === 1 ? "file" : "files"} attached
                      </Text>
                    </View>
                    {canAddMore && (
                      <TouchableOpacity
                        onPress={() => triggerUpload(activeReq.key, null)}
                        style={styles.addMoreBtn}
                        activeOpacity={0.75}
                      >
                        <Icon name="plus" size={14} color="#FFFFFF" />
                        <Text style={styles.addMoreBtnText}>Add File</Text>
                      </TouchableOpacity>
                    )}
                  </View>

                  <View style={styles.multiFileList}>
                    {files.map((item, fileIdx) => {
                      const errKey = `${activeReq.key}:${fileIdx}`;
                      const isImg = isImageItem(item);
                      return (
                        <View key={`${item.storedFileId || item.name}-${fileIdx}`} style={styles.multiFileRow}>
                          {isImg && !imageLoadErrors[errKey] && item.uri ? (
                            <Image
                              source={{ uri: item.uri }}
                              style={styles.multiFileThumb}
                              onError={() => handleImageLoadFailure(errKey)}
                            />
                          ) : (
                            <View style={styles.multiFileIconBox}>
                              <Icon name={isImg ? "image" : "file-text"} size={20} color={COLORS.brand[700]} />
                            </View>
                          )}

                          <View style={styles.multiFileInfo}>
                            <Text style={styles.multiFileName} numberOfLines={1}>
                              {item.name}
                            </Text>
                            <Text style={styles.multiFileMeta}>
                              Page {fileIdx + 1} · {isImg ? "Image" : "Document"}
                            </Text>
                          </View>

                          <View style={styles.multiFileActions}>
                            <TouchableOpacity
                              onPress={() =>
                                openPreviewForItem(
                                  activeReq.key,
                                  `${activeReq.label} (Page ${fileIdx + 1})`,
                                  item,
                                  fileIdx,
                                  false
                                )
                              }
                              style={styles.compactViewBtn}
                              activeOpacity={0.7}
                            >
                              <Icon name="eye" size={13} color="#1D4ED8" />
                              <Text style={styles.compactViewBtnText}>View</Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                              onPress={() => triggerUpload(activeReq.key, fileIdx)}
                              style={styles.compactNeutralBtn}
                              activeOpacity={0.7}
                            >
                              <Icon name="refresh-cw" size={13} color="#334155" />
                            </TouchableOpacity>
                            <TouchableOpacity
                              onPress={() => handleRemoveFileAt(activeReq.key, matchedSlotKey, fileIdx)}
                              style={styles.compactDeleteBtn}
                              activeOpacity={0.7}
                            >
                              <Icon name="trash-2" size={13} color={COLORS.semantic.error} />
                            </TouchableOpacity>
                          </View>
                        </View>
                      );
                    })}
                  </View>

                  {canAddMore && (
                    <View ref={dropzoneRef} style={{ width: "100%", marginTop: 12 }}>
                      <TouchableOpacity
                        onPress={() => triggerUpload(activeReq.key, null)}
                        style={[
                          styles.compactDropzone,
                          isDraggingOver && styles.dashedDropzoneDragOver,
                        ]}
                        activeOpacity={0.85}
                      >
                        <Icon
                          name={isDraggingOver ? "download-cloud" : "plus-circle"}
                          size={18}
                          color={isDraggingOver ? "#2563EB" : COLORS.brand[700]}
                        />
                        <Text style={styles.compactDropzoneText}>
                          {isDraggingOver
                            ? "Release to add file(s)"
                            : `Drop more pages here or click to add (${files.length}/${MAX_ATTACHMENTS_PER_REQUIREMENT})`}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  )}
                </View>
              );
            })()}
          </View>
        </View>
      ) : (
        /* MOBILE View: Clean vertical list with multi-file previews */
        <View style={styles.mobileList}>
          {requirements.map((req, i) => {
            const foundUpload = findUploadEntryForReq(safeUploads, req, i);
            const files = foundUpload?.files ?? [];
            const matchedSlotKey = foundUpload?.matchedKey ?? req.key;
            const isReqPhoto = isSlotIdPhoto(req);
            const canAddMore = !isReqPhoto && files.length < MAX_ATTACHMENTS_PER_REQUIREMENT;

            const extraHint = (req.hint || req.description || "").trim();
            const isDuplicateHint =
              !extraHint ||
              extraHint.toLowerCase() === req.label.toLowerCase() ||
              req.label.toLowerCase().includes(extraHint.toLowerCase()) ||
              extraHint.toLowerCase().includes(req.label.toLowerCase());

            const isUploaded = files.length > 0;
            const hasMobileReqError = Boolean(
              !isUploaded &&
                errors &&
                (errors[req.key] ||
                  errors[req.label] ||
                  errors[`req-${i}`] ||
                  errors[req.label.replace(/\*$/, "").trim()])
            );
            const mobileErrorMessage =
              hasMobileReqError && errors
                ? errors[req.key] ||
                  errors[req.label] ||
                  errors[`req-${i}`] ||
                  errors[req.label.replace(/\*$/, "").trim()] ||
                  "This document is required."
                : "";

            return (
              <View
                key={req.key}
                style={[
                  styles.mobileCard,
                  hasMobileReqError && styles.mobileCardError,
                ]}
              >
                <View style={styles.mobileCardHeaderRow}>
                  <Text
                    style={[
                      styles.mobileCardTitle,
                      hasMobileReqError && { color: COLORS.semantic.error },
                    ]}
                  >
                    {i + 1}. {req.label}
                    {req.required && <Text style={styles.asterisk}>*</Text>}
                  </Text>
                  {files.length > 1 && (
                    <View style={styles.fileCountPill}>
                      <Text style={styles.fileCountPillText}>{files.length} files</Text>
                    </View>
                  )}
                </View>

                {!isDuplicateHint && (
                  <View style={styles.mobileHintContainer}>
                    <Text style={styles.mobileHintText}>{extraHint}</Text>
                  </View>
                )}

                {files.length > 0 ? (
                  <View style={{ gap: 8 }}>
                    {files.map((item, fileIdx) => {
                      const errKey = `${req.key}:${fileIdx}`;
                      const isImg = isImageItem(item);
                      return (
                        <View key={`${item.storedFileId || item.name}-${fileIdx}`} style={styles.mobileSuccessRow}>
                          <View style={styles.mobileFileHeader}>
                            {isImg && !imageLoadErrors[errKey] && item.uri ? (
                              <Image
                                source={{ uri: item.uri }}
                                style={styles.mobileThumbnail}
                                onError={() => handleImageLoadFailure(errKey)}
                              />
                            ) : (
                              <View style={styles.mobileIconPlaceholder}>
                                <Icon name={isImg ? "image" : "file-text"} size={20} color={COLORS.neutral[500]} />
                              </View>
                            )}
                            <View style={styles.mobileFileDetails}>
                              <Text style={styles.mobileFileName} numberOfLines={1}>
                                {item.name}
                              </Text>
                              <Text style={styles.mobileUploadedCheck}>
                                {files.length > 1 ? `Page ${fileIdx + 1} · Attached` : "Attached"}
                              </Text>
                            </View>
                          </View>

                          <View style={styles.mobileActionButtonsRow}>
                            <TouchableOpacity
                              onPress={() =>
                                openPreviewForItem(
                                  req.key,
                                  files.length > 1 ? `${req.label} (Page ${fileIdx + 1})` : req.label,
                                  item,
                                  fileIdx,
                                  isReqPhoto
                                )
                              }
                              style={styles.mobileViewBtn}
                              activeOpacity={0.7}
                            >
                              <Icon name="eye" size={13} color="#1D4ED8" style={{ marginRight: 4 }} />
                              <Text style={styles.mobileViewBtnText}>View</Text>
                            </TouchableOpacity>

                            {isReqPhoto && isImg && typeof item.uri === "string" && item.uri.trim() !== "" && (
                              <TouchableOpacity
                                onPress={() => openPendingIdCrop(req.key, item.uri || "", item.name || "id_photo.jpg", req.label, false)}
                                style={styles.mobileReplaceBtn}
                                activeOpacity={0.7}
                              >
                                <Icon name="crop" size={13} color="#0369A1" style={{ marginRight: 4 }} />
                                <Text style={[styles.mobileReplaceBtnText, { color: "#0369A1" }]}>Crop 1×1</Text>
                              </TouchableOpacity>
                            )}

                            <TouchableOpacity
                              onPress={() => triggerUpload(req.key, fileIdx)}
                              style={styles.mobileReplaceBtn}
                              activeOpacity={0.7}
                            >
                              <Icon name="refresh-cw" size={13} color="#334155" style={{ marginRight: 4 }} />
                              <Text style={styles.mobileReplaceBtnText}>Replace</Text>
                            </TouchableOpacity>

                            <TouchableOpacity
                              onPress={() => handleRemoveFileAt(req.key, matchedSlotKey, fileIdx)}
                              style={styles.mobileRemoveBtn}
                              activeOpacity={0.7}
                            >
                              <Icon name="trash-2" size={13} color={COLORS.semantic.error} style={{ marginRight: 4 }} />
                              <Text style={styles.mobileRemoveBtnText}>Remove</Text>
                            </TouchableOpacity>
                          </View>
                        </View>
                      );
                    })}

                    {canAddMore && (
                      <TouchableOpacity
                        onPress={() => triggerUpload(req.key, null)}
                        style={styles.mobileAddMoreBtn}
                        activeOpacity={0.75}
                      >
                        <Icon name="plus" size={15} color={COLORS.brand[700]} />
                        <Text style={styles.mobileAddMoreBtnText}>
                          Add Another Page / File ({files.length}/{MAX_ATTACHMENTS_PER_REQUIREMENT})
                        </Text>
                      </TouchableOpacity>
                    )}
                  </View>
                ) : (
                  <>
                    <TouchableOpacity
                      onPress={() => triggerUpload(req.key, null)}
                      style={[
                        styles.mobileDashedBtn,
                        hasMobileReqError && styles.mobileDashedBtnError,
                      ]}
                    >
                      <Icon
                        name="upload-cloud"
                        size={18}
                        color={hasMobileReqError ? COLORS.semantic.error : COLORS.brand[700]}
                        style={{ marginRight: 8 }}
                      />
                      <Text
                        style={[
                          styles.mobileDashedBtnText,
                          hasMobileReqError && styles.mobileDashedBtnTextError,
                        ]}
                      >
                        {isReqPhoto ? "Upload 1×1 photo" : "Upload document(s)"}
                      </Text>
                    </TouchableOpacity>
                    {hasMobileReqError && mobileErrorMessage !== "" && (
                      <View style={styles.mobileErrorRow}>
                        <Icon name="alert-circle" size={13} color={COLORS.semantic.error} style={{ marginRight: 4 }} />
                        <Text style={styles.mobileErrorText}>{mobileErrorMessage}</Text>
                      </View>
                    )}
                  </>
                )}
              </View>
            );
          })}
        </View>
      )}

      {/* Upload Choice Bottom Sheet dialog */}
      <UploadChoiceDialog
        visible={isSheetOpen}
        onClose={() => {
          setIsSheetOpen(false);
          setActiveReplaceIndex(null);
        }}
        onDocumentPick={handleDocumentPick}
        onCameraLaunch={handleCameraLaunch}
      />

      {/* Document Preview Modal */}
      <DocumentPreviewModal
        visible={isPreviewOpen}
        onClose={() => setIsPreviewOpen(false)}
        file={previewFile}
        label={previewLabel}
        onSaveEditedImage={handleSaveEditedDocument}
        allowEditImage={true}
        isIdPhoto={previewIsIdPhoto}
      />

      {/* Mandatory 1x1 ID Photo Crop & Approval Modal */}
      {pendingIdCrop !== null && (
        <ImageCropRotateModal
          visible={true}
          imageUri={pendingIdCrop.uri}
          fileName={pendingIdCrop.fileName}
          title={`Crop 1×1 Photo · ${pendingIdCrop.label}`}
          mode="id-photo-1x1"
          onClose={closePendingIdCrop}
          onApply={handleApplyPendingIdCrop}
          allowDownload={false}
        />
      )}

      {/* Live Camera Viewfinder Modal */}
      <CameraCaptureModal
        visible={isCameraModalOpen}
        onClose={() => {
          setIsCameraModalOpen(false);
          setActiveReplaceIndex(null);
        }}
        onCapture={handleCameraCapture}
        onFallbackToFilePick={handleDocumentPick}
        title={isSlotIdPhoto(findRequirementWithIndex(activeSlotKey)?.req ?? activeReq) ? "Take 1×1 ID Photo" : "Scan / Take Photo"}
        instructionText={
          isSlotIdPhoto(findRequirementWithIndex(activeSlotKey)?.req ?? activeReq)
            ? "Position face and shoulders inside the 1×1 frame"
            : "Position your document or ID clearly inside the camera frame"
        }
        isIdPhoto={isSlotIdPhoto(findRequirementWithIndex(activeSlotKey)?.req ?? activeReq)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  description: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13.5,
    color: COLORS.neutral[600],
    marginBottom: 14,
  },
  asterisk: {
    color: COLORS.semantic.error,
  },
  /* Web View Styles */
  webGrid: {
    flexDirection: "row",
    gap: 24,
    minHeight: 400,
  },
  leftPanel: {
    flex: 1.2,
    backgroundColor: COLORS.neutral.white,
    borderRadius: 12,
    padding: 16,
    borderWidth: 1,
    borderColor: COLORS.neutral[200],
  },
  reqTab: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    padding: 12,
    borderRadius: 8,
    backgroundColor: "transparent",
    borderWidth: 1,
    borderColor: "transparent",
    marginBottom: 8,
  },
  reqTabSelected: {
    backgroundColor: COLORS.brand[100] || "#e6edff",
    borderColor: COLORS.brand[700],
  },
  reqTabText: {
    flex: 1,
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    lineHeight: 19,
    color: COLORS.neutral[700],
    marginRight: 8,
  },
  reqTabTextSelected: {
    fontWeight: TYPOGRAPHY.weights.semibold,
    color: COLORS.brand[900],
  },
  reqTabStatusRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  fileCountPill: {
    backgroundColor: "#DCFCE7",
    borderWidth: 1,
    borderColor: "#86EFAC",
    borderRadius: 999,
    paddingHorizontal: 7,
    paddingVertical: 1,
  },
  fileCountPillText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: "700",
    color: "#166534",
  },
  rightPanel: {
    flex: 1.5,
    backgroundColor: COLORS.neutral.white,
    borderRadius: 12,
    padding: 20,
    borderWidth: 1,
    borderColor: COLORS.neutral[200],
    justifyContent: "center",
  },
  dropzoneContainer: {
    alignItems: "flex-start",
    width: "100%",
  },
  previewBox: {
    width: "100%",
    alignItems: "center",
  },
  idPhotoSquarePreview: {
    width: 156,
    height: 156,
    borderRadius: 10,
    resizeMode: "cover",
    backgroundColor: COLORS.neutral[50],
    borderWidth: 2,
    borderColor: COLORS.brand[500],
    marginBottom: 14,
  },
  pdfPreviewPlaceholder: {
    width: "100%",
    height: 140,
    borderRadius: 8,
    backgroundColor: COLORS.neutral[50],
    borderWidth: 1,
    borderColor: COLORS.neutral[200],
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 14,
  },
  pdfPlaceholderText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    color: COLORS.neutral[500],
    marginTop: 8,
  },
  fileNameText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    color: COLORS.neutral[800],
    fontWeight: TYPOGRAPHY.weights.semibold,
    marginBottom: 12,
    textAlign: "center",
  },
  singleActionRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    gap: 8,
  },
  actionPillBlue: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#EFF6FF",
    borderWidth: 1,
    borderColor: "#BFDBFE",
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 20,
  },
  actionPillBlueText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: "700",
    color: "#1D4ED8",
  },
  actionPillCyan: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F0F9FF",
    borderWidth: 1,
    borderColor: "#7DD3FC",
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 20,
  },
  actionPillCyanText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: "700",
    color: "#0369A1",
  },
  actionPillNeutral: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#CBD5E1",
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 20,
  },
  actionPillNeutralText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: "700",
    color: "#334155",
  },
  removeBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.semantic.errorBg,
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 20,
  },
  removeBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: COLORS.semantic.error,
  },
  multiHeaderRow: {
    width: "100%",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 12,
    gap: 8,
  },
  multiHeaderTitleWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  multiHeaderText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: "700",
    color: COLORS.neutral[800],
  },
  addMoreBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: COLORS.brand[700],
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: 8,
  },
  addMoreBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: "700",
    color: "#FFFFFF",
  },
  multiFileList: {
    width: "100%",
    gap: 8,
  },
  multiFileRow: {
    width: "100%",
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: COLORS.neutral[200],
    borderRadius: 10,
    padding: 10,
    gap: 10,
  },
  multiFileThumb: {
    width: 44,
    height: 44,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: COLORS.neutral[200],
    backgroundColor: "#FFFFFF",
  },
  multiFileIconBox: {
    width: 44,
    height: 44,
    borderRadius: 6,
    backgroundColor: "#EFF6FF",
    borderWidth: 1,
    borderColor: "#BFDBFE",
    justifyContent: "center",
    alignItems: "center",
  },
  multiFileInfo: {
    flex: 1,
    minWidth: 0,
  },
  multiFileName: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12.5,
    fontWeight: "600",
    color: COLORS.neutral[800],
  },
  multiFileMeta: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    color: COLORS.neutral[500],
    marginTop: 2,
  },
  multiFileActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  compactViewBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "#EFF6FF",
    borderWidth: 1,
    borderColor: "#BFDBFE",
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 7,
  },
  compactViewBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11.5,
    fontWeight: "700",
    color: "#1D4ED8",
  },
  compactNeutralBtn: {
    padding: 7,
    borderRadius: 7,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#CBD5E1",
  },
  compactDeleteBtn: {
    padding: 7,
    borderRadius: 7,
    backgroundColor: "#FEF2F2",
    borderWidth: 1,
    borderColor: "#FECACA",
  },
  compactDropzone: {
    width: "100%",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    borderWidth: 1.5,
    borderStyle: "dashed",
    borderColor: COLORS.brand[500],
    borderRadius: 10,
    paddingVertical: 14,
    paddingHorizontal: 16,
    backgroundColor: COLORS.neutral[50],
  },
  compactDropzoneText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12.5,
    fontWeight: "600",
    color: COLORS.brand[700],
  },
  dashedDropzone: {
    width: "100%",
    borderWidth: 2,
    borderStyle: "dashed",
    borderColor: COLORS.brand[500],
    borderRadius: 12,
    paddingVertical: 48,
    paddingHorizontal: 24,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.neutral[50],
  },
  dashedDropzoneDragOver: {
    borderColor: "#2563EB",
    borderWidth: 2,
    borderStyle: "solid",
    backgroundColor: "#EFF6FF",
  },
  uploadTitleText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 14,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: COLORS.neutral[700],
    marginBottom: 4,
  },
  uploadSubtext: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    color: COLORS.neutral[500],
    textAlign: "center",
  },
  /* Mobile View Styles */
  mobileList: {
    flexDirection: "column",
  },
  mobileCard: {
    backgroundColor: COLORS.neutral.white,
    borderRadius: 12,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: COLORS.neutral[200],
  },
  mobileCardHeaderRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 8,
    marginBottom: 10,
  },
  mobileCardTitle: {
    flex: 1,
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: TYPOGRAPHY.weights.semibold,
    color: COLORS.neutral[800],
    lineHeight: 18,
  },
  mobileSuccessRow: {
    flexDirection: "column",
    backgroundColor: COLORS.semantic.successBg,
    padding: 12,
    borderRadius: 10,
    gap: 10,
  },
  mobileFileHeader: {
    flexDirection: "row",
    alignItems: "center",
  },
  mobileThumbnail: {
    width: 44,
    height: 44,
    borderRadius: 6,
    marginRight: 12,
    borderWidth: 1,
    borderColor: COLORS.semantic.successBorder,
  },
  mobileIconPlaceholder: {
    width: 44,
    height: 44,
    borderRadius: 6,
    backgroundColor: COLORS.neutral[100],
    justifyContent: "center",
    alignItems: "center",
    marginRight: 12,
  },
  mobileFileDetails: {
    flex: 1,
    minWidth: 0,
  },
  mobileFileName: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12.5,
    color: COLORS.neutral[800],
    fontWeight: TYPOGRAPHY.weights.semibold,
  },
  mobileUploadedCheck: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    color: COLORS.semantic.success,
    marginTop: 2,
  },
  mobileActionButtonsRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 8,
    borderTopWidth: 1,
    borderTopColor: "rgba(16, 185, 129, 0.2)",
    paddingTop: 8,
  },
  mobileViewBtn: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#EFF6FF",
    borderWidth: 1,
    borderColor: "#BFDBFE",
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 8,
  },
  mobileViewBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11.5,
    fontWeight: "700",
    color: "#1D4ED8",
  },
  mobileReplaceBtn: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#CBD5E1",
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 8,
  },
  mobileReplaceBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11.5,
    fontWeight: "600",
    color: "#334155",
  },
  mobileRemoveBtn: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FEF2F2",
    borderWidth: 1,
    borderColor: "#FECACA",
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 8,
  },
  mobileRemoveBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11.5,
    fontWeight: "600",
    color: COLORS.semantic.error,
  },
  mobileAddMoreBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderWidth: 1.5,
    borderStyle: "dashed",
    borderColor: COLORS.brand[500],
    backgroundColor: "#F8FAFC",
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 8,
  },
  mobileAddMoreBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: "700",
    color: COLORS.brand[700],
  },
  mobileDashedBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    flexWrap: "wrap",
    borderWidth: 1.5,
    borderStyle: "dashed",
    borderColor: COLORS.brand[500],
    padding: 12,
    borderRadius: 8,
    gap: 6,
  },
  mobileDashedBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: TYPOGRAPHY.weights.semibold,
    color: COLORS.brand[700],
  },
  mobileHintContainer: {
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: 6,
    padding: 8,
    marginBottom: 10,
  },
  mobileHintText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11.5,
    color: "#475569",
    lineHeight: 16,
  },
  reqTabError: {
    borderColor: COLORS.semantic.error,
    borderWidth: 1.5,
    backgroundColor: "#FEF2F2",
  },
  reqTabTextError: {
    color: COLORS.semantic.error,
    fontWeight: TYPOGRAPHY.weights.semibold,
  },
  dashedDropzoneError: {
    borderColor: COLORS.semantic.error,
    borderWidth: 2,
    backgroundColor: "#FEF2F2",
  },
  errorBanner: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FEF2F2",
    borderWidth: 1,
    borderColor: "#FCA5A5",
    borderRadius: 8,
    padding: 10,
    marginTop: 12,
    width: "100%",
  },
  errorText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    color: COLORS.semantic.error,
    flex: 1,
  },
  mobileCardError: {
    borderColor: COLORS.semantic.error,
    borderWidth: 1.5,
    backgroundColor: "#FFF5F5",
  },
  mobileDashedBtnError: {
    borderColor: COLORS.semantic.error,
    backgroundColor: "#FEF2F2",
  },
  mobileDashedBtnTextError: {
    color: COLORS.semantic.error,
  },
  mobileErrorRow: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 8,
  },
  mobileErrorText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    color: COLORS.semantic.error,
    flex: 1,
  },
});
