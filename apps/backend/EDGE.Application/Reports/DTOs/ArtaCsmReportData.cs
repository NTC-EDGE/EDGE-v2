using System;
using System.Collections.Generic;

namespace EDGE.Application.Reports.DTOs;

public sealed class ArtaCsmReportData
{
    public string TypeOfService { get; init; } = "External";
    public string ScopeLabel { get; init; } = "All Client Feedback";
    public int TotalRespondents { get; init; }
    public int StructuredSurveyCount { get; init; }

    public IReadOnlyList<ArtaCsmCountRow> AgeBreakdown { get; init; } = Array.Empty<ArtaCsmCountRow>();
    public IReadOnlyList<ArtaCsmCountRow> SexBreakdown { get; init; } = Array.Empty<ArtaCsmCountRow>();
    public IReadOnlyList<ArtaCsmCountRow> CustomerTypeBreakdown { get; init; } = Array.Empty<ArtaCsmCountRow>();

    public IReadOnlyList<ArtaCsmServiceRow> ExternalServices { get; init; } = Array.Empty<ArtaCsmServiceRow>();

    public IReadOnlyList<ArtaCsmCountRow> Cc1Answers { get; init; } = Array.Empty<ArtaCsmCountRow>();
    public IReadOnlyList<ArtaCsmCountRow> Cc2Answers { get; init; } = Array.Empty<ArtaCsmCountRow>();
    public IReadOnlyList<ArtaCsmCountRow> Cc3Answers { get; init; } = Array.Empty<ArtaCsmCountRow>();

    public ArtaCsmSqdRow Sqd0 { get; init; } = new();
    public IReadOnlyList<ArtaCsmSqdRow> SqdDimensions { get; init; } = Array.Empty<ArtaCsmSqdRow>();
    public ArtaCsmSqdRow SqdOverall { get; init; } = new();

    public IReadOnlyList<ArtaCsmCommentRow> Comments { get; init; } = Array.Empty<ArtaCsmCommentRow>();
}

public sealed record ArtaCsmCountRow(
    string Label,
    int Count,
    double? Percentage);

public sealed record ArtaCsmServiceRow(
    int Index,
    string ServiceKey,
    string ServiceLabel,
    int Frequency,
    double? Percentage,
    double? OverallRatingPercent,
    bool IsFallbackRow = false);

public sealed class ArtaCsmSqdRow
{
    public string Code { get; init; } = string.Empty;
    public string Label { get; init; } = string.Empty;
    public int StronglyAgree { get; init; }
    public int Agree { get; init; }
    public int Neither { get; init; }
    public int Disagree { get; init; }
    public int StronglyDisagree { get; init; }
    public int NotApplicable { get; init; }
    public int TotalResponses => StronglyAgree + Agree + Neither + Disagree + StronglyDisagree + NotApplicable;
    public int ValidResponses => TotalResponses - NotApplicable;

    /// <summary>
    /// Official ARTA CSM Formula: (Strongly Agree + Agree) / (Total Responses - N/A) * 100.
    /// Null when ValidResponses == 0 (renders as "N/A").
    /// </summary>
    public double? OverallPercent => ValidResponses > 0
        ? Math.Round(((StronglyAgree + Agree) / (double)ValidResponses) * 100.0, 2)
        : null;
}

public sealed record ArtaCsmCommentRow(
    DateTime CreatedAt,
    string ServiceLabel,
    string ClientLabel,
    string Channel,
    int Rating,
    string Comment);
