using System;
using EDGE.Domain.Common;

namespace EDGE.Domain.Entities;

/// <summary>
/// Declarative conditional fee computation rule bound to a ServiceVariant (and optionally a specific Form Builder Form).
/// Evaluates ConditionsJson against visible Form Builder field values and extracted technical signals
/// (Station Class, Power Watts, Simplex/Duplex, Transmission Mode, Amateur Class, Modification Scope, SUF parameters).
/// </summary>
public class ServiceVariantComputationRule : AuditableEntity
{
    public Guid ServiceVariantId { get; set; }
    public virtual ServiceVariant? ServiceVariant { get; set; }

    /// <summary>
    /// Optional specific Form Builder FormId. When null, applies to whichever Form is active for the ServiceVariant.
    /// </summary>
    public Guid? FormId { get; set; }
    public virtual Form? Form { get; set; }

    /// <summary>
    /// Short human-readable label (e.g. "FLM — Land Mobile (ML) Medium Power Duplex").
    /// </summary>
    public string RuleName { get; set; } = string.Empty;

    public string? Description { get; set; }

    /// <summary>
    /// Ascending evaluation priority (lower numbers evaluate first).
    /// </summary>
    public int Priority { get; set; } = 100;

    /// <summary>
    /// "Primary" selects the base formula &amp; rates (first matching primary rule wins);
    /// "Addon" conditionally appends additional fee lines (e.g. CPF on technical modification or PUR/POS).
    /// </summary>
    public string RuleMode { get; set; } = "Primary";

    /// <summary>
    /// JSON predicate tree:
    /// { "combinator": "AND"|"OR", "predicates": [{ "source": "signal"|"field", "key": "...", "fieldId": "...", "operator": "equals"|"not_equals"|"in"|"contains"|"gt"|"gte"|"lt"|"lte"|"between"|"is_empty"|"is_not_empty", "value": "...", "min": 0, "max": 100 }] }
    /// </summary>
    public string ConditionsJson { get; set; } = "{}";

    /// <summary>
    /// Statutory or custom formula expression (e.g. "FEERSL = (CPF)(UNIT) + (LF)(CH_UNIT)(YR) + (IF)(UNIT)(YR) + (SUF)(CH_UNIT)(YR) + DST").
    /// </summary>
    public string FormulaExpression { get; set; } = string.Empty;

    /// <summary>
    /// JSON dictionary of canonical fee code to unit rate amount, e.g. {"CPF": 240, "LF": 600, "IF": 240}.
    /// </summary>
    public string FeeRatesJson { get; set; } = "{}";

    public bool ApplyLateRenewalSurcharge { get; set; } = false;
    public bool ApplySpectrumUserFee { get; set; } = false;
    public bool IsActive { get; set; } = true;
    public bool IsSystemSeeded { get; set; } = false;
}
