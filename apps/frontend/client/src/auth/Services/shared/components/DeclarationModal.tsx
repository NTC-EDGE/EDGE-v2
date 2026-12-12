import React, { useRef, useState } from "react";
import { ActivityIndicator, Modal, View, Text, TouchableOpacity, ScrollView, useWindowDimensions } from "react-native";
import { Icon, COLORS, TYPOGRAPHY } from "@edge/ui";

interface DeclarationModalProps {
  visible: boolean;
  onClose: () => void;
  isAgreed: boolean;
  onToggleAgree: () => void;
  onConfirm: () => void | Promise<unknown>;
  isSubmitting?: boolean;
}

export function DeclarationModal({
  visible,
  onClose,
  isAgreed,
  onToggleAgree,
  onConfirm,
  isSubmitting = false,
}: DeclarationModalProps) {
  const { width } = useWindowDimensions();
  const isMobile = width < 640;
  const [internalSubmitting, setInternalSubmitting] = useState(false);
  const inFlightRef = useRef(false);

  const busy = isSubmitting || internalSubmitting;
  const canConfirm = isAgreed && !busy;

  const handleConfirmPress = async () => {
    if (!canConfirm || inFlightRef.current) return;
    inFlightRef.current = true;
    setInternalSubmitting(true);
    try {
      await onConfirm();
    } finally {
      inFlightRef.current = false;
      setInternalSubmitting(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={() => { if (!busy) onClose(); }}>
      <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.4)", justifyContent: "center", alignItems: "center", padding: isMobile ? 12 : 20 }}>
        <View style={{ backgroundColor: COLORS.neutral.white, width: "100%", maxWidth: 540, maxHeight: "90%", borderRadius: 16, padding: isMobile ? 16 : 24 }}>
          <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 16, gap: 8 }}>
            <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: isMobile ? 16 : 18, fontWeight: "700", color: COLORS.neutral[800], flex: 1, minWidth: 0, flexShrink: 1 }}>
              Declaration of Intent & Consent
            </Text>
            <TouchableOpacity disabled={busy} onPress={() => { if (!busy) onClose(); }} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} style={{ flexShrink: 0, opacity: busy ? 0.4 : 1 }}>
              <Icon name="x" size={20} color={COLORS.neutral[500]} />
            </TouchableOpacity>
          </View>
          <ScrollView showsVerticalScrollIndicator={false} style={{ flexShrink: 1 }}>
            <View style={{ borderWidth: 1, borderColor: COLORS.neutral[200], borderRadius: 12, padding: 16, backgroundColor: COLORS.neutral[50], marginBottom: 20 }}>
              <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 13, color: COLORS.neutral[600], lineHeight: 20, textAlign: "justify" }}>
                I hereby declare that all the above entries are true and correct. Under the Revised Penal Code, I shall be held liable for any willful false statement(s) or misrepresentation(s) made in this application form that may serve as a valid ground for the denial of this application and/or cancellation/revocation of thepermit issued/granted. Further, I am freely giving full consent for the collection and processing of personal information in accordance with Republic Act No. 10713, Data Privacy Act of 2012.
              </Text>
            </View>
            <TouchableOpacity disabled={busy} onPress={onToggleAgree} style={{ flexDirection: "row", alignItems: "center", marginBottom: 20, opacity: busy ? 0.6 : 1 }}>
              <Icon name={isAgreed ? "check-circle" : "circle"} size={22} color={isAgreed ? COLORS.brand[700] : COLORS.neutral[300]} style={{ marginRight: 10 }} />
              <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 14, fontWeight: "600", color: COLORS.neutral[800], flex: 1, flexShrink: 1 }}>
                I agree to the Terms and Conditions
              </Text>
            </TouchableOpacity>
          </ScrollView>
          <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end", gap: 8, paddingTop: 4 }}>
            <TouchableOpacity
              disabled={busy}
              onPress={() => { if (!busy) onClose(); }}
              style={{
                borderWidth: 1,
                borderColor: COLORS.neutral[300],
                borderRadius: 24,
                paddingVertical: 12,
                paddingHorizontal: 20,
                alignItems: "center",
                justifyContent: "center",
                opacity: busy ? 0.5 : 1,
              }}
            >
              <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 14, fontWeight: "600", color: COLORS.neutral[700] }}>
                Close
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => void handleConfirmPress()}
              style={{
                backgroundColor: canConfirm ? COLORS.brand[700] : COLORS.neutral[300],
                borderRadius: 24,
                paddingVertical: 12,
                paddingHorizontal: 24,
                flexDirection: "row",
                gap: 8,
                alignItems: "center",
                justifyContent: "center",
              }}
              disabled={!canConfirm}
            >
              {busy ? <ActivityIndicator size="small" color={COLORS.neutral.white} /> : null}
              <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 14, fontWeight: "700", color: COLORS.neutral.white }}>
                {busy ? "Submitting..." : "Confirm Submission"}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}
