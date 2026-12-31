using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using FluentAssertions;
using Xunit;
using EDGE.Application.Common.Helpers;
using EDGE.Application.Fees.Calculations;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;

namespace EDGE.Application.UnitTests.Fees;

public class TabularFieldPayloadHelperTests
{
    private static string BuildSpreadsheetJson(int rowCount, bool multiCol = true)
    {
        var columns = multiCol
            ? new object[]
            {
                new { key = "frequency", label = "Frequency (MHz)" },
                new { key = "bandwidth", label = "Bandwidth" },
                new { key = "location", label = "Station / Location" }
            }
            : new object[]
            {
                new { key = "frequency", label = "Frequency (MHz)" }
            };

        var rows = new List<string[]>(rowCount);
        for (int i = 0; i < rowCount; i++)
        {
            rows.Add(multiCol
                ? new[] { $"{144 + i * 0.0125:F4}", "12.5 kHz", $"Site #{i + 1}" }
                : new[] { $"{144 + i * 0.0125:F4}" });
        }

        return JsonSerializer.Serialize(new
        {
            __format = "spreadsheet",
            version = 1,
            columns,
            rows
        });
    }

    [Fact]
    public void TryCountNonEmptyRows_ShouldCount10000SpreadsheetRowsAccurately()
    {
        var json = BuildSpreadsheetJson(10_000, multiCol: true);

        TabularFieldPayloadHelper.IsSpreadsheetEnvelope(json).Should().BeTrue();
        TabularFieldPayloadHelper.TryCountNonEmptyRows(json, out var count).Should().BeTrue();
        count.Should().Be(10_000);
    }

    [Fact]
    public void TryExtractColumnValues_ShouldExtractValuesByColumnKeyAndLabel()
    {
        var json = BuildSpreadsheetJson(50, multiCol: true);

        TabularFieldPayloadHelper.TryExtractColumnValues(json, "frequency", 10, out var byKey).Should().BeTrue();
        byKey.Should().HaveCount(10);
        byKey[0].Should().Be("144.0000");

        TabularFieldPayloadHelper.TryExtractColumnValues(json, "Station / Location", 5, out var byLabel).Should().BeTrue();
        byLabel.Should().HaveCount(5);
        byLabel[0].Should().Be("Site #1");
    }

    [Fact]
    public void JoinWithOverflowSummary_ShouldCapLargeListsCleanly()
    {
        var values = Enumerable.Range(1, 10_000).Select(i => $"{144 + i * 0.01:F2} MHz").ToList();
        var summary = TabularFieldPayloadHelper.JoinWithOverflowSummary(values, ", ", 15, 10_000, "frequencies");

        summary.Should().Contain("10,000 frequencies total");
        summary.Should().Contain("see attached Schedule");
        summary.Length.Should().BeLessThan(200);
    }

    [Fact]
    public void ApplicationFeeInputExtractor_ShouldResolveChannelsFromBulkFrequencySpreadsheet()
    {
        var fieldId = Guid.NewGuid();
        var freqField = new Field
        {
            Id = fieldId,
            Label = "Authorized Frequencies",
            FieldType = "spreadsheet",
            ValidationRules = JsonSerializer.Serialize(new { feeCountTarget = "channels", maxRows = 10000 })
        };

        var app = new Domain.Entities.Application
        {
            Id = Guid.NewGuid(),
            Status = ApplicationStatus.Submitted,
            FormSubmissions = new List<FormSubmission>
            {
                new()
                {
                    Id = Guid.NewGuid(),
                    FieldValues = new List<FormFieldValue>
                    {
                        new()
                        {
                            FieldId = fieldId,
                            Field = freqField,
                            Value = BuildSpreadsheetJson(10_000, multiCol: false)
                        }
                    }
                }
            }
        };

        var extracted = ApplicationFeeInputExtractor.Extract(app, null, null, null, null);
        extracted.NoOfChannels.Should().Be(10_000);
        extracted.NoOfUnits.Should().Be(1);
    }

    [Fact]
    public void ApplicationFeeInputExtractor_ShouldResolveUnitsWhenFeeCountTargetIsUnits()
    {
        var fieldId = Guid.NewGuid();
        var equipField = new Field
        {
            Id = fieldId,
            Label = "Bulk Station Equipment",
            FieldType = "spreadsheet",
            ValidationRules = JsonSerializer.Serialize(new { feeCountTarget = "units", maxRows = 10000 })
        };

        var app = new Domain.Entities.Application
        {
            Id = Guid.NewGuid(),
            Status = ApplicationStatus.Submitted,
            FormSubmissions = new List<FormSubmission>
            {
                new()
                {
                    Id = Guid.NewGuid(),
                    FieldValues = new List<FormFieldValue>
                    {
                        new()
                        {
                            FieldId = fieldId,
                            Field = equipField,
                            Value = BuildSpreadsheetJson(250, multiCol: true)
                        }
                    }
                }
            }
        };

        var extracted = ApplicationFeeInputExtractor.Extract(app, null, null, null, null);
        extracted.NoOfUnits.Should().Be(250);
    }
}
