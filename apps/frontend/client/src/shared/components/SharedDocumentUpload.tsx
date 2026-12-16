import React, { useState, useEffect, useRef, useCallback } from "react";
import { View, Text, TouchableOpacity, Image, StyleSheet, Alert, Platform, useWindowDimensions } from "react-native";
import { Icon, EditedImageResult, ImageCropRotateModal, isIdPhotoRequirement } from "@edge/ui";
import { COLORS, TYPOGRAPHY } from "../theme/tokens";
import * as DocumentPicker from "expo-document-picker";
import * as ImagePicker from "expo-image-picker";
import { UploadChoiceDialog } from "../../auth/Services/shared/components/UploadChoiceDialog";
import { DocumentPreviewModal } from "./DocumentPreviewModal";
import { CameraCaptureModal, CapturedPhoto } from "./CameraCaptureModal";

export interface DocumentRequirement {
  key: string;       // Unique lookup key in uploads object
  label: string;     // Display label
  required?: boolean;
  hint?: string;
  description?: string;
}

export interface UploadedFile {
  name: string;
  uri?: string;
  type?: string;
  file?: File | Blob;
  storedFileId?: string;
}

function findUploadEntryForReq(
  uploads: Record<string, UploadedFile | string | undefined>,
  req: DocumentRequirement | undefined,
  index: number
): { matchedKey: string; value: UploadedFile | string } | null {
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
    if (val !== undefined && val !== null) {
      return { matchedKey: k, value: val };
    }
  }
  return null;
}

interface SharedDocumentUploadProps {
  requirements: DocumentRequirement[];
  uploads: Record<string, UploadedFile | string | undefined>;
  onUpload: (key: string, file: { name: string; uri: string; type?: string; file?: File | Blob }) => void;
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
  const isWebLayout = isDesktop && (isWeb !== false);
  const safeUploads = uploads ?? {};
  const [selectedReqIndex, setSelectedReqIndex] = useState(0);
  const [isSheetOpen, setIsSheetOpen] = useState(false);
  const [isCameraModalOpen, setIsCameraModalOpen] = useState(false);
  const [activeSlotKey, setActiveSlotKey] = useState<string | null>(null);
  const [isDraggingOver, setIsDraggingOver] = useState(false);

  const [previewFile, setPreviewFile] = useState<{ name: string; uri?: string; type?: string } | string | null>(null);
  const [previewLabel, setPreviewLabel] = useState<string>("");
  const [previewIsIdPhoto, setPreviewIsIdPhoto] = useState<boolean>(false);
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const [imageLoadErrors, setImageLoadErrors] = useState<Record<string, boolean>>({});
  const [pendingIdCrop, setPendingIdCrop] = useState<{
    slotKey: string;
    uri: string;
    fileName: string;
    label: string;
    shouldRevokeUri: boolean;
  } | null>(null);

  const findRequirementByKey = useCallback(
    (slotKey?: string | null): DocumentRequirement | undefined => {
      if (!slotKey) return undefined;
      return requirements.find((r) => r.key === slotKey);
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
      setImageLoadErrors((prev) => ({ ...prev, [targetKey]: false }));
      onUpload(targetKey, {
        name: result.name || "id_photo_1x1.jpg",
        uri: result.uri,
        type: result.type || "image/jpeg",
        file: result.file ?? result.blob,
      });
    },
    [pendingIdCrop, onUpload]
  );

  // Safely clamp selected index in case requirements list changes dynamically
  const activeIndex = Math.max(0, Math.min(selectedReqIndex, requirements.length - 1));
  const activeReq = requirements[activeIndex];
  const isActiveReqUploaded = Boolean(activeReq && findUploadEntryForReq(safeUploads, activeReq, activeIndex));
  const dropzoneRef = useRef<any>(null);

  const handleRemoveSlot = useCallback(
    (key: string, matchedKey?: string) => {
      setIsPreviewOpen(false);
      setPreviewFile(null);
      setImageLoadErrors((prev) => {
        const next = { ...prev };
        delete next[key];
        if (matchedKey) delete next[matchedKey];
        return next;
      });
      onRemove(key);
      if (matchedKey && matchedKey !== key) {
        onRemove(matchedKey);
      }
    },
    [onRemove]
  );

  const handleImageLoadFailure = useCallback(
    (slotKey: string, _slotLabel?: string) => {
      // Only switch to the fallback document icon placeholder; never delete the user's attached file
      setImageLoadErrors((prev) => ({ ...prev, [slotKey]: true }));
    },
    []
  );

  // Proactively validate and clear only truly empty/ghost upload entries
  useEffect(() => {
    if (!uploads) return;
    Object.entries(uploads).forEach(([key, val]) => {
      if (!val) return;
      if (typeof val === "string") {
        const trimmedLower = val.trim().toLowerCase();
        if (trimmedLower === "" || trimmedLower === "none" || trimmedLower === "null" || trimmedLower === "undefined") {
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
    (files: FileList | File[] | null | undefined, targetKey?: string) => {
      const slotKey = targetKey || activeReq?.key;
      if (!slotKey || !files || files.length === 0) return;

      const file = files[0];
      if (!file) return;

      const fileName = file?.name || "uploaded_document";
      const ext = fileName.toLowerCase().split(".").pop() || "";
      const imageExts = ["png", "jpg", "jpeg", "webp"];
      const validExts = ["pdf", ...imageExts];
      const rawType = typeof file?.type === "string" ? file.type : "";
      const targetReq = findRequirementByKey(slotKey) ?? activeReq;
      const requiresIdPhoto = isSlotIdPhoto(targetReq);
      const isImageFile = (rawType !== "" && rawType.startsWith("image/")) || imageExts.includes(ext);
      const isImageOrPdf =
        (rawType !== "" && (rawType.startsWith("image/") || rawType === "application/pdf")) ||
        validExts.includes(ext);

      if (requiresIdPhoto && !isImageFile) {
        Alert.alert(
          "Image Required",
          "Please upload an image file (JPEG, PNG, or WEBP) for a 1×1 ID photo."
        );
        return;
      }

      if (!isImageOrPdf) {
        Alert.alert(
          "Unsupported Format",
          "Please upload a clear scanned PDF document or image file (PNG, JPEG, WEBP)."
        );
        return;
      }

      const fileUri =
        typeof URL !== "undefined" && typeof URL.createObjectURL === "function"
          ? URL.createObjectURL(file)
          : "";

      if (requiresIdPhoto) {
        openPendingIdCrop(
          slotKey,
          fileUri,
          fileName,
          targetReq?.label || "1×1 ID Photo",
          fileUri.startsWith("blob:")
        );
        return;
      }

      if (slotKey) {
        setImageLoadErrors((prev) => ({ ...prev, [slotKey]: false }));
      }
      if (typeof FileReader !== "undefined") {
        const reader = new FileReader();
        reader.onload = () => {
          const dataUri = typeof reader.result === "string" ? reader.result : fileUri;
          onUpload(slotKey, {
            name: fileName,
            uri: dataUri,
            type: rawType || undefined,
            file,
          });
        };
        reader.onerror = () => {
          onUpload(slotKey, {
            name: fileName,
            uri: fileUri,
            type: rawType || undefined,
            file,
          });
        };
        reader.readAsDataURL(file);
      } else {
        onUpload(slotKey, {
          name: fileName,
          uri: fileUri,
          type: rawType || undefined,
          file,
        });
      }
    },
    [activeReq, findRequirementByKey, isSlotIdPhoto, openPendingIdCrop, onUpload]
  );

  // Attach native drag and drop listeners to dropzone DOM element on Web
  useEffect(() => {
    if (Platform.OS !== "web") return;
    const el = dropzoneRef.current;
    if (!el) return;

    const targetNode: HTMLElement | null = el.tagName ? el : el.children?.[0] || null;
    const target = targetNode || el;
    if (!target || typeof target.addEventListener !== "function") return;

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
        handleFileDrop(e.dataTransfer.files, activeReq?.key);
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
  }, [activeReq?.key, isActiveReqUploaded, handleFileDrop]);

  const triggerUpload = (key: string) => {
    setActiveSlotKey(key);
    setIsSheetOpen(true);
  };

  const handleDocumentPick = async () => {
    if (!activeSlotKey) return;
    setIsSheetOpen(false);
    const targetReq = findRequirementByKey(activeSlotKey) ?? activeReq;
    const requiresIdPhoto = isSlotIdPhoto(targetReq);
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: requiresIdPhoto ? ["image/*"] : ["application/pdf", "image/*"],
        copyToCacheDirectory: true,
      });
      if (!result.canceled && result.assets && result.assets.length > 0) {
        const asset = result.assets[0];
        if (!asset) return;
        const rawWebFile = "file" in asset && asset.file instanceof Blob ? asset.file : undefined;
        const resolvedName = asset?.name || (rawWebFile && 'name' in rawWebFile && typeof rawWebFile.name === 'string' ? rawWebFile.name : 'document');
        const resolvedType = (typeof asset?.mimeType === 'string' && asset.mimeType) || (rawWebFile?.type ? rawWebFile.type : undefined);

        if (requiresIdPhoto) {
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
            activeSlotKey,
            previewUri,
            resolvedName,
            targetReq?.label || "1×1 ID Photo",
            rawWebFile !== undefined && previewUri.startsWith("blob:")
          );
          return;
        }

        setImageLoadErrors((prev) => ({ ...prev, [activeSlotKey]: false }));
        if (rawWebFile && typeof FileReader !== "undefined") {
          const reader = new FileReader();
          reader.onload = () => {
            const dataUri = typeof reader.result === "string" ? reader.result : (asset?.uri || "");
            onUpload(activeSlotKey, {
              name: resolvedName,
              uri: dataUri,
              type: resolvedType,
              file: rawWebFile,
            });
          };
          reader.onerror = () => {
            onUpload(activeSlotKey, {
              name: resolvedName,
              uri: asset?.uri || "",
              type: resolvedType,
              file: rawWebFile,
            });
          };
          reader.readAsDataURL(rawWebFile);
        } else {
          onUpload(activeSlotKey, {
            name: resolvedName,
            uri: asset?.uri || "",
            type: resolvedType,
            file: rawWebFile,
          });
        }
      }
    } catch (err) {
      console.error("Document picking error:", err);
      Alert.alert("Error", "Failed to select document.");
    }
  };

  const handleCameraCapture = (captured: CapturedPhoto) => {
    if (!activeSlotKey) return;
    setImageLoadErrors((prev) => ({ ...prev, [activeSlotKey]: false }));
    onUpload(activeSlotKey, {
      name: captured?.name || `camera_photo_${Date.now()}.jpg`,
      uri: captured?.uri || "",
      type: captured?.type || "image/jpeg",
      file: captured?.file,
    });
  };

  const handleSaveEditedDocument = (result: EditedImageResult) => {
    const targetKey = activeSlotKey || activeReq?.key;
    if (!targetKey) return;
    setImageLoadErrors((prev) => ({ ...prev, [targetKey]: false }));
    onUpload(targetKey, {
      name: result?.name || "document.jpg",
      uri: result?.uri || "",
      type: result?.type || "image/jpeg",
      file: result?.file,
    });
    setPreviewFile({
      name: result?.name || "document.jpg",
      uri: result?.uri || "",
      type: result?.type || "image/jpeg",
    });
  };

  const handleCameraLaunch = async () => {
    if (!activeSlotKey) return;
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
        const fileName = asset?.fileName || `scanned_doc_${Date.now()}.jpg`;
        const rawWebFile = "file" in asset && asset.file instanceof Blob ? asset.file : undefined;
        const resolvedType = (typeof asset?.mimeType === 'string' && asset.mimeType) || (rawWebFile?.type ? rawWebFile.type : "image/jpeg");
        const targetReq = findRequirementByKey(activeSlotKey) ?? activeReq;
        if (isSlotIdPhoto(targetReq) && typeof asset.uri === "string" && asset.uri.trim() !== "") {
          openPendingIdCrop(activeSlotKey, asset.uri, fileName, targetReq?.label || "1×1 ID Photo", false);
          return;
        }
        onUpload(activeSlotKey, {
          name: fileName,
          uri: asset?.uri || "",
          type: resolvedType,
          file: rawWebFile,
        });
      }
    } catch (err) {
      console.error("Camera error:", err);
      Alert.alert("Error", "Failed to launch camera.");
    }
  };

  return (
    <View style={styles.container}>
      <Text style={styles.description}>
        Please upload clear scanned documents (PDF or JPEG/PNG) for each of the listed requirements below:
      </Text>

      {isWebLayout ? (
        /* WEB View: Side-by-Side Split Grid View */
        <View style={styles.webGrid}>
          {/* Left panel: List of requirements */}
          <View style={styles.leftPanel}>
            {requirements.map((req, i) => {
              const foundUpload = findUploadEntryForReq(safeUploads, req, i);
              const uploadData = foundUpload?.value;
              const isUploaded = Boolean(uploadData);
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
                  <Icon
                    name={isUploaded ? "check-circle" : hasReqError ? "alert-circle" : "circle"}
                    size={18}
                    color={isUploaded ? COLORS.semantic.success : hasReqError ? COLORS.semantic.error : COLORS.neutral[300]}
                  />
                </TouchableOpacity>
              );
            })}
          </View>

          {/* Right panel: Large drag-drop style dropzone & previews */}
          <View style={styles.rightPanel}>
            {activeReq && (() => {
              const foundUpload = findUploadEntryForReq(safeUploads, activeReq, activeIndex);
              const uploadData = foundUpload?.value;
              const matchedSlotKey = foundUpload?.matchedKey ?? activeReq.key;
              const fileName = typeof uploadData === "string" ? uploadData : uploadData?.name;
              const fileUri = typeof uploadData === "string" ? "" : uploadData?.uri;
              const fileType = typeof uploadData === "object" && uploadData !== null ? uploadData.type : undefined;
              const nameOrUriLower = (fileName || fileUri || "").toLowerCase();
              const isImage = Boolean(
                fileUri &&
                  (nameOrUriLower.endsWith(".png") ||
                    nameOrUriLower.endsWith(".jpg") ||
                    nameOrUriLower.endsWith(".jpeg") ||
                    nameOrUriLower.endsWith(".webp") ||
                    nameOrUriLower.endsWith(".gif") ||
                    fileUri.startsWith("data:image") ||
                    (fileType && fileType.startsWith("image/")))
              );

              const hasActiveReqError = Boolean(
                activeReq &&
                  !uploadData &&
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

              const isActiveIdPhoto = isSlotIdPhoto(activeReq);
              return (
                <View style={styles.dropzoneContainer}>
                  {uploadData ? (
                    <View style={styles.previewBox}>
                      {isImage && !imageLoadErrors[activeReq.key] ? (
                        <Image
                          source={{ uri: fileUri }}
                          style={isActiveIdPhoto ? styles.idPhotoSquarePreview : styles.imagePreview}
                          onError={() => {
                            handleImageLoadFailure(activeReq.key, activeReq.label);
                          }}
                        />
                      ) : (
                        <View style={styles.pdfPreviewPlaceholder}>
                          <Icon name={isImage ? "image" : "file-text"} size={48} color={COLORS.neutral[400]} />
                          <Text style={styles.pdfPlaceholderText}>
                            {isImage ? "Image Document Attached" : "Scanned PDF Document"}
                          </Text>
                        </View>
                      )}
                      <Text style={styles.fileNameText} numberOfLines={1}>
                        {fileName}
                      </Text>
                      <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 10, marginTop: 8 }}>
                        <TouchableOpacity
                          onPress={() => {
                            setActiveSlotKey(activeReq.key);
                            setPreviewFile(uploadData);
                            setPreviewLabel(activeReq.label);
                            setPreviewIsIdPhoto(isActiveIdPhoto);
                            setIsPreviewOpen(true);
                          }}
                          style={{
                            flexDirection: "row",
                            alignItems: "center",
                            backgroundColor: "#EFF6FF",
                            borderWidth: 1,
                            borderColor: "#BFDBFE",
                            paddingVertical: 8,
                            paddingHorizontal: 14,
                            borderRadius: 20,
                          }}
                          activeOpacity={0.7}
                        >
                          <Icon name="eye" size={15} color="#1D4ED8" style={{ marginRight: 6 }} />
                          <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 13, fontWeight: "700", color: "#1D4ED8" }}>
                            View Document
                          </Text>
                        </TouchableOpacity>

                        {isActiveIdPhoto && isImage && typeof fileUri === "string" && fileUri.trim() !== "" && (
                          <TouchableOpacity
                            onPress={() => openPendingIdCrop(activeReq.key, fileUri, fileName || "id_photo.jpg", activeReq.label, false)}
                            style={{
                              flexDirection: "row",
                              alignItems: "center",
                              backgroundColor: "#F0F9FF",
                              borderWidth: 1,
                              borderColor: "#7DD3FC",
                              paddingVertical: 8,
                              paddingHorizontal: 14,
                              borderRadius: 20,
                            }}
                            activeOpacity={0.7}
                          >
                            <Icon name="crop" size={15} color="#0369A1" style={{ marginRight: 6 }} />
                            <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 13, fontWeight: "700", color: "#0369A1" }}>
                              Crop 1×1
                            </Text>
                          </TouchableOpacity>
                        )}

                        <TouchableOpacity
                          onPress={() => triggerUpload(activeReq.key)}
                          style={{
                            flexDirection: "row",
                            alignItems: "center",
                            backgroundColor: "#F8FAFC",
                            borderWidth: 1,
                            borderColor: "#CBD5E1",
                            paddingVertical: 8,
                            paddingHorizontal: 14,
                            borderRadius: 20,
                          }}
                          activeOpacity={0.7}
                        >
                          <Icon name="refresh-cw" size={15} color="#334155" style={{ marginRight: 6 }} />
                          <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 13, fontWeight: "700", color: "#334155" }}>
                            Replace
                          </Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                          onPress={() => handleRemoveSlot(activeReq.key, matchedSlotKey)}
                          style={styles.removeBtn}
                        >
                          <Icon name="trash-2" size={16} color={COLORS.semantic.error} style={{ marginRight: 6 }} />
                          <Text style={styles.removeBtnText}>Remove Upload</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  ) : (
                    <>
                      <TouchableOpacity
                        ref={dropzoneRef}
                        onPress={() => triggerUpload(activeReq.key)}
                        style={[
                          styles.dashedDropzone,
                          isDraggingOver && styles.dashedDropzoneDragOver,
                          hasActiveReqError && styles.dashedDropzoneError,
                        ]}
                        activeOpacity={0.85}
                        {...({
                          onDragOver: (e: any) => {
                            if (e?.preventDefault) e.preventDefault();
                            if (e?.stopPropagation) e.stopPropagation();
                            if (e?.dataTransfer) e.dataTransfer.dropEffect = "copy";
                            setIsDraggingOver(true);
                          },
                          onDragEnter: (e: any) => {
                            if (e?.preventDefault) e.preventDefault();
                            if (e?.stopPropagation) e.stopPropagation();
                            setIsDraggingOver(true);
                          },
                          onDragLeave: (e: any) => {
                            if (e?.preventDefault) e.preventDefault();
                            if (e?.stopPropagation) e.stopPropagation();
                            setIsDraggingOver(false);
                          },
                          onDrop: (e: any) => {
                            if (e?.preventDefault) e.preventDefault();
                            if (e?.stopPropagation) e.stopPropagation();
                            setIsDraggingOver(false);
                            if (e?.dataTransfer?.files) {
                              handleFileDrop(e.dataTransfer.files, activeReq.key);
                            }
                          },
                        } as any)}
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
                          {isDraggingOver ? "Release to drop file here" : "Drag & drop or Click to upload"}
                        </Text>
                        <Text
                          style={[
                            styles.uploadSubtext,
                            hasActiveReqError && { color: COLORS.semantic.error },
                          ]}
                        >
                          {isActiveIdPhoto
                            ? "Upload an image (JPEG, PNG, WEBP) · 1×1 crop frame opens before saving"
                            : "Supports scanned PDFs, JPEGs, PNGs, or WEBP"}
                        </Text>
                      </TouchableOpacity>
                      {hasActiveReqError && activeErrorMessage !== "" && (
                        <View style={styles.errorBanner}>
                          <Icon name="alert-circle" size={14} color={COLORS.semantic.error} style={{ marginRight: 6 }} />
                          <Text style={styles.errorText}>
                            {activeErrorMessage}
                          </Text>
                        </View>
                      )}
                    </>
                  )}
                </View>
              );
            })()}
          </View>
        </View>
      ) : (
        /* MOBILE View: Clean vertical list with mini previews */
        <View style={styles.mobileList}>
          {requirements.map((req, i) => {
            const foundUpload = findUploadEntryForReq(safeUploads, req, i);
            const uploadData = foundUpload?.value;
            const matchedSlotKey = foundUpload?.matchedKey ?? req.key;
            const fileName = typeof uploadData === "string" ? uploadData : uploadData?.name;
            const fileUri = typeof uploadData === "string" ? "" : uploadData?.uri;
            const fileType = typeof uploadData === "object" && uploadData !== null ? uploadData.type : undefined;
            const nameOrUriLower = (fileName || fileUri || "").toLowerCase();
            const isImage = Boolean(
              fileUri &&
                (nameOrUriLower.endsWith(".png") ||
                  nameOrUriLower.endsWith(".jpg") ||
                  nameOrUriLower.endsWith(".jpeg") ||
                  nameOrUriLower.endsWith(".webp") ||
                  nameOrUriLower.endsWith(".gif") ||
                  fileUri.startsWith("data:image") ||
                  (fileType && fileType.startsWith("image/")))
            );

            const extraHint = (req.hint || req.description || "").trim();
            const isDuplicateHint =
              !extraHint ||
              extraHint.toLowerCase() === req.label.toLowerCase() ||
              req.label.toLowerCase().includes(extraHint.toLowerCase()) ||
              extraHint.toLowerCase().includes(req.label.toLowerCase());

            const isUploaded = !!uploadData;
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

            const isReqPhoto = isSlotIdPhoto(req);
            return (
              <View
                key={req.key}
                style={[
                  styles.mobileCard,
                  hasMobileReqError && styles.mobileCardError,
                ]}
              >
                <Text
                  style={[
                    styles.mobileCardTitle,
                    hasMobileReqError && { color: COLORS.semantic.error },
                  ]}
                >
                  {i + 1}. {req.label}
                  {req.required && <Text style={styles.asterisk}>*</Text>}
                </Text>
                {!isDuplicateHint && (
                  <View style={styles.mobileHintContainer}>
                    <Text style={styles.mobileHintText}>
                      {extraHint}
                    </Text>
                  </View>
                )}

                {uploadData ? (
                  <View style={styles.mobileSuccessRow}>
                    <View style={styles.mobileFileHeader}>
                      {isImage && !imageLoadErrors[req.key] ? (
                        <Image
                          source={{ uri: fileUri }}
                          style={styles.mobileThumbnail}
                          onError={() => {
                            handleImageLoadFailure(req.key, req.label);
                          }}
                        />
                      ) : (
                        <View style={styles.mobileIconPlaceholder}>
                          <Icon name={isImage ? "image" : "file-text"} size={20} color={COLORS.neutral[500]} />
                        </View>
                      )}
                      <View style={styles.mobileFileDetails}>
                        <Text style={styles.mobileFileName} numberOfLines={1}>
                          {fileName}
                        </Text>
                        <Text style={styles.mobileUploadedCheck}>
                          Uploaded ✓
                        </Text>
                      </View>
                    </View>

                    <View style={styles.mobileActionButtonsRow}>
                      <TouchableOpacity
                        onPress={() => {
                          setActiveSlotKey(req.key);
                          setPreviewFile(uploadData);
                          setPreviewLabel(req.label);
                          setPreviewIsIdPhoto(isReqPhoto);
                          setIsPreviewOpen(true);
                        }}
                        style={styles.mobileViewBtn}
                        activeOpacity={0.7}
                      >
                        <Icon name="eye" size={13} color="#1D4ED8" style={{ marginRight: 4 }} />
                        <Text style={styles.mobileViewBtnText}>
                          View Document
                        </Text>
                      </TouchableOpacity>

                      {isReqPhoto && isImage && typeof fileUri === "string" && fileUri.trim() !== "" && (
                        <TouchableOpacity
                          onPress={() => openPendingIdCrop(req.key, fileUri, fileName || "id_photo.jpg", req.label, false)}
                          style={styles.mobileReplaceBtn}
                          activeOpacity={0.7}
                        >
                          <Icon name="crop" size={13} color="#0369A1" style={{ marginRight: 4 }} />
                          <Text style={[styles.mobileReplaceBtnText, { color: "#0369A1" }]}>Crop 1×1</Text>
                        </TouchableOpacity>
                      )}

                      <TouchableOpacity
                        onPress={() => triggerUpload(req.key)}
                        style={styles.mobileReplaceBtn}
                        activeOpacity={0.7}
                      >
                        <Icon name="refresh-cw" size={13} color="#334155" style={{ marginRight: 4 }} />
                        <Text style={styles.mobileReplaceBtnText}>Replace</Text>
                      </TouchableOpacity>

                      <TouchableOpacity
                        onPress={() => handleRemoveSlot(req.key, matchedSlotKey)}
                        style={styles.mobileRemoveBtn}
                        activeOpacity={0.7}
                      >
                        <Icon name="trash-2" size={13} color={COLORS.semantic.error} style={{ marginRight: 4 }} />
                        <Text style={styles.mobileRemoveBtnText}>Remove</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                ) : (
                  <>
                    <TouchableOpacity
                      onPress={() => triggerUpload(req.key)}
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
                        Upload scanned document
                      </Text>
                    </TouchableOpacity>
                    {hasMobileReqError && mobileErrorMessage !== "" && (
                      <View style={styles.mobileErrorRow}>
                        <Icon name="alert-circle" size={13} color={COLORS.semantic.error} style={{ marginRight: 4 }} />
                        <Text style={styles.mobileErrorText}>
                          {mobileErrorMessage}
                        </Text>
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
        onClose={() => setIsSheetOpen(false)}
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
        onClose={() => setIsCameraModalOpen(false)}
        onCapture={handleCameraCapture}
        onFallbackToFilePick={handleDocumentPick}
        title={isSlotIdPhoto(findRequirementByKey(activeSlotKey) ?? activeReq) ? "Take 1×1 ID Photo" : "Scan / Take Photo"}
        instructionText={
          isSlotIdPhoto(findRequirementByKey(activeSlotKey) ?? activeReq)
            ? "Position face and shoulders inside the 1×1 frame"
            : "Position your document or ID clearly inside the camera frame"
        }
        isIdPhoto={isSlotIdPhoto(findRequirementByKey(activeSlotKey) ?? activeReq)}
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
    fontSize: 14,
    color: COLORS.neutral[600],
    marginBottom: 16,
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
    backgroundColor: COLORS.brand[100] || '#e6edff',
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
  rightPanel: {
    flex: 1.5,
    backgroundColor: COLORS.neutral.white,
    borderRadius: 12,
    padding: 24,
    borderWidth: 1,
    borderColor: COLORS.neutral[200],
    justifyContent: "center",
  },
  dropzoneContainer: {
    alignItems: "flex-start",
    width: "100%",
  },
  activeReqTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 14,
    lineHeight: 21,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: COLORS.neutral[800],
    marginBottom: 16,
    textAlign: "left",
    width: "100%",
  },
  previewBox: {
    width: "100%",
    alignItems: "center",
  },
  imagePreview: {
    width: "100%",
    height: 200,
    borderRadius: 8,
    resizeMode: "contain",
    backgroundColor: COLORS.neutral[50],
    borderWidth: 1,
    borderColor: COLORS.neutral[200],
    marginBottom: 16,
  },
  idPhotoSquarePreview: {
    width: 156,
    height: 156,
    borderRadius: 10,
    resizeMode: "cover",
    backgroundColor: COLORS.neutral[50],
    borderWidth: 2,
    borderColor: COLORS.brand[500],
    marginBottom: 16,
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
    marginBottom: 16,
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
    marginBottom: 16,
    textAlign: "center",
  },
  removeBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.semantic.errorBg,
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 20,
  },
  removeBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: COLORS.semantic.error,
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
    color: COLORS.neutral[400],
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
  mobileCardTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: TYPOGRAPHY.weights.semibold,
    color: COLORS.neutral[800],
    marginBottom: 12,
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
  mobileTrashBtn: {
    padding: 6,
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
  hintContainer: {
    flexDirection: "row",
    alignItems: "flex-start",
    backgroundColor: "#EFF6FF",
    borderWidth: 1,
    borderColor: "#BFDBFE",
    borderRadius: 8,
    padding: 10,
    marginBottom: 16,
    width: "100%",
  },
  hintText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    color: "#1E40AF",
    lineHeight: 17,
    flex: 1,
  },
  mobileHintContainer: {
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: 6,
    padding: 8,
    marginTop: 4,
    marginBottom: 8,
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
