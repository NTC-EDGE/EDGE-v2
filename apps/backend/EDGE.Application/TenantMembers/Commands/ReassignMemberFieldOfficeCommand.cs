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

public record ReassignMemberFieldOfficeCommand(
    Guid TenantId,
    Guid MemberId,
    Guid TargetFieldOfficeId,
    string? Reason = null,
    string? Remarks = null
) : IRequest<ReassignFieldOfficeResultDto>;

public class ReassignFieldOfficeResultDto
{
    public TenantMemberDto Member { get; set; } = new();
    public Guid? PreviousFieldOfficeId { get; set; }
    public string? PreviousFieldOfficeName { get; set; }
    public Guid NewFieldOfficeId { get; set; }
    public string NewFieldOfficeName { get; set; } = string.Empty;
    public bool WasOfficerInChargeOfPreviousOffice { get; set; }
    public string? PreviousOicFieldOfficeName { get; set; }
}

public class ReassignMemberFieldOfficeCommandValidator : AbstractValidator<ReassignMemberFieldOfficeCommand>
{
    public ReassignMemberFieldOfficeCommandValidator()
    {
        RuleFor(x => x.TenantId)
            .NotEmpty().WithMessage("Tenant ID is required.");

        RuleFor(x => x.MemberId)
            .NotEmpty().WithMessage("Member ID is required.");

        RuleFor(x => x.TargetFieldOfficeId)
            .NotEmpty().WithMessage("Target Field Office is required.");

        RuleFor(x => x.Reason)
            .MaximumLength(150).WithMessage("Reassignment reason must not exceed 150 characters.");

        RuleFor(x => x.Remarks)
            .MaximumLength(500).WithMessage("Remarks must not exceed 500 characters.");
    }
}

public class ReassignMemberFieldOfficeCommandHandler
    : IRequestHandler<ReassignMemberFieldOfficeCommand, ReassignFieldOfficeResultDto>
{
    private readonly ITenantMemberRepository _memberRepository;
    private readonly IFieldOfficeRepository _fieldOfficeRepository;
    private readonly ITenantContextService _tenantContextService;
    private readonly IUnitOfWork _unitOfWork;
    private readonly IUserActivityService? _userActivityService;

    public ReassignMemberFieldOfficeCommandHandler(
        ITenantMemberRepository memberRepository,
        IFieldOfficeRepository fieldOfficeRepository,
        ITenantContextService tenantContextService,
        IUnitOfWork unitOfWork,
        IUserActivityService? userActivityService = null)
    {
        _memberRepository = memberRepository;
        _fieldOfficeRepository = fieldOfficeRepository;
        _tenantContextService = tenantContextService;
        _unitOfWork = unitOfWork;
        _userActivityService = userActivityService;
    }

    public async Task<ReassignFieldOfficeResultDto> Handle(
        ReassignMemberFieldOfficeCommand request,
        CancellationToken cancellationToken)
    {
        // Strict tenant boundary check: non-SuperAdmin callers can only reassign staff within their own active tenant
        await _tenantContextService.EnsureUserActiveMemberAsync(
            request.TenantId,
            "You are only authorized to reassign employees within your own regional tenant.",
            cancellationToken);

        var member = await _memberRepository.GetByIdAsync(request.MemberId, cancellationToken);
        if (member == null || member.IsDeleted || member.TenantId != request.TenantId)
        {
            throw new KeyNotFoundException(
                $"Tenant member with ID '{request.MemberId}' was not found in Tenant '{request.TenantId}'.");
        }

        if (member.IsVacant || !member.UserId.HasValue)
        {
            throw new InvalidOperationException("Cannot reassign a vacant position without an assigned employee.");
        }

        var targetOffice = await _fieldOfficeRepository.GetByIdAsync(request.TargetFieldOfficeId, cancellationToken);
        if (targetOffice == null || targetOffice.IsDeleted || targetOffice.TenantId != request.TenantId)
        {
            throw new InvalidOperationException("The selected field office does not belong to your regional tenant.");
        }

        if (!targetOffice.IsActive)
        {
            throw new InvalidOperationException("Cannot reassign an employee to an inactive field office. Activate the field office first.");
        }

        if (member.FieldOfficeId.HasValue && member.FieldOfficeId.Value == targetOffice.Id)
        {
            throw new InvalidOperationException("Employee is already assigned to the selected field office.");
        }

        var previousFieldOfficeId = member.FieldOfficeId;
        var previousFieldOfficeName = member.FieldOffice?.Name;

        var tenantOffices = (await _fieldOfficeRepository.GetByTenantIdAsync(request.TenantId, cancellationToken))?.ToList() ?? [];
        if (string.IsNullOrWhiteSpace(previousFieldOfficeName) && previousFieldOfficeId.HasValue)
        {
            previousFieldOfficeName = tenantOffices
                .FirstOrDefault(fo => fo.Id == previousFieldOfficeId.Value)?.Name;
        }

        var previousOicOffice = tenantOffices.FirstOrDefault(fo =>
            !fo.IsDeleted &&
            fo.Id != targetOffice.Id &&
            fo.OfficerInChargeId == member.Id);

        member.FieldOfficeId = targetOffice.Id;
        member.FieldOffice = targetOffice;

        await _unitOfWork.SaveChangesAsync(cancellationToken);

        var employeeDisplayName = FormatEmployeeName(member.User);
        if (_userActivityService != null)
        {
            var fromOffice = string.IsNullOrWhiteSpace(previousFieldOfficeName) ? "Unassigned" : previousFieldOfficeName;
            var reasonSegment = !string.IsNullOrWhiteSpace(request.Reason) ? $" | Reason: {request.Reason.Trim()}" : string.Empty;
            var remarksSegment = !string.IsNullOrWhiteSpace(request.Remarks) ? $" | Remarks: {request.Remarks.Trim()}" : string.Empty;
            await _userActivityService.LogActivityAsync(
                "EmployeeFieldOfficeReassigned",
                $"Reassigned employee {employeeDisplayName} from '{fromOffice}' to '{targetOffice.Name}'.{reasonSegment}{remarksSegment}",
                cancellationToken);
        }

        return new ReassignFieldOfficeResultDto
        {
            Member = new TenantMemberDto
            {
                Id = member.Id,
                TenantId = member.TenantId,
                TenantName = member.Tenant?.Name ?? string.Empty,
                UserId = member.UserId,
                UserEmail = member.User?.Email ?? string.Empty,
                UserFirstName = member.User?.FirstName ?? string.Empty,
                UserLastName = member.User?.LastName ?? string.Empty,
                UserMiddleName = member.User?.MiddleName,
                UserSuffix = member.User?.Suffix,
                UserContactNumber = member.User?.ContactNumber,
                UserESignature = member.User?.ESignature,
                RoleId = member.RoleId,
                RoleKey = member.Role?.Key ?? string.Empty,
                RoleName = member.Role?.Name ?? string.Empty,
                FieldOfficeId = targetOffice.Id,
                FieldOfficeName = targetOffice.Name,
                JobTitle = member.JobTitle,
                Level = member.Level,
                Division = member.Division,
                Position = member.Position,
                Designation = member.Designation,
                IsVacant = member.IsVacant,
                VacatedAt = member.VacatedAt,
                VacatedReason = member.VacatedReason,
                VacatedRemarks = member.VacatedRemarks,
                PreviousOccupantUserId = member.PreviousOccupantUserId,
                PreviousOccupantName = member.PreviousOccupantName,
                PreviousOccupantEmail = member.PreviousOccupantEmail,
                Permissions = member.Role?.RolePermissions?.Where(rp => !rp.IsDeleted).Select(rp => rp.PermissionKey).ToList() ?? [],
                IsDeleted = member.IsDeleted,
                CreatedAt = member.CreatedAt,
                CreatedBy = member.CreatedBy,
                LastModifiedAt = member.LastModifiedAt,
                LastModifiedBy = member.LastModifiedBy
            },
            PreviousFieldOfficeId = previousFieldOfficeId,
            PreviousFieldOfficeName = previousFieldOfficeName,
            NewFieldOfficeId = targetOffice.Id,
            NewFieldOfficeName = targetOffice.Name,
            WasOfficerInChargeOfPreviousOffice = previousOicOffice != null,
            PreviousOicFieldOfficeName = previousOicOffice?.Name
        };
    }

    private static string FormatEmployeeName(User? user)
    {
        if (user == null)
        {
            return "Unknown Employee";
        }
        var fullName = $"{user.FirstName} {user.LastName}".Trim();
        return string.IsNullOrWhiteSpace(fullName) ? user.Email : fullName;
    }
}
