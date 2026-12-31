namespace EDGE.Application.Applications.Dtos;

/// <summary>
/// Regional executive and division signatories for official documents (SOA, etc.).
/// </summary>
public class RegionalSignatoriesDto
{
    public string? CommissionerName { get; set; }
    public string? CommissionerTitle { get; set; }
    public string? CommissionerSignature { get; set; }
    public string? ChiefEodName { get; set; }
    public string? ChiefEodTitle { get; set; }
    public string? ChiefEodSignature { get; set; }
    public string? RegionalDirectorName { get; set; }
    public string? RegionalDirectorTitle { get; set; }
    public string? RegionalDirectorSignature { get; set; }
    public string? AccountantName { get; set; }
    public string? AccountantTitle { get; set; }
    public string? AccountantSignature { get; set; }
    public string? CollectingOfficerName { get; set; }
    public string? CollectingOfficerTitle { get; set; }
    public string? CollectingOfficerSignature { get; set; }
    public string? ExamProctorName { get; set; }
    public string? ExamProctorTitle { get; set; }
    public string? ExamProctorSignature { get; set; }
    public string? RegionName { get; set; }
    public string? RegionCode { get; set; }
    public string? OfficeName { get; set; }

    /// <summary>
    /// Resolves the Approver's e-signature string matching the resolved approver (Chief of EOD or Regional Director).
    /// </summary>
    public string? GetResolvedApproverSignature()
    {
        if (!string.IsNullOrWhiteSpace(ChiefEodName))
            return ChiefEodSignature;

        if (!string.IsNullOrWhiteSpace(RegionalDirectorName))
            return RegionalDirectorSignature;

        return null;
    }

    /// <summary>
    /// Resolves the Approver's name based on regional administrative rules:
    /// 1. Chief of EOD if designated in the region.
    /// 2. Regional Director if no Chief of EOD exists in the specified region.
    /// 3. Default fallback placeholder if neither is assigned.
    /// </summary>
    public string GetResolvedApproverName(string defaultFallback = "CHIEF, EOD")
    {
        if (!string.IsNullOrWhiteSpace(ChiefEodName))
            return ChiefEodName;

        if (!string.IsNullOrWhiteSpace(RegionalDirectorName))
            return RegionalDirectorName;

        return defaultFallback;
    }

    /// <summary>
    /// Resolves the Approver's position/title with appropriate regional qualification.
    /// </summary>
    public string GetResolvedApproverTitle()
    {
        var regionLabel = GetRegionLabel();

        if (!string.IsNullOrWhiteSpace(ChiefEodName))
        {
            return !string.IsNullOrWhiteSpace(ChiefEodTitle)
                ? ChiefEodTitle
                : $"Chief, Enforcement & Operations Division, {regionLabel}";
        }

        if (!string.IsNullOrWhiteSpace(RegionalDirectorName))
        {
            return !string.IsNullOrWhiteSpace(RegionalDirectorTitle)
                ? RegionalDirectorTitle
                : $"Regional Director, {regionLabel}";
        }

        return $"Chief, Enforcement & Operations Division, {regionLabel}";
    }

    /// <summary>
    /// Resolves default Evaluator display name respecting regional qualification if available.
    /// </summary>
    public string GetResolvedEvaluatorName(string? staffName = null)
    {
        if (!string.IsNullOrWhiteSpace(staffName))
            return staffName;

        var regionLabel = GetRegionLabel();
        return regionLabel != "NTC" ? $"EVALUATOR, {regionLabel}" : "EVALUATOR";
    }

    /// <summary>
    /// Resolves the Evaluator's position/title with regional qualification.
    /// </summary>
    public string GetResolvedEvaluatorTitle(string? customPosition = null)
    {
        if (!string.IsNullOrWhiteSpace(customPosition))
            return customPosition;

        var regionLabel = GetRegionLabel();
        return $"Evaluator, {regionLabel}";
    }

    /// <summary>
    /// Resolves default Collecting Officer display name respecting regional qualification if available.
    /// </summary>
    public string GetResolvedCollectingOfficerName(string? staffName = null)
    {
        if (!string.IsNullOrWhiteSpace(staffName))
            return staffName;

        if (!string.IsNullOrWhiteSpace(CollectingOfficerName))
            return CollectingOfficerName;

        var regionLabel = GetRegionLabel();
        return regionLabel != "NTC" ? $"Special Collecting Officer, {regionLabel}" : "Special Collecting Officer";
    }

    /// <summary>
    /// Resolves Collecting Officer position/title with regional qualification.
    /// </summary>
    public string GetResolvedCollectingOfficerTitle(string? customPosition = null)
    {
        if (!string.IsNullOrWhiteSpace(customPosition))
            return customPosition.Trim();

        if (!string.IsNullOrWhiteSpace(CollectingOfficerTitle))
            return CollectingOfficerTitle.Trim();

        var regionLabel = GetRegionLabel();
        return regionLabel != "NTC" ? $"Special Collecting Officer, {regionLabel}" : "Special Collecting Officer";
    }

    private string GetRegionLabel()
    {
        if (!string.IsNullOrWhiteSpace(RegionCode))
            return $"NTC {RegionCode}";

        if (!string.IsNullOrWhiteSpace(RegionName))
            return $"NTC {RegionName}";

        if (!string.IsNullOrWhiteSpace(OfficeName))
            return OfficeName;

        return "NTC";
    }
}
