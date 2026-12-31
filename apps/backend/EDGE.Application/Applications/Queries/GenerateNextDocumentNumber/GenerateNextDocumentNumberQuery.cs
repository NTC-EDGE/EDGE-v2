using System;
using MediatR;
using EDGE.Application.Common.Models;

namespace EDGE.Application.Applications.Queries.GenerateNextDocumentNumber;

public record GenerateNextDocumentNumberQuery : IRequest<ApiResponse<GeneratedDocumentNumbersDto>>
{
    public Guid ApplicationId { get; init; }
}

public record GeneratedDocumentNumbersDto
{
    public string RecommendedFormNumber { get; init; } = string.Empty;
    public string? RecommendedLicenseNumber { get; init; }
    public string? ServiceCategory { get; init; }
    public string? OfficePrefix { get; init; }
    public int SequenceNumber { get; init; }
    public string? OfficialReceiptNumber { get; init; }
    public string? OriginalEvaluatorName { get; init; }
    public bool IsPaid { get; init; }
    public bool IsRenewal { get; init; }
    public DateTime? PreviousExpiryDate { get; init; }
    public DateTime? RecommendedExpiryDate { get; init; }
    public string? PreviousLicenseNumber { get; init; }
    public string CanonicalDocumentType { get; init; } = string.Empty;
    public string PrimaryNumberLabel { get; init; } = "Form Control Number";
    public bool RequiresSecondaryNumber { get; init; }
    public string SecondaryNumberLabel { get; init; } = string.Empty;
    public bool RequiresExpiryDate { get; init; }
    public bool SupportsCallSign { get; init; }
    public bool SupportsStationClass { get; init; }
    public bool SupportsFrequencyBand { get; init; }
    public bool IsExamAdmission { get; init; }
}
