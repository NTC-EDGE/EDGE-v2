import React from "react";
import { StyleSheet, View } from "react-native";
import { Input } from "../../../shared/components/Input";
import { Button } from "../../../shared/components/Button";

interface VerifyDocumentFormProps {
  codeInput: string;
  onChangeCode: (value: string) => void;
  validationError: string | null;
  isLoading: boolean;
  onSubmit: () => void;
  onReset: () => void;
  hasResult: boolean;
}

export function VerifyDocumentForm({
  codeInput,
  onChangeCode,
  validationError,
  isLoading,
  onSubmit,
  onReset,
  hasResult,
}: VerifyDocumentFormProps) {
  return (
    <View style={styles.formContainer}>
      <Input
        label="Verification Code / License, Certificate, or O.R. Number"
        placeholder="e.g., NTC-VERIFY-A1B2C3D4E5F6 or OR-0001234"
        value={codeInput}
        onChangeText={onChangeCode}
        error={validationError ?? undefined}
        autoCapitalize="characters"
        iconName="search"
      />

      <View style={styles.actionsRow}>
        <View style={styles.primaryBtnWrap}>
          <Button
            title={isLoading ? "Verifying Official Record..." : "Verify Document"}
            onPress={onSubmit}
            loading={isLoading}
            disabled={isLoading}
          />
        </View>
        {hasResult && (
          <View style={styles.secondaryBtnWrap}>
            <Button
              title="Clear"
              variant="outline"
              onPress={onReset}
              disabled={isLoading}
            />
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  formContainer: {
    width: "100%",
    gap: 12,
  },
  actionsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
    marginTop: 4,
  },
  primaryBtnWrap: {
    flex: 1,
    minWidth: 180,
  },
  secondaryBtnWrap: {
    minWidth: 96,
  },
});
