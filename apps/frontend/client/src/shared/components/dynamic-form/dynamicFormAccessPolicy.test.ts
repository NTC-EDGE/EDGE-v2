import {
  resolveEffectiveFieldPolicy,
  isSectionVisibleForRole,
  evaluateVisibilityCondition,
  collectHiddenDependentFields,
  extractSectionRepeatConfig,
  getRepeatableSectionInstanceCount,
  getFieldInstanceValue,
  setFieldInstanceValue,
  appendSectionInstance,
  removeSectionInstance,
  buildInstanceEvaluationValues,
  FormEvaluationContext,
} from "./dynamicFormUtils";
import { FieldDto, FormSectionDto } from "./dynamicFormTypes";
import { buildDynamicSections } from "../../formPreview/core/buildDynamicSections";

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

  it("supports multi-select checkbox options (comma-separated & JSON array) for exclusive sections and fields", () => {
    const checkboxId = "checkbox-choice-1";
    const opt1Section: FormSectionDto = {
      key: "cb_opt1_section",
      title: "Option 1 Exclusive Section",
      visibilityCondition: JSON.stringify({
        fieldDependencies: [{ fieldId: checkboxId, operator: "equals", value: "Option 1" }],
      }),
      fields: [{ fieldId: "f-cb-1", label: "Opt 1 Detail", type: "text", isRequired: true }],
    };
    const opt2Section: FormSectionDto = {
      key: "cb_opt2_section",
      title: "Option 2 Exclusive Section",
      visibilityCondition: JSON.stringify({
        fieldDependencies: [{ fieldId: checkboxId, operator: "equals", value: "Option 2" }],
      }),
      fields: [{ fieldId: "f-cb-2", label: "Opt 2 Detail", type: "text", isRequired: true }],
    };

    // Both Option 1 and Option 2 checked (comma-separated format produced by CheckboxGroup)
    const ctxBothComma: FormEvaluationContext = {
      formValues: { [checkboxId]: "Option 1, Option 2" },
    };
    expect(isSectionVisibleForRole(opt1Section, ctxBothComma, "client")).toBe(true);
    expect(isSectionVisibleForRole(opt2Section, ctxBothComma, "client")).toBe(true);
    expect(resolveEffectiveFieldPolicy(opt1Section.fields[0], opt1Section, ctxBothComma, "client").visible).toBe(true);
    expect(resolveEffectiveFieldPolicy(opt2Section.fields[0], opt2Section, ctxBothComma, "client").visible).toBe(true);

    // JSON array format also supported
    const ctxBothJson: FormEvaluationContext = {
      formValues: { [checkboxId]: JSON.stringify(["Option 1", "Option 2"]) },
    };
    expect(isSectionVisibleForRole(opt1Section, ctxBothJson, "client")).toBe(true);
    expect(isSectionVisibleForRole(opt2Section, ctxBothJson, "client")).toBe(true);

    // Unchecking Option 1 hides Option 1's exclusive section while keeping Option 2 visible
    const ctxOnly2: FormEvaluationContext = {
      formValues: { [checkboxId]: "Option 2", "f-cb-1": "Stale Opt 1 Value", "f-cb-2": "Keep Opt 2 Value" },
    };
    expect(isSectionVisibleForRole(opt1Section, ctxOnly2, "client")).toBe(false);
    expect(isSectionVisibleForRole(opt2Section, ctxOnly2, "client")).toBe(true);
    const stale = collectHiddenDependentFields([opt1Section, opt2Section], checkboxId, ctxOnly2.formValues ?? {}, ctxOnly2);
    expect(stale.map((s) => s.fieldId)).toEqual(["f-cb-1"]);
  });

  it("supports Repeatable Form Sections with distinct values, independent per-instance conditions, and review card expansion", () => {
    const modeFieldId = "station-mode-id";
    const freqFieldId = "station-freq-id";
    const opt1OnlyFieldId = "station-vhf-detail-id";

    const repeatableSection: FormSectionDto = {
      key: "radio_stations",
      title: "Radio Station",
      metadataJson: JSON.stringify({
        repeatConfig: {
          enabled: true,
          minInstances: 1,
          maxInstances: 5,
          addButtonLabel: "Add New Radio Station",
        },
      }),
      fields: [
        { fieldId: modeFieldId, label: "Band Mode", type: "select", isRequired: true },
        { fieldId: freqFieldId, label: "Frequency", type: "text", isRequired: true },
        {
          fieldId: opt1OnlyFieldId,
          label: "VHF Repeater Call Sign",
          type: "text",
          isRequired: false,
          visibilityCondition: JSON.stringify({
            fieldDependencies: [{ fieldId: modeFieldId, operator: "equals", value: "VHF" }],
          }),
        },
      ],
    };

    const repeatCfg = extractSectionRepeatConfig(repeatableSection);
    expect(repeatCfg?.enabled).toBe(true);
    expect(repeatCfg?.maxInstances).toBe(5);
    expect(repeatCfg?.addButtonLabel).toBe("Add New Radio Station");

    // Start with 1 instance, fill values, then add Instance #2 with distinct values
    let vals: Record<string, string> = {};
    vals[modeFieldId] = setFieldInstanceValue(vals[modeFieldId], 0, "VHF", 1);
    vals[freqFieldId] = setFieldInstanceValue(vals[freqFieldId], 0, "145.500 MHz", 1);
    vals[opt1OnlyFieldId] = setFieldInstanceValue(vals[opt1OnlyFieldId], 0, "DU1RPT", 1);

    // Add 2nd section instance
    vals[modeFieldId] = appendSectionInstance(vals[modeFieldId], 1);
    vals[freqFieldId] = appendSectionInstance(vals[freqFieldId], 1);
    vals[opt1OnlyFieldId] = appendSectionInstance(vals[opt1OnlyFieldId], 1);
    expect(getRepeatableSectionInstanceCount(repeatableSection, vals, 1)).toBe(2);

    // Set Instance #2 to UHF with a completely distinct frequency
    vals[modeFieldId] = setFieldInstanceValue(vals[modeFieldId], 1, "UHF", 2);
    vals[freqFieldId] = setFieldInstanceValue(vals[freqFieldId], 1, "433.250 MHz", 2);

    expect(getFieldInstanceValue(vals[freqFieldId], 0)).toBe("145.500 MHz");
    expect(getFieldInstanceValue(vals[freqFieldId], 1)).toBe("433.250 MHz");

    // Per-instance conditional visibility: VHF-only field visible in Instance #1 (VHF), hidden in Instance #2 (UHF)!
    const inst0Ctx: FormEvaluationContext = {
      formValues: buildInstanceEvaluationValues(repeatableSection, vals, 0),
    };
    const inst1Ctx: FormEvaluationContext = {
      formValues: buildInstanceEvaluationValues(repeatableSection, vals, 1),
    };
    expect(resolveEffectiveFieldPolicy(repeatableSection.fields[2], repeatableSection, inst0Ctx, "client").visible).toBe(true);
    expect(resolveEffectiveFieldPolicy(repeatableSection.fields[2], repeatableSection, inst1Ctx, "client").visible).toBe(false);

    // Review engine expands repeatable section into cleanly numbered cards (#1 & #2)
    const review = buildDynamicSections(
      { sections: [repeatableSection] },
      [
        { fieldId: modeFieldId, fieldLabel: "Band Mode", value: vals[modeFieldId] },
        { fieldId: freqFieldId, fieldLabel: "Frequency", value: vals[freqFieldId] },
        { fieldId: opt1OnlyFieldId, fieldLabel: "VHF Repeater Call Sign", value: vals[opt1OnlyFieldId] },
      ],
      {}
    );
    expect(review.dynamicSectionsToRender).toHaveLength(2);
    expect(review.dynamicSectionsToRender[0].title).toBe("Radio Station #1");
    expect(review.dynamicSectionsToRender[0].fields.find((f) => f.label === "Frequency")?.value).toBe("145.500 MHz");
    expect(review.dynamicSectionsToRender[1].title).toBe("Radio Station #2");
    expect(review.dynamicSectionsToRender[1].fields.find((f) => f.label === "Frequency")?.value).toBe("433.250 MHz");

    // Removing Instance #1 leaves Instance #2 cleanly at index 0
    vals[freqFieldId] = removeSectionInstance(vals[freqFieldId], 0, 2);
    expect(getFieldInstanceValue(vals[freqFieldId], 0)).toBe("433.250 MHz");
  });

  it("supports a Repeatable Particulars Section containing a nested Particulars of Equipment Field Repeater", () => {
    const equipRepeaterId = "particulars-of-equipment-id";
    const remarksFieldId = "particulars-remarks-id";

    const particularsSection: FormSectionDto = {
      key: "particulars",
      title: "Particulars",
      metadataJson: JSON.stringify({
        repeatConfig: {
          enabled: true,
          minInstances: 1,
          maxInstances: 10,
          addButtonLabel: "Add New Particulars",
        },
      }),
      fields: [
        { fieldId: equipRepeaterId, label: "Particulars of Equipment", type: "repeater", isRequired: true },
        { fieldId: remarksFieldId, label: "Section Remarks", type: "text", isRequired: false },
      ],
    };

    const repeatCfg = extractSectionRepeatConfig(particularsSection);
    expect(repeatCfg?.enabled).toBe(true);
    expect(repeatCfg?.addButtonLabel).toBe("Add New Particulars");

    // Particulars #1 has 2 equipment rows inside its nested repeater
    const sec1EquipmentJson = JSON.stringify([
      { makeTypeModel: "Icom IC-7300", frequency: "145.500 MHz" },
      { makeTypeModel: "Yaesu FT-991A", frequency: "433.250 MHz" },
    ]);
    // Particulars #2 has 1 completely different equipment row inside its nested repeater
    const sec2EquipmentJson = JSON.stringify([
      { makeTypeModel: "Kenwood TS-590SG", frequency: "7.050 MHz" },
    ]);

    let vals: Record<string, string> = {};
    vals[equipRepeaterId] = setFieldInstanceValue(vals[equipRepeaterId], 0, sec1EquipmentJson, 1);
    vals[remarksFieldId] = setFieldInstanceValue(vals[remarksFieldId], 0, "Main Base Site", 1);

    // Click "+ Add New Particulars" -> re-creates entire Particulars section below
    vals[equipRepeaterId] = appendSectionInstance(vals[equipRepeaterId], 1);
    vals[remarksFieldId] = appendSectionInstance(vals[remarksFieldId], 1);
    expect(getRepeatableSectionInstanceCount(particularsSection, vals, 1)).toBe(2);

    vals[equipRepeaterId] = setFieldInstanceValue(vals[equipRepeaterId], 1, sec2EquipmentJson, 2);
    vals[remarksFieldId] = setFieldInstanceValue(vals[remarksFieldId], 1, "Backup Relay Site", 2);

    // Both Particulars #1 and Particulars #2 hold completely independent equipment tables
    expect(getFieldInstanceValue(vals[equipRepeaterId], 0)).toBe(sec1EquipmentJson);
    expect(getFieldInstanceValue(vals[equipRepeaterId], 1)).toBe(sec2EquipmentJson);

    // Review expands into full Particulars #1 and Particulars #2 cards
    const review = buildDynamicSections(
      { sections: [particularsSection] },
      [
        { fieldId: equipRepeaterId, fieldLabel: "Particulars of Equipment", value: vals[equipRepeaterId] },
        { fieldId: remarksFieldId, fieldLabel: "Section Remarks", value: vals[remarksFieldId] },
      ],
      {}
    );
    expect(review.dynamicSectionsToRender).toHaveLength(2);
    expect(review.dynamicSectionsToRender[0].title).toBe("Particulars #1");
    expect(review.dynamicSectionsToRender[0].fields.find((f) => f.label === "Particulars of Equipment")?.value).toBe(sec1EquipmentJson);
    expect(review.dynamicSectionsToRender[1].title).toBe("Particulars #2");
    expect(review.dynamicSectionsToRender[1].fields.find((f) => f.label === "Particulars of Equipment")?.value).toBe(sec2EquipmentJson);

    // Removing Particulars #1 preserves Particulars #2's equipment table cleanly
    vals[equipRepeaterId] = removeSectionInstance(vals[equipRepeaterId], 0, 2);
    vals[remarksFieldId] = removeSectionInstance(vals[remarksFieldId], 0, 2);
    expect(getFieldInstanceValue(vals[equipRepeaterId], 0)).toBe(sec2EquipmentJson);
    expect(getFieldInstanceValue(vals[remarksFieldId], 0)).toBe("Backup Relay Site");
  });

  it("collectHiddenDependentFields resolves fieldKey-based branches accurately without clearing active branch or parent dropdown", () => {
    const parentId = "11111111-1111-4111-8111-111111111111";
    const branchAId = "22222222-2222-4222-8222-222222222222";
    const branchBId = "33333333-3333-4333-8333-333333333333";

    const section: FormSectionDto = {
      key: "service_options",
      title: "Service Options",
      fields: [
        {
          fieldId: parentId,
          fieldKey: "station_mode",
          label: "Mode",
          type: "select",
          options: [
            { label: "Option A", value: "Option A" },
            { label: "Option B", value: "Option B" },
          ],
        },
        {
          fieldId: branchAId,
          fieldKey: "mode_option_a_detail",
          label: "Mode",
          type: "text",
          visibilityCondition: JSON.stringify({
            fieldDependencies: [{ fieldKey: "station_mode", operator: "equals", value: "Option A" }],
          }),
        },
        {
          fieldId: branchBId,
          fieldKey: "mode_option_b_detail",
          label: "Mode",
          type: "text",
          visibilityCondition: JSON.stringify({
            fieldDependencies: [{ fieldKey: "station_mode", operator: "equals", value: "Option B" }],
          }),
        },
      ],
    };

    // User switches parent dropdown from Option A -> Option B (nextVals includes updated fieldKey!)
    const nextVals: Record<string, string> = {
      [parentId]: "Option B",
      station_mode: "Option B",
      [branchAId]: "Old A value",
      mode_option_a_detail: "Old A value",
      [branchBId]: "Active B value",
      mode_option_b_detail: "Active B value",
    };

    const stale = collectHiddenDependentFields(
      [section],
      parentId,
      nextVals,
      { formValues: nextVals },
      "station_mode"
    );

    // Only Option A's hidden branch is pruned; parent dropdown and Option B's branch remain untouched!
    expect(stale.map((s) => s.fieldId)).toEqual([branchAId]);
  });
});
