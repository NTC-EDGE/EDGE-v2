using System;
using System.Collections.Generic;
using EDGE.Application.Applications.Common;
using EDGE.Domain.Entities;
using FluentAssertions;
using Xunit;

namespace EDGE.Application.UnitTests.Applications;

public class ElementDisplayResolverTests
{
    [Fact]
    public void Resolve_ShouldFormatJsonElementObjectsArraysAndRepeaterRowsToHumanReadableStrings()
    {
        var el2Id = Guid.NewGuid();
        var el3Id = Guid.NewGuid();
        var catalog = new List<ServiceVariantElement>
        {
            new() { Id = el2Id, Code = "EL2", Description = "Radio Laws & Regulations" },
            new() { Id = el3Id, Code = "EL3", Description = "Fundamentals of Electronics" }
        };

        // Single GUID -> resolved to Code — Description
        ElementDisplayResolver.Resolve(el2Id.ToString(), catalog)
            .Should().Be("EL2 — Radio Laws & Regulations");

        // JSON array of GUIDs -> resolved cleanly
        ElementDisplayResolver.Resolve($"[\"{el2Id}\",\"{el3Id}\"]", catalog)
            .Should().Be("EL2 — Radio Laws & Regulations, EL3 — Fundamentals of Electronics");

        // JSON array of Form Builder option/element objects -> human-readable only
        ElementDisplayResolver.Resolve(
            "[{\"id\":\"opt-1\",\"label\":\"Element II\",\"value\":\"el_2\"},{\"id\":\"opt-2\",\"code\":\"EL3\",\"description\":\"Electronics\"}]",
            catalog)
            .Should().Be("Element II, EL3 — Electronics");

        // Repeater row accidentally matched by "Station Class & Equipment" label -> extracts ONLY stationClass
        ElementDisplayResolver.Resolve(
            "[{\"_id\":\"row-1\",\"classOfStation\":\"FX - Fixed Station\",\"makeTypeModel\":\"Icom IC-F1000\",\"frequency\":\"145.000 MHz\"}]",
            catalog)
            .Should().Be("FX - Fixed Station");

        // Repeater row without any element/stationClass -> returns null (never dumps raw JSON!)
        ElementDisplayResolver.Resolve(
            "[{\"_id\":\"row-1\",\"makeTypeModel\":\"Icom\",\"serialNumber\":\"SN-1\"}]",
            catalog)
            .Should().BeNull();

        // Unknown GUID -> returns null (never leaks raw GUID)
        ElementDisplayResolver.Resolve(Guid.NewGuid().ToString(), catalog)
            .Should().BeNull();

        // __sectionInstances wrapper -> unwraps cleanly
        ElementDisplayResolver.Resolve("{\"__sectionInstances\":[\"Element II\",\"Element III\"]}", catalog)
            .Should().Be("Element II, Element III");
    }
}
