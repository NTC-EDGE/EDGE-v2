import {
  resolveEffectiveFieldPolicy,
  isSectionVisibleForRole,
  evaluateVisibilityCondition,
  collectHiddenDependentFields,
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

  it("switches Dropdown Option 1 -> Option 2 dynamically across branch fields and branch sections (metadataJson) and identifies stale values to clear", () => {
    const dropdownId = "dd-choice";
    const opt1Field: FieldDto = {
      fieldId: "f-opt1",
      label: "Option 1 Field",
      type: "text",
      isRequired: true,
      visibilityCondition: JSON.stringify({
        fieldDependencies: [{ fieldId: dropdownId, operator: "equals", value: "Option 1" }],
      }),
    };
    const opt2Field: FieldDto = {
      fieldId: "f-opt2",
      label: "Option 2 Field",
      type: "date",
      isRequired: true,
      visibilityCondition: JSON.stringify({
        fieldDependencies: [{ fieldId: dropdownId, operator: "equals", value: "Option 2" }],
      }),
    };
    const mainSection: FormSectionDto = {
      key: "main",
      title: "Main",
      fields: [
        { fieldId: dropdownId, label: "Choice", type: "select", isRequired: true },
        opt1Field,
        opt2Field,
      ],
    };
    const opt1Section: FormSectionDto = {
      key: "opt1_section",
      title: "Option 1 Exclusive Section",
      metadataJson: JSON.stringify({
        visibilityCondition: JSON.stringify({
          fieldDependencies: [{ fieldId: dropdownId, operator: "equals", value: "Option 1" }],
        }),
      }),
      fields: [{ fieldId: "f-opt1-sec-child", label: "Opt 1 Section Child", type: "text", isRequired: true }],
    };

    const ctxOpt1: FormEvaluationContext = {
      formValues: { [dropdownId]: "Option 1", "f-opt1": "Hello", "f-opt1-sec-child": "Details" },
    };
    expect(resolveEffectiveFieldPolicy(opt1Field, mainSection, ctxOpt1, "client").visible).toBe(true);
    expect(resolveEffectiveFieldPolicy(opt2Field, mainSection, ctxOpt1, "client").visible).toBe(false);
    expect(isSectionVisibleForRole(opt1Section, ctxOpt1, "client")).toBe(true);
    expect(resolveEffectiveFieldPolicy(opt1Section.fields[0], opt1Section, ctxOpt1, "client").visible).toBe(true);

    // User switches dropdown to Option 2
    const ctxOpt2: FormEvaluationContext = {
      formValues: { [dropdownId]: "Option 2", "f-opt1": "Hello", "f-opt1-sec-child": "Details" },
    };
    expect(resolveEffectiveFieldPolicy(opt1Field, mainSection, ctxOpt2, "client").visible).toBe(false);
    expect(resolveEffectiveFieldPolicy(opt1Field, mainSection, ctxOpt2, "client").required).toBe(false);
    expect(isSectionVisibleForRole(opt1Section, ctxOpt2, "client")).toBe(false);
    expect(resolveEffectiveFieldPolicy(opt1Section.fields[0], opt1Section, ctxOpt2, "client").visible).toBe(false);
    expect(resolveEffectiveFieldPolicy(opt2Field, mainSection, ctxOpt2, "client").visible).toBe(true);
    expect(resolveEffectiveFieldPolicy(opt2Field, mainSection, ctxOpt2, "client").required).toBe(true);

    // Stale values from Option 1 field AND Option 1 branch section child are both detected for clearing
    const staleToClear = collectHiddenDependentFields(
      [mainSection, opt1Section],
      dropdownId,
      ctxOpt2.formValues ?? {},
      ctxOpt2
    );
    expect(staleToClear.map((s) => s.fieldId).sort()).toEqual(["f-opt1", "f-opt1-sec-child"]);
  });
});
