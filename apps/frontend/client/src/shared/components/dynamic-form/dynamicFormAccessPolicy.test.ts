import {
  resolveEffectiveFieldPolicy,
  isSectionVisibleForRole,
  evaluateVisibilityCondition,
  FormEvaluationContext,
} from "./dynamicFormUtils";
import { FieldDto, FormSectionDto } from "./dynamicFormTypes";

describe("Client Dynamic Form - Access Policies, Conditional Role Locks & OR Logic", () => {
  const baseCtx: FormEvaluationContext = {
    variantName: "Renewal",
    applicantType: "individual",
    formValues: {
      "parent-1": "Modification",
      "parent-2": "",
    },
  };

  it("client_readonly disables field on Client and auto-exempts from client required, while Evaluator sees it editable & required", () => {
    const field: FieldDto = {
      fieldId: "f-callsign",
      label: "Assigned Call Sign",
      type: "text",
      isRequired: true,
      validationRules: JSON.stringify({
        accessPolicy: {
          mode: "client_readonly",
          clientDisabledNotice: "To be assigned by NTC Evaluator",
          requiredForEvaluator: true,
        },
      }),
    };

    const clientState = resolveEffectiveFieldPolicy(field, undefined, baseCtx, "client");
    expect(clientState.visible).toBe(true);
    expect(clientState.disabled).toBe(true);
    expect(clientState.required).toBe(false);
    expect(clientState.isEvaluatorManaged).toBe(true);
    expect(clientState.disabledNotice).toBe("To be assigned by NTC Evaluator");

    const evalState = resolveEffectiveFieldPolicy(field, undefined, baseCtx, "evaluator");
    expect(evalState.visible).toBe(true);
    expect(evalState.disabled).toBe(false);
    expect(evalState.required).toBe(true);
  });

  it("evaluator_only hides entire section and fields on Client, but displays editable on Evaluator", () => {
    const section: FormSectionDto = {
      key: "ntc_eval",
      title: "NTC Evaluation Notes",
      metadataJson: JSON.stringify({
        accessPolicy: { mode: "evaluator_only", requiredForEvaluator: true },
      }),
      fields: [{ fieldId: "f-notes", label: "Evaluator Remarks", type: "textarea", isRequired: true }],
    };

    expect(isSectionVisibleForRole(section, baseCtx, "client")).toBe(false);
    expect(isSectionVisibleForRole(section, baseCtx, "evaluator")).toBe(true);

    const clientFieldState = resolveEffectiveFieldPolicy(section.fields[0], section, baseCtx, "client");
    expect(clientFieldState.visible).toBe(false);
    expect(clientFieldState.required).toBe(false);

    const evalFieldState = resolveEffectiveFieldPolicy(section.fields[0], section, baseCtx, "evaluator");
    expect(evalFieldState.visible).toBe(true);
    expect(evalFieldState.disabled).toBe(false);
    expect(evalFieldState.required).toBe(true);
  });

  it("evaluates conditional behaviorRules (disable_on_client) and OR combinator accurately", () => {
    const condOr = JSON.stringify({
      combinator: "OR",
      fieldDependencies: [
        { fieldId: "parent-1", operator: "equals", value: "Modification" },
        { fieldId: "parent-2", operator: "is_not_empty" },
      ],
      behaviorRules: [
        {
          id: "lock-renewal",
          action: "disable_on_client",
          variants: ["Renewal"],
          noticeText: "Locked during Renewal — Evaluator edits only",
        },
      ],
    });

    expect(evaluateVisibilityCondition(condOr, baseCtx)).toBe(true);

    const field: FieldDto = {
      fieldId: "f-freq",
      label: "Assigned Frequency",
      type: "text",
      isRequired: true,
      visibilityCondition: condOr,
    };

    const clientState = resolveEffectiveFieldPolicy(field, undefined, baseCtx, "client");
    expect(clientState.visible).toBe(true);
    expect(clientState.disabled).toBe(true);
    expect(clientState.required).toBe(false);
    expect(clientState.disabledNotice).toBe("Locked during Renewal — Evaluator edits only");

    const newVariantState = resolveEffectiveFieldPolicy(
      field,
      undefined,
      { ...baseCtx, variantName: "New" },
      "client"
    );
    expect(newVariantState.visible).toBe(true);
    expect(newVariantState.disabled).toBe(false);
    expect(newVariantState.required).toBe(true);
  });
});
