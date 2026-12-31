using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Moq;
using Xunit;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Services.Queries.GetServices;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;
using EDGE.Infrastructure.Persistence;
using EDGE.Infrastructure.Persistence.Repositories;

namespace EDGE.Application.UnitTests.Services;

public class GetServicesQueryHandlerTests
{
    [Fact]
    public async Task Handle_ForwardsCategoryAndSearch_MapsCategoryName_AndClampsPageSize()
    {
        var mockRepo = new Mock<IServiceRepository>();
        var categoryId = Guid.NewGuid();
        var category = new ServiceCategory
        {
            Id = categoryId,
            Name = "Licenses",
            Code = "LIC",
            Type = ServiceCategoryType.License
        };
        var service = new Service
        {
            Id = Guid.NewGuid(),
            ServiceCategoryId = categoryId,
            ServiceCategory = category,
            Name = "Amateur Radio Station License",
            Code = "ARSL",
            Description = "License for amateur radio stations"
        };

        mockRepo
            .Setup(r => r.GetPagedAsync(categoryId, null, "amateur", 1, 500, It.IsAny<CancellationToken>()))
            .ReturnsAsync((new List<Service> { service }, 1));

        var handler = new GetServicesQueryHandler(mockRepo.Object);
        var result = await handler.Handle(
            new GetServicesQuery(
                ServiceCategoryId: categoryId,
                TenantId: null,
                PageNumber: 1,
                PageSize: 999,
                SearchTerm: "amateur"),
            CancellationToken.None);

        result.Succeeded.Should().BeTrue();
        result.TotalCount.Should().Be(1);
        result.PageSize.Should().Be(500);
        result.Data.Should().HaveCount(1);
        result.Data[0].ServiceCategoryId.Should().Be(categoryId);
        result.Data[0].ServiceCategoryName.Should().Be("Licenses");
        result.Data[0].ServiceCategoryCode.Should().Be("LIC");
        result.Data[0].ServiceCategoryType.Should().Be("License");
    }

    [Fact]
    public async Task ServiceRepository_GetPagedAsync_FiltersByCategoryIdAndSearchTerm()
    {
        var options = new DbContextOptionsBuilder<ApplicationDbContext>()
            .UseInMemoryDatabase(databaseName: $"ServiceCatalogFilterTests_{Guid.NewGuid()}")
            .Options;

        using var context = new ApplicationDbContext(options);
        var repo = new ServiceRepository(context);

        var licensesCat = new ServiceCategory
        {
            Id = Guid.NewGuid(),
            Name = "Licenses",
            Code = "LIC",
            Type = ServiceCategoryType.License
        };
        var permitsCat = new ServiceCategory
        {
            Id = Guid.NewGuid(),
            Name = "Permits",
            Code = "PRM",
            Type = ServiceCategoryType.Permit
        };

        context.ServiceCategories.AddRange(licensesCat, permitsCat);
        context.Services.AddRange(
            new Service
            {
                Id = Guid.NewGuid(),
                ServiceCategoryId = licensesCat.Id,
                Name = "Amateur Radio Station License",
                Code = "ARSL",
                Description = "Station license"
            },
            new Service
            {
                Id = Guid.NewGuid(),
                ServiceCategoryId = permitsCat.Id,
                Name = "Permit to Purchase",
                Code = "PTP",
                Description = "Radio equipment purchase permit"
            });
        await context.SaveChangesAsync();

        var (licenseItems, licenseTotal) = await repo.GetPagedAsync(
            serviceCategoryId: licensesCat.Id,
            pageNumber: 1,
            pageSize: 200);

        licenseTotal.Should().Be(1);
        licenseItems.Should().ContainSingle();
        licenseItems[0].Code.Should().Be("ARSL");
        licenseItems[0].ServiceCategory!.Name.Should().Be("Licenses");

        var (categoryNameMatches, categoryNameTotal) = await repo.GetPagedAsync(
            searchTerm: "permits",
            pageNumber: 1,
            pageSize: 200);

        categoryNameTotal.Should().Be(1);
        categoryNameMatches.Should().ContainSingle();
        categoryNameMatches[0].Code.Should().Be("PTP");
    }
}
