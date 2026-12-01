using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using FluentValidation;
using MediatR;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.TenantMembers.DTOs;
using EDGE.Domain.Authorization;
using EDGE.Domain.Entities;

namespace EDGE.Application.TenantMembers.Commands;

public record FillVacantPositionCommand(
    Guid TenantId,
    Guid MemberId,
    Guid UserId,
    bool VacatePreviousSeatIfInSameTenant = false,
    string? PreviousSeatVacateReason = null,
    Guid? RoleId = null,
    Guid? FieldOfficeId = null,
    string? JobTitle = null,
    string? Level = null,
    string? Division = null,
    string? Position = null,
    string? Designation = null
) : IRequest<FillVacantPositionResultDto>;

public class FillVacantPositionResultDto
{
    public TenantMemberDto FilledPosition { get; set; } = new();
    public TenantMemberDto? VacatedPreviousPosition { get; set; }
}

public class FillVacantPositionCommandValidator : AbstractValidator<FillVacantPositionCommand>
{
    public FillVacantPositionCommandValidator()
    {
        RuleFor(x => x.TenantId)
            .NotEmpty().WithMessage("Tenant ID is required.");

        RuleFor(x => x.MemberId)
            .NotEmpty().WithMessage("Vacant position ID is required.");

        RuleFor(x => x.UserId)
            .NotEmpty().WithMessage("User ID is required to fill the vacant position.");

        RuleFor(x => x.PreviousSeatVacateReason)
            .MaximumLength(100).WithMessage("Previous seat vacate reason must not exceed 100 characters.");

        RuleFor(x => x.JobTitle)
            .MaximumLength(100).WithMessage("Job Title must not exceed 100 characters.");

        RuleFor(x => x.Level)
            .MaximumLength(100).WithMessage("Level must not exceed 100 characters.");

        RuleFor(x => x.Division)
            .MaximumLength(100).WithMessage("Division must not exceed 100 characters.");

        RuleFor(x => x.Position)
            .MaximumLength(100).WithMessage("Position must not exceed 100 characters.");

        RuleFor(x => x.Designation)
            .MaximumLength(100).WithMessage("Designation must not exceed 100 characters.");
    }
}

public class FillVacantPositionCommandHandler
    : IRequestHandler<FillVacantPositionCommand, FillVacantPositionResultDto>
{
    private readonly ITenantMemberRepository _memberRepository;
    private readonly IRoleRepository _roleRepository;
    private readonly IUserRepository _userRepository;
    private readonly ITenantContextService _tenantContextService;
    private readonly IUnitOfWork _unitOfWork;
    private readonly IFieldOfficeRepository? _fieldOfficeRepository;

    public FillVacantPositionCommandHandler(
        ITenantMemberRepository memberRepository,
        IRoleRepository roleRepository,
        IUserRepository userRepository,
        ITenantContextService tenantContextService,
        IUnitOfWork unitOfWork,
        IFieldOfficeRepository? fieldOfficeRepository = null)
    {
        _memberRepository = memberRepository;
        _roleRepository = roleRepository;
        _userRepository = userRepository;
        _tenantContextService = tenantContextService;
        _unitOfWork = unitOfWork;
        _fieldOfficeRepository = fieldOfficeRepository;
    }

    public async Task<FillVacantPositionResultDto> Handle(
        FillVacantPositionCommand request,
        CancellationToken cancellationToken)
    {
        await _tenantContextService.EnsureUserActiveMemberAsync(
            request.TenantId,
            "You are only authorized to fill positions in your own regional tenant.",
            cancellationToken);

        var vacantSeat = await _memberRepository.GetByIdAsync(request.MemberId, cancellationToken);
        if (vacantSeat == null || vacantSeat.IsDeleted || vacantSeat.TenantId != request.TenantId)
        {
            throw new KeyNotFoundException(
                $"Vacant position '{request.MemberId}' was not found in Tenant '{request.TenantId}'.");
        }

        if (!vacantSeat.IsVacant || vacantSeat.UserId.HasValue)
        {
            throw new InvalidOperationException(
                "This position is already occupied. Vacate it first before assigning a new employee.");
        }

        var user = await _userRepository.GetByIdAsync(request.UserId, cancellationToken);
        if (user == null || user.IsDeleted)
        {
            throw new KeyNotFoundException($"User '{request.UserId}' was not found.");
        }

        // Validate optional Role override
        Role? overrideRole = null;
        if (request.RoleId.HasValue && request.RoleId.Value != Guid.Empty && request.RoleId.Value != vacantSeat.RoleId)
        {
            overrideRole = await _roleRepository.GetByIdAsync(request.RoleId.Value, cancellationToken);
            if (overrideRole == null || (overrideRole.TenantId != null && overrideRole.TenantId != request.TenantId))
            {
                throw new InvalidOperationException($"Role '{request.RoleId}' is not valid for tenant '{request.TenantId}'.");
            }
        }

        // Validate optional FieldOffice override
        string? resolvedOfficeName = vacantSeat.FieldOffice?.Name;
        if (request.FieldOfficeId.HasValue && request.FieldOfficeId.Value != Guid.Empty && _fieldOfficeRepository != null)
        {
            var offices = await _fieldOfficeRepository.GetByTenantIdAsync(request.TenantId, cancellationToken);
            var selectedOffice = offices.FirstOrDefault(o => o.Id == request.FieldOfficeId.Value)
                                 ?? await _fieldOfficeRepository.GetByIdAsync(request.FieldOfficeId.Value, cancellationToken);
            if (selectedOffice == null || selectedOffice.TenantId != request.TenantId)
            {
                throw new InvalidOperationException("The selected field office does not belong to the specified regional tenant.");
            }
            vacantSeat.FieldOfficeId = selectedOffice.Id;
            resolvedOfficeName = selectedOffice.Name;
        }

        // Check if user already holds an active seat in this tenant
        TenantMemberDto? vacatedPreviousDto = null;
        var existingAssignment = await _memberRepository.GetByTenantAndUserAsync(request.TenantId, request.UserId, cancellationToken);
        if (existingAssignment != null && !existingAssignment.IsDeleted && !existingAssignment.IsVacant && existingAssignment.Id != vacantSeat.Id)
        {
            if (!request.VacatePreviousSeatIfInSameTenant)
            {
                throw new InvalidOperationException(
                    $"User '{user.FirstName} {user.LastName}' already holds the position '{existingAssignment.Position}' in this regional tenant. " +
                    "Enable internal transfer/promotion to vacate their previous seat automatically.");
            }

            var fullName = string.Join(
                " ",
                new[] { user.FirstName, user.MiddleName, user.LastName, user.Suffix }
                    .Where(p => !string.IsNullOrWhiteSpace(p))
                    .Select(p => p!.Trim()));

            existingAssignment.UserId = null;
            existingAssignment.User = null;
            existingAssignment.IsVacant = true;
            existingAssignment.VacatedAt = DateTime.UtcNow;
            existingAssignment.VacatedReason = string.IsNullOrWhiteSpace(request.PreviousSeatVacateReason)
                ? "Promotion / Internal Reassignment"
                : request.PreviousSeatVacateReason.Trim();
            existingAssignment.VacatedRemarks = $"Reassigned to {(!string.IsNullOrWhiteSpace(request.Position) ? request.Position.Trim() : vacantSeat.Position)}";
            existingAssignment.PreviousOccupantUserId = user.Id;
            existingAssignment.PreviousOccupantName = string.IsNullOrWhiteSpace(fullName) ? user.Email : fullName;
            existingAssignment.PreviousOccupantEmail = user.Email;

            await _unitOfWork.SaveChangesAsync(cancellationToken);

            vacatedPreviousDto = MapToDto(existingAssignment, null, vacantSeat.Tenant?.Name ?? string.Empty);
        }

        // Fill target vacant seat
        vacantSeat.UserId = user.Id;
        vacantSeat.IsVacant = false;
        vacantSeat.VacatedAt = null;
        vacantSeat.VacatedReason = null;
        vacantSeat.VacatedRemarks = null;

        if (overrideRole != null)
        {
            vacantSeat.RoleId = overrideRole.Id;
        }
        if (request.JobTitle != null)
        {
            vacantSeat.JobTitle = string.IsNullOrWhiteSpace(request.JobTitle) ? null : request.JobTitle.Trim();
        }
        if (request.Level != null)
        {
            vacantSeat.Level = string.IsNullOrWhiteSpace(request.Level) ? null : request.Level.Trim();
        }
        if (!string.IsNullOrWhiteSpace(request.Division))
        {
            vacantSeat.Division = request.Division.Trim();
        }
        if (!string.IsNullOrWhiteSpace(request.Position))
        {
            vacantSeat.Position = request.Position.Trim();
        }
        if (request.Designation != null)
        {
            vacantSeat.Designation = string.IsNullOrWhiteSpace(request.Designation) ? null : request.Designation.Trim();
        }

        await _unitOfWork.SaveChangesAsync(cancellationToken);

        var refreshed = await _memberRepository.GetByIdAsync(vacantSeat.Id, cancellationToken) ?? vacantSeat;
        return new FillVacantPositionResultDto
        {
            FilledPosition = MapToDto(
                refreshed,
                user,
                refreshed.Tenant?.Name ?? string.Empty,
                overrideRole,
                resolvedOfficeName),
            VacatedPreviousPosition = vacatedPreviousDto
        };
    }

    private static TenantMemberDto MapToDto(
        TenantMember m,
        User? userOverride,
        string tenantName,
        Role? roleOverride = null,
        string? fieldOfficeNameOverride = null)
    {
        var user = userOverride ?? m.User;
        var role = roleOverride ?? m.Role;
        return new TenantMemberDto
        {
            Id = m.Id,
            TenantId = m.TenantId,
            TenantName = !string.IsNullOrWhiteSpace(m.Tenant?.Name) ? m.Tenant.Name : tenantName,
            UserId = m.UserId,
            UserEmail = user?.Email ?? string.Empty,
            UserFirstName = user?.FirstName ?? string.Empty,
            UserLastName = user?.LastName ?? string.Empty,
            UserMiddleName = user?.MiddleName,
            UserSuffix = user?.Suffix,
            UserContactNumber = user?.ContactNumber,
            UserESignature = user?.ESignature,
            RoleId = m.RoleId,
            RoleKey = role?.Key ?? string.Empty,
            RoleName = role?.Name ?? string.Empty,
            FieldOfficeId = m.FieldOfficeId,
            FieldOfficeName = fieldOfficeNameOverride ?? m.FieldOffice?.Name,
            JobTitle = m.JobTitle,
            Level = m.Level,
            Division = m.Division,
            Position = m.Position,
            Designation = m.Designation,
            IsVacant = m.IsVacant,
            VacatedAt = m.VacatedAt,
            VacatedReason = m.VacatedReason,
            VacatedRemarks = m.VacatedRemarks,
            PreviousOccupantUserId = m.PreviousOccupantUserId,
            PreviousOccupantName = m.PreviousOccupantName,
            PreviousOccupantEmail = m.PreviousOccupantEmail,
            Permissions = role?.RolePermissions?.Select(rp => rp.PermissionKey).ToList() ?? [],
            IsDeleted = m.IsDeleted,
            CreatedAt = m.CreatedAt,
            CreatedBy = m.CreatedBy,
            LastModifiedAt = m.LastModifiedAt,
            LastModifiedBy = m.LastModifiedBy
        };
    }
}
