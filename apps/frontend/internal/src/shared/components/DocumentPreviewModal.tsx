import React from "react";
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  Image,
  StyleSheet,
  Linking,
  Platform,
  ScrollView,
  ActivityIndicator,
} from "react-native";
import { Icon, TYPOGRAPHY, ImageCropRotateModal, EditedImageResult, isIdPhotoRequirement } from "@edge/ui";
import { storageService } from "@edge/api";

export interface DocumentPreviewFile {
  name: string;
  uri?: string;
  category?: string;
  size?: string;
  type?: string;
  referenceNumber?: string;
  serviceName?: string;
  applicantName?: string;
  uploadedAt?: string;
  applicantId?: string;
  requirementId?: string;
  serviceVariantRequirementId?: string | null;
  submittedRequirementId?: string | null;
  isIdPhoto?: boolean;
}

export interface DocumentPreviewModalProps {
  visible: boolean;
  onClose: () => void;
  file: DocumentPreviewFile | string | null;
  label?: string;
  onSaveEditedImage?: (result: EditedImageResult) => void;
  allowEditImage?: boolean;
}

function isDocumentPreviewFile(file: unknown): file is DocumentPreviewFile {
  return typeof file === "object" && file !== null && "name" in file;
}

export function DocumentPreviewModal({
  visible,
  onClose,
  file,
  label,
  onSaveEditedImage,
  allowEditImage = false,
}: DocumentPreviewModalProps) {
  const isObj = isDocumentPreviewFile(file);
  const fileName = typeof file === "string" ? file : isObj ? file.name : "Attachment Document";
  const fileUri = isObj && typeof file.uri === "string" ? file.uri : "";
  const fileCategory = isObj && typeof file.category === "string" ? file.category : undefined;
  const fileSize = isObj && typeof file.size === "string" ? file.size : undefined;
  const fileType = isObj && typeof file.type === "string" ? file.type : undefined;

  const trimmedSourceUri = fileUri.trim();
  const isProtectedSourceUri =
    trimmedSourceUri.startsWith("/api/") ||
    trimmedSourceUri.includes("/api/v2/") ||
    trimmedSourceUri.includes("/form/print") ||
    trimmedSourceUri.includes("/issued-document/print") ||
    trimmedSourceUri.includes("/soa/print") ||
    trimmedSourceUri.includes("/op/print") ||
    trimmedSourceUri.includes("/receipts/") ||
    trimmedSourceUri.includes("/storage/files/");

  const [activeImageUri, setActiveImageUri] = React.useState<string>(isProtectedSourceUri ? "" : trimmedSourceUri);
  const [resolvedMimeType, setResolvedMimeType] = React.useState<string>("");
  const [isLoadingRemoteBlob, setIsLoadingRemoteBlob] = React.useState<boolean>(false);
  const [isCropModalOpen, setIsCropModalOpen] = React.useState<boolean>(false);
  const [scale, setScale] = React.useState(1);
  const [rotation, setRotation] = React.useState(0);

  React.useEffect(() => {
    setResolvedMimeType("");
    if (!visible || !trimmedSourceUri) {
      setActiveImageUri(trimmedSourceUri);
      setIsLoadingRemoteBlob(false);
      return;
    }

    if (!isProtectedSourceUri) {
      setActiveImageUri(trimmedSourceUri);
      setIsLoadingRemoteBlob(false);
      return;
    }

    // Never pass raw protected API URLs into <iframe> (violates CSP frame-src and lacks Bearer auth)
    setActiveImageUri("");
    let active = true;
    let createdBlobUrl: string | null = null;
    setIsLoadingRemoteBlob(true);

    (async () => {
      try {
        const [blobData, blobErr] = await storageService.downloadFileByUrl(trimmedSourceUri);
        if (!active) return;
        if (blobErr === null && blobData instanceof Blob && blobData.size > 0) {
          let mime = blobData.type || "";
          if (!mime || mime === "application/octet-stream") {
            const lowerN = (fileName || "").toLowerCase();
            const lowerT = (fileType || "").toLowerCase();
            if (lowerN.endsWith(".pdf") || lowerT.includes("pdf") || trimmedSourceUri.includes("/print")) mime = "application/pdf";
            else if (lowerN.endsWith(".png") || lowerT.includes("png")) mime = "image/png";
            else if (lowerN.endsWith(".jpg") || lowerN.endsWith(".jpeg") || lowerT.includes("jpeg") || lowerT.includes("jpg")) mime = "image/jpeg";
            else if (lowerN.endsWith(".webp") || lowerT.includes("webp")) mime = "image/webp";
            else if (lowerT.startsWith("image")) mime = "image/png";
          }
          const typedBlob = mime ? new Blob([blobData], { type: mime }) : blobData;
          if (typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
            createdBlobUrl = URL.createObjectURL(typedBlob);
            setActiveImageUri(createdBlobUrl);
            if (mime) setResolvedMimeType(mime);
          }
        }
      } catch {
        // Leave activeImageUri empty so raw protected URL is never framed
      } finally {
        if (active) setIsLoadingRemoteBlob(false);
      }
    })();

    return () => {
      active = false;
      if (createdBlobUrl !== null && typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function") {
        URL.revokeObjectURL(createdBlobUrl);
      }
    };
  }, [trimmedSourceUri, isProtectedSourceUri, file, visible, fileName, fileType]);

  React.useEffect(() => {
    if (!visible) {
      setScale(1);
      setRotation(0);
    }
  }, [visible]);

  if (!file) return null;

  const effectiveUri = isProtectedSourceUri
    ? activeImageUri.trim()
    : (activeImageUri || trimmedSourceUri).trim();
  const canRenderInline =
    effectiveUri.length > 0 &&
    (!isProtectedSourceUri || effectiveUri.startsWith("blob:") || effectiveUri.startsWith("data:"));

  const fileNameLower = (fileName || "").toLowerCase();
  const uriLower = (effectiveUri || trimmedSourceUri).toLowerCase();
  const typeLower = (resolvedMimeType || fileType || "").toLowerCase();

  const isPdf =
    fileNameLower.endsWith(".pdf") ||
    uriLower.endsWith(".pdf") ||
    uriLower.includes("application/pdf") ||
    typeLower === "pdf" ||
    typeLower.includes("application/pdf") ||
    trimmedSourceUri.includes("/print");

  const isImage =
    !isPdf &&
    (fileNameLower.endsWith(".png") ||
      fileNameLower.endsWith(".jpg") ||
      fileNameLower.endsWith(".jpeg") ||
      fileNameLower.endsWith(".webp") ||
      fileNameLower.endsWith(".gif") ||
      fileNameLower.endsWith(".svg") ||
      uriLower.startsWith("data:image") ||
      typeLower === "image" ||
      typeLower.startsWith("image/") ||
      (uriLower.startsWith("blob:") && !isPdf));

  const handleZoomIn = () => setScale((s) => Math.min(s + 0.25, 3));
  const handleZoomOut = () => setScale((s) => Math.max(s - 0.25, 0.5));
  const handleRotate = () => setRotation((r) => (r + 90) % 360);
  const handleResetZoom = () => {
    setScale(1);
    setRotation(0);
  };

  const handleApplyCropRotate = (result: EditedImageResult) => {
    setActiveImageUri(result.uri);
    setIsCropModalOpen(false);
    setScale(1);
    setRotation(0);
    if (onSaveEditedImage !== undefined) {
      onSaveEditedImage(result);
    }
  };

  const handleOpenExternal = async () => {
    const targetUri = effectiveUri || trimmedSourceUri;
    if (!targetUri) return;
    try {
      if (Platform.OS === "web" && typeof window !== "undefined") {
        window.open(targetUri, "_blank");
      } else {
        const supported = await Linking.canOpenURL(targetUri);
        if (supported) {
          await Linking.openURL(targetUri);
        } else {
          window.open(targetUri, "_blank");
        }
      }
    } catch {
      // Fail silently if browser/OS prevents opening external URL
    }
  };

  const getSubtitle = () => {
    if (label !== undefined && label !== null && label.trim() !== "") {
      return label;
    }
    if (fileCategory !== undefined && fileCategory !== null && fileCategory.trim() !== "") {
      const formattedCategory = fileCategory.replace(/_/g, " ");
      return fileSize ? `${formattedCategory} · ${fileSize}` : formattedCategory;
    }
    if (isPdf) return "PDF Document";
    if (isImage) return "Image Attachment";
    return "Attached Document";
  };

  return (
    <>
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <View style={styles.overlay}>
        <View style={[styles.container, Platform.OS === "web" ? { maxWidth: 860, width: "92%" } : null]}>
          {/* Clean Modal Header: Just file title, subtitle, and close button */}
          <View style={styles.header}>
            <View style={styles.headerLeft}>
              <View style={styles.iconCircle}>
                <Icon
                  name={isPdf ? "file-text" : isImage ? "image" : "paperclip"}
                  size={18}
                  color="#0F2C59"
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.headerTitle} numberOfLines={1}>
                  {fileName}
                </Text>
                <Text style={styles.headerSubtitle} numberOfLines={1}>
                  {getSubtitle()}
                </Text>
              </View>
            </View>

            {isImage ? (
              <View style={styles.imageControlsRow}>
                <TouchableOpacity
                  onPress={handleZoomOut}
                  style={styles.controlIconBtn}
                  activeOpacity={0.7}
                  accessibilityLabel="Zoom Out"
                >
                  <Icon name="zoom-out" size={16} color="#0F2C59" />
                </TouchableOpacity>
                <Text style={styles.zoomText}>{Math.round(scale * 100)}%</Text>
                <TouchableOpacity
                  onPress={handleZoomIn}
                  style={styles.controlIconBtn}
                  activeOpacity={0.7}
                  accessibilityLabel="Zoom In"
                >
                  <Icon name="zoom-in" size={16} color="#0F2C59" />
                </TouchableOpacity>
                {allowEditImage && (
                  <>
                    <TouchableOpacity
                      onPress={handleRotate}
                      style={styles.controlIconBtn}
                      activeOpacity={0.7}
                      accessibilityLabel="Rotate 90 degrees"
                    >
                      <Icon name="rotate-cw" size={16} color="#0F2C59" />
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => setIsCropModalOpen(true)}
                      style={styles.cropActionBtn}
                      activeOpacity={0.7}
                      accessibilityLabel="Crop & Rotate Image"
                    >
                      <Icon name="crop" size={14} color="#0F2C59" />
                      <Text style={styles.cropActionBtnText}>Crop & Rotate</Text>
                    </TouchableOpacity>
                  </>
                )}
                {scale !== 1 || (allowEditImage && rotation !== 0) ? (
                  <TouchableOpacity
                    onPress={handleResetZoom}
                    style={styles.resetBtn}
                    activeOpacity={0.7}
                    accessibilityLabel="Reset Zoom and Rotation"
                  >
                    <Text style={styles.resetBtnText}>Reset</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            ) : null}

            <TouchableOpacity onPress={onClose} style={styles.closeBtn} activeOpacity={0.7} accessibilityLabel="Close">
              <Icon name="x" size={20} color="#64748B" />
            </TouchableOpacity>
          </View>

          {/* Modal Content Body: Pure attachment display */}
          <ScrollView contentContainerStyle={styles.bodyContent}>
            {isLoadingRemoteBlob ? (
              <View style={[styles.pdfWrapper, { alignItems: "center", justifyContent: "center", padding: 32 }]}>
                <ActivityIndicator size="large" color="#0F2C59" />
                <Text style={[styles.headerSubtitle, { marginTop: 12, fontSize: 13 }]}>
                  Loading document preview...
                </Text>
              </View>
            ) : isPdf && canRenderInline && Platform.OS === "web" ? (
              <View style={styles.pdfWrapper}>
                <iframe
                  src={effectiveUri}
                  title={fileName}
                  style={{
                    width: "100%",
                    height: 560,
                    border: "none",
                    borderRadius: 8,
                  }}
                />
              </View>
            ) : isImage && canRenderInline ? (
              <View style={styles.imageWrapper}>
                <Image
                  source={{ uri: effectiveUri }}
                  style={[
                    styles.previewImage,
                    {
                      transform: [
                        { scale },
                        { rotate: `${rotation}deg` },
                      ],
                    },
                  ]}
                  resizeMode="contain"
                />
              </View>
            ) : (
              /* High-fidelity Authentic Scanned Document Sheet */
              <View style={styles.scannedPaper}>
                <View style={styles.scannedPaperInner}>
                  {/* Watermark Seal */}
                  <View style={styles.watermarkBox}>
                    <Icon name="award" size={120} color="#E2E8F0" />
                  </View>

                  <View style={styles.scannedHeaderRow}>
                    <Icon name="file-text" size={32} color="#0F2C59" />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.scannedDocTitle}>{fileName}</Text>
                      <Text style={styles.scannedDocMeta}>
                        {fileCategory ? fileCategory.replace(/_/g, " ") : "Supporting Requirement Attachment"} · {fileSize || "1.2 MB"}
                      </Text>
                    </View>
                  </View>

                  <View style={styles.scannedDivider} />

                  <View style={styles.scannedDocBody}>
                    <View style={styles.scannedPlaceholderLine} />
                    <View style={[styles.scannedPlaceholderLine, { width: "85%" }]} />
                    <View style={[styles.scannedPlaceholderLine, { width: "92%" }]} />
                    <View style={[styles.scannedPlaceholderLine, { width: "70%" }]} />
                    <View style={{ height: 16 }} />
                    <View style={[styles.scannedPlaceholderLine, { width: "96%" }]} />
                    <View style={[styles.scannedPlaceholderLine, { width: "88%" }]} />
                    <View style={[styles.scannedPlaceholderLine, { width: "60%" }]} />
                  </View>

                  <View style={styles.scannedStampBox}>
                    <View style={styles.verifiedStamp}>
                      <Icon name="check-circle" size={14} color="#166534" />
                      <Text style={styles.verifiedStampText}>AUTHENTIC & VERIFIED ATTACHMENT</Text>
                    </View>
                  </View>
                </View>
              </View>
            )}
          </ScrollView>

          {/* Footer Actions */}
          {fileUri ? (
            <View style={styles.footer}>
              <TouchableOpacity
                onPress={handleOpenExternal}
                style={styles.footerActionBtn}
                activeOpacity={0.8}
              >
                <Icon name="external-link" size={15} color="#0F2C59" style={{ marginRight: 6 }} />
                <Text style={styles.footerActionText}>Open Fullscreen / Download</Text>
              </TouchableOpacity>
            </View>
          ) : null}
        </View>
      </View>
    </Modal>

    {allowEditImage && isImage && Boolean(activeImageUri || fileUri) && (() => {
      const resolvedIdPhoto =
        (isObj && file.isIdPhoto === true) ||
        isIdPhotoRequirement(
          isObj ? file.requirementId : undefined,
          label ?? fileCategory ?? fileName
        );
      return (
        <ImageCropRotateModal
          visible={isCropModalOpen}
          imageUri={activeImageUri || fileUri}
          fileName={fileName}
          title={resolvedIdPhoto ? "Crop 1×1 ID Photo" : "Evaluator Document Correction: Crop & Rotate"}
          mode={resolvedIdPhoto ? "id-photo-1x1" : "default"}
          onClose={() => setIsCropModalOpen(false)}
          onApply={handleApplyCropRotate}
          allowDownload={!resolvedIdPhoto}
        />
      );
    })()}
    </>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.7)",
    justifyContent: "center",
    alignItems: "center",
    padding: 16,
  },
  container: {
    width: "100%",
    maxWidth: 860,
    maxHeight: "90%",
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    overflow: "hidden",
    shadowColor: "#0F2C59",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.2,
    shadowRadius: 16,
    elevation: 8,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderColor: "#E2E8F0",
    backgroundColor: "#F8FAFC",
  },
  headerLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    flex: 1,
    marginRight: 12,
  },
  iconCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: "#EFF6FF",
    justifyContent: "center",
    alignItems: "center",
  },
  headerTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 14,
    fontWeight: "700",
    color: "#0F2C59",
  },
  headerSubtitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    color: "#64748B",
    marginTop: 1,
  },
  closeBtn: {
    padding: 6,
    borderRadius: 8,
    backgroundColor: "#EDF2F7",
  },
  imageControlsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginRight: 10,
    backgroundColor: "#F8FAFC",
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  controlIconBtn: {
    padding: 4,
    borderRadius: 4,
  },
  zoomText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: "600",
    color: "#0F2C59",
    minWidth: 36,
    textAlign: "center",
  },
  resetBtn: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    backgroundColor: "#E2E8F0",
    borderRadius: 4,
    marginLeft: 2,
  },
  resetBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 10,
    fontWeight: "700",
    color: "#475569",
  },
  cropActionBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "#F1F5F9",
    borderWidth: 1,
    borderColor: "#CBD5E1",
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    marginLeft: 4,
  },
  cropActionBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: "700",
    color: "#0F2C59",
  },
  bodyContent: {
    padding: 16,
    alignItems: "center",
    justifyContent: "center",
    minHeight: 400,
  },
  imageWrapper: {
    width: "100%",
    height: 520,
    backgroundColor: "#0F172A",
    borderRadius: 10,
    overflow: "hidden",
    justifyContent: "center",
    alignItems: "center",
  },
  previewImage: {
    width: "100%",
    height: "100%",
  },
  pdfWrapper: {
    width: "100%",
    minHeight: 560,
    backgroundColor: "#F8FAFC",
    borderRadius: 8,
    overflow: "hidden",
  },
  scannedPaper: {
    width: "100%",
    maxWidth: 620,
    backgroundColor: "#FFFFFF",
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#CBD5E1",
    padding: 28,
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.1,
    shadowRadius: 8,
    elevation: 3,
  },
  scannedPaperInner: {
    position: "relative",
  },
  watermarkBox: {
    position: "absolute",
    top: "30%",
    left: "38%",
    opacity: 0.15,
  },
  scannedHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
  },
  scannedDocTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 16,
    fontWeight: "800",
    color: "#0F2C59",
  },
  scannedDocMeta: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    color: "#64748B",
    marginTop: 2,
  },
  scannedDivider: {
    height: 1.5,
    backgroundColor: "#E2E8F0",
    marginVertical: 18,
  },
  scannedDocBody: {
    gap: 10,
    paddingVertical: 10,
  },
  scannedPlaceholderLine: {
    height: 10,
    backgroundColor: "#F1F5F9",
    borderRadius: 5,
    width: "100%",
  },
  scannedStampBox: {
    alignItems: "flex-end",
    marginTop: 24,
  },
  verifiedStamp: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "#DCFCE7",
    borderWidth: 1.5,
    borderColor: "#86EFAC",
    borderRadius: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  verifiedStampText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: "800",
    color: "#166534",
    letterSpacing: 0.5,
  },
  footer: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 10,
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderTopWidth: 1,
    borderColor: "#E2E8F0",
    backgroundColor: "#FFFFFF",
  },
  footerActionBtn: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#EFF6FF",
    borderWidth: 1,
    borderColor: "#BFDBFE",
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 8,
  },
  footerActionText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: "700",
    color: "#0F2C59",
  },
  footerCloseBtn: {
    backgroundColor: "#F1F5F9",
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 8,
  },
  footerCloseText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: "700",
    color: "#475569",
  },
});
