import React, { useRef, useState } from "react";
import { ActivityIndicator, Modal, View, Text, TextInput, TouchableOpacity } from "react-native";
import { Icon, COLORS, TYPOGRAPHY } from "@edge/ui";

interface FeedbackModalProps {
  visible: boolean;
  rating: number;
  setRating: (rating: number) => void;
  comment: string;
  setComment: (comment: string) => void;
  onSubmit: () => void | Promise<unknown>;
  onSkip?: () => void;
}

export function FeedbackModal({
  visible,
  rating,
  setRating,
  comment,
  setComment,
  onSubmit,
  onSkip,
}: FeedbackModalProps) {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const inFlightRef = useRef(false);

  const handleSubmit = async () => {
    if (inFlightRef.current || isSubmitting) return;
    inFlightRef.current = true;
    setIsSubmitting(true);
    try {
      await onSubmit();
    } finally {
      inFlightRef.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide">
      <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.4)", justifyContent: "center", alignItems: "center" }}>
        <View style={{ backgroundColor: COLORS.neutral.white, width: "90%", maxWidth: 440, borderRadius: 16, padding: 24, alignItems: "center" }}>
          <Icon name="check-circle" size={56} color={COLORS.semantic.success} style={{ marginBottom: 16 }} />
          <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 20, fontWeight: "700", color: COLORS.neutral[800], marginBottom: 8, textAlign: "center" }}>
            Application Filed!
          </Text>
          <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 13, color: COLORS.neutral[500], textAlign: "center", marginBottom: 24, lineHeight: 18 }}>
            Your general certificate application was registered. Please share your filing experience below:
          </Text>
          <View style={{ flexDirection: "row", gap: 12, marginBottom: 20 }}>
            {[1, 2, 3, 4, 5].map((star) => (
              <TouchableOpacity key={star} disabled={isSubmitting} onPress={() => setRating(star)}>
                <Icon name="star" size={32} color={star <= rating ? "#EAB308" : COLORS.neutral[200]} />
              </TouchableOpacity>
            ))}
          </View>
          <TextInput
            style={{
              width: "100%",
              borderWidth: 1,
              borderColor: COLORS.neutral[300],
              borderRadius: 8,
              padding: 12,
              minHeight: 68,
              marginBottom: 24,
              textAlignVertical: "top",
              fontFamily: TYPOGRAPHY.fonts.primary,
              fontSize: 13,
              color: COLORS.neutral[800],
              backgroundColor: COLORS.neutral.white,
            }}
            editable={!isSubmitting}
            placeholder="Any comments or feature suggestions?"
            placeholderTextColor="rgba(148, 163, 184, 0.65)"
            multiline
            value={comment}
            onChangeText={setComment}
          />
          <View style={{ width: "100%", gap: 8 }}>
            <TouchableOpacity
              disabled={isSubmitting}
              onPress={() => void handleSubmit()}
              style={{
                backgroundColor: COLORS.brand[900],
                borderRadius: 12,
                paddingVertical: 12,
                width: "100%",
                flexDirection: "row",
                gap: 8,
                alignItems: "center",
                justifyContent: "center",
                opacity: isSubmitting ? 0.7 : 1,
              }}
            >
              {isSubmitting ? <ActivityIndicator size="small" color={COLORS.neutral.white} /> : null}
              <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 14, fontWeight: "700", color: COLORS.neutral.white }}>
                {isSubmitting ? "Submitting..." : "Submit Feedback"}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              disabled={isSubmitting}
              onPress={() => {
                if (isSubmitting) return;
                if (onSkip !== undefined) {
                  onSkip();
                } else {
                  void handleSubmit();
                }
              }}
              style={{
                paddingVertical: 8,
                width: "100%",
                alignItems: "center",
                opacity: isSubmitting ? 0.5 : 1,
              }}
            >
              <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 13, color: COLORS.neutral[500] }}>
                Skip for now
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}
