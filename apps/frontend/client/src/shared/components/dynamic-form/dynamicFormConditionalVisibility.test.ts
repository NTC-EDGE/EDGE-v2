import { evaluateVisibilityCondition, isFieldRowVisible, parseOptions, FormEvaluationContext } from "./dynamicFormUtils";
import { buildDynamicSections } from "../../formPreview/core/buildDynamicSections";

describe("Dynamic Form Conditional Visibility Engine", () => {
  it("Option 1 reveals 5 dependent fields while Option 2 reveals 2 dependent fields", () => {
    // 5 fields depending on Option 1
    const option1Fields = [
      { id: "f-opt1-1", condition: JSON.stringify({ dependsOn: { fieldId: "field-option-selector", operator: "equals", value: "Option 1" } }) },
      { id: "f-opt1-2", condition: JSON.stringify({ dependsOn: { fieldId: "field-option-selector", operator: "equals", value: "Option 1" } }) },
      { id: "f-opt1-3", condition: JSON.stringify({ dependsOn: { fieldId: "field-option-selector", operator: "equals", value: "Option 1" } }) },
      { id: "f-opt1-4", condition: JSON.stringify({ dependsOn: { fieldId: "field-option-selector", operator: "equals", value: "Option 1" } }) },
      { id: "f-opt1-5", condition: JSON.stringify({ dependsOn: { fieldId: "field-option-selector", operator: "equals", value: "Option 1" } }) },
    ];

    // 2 fields depending on Option 2
    const option2Fields = [
      { id: "f-opt2-1", condition: JSON.stringify({ dependsOn: { fieldId: "field-option-selector", operator: "equals", value: "Option 2" } }) },
      { id: "f-opt2-2", condition: JSON.stringify({ dependsOn: { fieldId: "field-option-selector", operator: "equals", value: "Option 2" } }) },
    ];

    // Scenario A: User selects "Option 1"
    const contextOption1: FormEvaluationContext = {
      formValues: {
        "field-option-selector": "Option 1",
      },
    };

    const visibleInScenarioA_Opt1 = option1Fields.filter((f) => evaluateVisibilityCondition(f.condition, contextOption1));
    const visibleInScenarioA_Opt2 = option2Fields.filter((f) => evaluateVisibilityCondition(f.condition, contextOption1));

    expect(visibleInScenarioA_Opt1.length).toBe(5);
    expect(visibleInScenarioA_Opt2.length).toBe(0);

    // Scenario B: User switches selection to "Option 2"
    const contextOption2: FormEvaluationContext = {
      formValues: {
        "field-option-selector": "Option 2",
      },
    };

    const visibleInScenarioB_Opt1 = option1Fields.filter((f) => evaluateVisibilityCondition(f.condition, contextOption2));
    const visibleInScenarioB_Opt2 = option2Fields.filter((f) => evaluateVisibilityCondition(f.condition, contextOption2));

    expect(visibleInScenarioB_Opt1.length).toBe(0);
    expect(visibleInScenarioB_Opt2.length).toBe(2);
  });

  it("evaluates parent fields by fieldLabel or fieldKey case-insensitively", () => {
    const conditionByLabel = JSON.stringify({
      dependsOn: { fieldLabel: "Service Category", operator: "equals", value: "Radio" },
    });

    const contextWithLabel: FormEvaluationContext = {
      formValues: {
        "Service Category": "Radio",
      },
    };

    expect(evaluateVisibilityCondition(conditionByLabel, contextWithLabel)).toBe(true);

    const contextMismatch: FormEvaluationContext = {
      formValues: {
        "Service Category": "Television",
      },
    };

    expect(evaluateVisibilityCondition(conditionByLabel, contextMismatch)).toBe(false);
  });

  it("handles operators: notEquals, in, notEmpty, and contains", () => {
    const notEqualsCond = JSON.stringify({
      dependsOn: { fieldId: "status", operator: "notEquals", value: "Archived" },
    });
    expect(evaluateVisibilityCondition(notEqualsCond, { formValues: { status: "Active" } })).toBe(true);
    expect(evaluateVisibilityCondition(notEqualsCond, { formValues: { status: "Archived" } })).toBe(false);

    const inCond = JSON.stringify({
      dependsOn: { fieldId: "tier", operator: "in", value: ["Gold", "Platinum"] },
    });
    expect(evaluateVisibilityCondition(inCond, { formValues: { tier: "Gold" } })).toBe(true);
    expect(evaluateVisibilityCondition(inCond, { formValues: { tier: "Silver" } })).toBe(false);

    const notEmptyCond = JSON.stringify({
      dependsOn: { fieldId: "remarks", operator: "notEmpty" },
    });
    expect(evaluateVisibilityCondition(notEmptyCond, { formValues: { remarks: "Sample note" } })).toBe(true);
    expect(evaluateVisibilityCondition(notEmptyCond, { formValues: { remarks: "" } })).toBe(false);
    expect(evaluateVisibilityCondition(notEmptyCond, { formValues: {} })).toBe(false);

    const containsCond = JSON.stringify({
      dependsOn: { fieldId: "description", operator: "contains", value: "special" },
    });
    expect(evaluateVisibilityCondition(containsCond, { formValues: { description: "Needs special handling" } })).toBe(true);
    expect(evaluateVisibilityCondition(containsCond, { formValues: { description: "Regular item" } })).toBe(false);
  });

  it("supports multiple dependency conditions in array form (AND logic)", () => {
    const multiCond = JSON.stringify({
      dependsOn: [
        { fieldId: "planType", operator: "equals", value: "Enterprise" },
        { fieldId: "billingCycle", operator: "equals", value: "Annual" },
      ],
    });

    expect(
      evaluateVisibilityCondition(multiCond, {
        formValues: { planType: "Enterprise", billingCycle: "Annual" },
      })
    ).toBe(true);

    expect(
      evaluateVisibilityCondition(multiCond, {
        formValues: { planType: "Enterprise", billingCycle: "Monthly" },
      })
    ).toBe(false);
  });

  it("filters 4-option multi-linked sections & fields consistently in Client live form and Client review preview", () => {
    const dropdownId = "11111111-1111-1111-1111-111111111111";
    const textInput1Id = "22222222-2222-2222-2222-222222222222";
    const sec1FieldId = "33333333-3333-3333-3333-333333333333";
    const sec2FieldId = "44444444-4444-4444-4444-444444444444";

    // Option 1 -> Section 1 + Text Input 1
    // Option 2 -> Section 2
    // Option 3 -> Section 1 + Section 2
    // Option 4 -> Text Input 1
    const sec1Cond = JSON.stringify({
      combinator: "OR",
      fieldDependencies: [
        { fieldId: dropdownId, operator: "equals", value: "Option 1" },
        { fieldId: dropdownId, operator: "equals", value: "Option 3" },
      ],
    });
    const sec2Cond = JSON.stringify({
      combinator: "OR",
      fieldDependencies: [
        { fieldId: dropdownId, operator: "equals", value: "Option 2" },
        { fieldId: dropdownId, operator: "equals", value: "Option 3" },
      ],
    });
    const input1Cond = JSON.stringify({
      combinator: "OR",
      fieldDependencies: [
        { fieldId: dropdownId, operator: "equals", value: "Option 1" },
        { fieldId: dropdownId, operator: "equals", value: "Option 4" },
      ],
    });

    const cases: Array<{ selected: string; sec1: boolean; sec2: boolean; input1: boolean }> = [
      { selected: "", sec1: false, sec2: false, input1: false },
      { selected: "Option 1", sec1: true, sec2: false, input1: true },
      { selected: "Option 2", sec1: false, sec2: true, input1: false },
      { selected: "Option 3", sec1: true, sec2: true, input1: false },
      { selected: "Option 4", sec1: false, sec2: false, input1: true },
    ];

    const schema = {
      sections: [
        {
          id: "main",
          key: "main",
          title: "Main Section",
          fields: [
            { fieldId: dropdownId, label: "Parent Dropdown" },
            { fieldId: textInput1Id, label: "Text Input 1", visibilityCondition: input1Cond },
          ],
        },
        {
          id: "sec-1",
          key: "sec-1",
          title: "Form Section 1",
          metadataJson: JSON.stringify({ visibilityCondition: sec1Cond }),
          fields: [{ fieldId: sec1FieldId, label: "Section 1 Field" }],
        },
        {
          id: "sec-2",
          key: "sec-2",
          title: "Form Section 2",
          visibilityCondition: sec2Cond,
          fields: [{ fieldId: sec2FieldId, label: "Section 2 Field" }],
        },
      ],
    };

    for (const c of cases) {
      // 1. Live client form evaluation
      const ctx: FormEvaluationContext = {
        formValues: c.selected ? { [dropdownId]: c.selected } : {},
      };
      expect(evaluateVisibilityCondition(sec1Cond, ctx)).toBe(c.sec1);
      expect(evaluateVisibilityCondition(sec2Cond, ctx)).toBe(c.sec2);
      expect(evaluateVisibilityCondition(input1Cond, ctx)).toBe(c.input1);

      // 2. Client review / My Applications preview (even if stale values exist for other fields)
      const built = buildDynamicSections(
        schema,
        [
          { fieldId: dropdownId, fieldLabel: "Parent Dropdown", value: c.selected },
          { fieldId: textInput1Id, fieldLabel: "Text Input 1", value: "Val 1" },
          { fieldId: sec1FieldId, fieldLabel: "Section 1 Field", value: "Sec 1 Val" },
          { fieldId: sec2FieldId, fieldLabel: "Section 2 Field", value: "Sec 2 Val" },
        ],
        { actorRole: "client" }
      );
      const titles = built.dynamicSectionsToRender.map((s) => s.title);
      const fieldIds = built.dynamicSectionsToRender.flatMap((s) => s.fields.map((f) => f.fieldId));

      expect(titles.includes("Form Section 1")).toBe(c.sec1);
      expect(titles.includes("Form Section 2")).toBe(c.sec2);
      expect(fieldIds.includes(textInput1Id)).toBe(c.input1);
    }
  });

  it("uses authoritative field/section visibilityCondition and ignores stale embedded validationRules conditions", () => {
    const stationClassId = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
    const fixedFieldId = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
    const mobileFieldId = "cccccccc-cccc-cccc-cccc-cccccccccccc";
    const baseFieldId = "dddddddd-dddd-dddd-dddd-dddddddddddd";

    const fixedCond = JSON.stringify({
      fieldDependencies: [{ fieldKey: "station_class", operator: "equals", value: "Fixed" }],
    });
    const mobileCond = JSON.stringify({
      fieldDependencies: [{ fieldKey: "station_class", operator: "equals", value: "Land Mobile" }],
    });
    const baseSecCond = JSON.stringify({
      fieldDependencies: [{ fieldKey: "station_class", operator: "equals", value: "Base" }],
    });

    const mainSection = {
      id: "sec-main",
      key: "station_details",
      title: "Station Details",
      fields: [
        { fieldId: stationClassId, fieldKey: "station_class", label: "Station Class" },
        {
          fieldId: fixedFieldId,
          fieldKey: "fixed_coords",
          label: "Fixed Coordinates",
          visibilityCondition: fixedCond,
          // Stale embedded condition from Master Pool / another variant MUST NOT hide the branch!
          validationRules: JSON.stringify({
            condition: { variants: ["__NONE__"] },
            sectionVisibilityCondition: JSON.stringify({ variants: ["other-variant-guid"] }),
          }),
        },
        {
          fieldId: mobileFieldId,
          fieldKey: "mobile_units",
          label: "Mobile Units",
          visibilityCondition: mobileCond,
          validationRules: JSON.stringify({
            condition: { variants: ["other-variant-guid"] },
          }),
        },
      ],
    };

    const baseSection = {
      id: "sec-base",
      key: "base_details",
      title: "Base Station Details",
      visibilityCondition: baseSecCond,
      metadataJson: JSON.stringify({ visibilityCondition: JSON.stringify({ variants: ["__NONE__"] }) }),
      fields: [
        {
          fieldId: baseFieldId,
          fieldKey: "base_call_sign",
          label: "Base Call Sign",
          visibilityCondition: undefined,
          validationRules: JSON.stringify({
            sectionVisibilityCondition: JSON.stringify({ variants: ["__NONE__"] }),
          }),
        },
      ],
    };

    // Selecting "Fixed" shows Fixed branch despite stale validationRules.condition = __NONE__
    const ctxFixed: FormEvaluationContext = {
      variantId: "active-variant-guid",
      formValues: { station_class: "Fixed", [stationClassId]: "Fixed" },
    };
    expect(isFieldRowVisible(mainSection.fields[1], mainSection, ctxFixed)).toBe(true);
    expect(isFieldRowVisible(mainSection.fields[2], mainSection, ctxFixed)).toBe(false);
    expect(isFieldRowVisible(baseSection.fields[0], baseSection, ctxFixed)).toBe(false);

    // Selecting "Land Mobile" shows Mobile branch despite stale validationRules.condition = other-variant-guid
    const ctxMobile: FormEvaluationContext = {
      variantId: "active-variant-guid",
      formValues: { station_class: "Land Mobile", [stationClassId]: "Land Mobile" },
    };
    expect(isFieldRowVisible(mainSection.fields[1], mainSection, ctxMobile)).toBe(false);
    expect(isFieldRowVisible(mainSection.fields[2], mainSection, ctxMobile)).toBe(true);
    expect(isFieldRowVisible(baseSection.fields[0], baseSection, ctxMobile)).toBe(false);

    // Selecting "Base" shows Base branch section despite stale metadataJson / validationRules.sectionVisibilityCondition
    const ctxBase: FormEvaluationContext = {
      variantId: "active-variant-guid",
      formValues: { station_class: "Base", [stationClassId]: "Base" },
    };
    expect(isFieldRowVisible(mainSection.fields[1], mainSection, ctxBase)).toBe(false);
    expect(isFieldRowVisible(mainSection.fields[2], mainSection, ctxBase)).toBe(false);
    expect(isFieldRowVisible(baseSection.fields[0], baseSection, ctxBase)).toBe(true);

    // Client preview (buildDynamicSections) also honors authoritative precedence
    const builtBase = buildDynamicSections(
      { sections: [mainSection, baseSection] },
      [
        { fieldId: stationClassId, fieldLabel: "Station Class", value: "Base" },
        { fieldId: baseFieldId, fieldLabel: "Base Call Sign", value: "DU1XYZ" },
      ],
      { actorRole: "client" }
    );
    expect(builtBase.dynamicSectionsToRender.map((s) => s.title)).toContain("Base Station Details");
  });

  it("preserves legacy option_1 stored values in parseOptions and isolates duplicate schema labels in buildDynamicSections", () => {
    const legacyOpts = parseOptions({
      fieldId: "opt-field-1",
      label: "Mode",
      validationRules: JSON.stringify({
        options: [
          { id: "o1", label: "Mobile", value: "option_1" },
          { id: "o2", label: "Option 2", value: "fixed_station" },
        ],
      }),
    });
    // Stored token "option_1" MUST be preserved so conditions/saved answers comparing against "option_1" keep matching
    expect(legacyOpts[0]).toEqual({ label: "Mobile", value: "option_1" });
    // Default placeholder label "Option 2" still adopts meaningful value as display label
    expect(legacyOpts[1]).toEqual({ label: "fixed_station", value: "fixed_station" });

    // Two distinct fields sharing the exact same label ("Frequency") must NOT cross-contaminate via label fallback
    const freqAId = "11111111-1111-1111-1111-111111111111";
    const freqBId = "22222222-2222-2222-2222-222222222222";
    const built = buildDynamicSections(
      {
        sections: [
          {
            id: "sec-freq",
            key: "frequencies",
            title: "Frequencies",
            fields: [
              { fieldId: freqAId, fieldKey: "tx_frequency", label: "Frequency" },
              { fieldId: freqBId, fieldKey: "rx_frequency", label: "Frequency" },
            ],
          },
        ],
      },
      [
        { fieldId: freqAId, fieldLabel: "Frequency", value: "145.000 MHz" },
      ],
      { actorRole: "client" }
    );

    const renderedFields = built.dynamicSectionsToRender.flatMap((s) => s.fields);
    const tx = renderedFields.find((f) => f.fieldId === freqAId);
    const rx = renderedFields.find((f) => f.fieldId === freqBId);
    expect(tx?.value).toBe("145.000 MHz");
    // Field B had no value submitted; it MUST NOT steal Field A's value via duplicate-label fallback!
    expect(rx).toBeUndefined();
  });
});
