using System;
using System.Collections.Generic;
using EDGE.Domain.Common;

namespace EDGE.Domain.Entities;

public class FormSection : AuditableEntity
{
    public Guid FormId { get; set; }
    public Form? Form { get; set; }
    public string Key { get; set; } = string.Empty; // Must match Contract.requiredSections[].key exactly
    public string Title { get; set; } = string.Empty; // Display text
    public int OrderIndex { get; set; }
    /// <summary>
    /// JSON metadata storing section-level visibilityCondition, accessPolicy, and sectionVariantTitles
    /// independently of child fields so emptying or reordering field 0 never loses section settings.
    /// </summary>
    public string? MetadataJson { get; set; }
    public ICollection<SectionField> SectionFields { get; set; } = new List<SectionField>();
}
