using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using MediatR;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Common.Models;
using EDGE.Application.Users.DTOs;

namespace EDGE.Application.Users.Queries;

public class GetUsersQueryHandler : IRequestHandler<GetUsersQuery, PaginatedApiResponse<UserDto>>
{
    private readonly IUserRepository _userRepository;
    private readonly IUserTransactionCheckRepository? _userTransactionCheckRepository;

    public GetUsersQueryHandler(
        IUserRepository userRepository,
        IUserTransactionCheckRepository? userTransactionCheckRepository = null)
    {
        _userRepository = userRepository;
        _userTransactionCheckRepository = userTransactionCheckRepository;
    }

    public async Task<PaginatedApiResponse<UserDto>> Handle(GetUsersQuery request, CancellationToken cancellationToken)
    {
        var pageNumber = Math.Max(1, request.PageNumber);
        var pageSize = Math.Clamp(request.PageSize <= 0 ? 50 : request.PageSize, 1, 1000);

        var (items, totalCount) = await _userRepository.GetPaginatedUsersAsync(
            pageNumber,
            pageSize,
            request.SearchTerm,
            request.TenantId,
            request.RegionId,
            request.IsActive,
            request.StaffOnly,
            cancellationToken);

        var userIdsWithTransactions = _userTransactionCheckRepository != null && items.Count > 0
            ? await _userTransactionCheckRepository.GetUserIdsWithTransactionsAsync(
                items.Select(u => u.Id).ToList(),
                cancellationToken)
            : new HashSet<Guid>();

        var paginatedUsers = items
            .Select(u => new UserDto
            {
                Id = u.Id,
                AuthUserId = u.AuthUserId,
                Email = u.Email,
                FirstName = u.FirstName,
                LastName = u.LastName,
                MiddleName = u.MiddleName,
                Suffix = u.Suffix,
                ContactNumber = u.ContactNumber,
                ProfilePicture = u.ProfilePicture,
                ESignature = u.ESignature,
                IsSuperAdmin = u.IsSuperAdmin,
                IsOnline = u.IsOnline,
                LastOnline = u.LastOnline,
                CreatedAt = u.CreatedAt,
                HasTransactions = userIdsWithTransactions.Contains(u.Id),
                TenantMemberships = u.TenantMemberships != null
                    ? u.TenantMemberships.Select(tm => new UserTenantMembershipDto
                    {
                        Id = tm.Id,
                        TenantId = tm.TenantId,
                        TenantName = tm.Tenant != null ? tm.Tenant.Name : null,
                        RegionId = tm.Tenant != null ? tm.Tenant.RegionId : null,
                        RegionName = tm.Tenant != null && tm.Tenant.Region != null ? tm.Tenant.Region.Name : null,
                        RoleId = tm.RoleId,
                        Role = tm.Role != null ? new UserRoleDto
                        {
                            Id = tm.Role.Id,
                            Key = tm.Role.Key,
                            Name = tm.Role.Name
                        } : null,
                        FieldOfficeId = tm.FieldOfficeId,
                        FieldOffice = tm.FieldOffice != null ? new UserFieldOfficeDto
                        {
                            Id = tm.FieldOffice.Id,
                            Name = tm.FieldOffice.Name,
                            Code = tm.FieldOffice.Code
                        } : null,
                        JobTitle = tm.JobTitle,
                        Level = tm.Level,
                        Division = tm.Division,
                        Position = tm.Position,
                        Designation = tm.Designation
                    }).ToList()
                    : new List<UserTenantMembershipDto>()
            })
            .ToList();

        return new PaginatedApiResponse<UserDto>(paginatedUsers, pageNumber, pageSize, totalCount);
    }
}
