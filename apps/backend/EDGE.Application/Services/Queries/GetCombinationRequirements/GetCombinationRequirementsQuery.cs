using System;
using System.Collections.Generic;
using MediatR;
using EDGE.Application.Common.Models;
using EDGE.Application.Requirements.Dtos;

namespace EDGE.Application.Services.Queries.GetCombinationRequirements;

public record GetCombinationRequirementsQuery(
    Guid ServiceId,
    Guid PrimaryVariantId,
    Guid? SecondaryVariantId = null,
    bool IncludeModification = false,
    bool IncludeDuplicate = false,
    Guid? TenantId = null
) : IRequest<ApiResponse<CombinationRequirementsResultDto>>;

public class CombinationRequirementsResultDto
{
    public Guid ServiceId { get; set; }
    public Guid PrimaryVariantId { get; set; }
    public Guid? SecondaryVariantId { get; set; }
    public bool IncludeModification { get; set; }
    public bool IncludeDuplicate { get; set; }
    public string? CombinationLabel { get; set; }
    public string ArtaProcessingTier { get; set; } = string.Empty;
    public List<CombinationRequirementItemDto> Requirements { get; set; } = new();
}

public class CombinationRequirementItemDto
{
    public Guid Id { get; set; }
    public Guid RequirementId { get; set; }
    public Guid? ServiceVariantRequirementId { get; set; }
    public Guid? ServiceVariantId { get; set; }
    public string? ServiceVariantType { get; set; }
    public string SourceAction { get; set; } = "Primary";
    public bool IsRequired { get; set; }
    public bool SubstitutedByAffidavitOfLoss { get; set; }
    public string? SubstitutionNote { get; set; }
    public RequirementDto Requirement { get; set; } = new();
}
