using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using FluentAssertions;
using Moq;
using Xunit;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.TenantMembers.Queries;
using EDGE.Domain.Entities;

namespace EDGE.Application.UnitTests.TenantMembers;

public class SignatoryStaffFilterTests
{
    [Fact]
    public async Task GetMembersByTenant_WhenStaffOnlyTrue_ShouldExcludeClientsNonTenantUsersAndVacantSeats()
    {
        var tenantA = Guid.NewGuid();
        var tenantB = Guid.NewGuid();
        var dirUserId = Guid.NewGuid();
        var accUserId = Guid.NewGuid();
        var clientUserId = Guid.NewGuid();
        var applicantUserId = Guid.NewGuid();
        var otherTenantUserId = Guid.NewGuid();
        var deletedUserId = Guid.NewGuid();

        var tenantRepo = new Mock<ITenantRepository>();
        var memberRepo = new Mock<ITenantMemberRepository>();

        tenantRepo
            .Setup(r => r.GetByIdAsync(tenantA, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new Tenant { Id = tenantA, Name = "NTC Region III" });

        var rawMembers = new List<TenantMember>
        {
            new()
            {
                Id = Guid.NewGuid(),
                TenantId = tenantA,
                UserId = dirUserId,
                User = new User { Id = dirUserId, FirstName = "Juan", LastName = "Dela Cruz", Email = "rd@ntc.gov.ph", IsDeleted = false },
                Role = new Role { Id = Guid.NewGuid(), Key = "regional_director", Name = "Regional Director", IsDeleted = false },
                IsVacant = false,
                IsDeleted = false,
            },
            new()
            {
                Id = Guid.NewGuid(),
                TenantId = tenantA,
                UserId = accUserId,
                User = new User { Id = accUserId, FirstName = "Ana", LastName = "Garcia", Email = "acc@ntc.gov.ph", IsDeleted = false },
                Role = new Role { Id = Guid.NewGuid(), Key = "accountant", Name = "Accountant", IsDeleted = false },
                IsVacant = false,
                IsDeleted = false,
            },
            // Client account -> must be excluded
            new()
            {
                Id = Guid.NewGuid(),
                TenantId = tenantA,
                UserId = clientUserId,
                User = new User { Id = clientUserId, FirstName = "Pedro", LastName = "Client", Email = "pedro@gmail.com", IsDeleted = false },
                Role = new Role { Id = Guid.NewGuid(), Key = "client", Name = "Client", IsDeleted = false },
                IsVacant = false,
                IsDeleted = false,
            },
            // Standard user / Applicant -> must be excluded
            new()
            {
                Id = Guid.NewGuid(),
                TenantId = tenantA,
                UserId = applicantUserId,
                User = new User { Id = applicantUserId, FirstName = "Maria", LastName = "Applicant", Email = "maria@gmail.com", IsDeleted = false },
                Role = new Role { Id = Guid.NewGuid(), Key = "standard_user", Name = "Standard User", IsDeleted = false },
                IsVacant = false,
                IsDeleted = false,
            },
            // User under another tenant -> must be excluded
            new()
            {
                Id = Guid.NewGuid(),
                TenantId = tenantB,
                UserId = otherTenantUserId,
                User = new User { Id = otherTenantUserId, FirstName = "Other", LastName = "Director", Email = "other@ntc.gov.ph", IsDeleted = false },
                Role = new Role { Id = Guid.NewGuid(), Key = "regional_director", Name = "Regional Director", IsDeleted = false },
                IsVacant = false,
                IsDeleted = false,
            },
            // Vacant seat -> must be excluded
            new()
            {
                Id = Guid.NewGuid(),
                TenantId = tenantA,
                UserId = Guid.NewGuid(),
                User = new User { Id = Guid.NewGuid(), FirstName = "Former", LastName = "Officer", Email = "former@ntc.gov.ph", IsDeleted = false },
                Role = new Role { Id = Guid.NewGuid(), Key = "chief_eod", Name = "Chief of EOD", IsDeleted = false },
                IsVacant = true,
                IsDeleted = false,
            },
            // Deleted user -> must be excluded
            new()
            {
                Id = Guid.NewGuid(),
                TenantId = tenantA,
                UserId = deletedUserId,
                User = new User { Id = deletedUserId, FirstName = "Removed", LastName = "Staff", Email = "removed@ntc.gov.ph", IsDeleted = true },
                Role = new Role { Id = Guid.NewGuid(), Key = "evaluator", Name = "Evaluator", IsDeleted = false },
                IsVacant = false,
                IsDeleted = false,
            },
        };

        memberRepo
            .Setup(r => r.GetMembersByTenantAsync(tenantA, false, It.IsAny<CancellationToken>()))
            .ReturnsAsync(rawMembers);

        var handler = new GetMembersByTenantQueryHandler(tenantRepo.Object, memberRepo.Object);

        var result = await handler.Handle(
            new GetMembersByTenantQuery(tenantA, IncludeVacant: true, StaffOnly: true),
            CancellationToken.None);

        result.Should().HaveCount(2);
        result.Select(m => m.UserId).Should().BeEquivalentTo(new Guid?[] { dirUserId, accUserId });
    }
}
