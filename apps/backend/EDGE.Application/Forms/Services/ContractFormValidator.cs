using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using EDGE.Domain.Entities;
using EDGE.Domain.Helpers;

namespace EDGE.Application.Forms.Services;

/// <summary>
/// Validates that the Form's section keys cover every required section in the Service contract.
/// Called inside GetFormByServiceIdQueryHandler before returning the form layout.
/// A failure here surfaces seeding mistakes immediately rather than serving a broken form.
/// </summary>
public class ContractFormValidator
{
    public ContractFormValidationResult Validate(string contractJson, Form form)
    {
        var errors = new List<string>();

        List<ContractSection> requiredSections;
        try
        {
            var jsonOptions = new JsonDocumentOptions
            {
                AllowTrailingCommas = true,
                CommentHandling = JsonCommentHandling.Skip
            };
            using var doc = JsonDocument.Parse(contractJson, jsonOptions);
            var root = doc.RootElement;

            requiredSections = new List<ContractSection>();
            if (root.TryGetProperty("requiredSections", out var sectionsEl) &&
                sectionsEl.ValueKind == JsonValueKind.Array)
            {
                foreach (var s in sectionsEl.EnumerateArray())
                {
                    var key = s.TryGetProperty("key", out var kEl) ? kEl.GetString() ?? string.Empty : string.Empty;
                    var required = s.TryGetProperty("required", out var rEl) && rEl.GetBoolean();
                    requiredSections.Add(new ContractSection(key, required));
                }
            }
        }
        catch (JsonException)
        {
            return new ContractFormValidationResult(new List<string> { "INVALID_CONTRACT_JSON: The service contract could not be parsed." });
        }

        var activeSections = form.Sections.Where(s => !s.IsDeleted).ToList();
        var formKeys = activeSections
            .Select(s => FieldKeyHelper.Normalize(s.Key, "section"))
            .ToHashSet(StringComparer.OrdinalIgnoreCase);

        var reservedEntitySectionKeys = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
        {
            "applicant", "applicant_person", "applicant_address", "applicant_contact", "applicant_education",
            "declaration", "payment", "fees", "accounting", "cashier", "vas_registration", "bsd",
            "complainant", "type_of_certificate", "permit_type", "type_of_application", "application_type",
            "assistance_request"
        };

        foreach (var section in requiredSections.Where(s => s.Required))
        {
            var normalizedContractKey = FieldKeyHelper.Normalize(section.Key, "section");
            // These sections belong to first-class domain entities (Applicant, ApplicantDetail, StatementOfAccount, Receipt)
            // or filing steps and must not be required as dynamic FormSection entries.
            if (reservedEntitySectionKeys.Contains(normalizedContractKey))
            {
                continue;
            }

            if (!formKeys.Contains(normalizedContractKey))
                errors.Add($"MISSING_REQUIRED_SECTION: '{normalizedContractKey}' is required by the contract but has no matching FormSection.Key.");
        }

        var duplicates = activeSections
            .GroupBy(s => FieldKeyHelper.Normalize(s.Key, "section"), StringComparer.OrdinalIgnoreCase)
            .Where(g => g.Count() > 1)
            .Select(g => g.Key);

        foreach (var dupe in duplicates)
            errors.Add($"DUPLICATE_SECTION_KEY: '{dupe}' appears more than once in the form layout.");

        return new ContractFormValidationResult(errors);
    }

    /// <summary>Builds the required-section lookup keyed by section key for DTO mapping.</summary>
    public HashSet<string> GetRequiredSectionKeys(string contractJson)
    {
        try
        {
            var jsonOptions = new JsonDocumentOptions
            {
                AllowTrailingCommas = true,
                CommentHandling = JsonCommentHandling.Skip
            };
            using var doc = JsonDocument.Parse(contractJson, jsonOptions);
            var root = doc.RootElement;
            if (!root.TryGetProperty("requiredSections", out var sectionsEl) ||
                sectionsEl.ValueKind != JsonValueKind.Array)
                return new HashSet<string>();

            var keys = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (var s in sectionsEl.EnumerateArray())
            {
                if (s.ValueKind == JsonValueKind.String)
                {
                    var str = s.GetString();
                    if (!string.IsNullOrEmpty(str)) keys.Add(FieldKeyHelper.Normalize(str, "section"));
                }
                else if (s.ValueKind == JsonValueKind.Object &&
                         s.TryGetProperty("required", out var rEl) &&
                         (rEl.ValueKind == JsonValueKind.True || rEl.ValueKind == JsonValueKind.False) &&
                         rEl.GetBoolean() &&
                         s.TryGetProperty("key", out var kEl) &&
                         kEl.ValueKind == JsonValueKind.String)
                {
                    var str = kEl.GetString();
                    if (!string.IsNullOrEmpty(str)) keys.Add(FieldKeyHelper.Normalize(str, "section"));
                }
            }
            return keys;
        }
        catch (JsonException)
        {
            return new HashSet<string>();
        }
    }

    private record ContractSection(string Key, bool Required);
}

public class ContractFormValidationResult
{
    public bool IsValid => Errors.Count == 0;
    public List<string> Errors { get; }

    public ContractFormValidationResult(List<string> errors)
    {
        Errors = errors;
    }
}
