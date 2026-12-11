import React from "react";
import { View, Text, Pressable, Alert } from "react-native";
import { useTheme, COLORS, Icon as Lucide } from "@edge/ui";
import { ApplicationFormAttachment } from "../../../../types/application";
import { SectionHeader } from "./reviewComponents";
import { reviewStyles as styles } from "./reviewStyles";

export interface FormsAttachmentSectionProps {
  accountableForms: ApplicationFormAttachment[];
  onPrintForm?: (form: ApplicationFormAttachment) => void;
  onViewForm?: (form: ApplicationFormAttachment) => void;
  onDownloadForm?: (form: ApplicationFormAttachment) => void;
}

export function FormsAttachmentSection({
  accountableForms,
  onPrintForm,
  onViewForm,
  onDownloadForm,
}: FormsAttachmentSectionProps) {
  const { colors, isDark } = useTheme();

  const handleAction = (form: ApplicationFormAttachment, action: string) => {
    if (action === "Print" && onPrintForm) {
      onPrintForm(form);
      return;
    }
    if (action === "View" && onViewForm) {
      onViewForm(form);
      return;
    }
    if (action === "Download" && onDownloadForm) {
      onDownloadForm(form);
      return;
    }
    Alert.alert(
      `${action} Form`,
      `You are ${action.toLowerCase()}ing: ${form.name}`,
      [{ text: "OK" }]
    );
  };

  return (
    <>
      {accountableForms.length > 0 && (
        <>
          <SectionHeader title="ACCOUNTABLE FORM" />
          <View style={styles.infoBlock}>
            {accountableForms.map((form) => (
              <View
                key={form.name}
                style={[
                  styles.formCard,
                  {
                    flexWrap: "wrap",
                    gap: 8,
                    borderBottomColor: isDark ? colors.neutral[800] : colors.neutral[100],
                    borderLeftColor: isDark ? colors.brand[500] : colors.brand[700],
                    backgroundColor: isDark ? colors.neutral[800] : COLORS.neutral.white,
                  },
                ]}
              >
                <View style={[styles.formCardLeft, { minWidth: 160 }]}>
                  <View style={[styles.formDocIcon, { backgroundColor: isDark ? colors.neutral[800] : '#EFF6FF', flexShrink: 0 }]}>
                    <Lucide
                      name="file-text"
                      size={18}
                      color={isDark ? colors.brand[500] : COLORS.brand[700]}
                    />
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={[styles.formDocLabel, { color: isDark ? colors.neutral[500] : colors.neutral[400] }]}>
                      DOCUMENT ATTACHMENT
                    </Text>
                    <Text style={[styles.formDocName, { color: isDark ? colors.neutral[100] : colors.neutral[900] }]}>
                      {form.name}
                    </Text>
                    <View style={[styles.formActions, { flexWrap: "wrap" }]}>
                      {form.canView && (
                        <Pressable onPress={() => handleAction(form, "View")}>
                          <Text style={[styles.formActionLink, { color: isDark ? colors.brand[500] : colors.brand[700] }]}>
                            View
                          </Text>
                        </Pressable>
                      )}
                      {form.canPrint && (
                        <Pressable onPress={() => handleAction(form, "Print")}>
                          <Text style={[styles.formActionLink, { color: isDark ? colors.brand[500] : colors.brand[700] }]}>
                            Print
                          </Text>
                        </Pressable>
                      )}
                    </View>
                  </View>
                </View>
                {form.canDownload && (
                  <Pressable
                    style={[styles.downloadBtn, { borderColor: isDark ? colors.neutral[700] : colors.neutral[200] }]}
                    onPress={() => handleAction(form, "Download")}
                  >
                    <Lucide
                      name="download"
                      size={14}
                      color={isDark ? colors.neutral[400] : colors.neutral[600]}
                    />
                    <Text style={[styles.downloadBtnText, { color: isDark ? colors.neutral[300] : colors.neutral[600] }]}>
                      Download
                    </Text>
                  </Pressable>
                )}
              </View>
            ))}
          </View>
        </>
      )}
    </>
  );
}
