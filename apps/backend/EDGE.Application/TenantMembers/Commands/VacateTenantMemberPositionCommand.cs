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
using EDGE.Domain.Enums;

namespace EDGE.Application.TenantMembers.Commands;

public record VacateTenantMemberPositionCommand(
    Guid TenantId,
    Guid MemberId,
    string Reason,
    string? Remarks = null,
    bool ClearMatchingRegionalSignatory = true,
    bool ReassignInTenant = false,
    Guid? TargetVacantMemberId = null,
    Guid? NewRoleId = null,
    Guid? NewFieldOfficeId = null,
    string? NewJobTitle = null,
    string? NewLevel = null,
    string? NewDivision = null,
    string? NewPosition = null,
    string? NewDesignation = null
) : IRequest<VacatePositionResultDto>;

public class VacatePositionResultDto
{
    public TenantMemberDto VacatedPosition { get; set; } = new();
    public TenantMemberDto? ReassignedPosition { get; set; }
    public List<string> ClearedSignatorySlots { get; set; } = [];
}

public class VacateTenantMemberPositionCommandValidator : AbstractValidator<VacateTenantMemberPositionCommand>
{
    public VacateTenantMemberPositionCommandValidator()
    {
        RuleFor(x => x.TenantId)
            .NotEmpty().WithMessage("Tenant ID is required.");

        RuleFor(x => x.MemberId)
            .NotEmpty().WithMessage("Member ID is required.");

        RuleFor(x => x.Reason)
            .NotEmpty().WithMessage("A reason for vacating the position is required.")
            .MaximumLength(100).WithMessage("Vacancy reason must not exceed 100 characters.");

        RuleFor(x => x.Remarks)
            .MaximumLength(500).WithMessage("Remarks must not exceed 500 characters.");

        When(x => x.ReassignInTenant, () =>
        {
            RuleFor(x => x)
                .Must(x =>
                    (x.TargetVacantMemberId.HasValue && x.TargetVacantMemberId.Value != Guid.Empty) ||
                    (x.NewRoleId.HasValue && x.NewRoleId.Value != Guid.Empty &&
                     !string.IsNullOrWhiteSpace(x.NewDivision) &&
                     !string.IsNullOrWhiteSpace(x.NewPosition)))
                .WithMessage("When reassigning within the tenant, select an existing vacant position or provide the new Role, Division, and Position.");

            RuleFor(x => x.TargetVacantMemberId)
                .Must((cmd, targetId) => !targetId.HasValue || targetId.Value != cmd.MemberId)
                .WithMessage("Target vacant position cannot be the same position being vacated.");

            RuleFor(x => x.NewDivision)
                .MaximumLength(100).WithMessage("New Division must not exceed 100 characters.");

            RuleFor(x => x.NewPosition)
                .MaximumLength(100).WithMessage("New Position must not exceed 100 characters.");

            RuleFor(x => x.NewJobTitle)
                .MaximumLength(100).WithMessage("New Job Title must not exceed 100 characters.");

            RuleFor(x => x.NewLevel)
                .MaximumLength(100).WithMessage("New Level must not exceed 100 characters.");

            RuleFor(x => x.NewDesignation)
                .MaximumLength(100).WithMessage("New Designation must not exceed 100 characters.");
        });
    }
}

public class VacateTenantMemberPositionCommandHandler
    : IRequestHandler<VacateTenantMemberPositionCommand, VacatePositionResultDto>
{
    private readonly ITenantMemberRepository _memberRepository;
    private readonly IRoleRepository _roleRepository;
    private readonly IUserRepository _userRepository;
    private readonly ITenantContextService _tenantContextService;
    private readonly IUnitOfWork _unitOfWork;
    private readonly IFieldOfficeRepository? _fieldOfficeRepository;
    private readonly IRegionalConfigurationService? _regionalConfigurationService;

    public VacateTenantMemberPositionCommandHandler(
        ITenantMemberRepository memberRepository,
        IRoleRepository roleRepository,
        IUserRepository userRepository,
        ITenantContextService tenantContextService,
        IUnitOfWork unitOfWork,
        IFieldOfficeRepository? fieldOfficeRepository = null,
        IRegionalConfigurationService? regionalConfigurationService = null)
    {
        _memberRepository = memberRepository;
        _roleRepository = roleRepository;
        _userRepository = userRepository;
        _tenantContextService = tenantContextService;
        _unitOfWork = unitOfWork;
        _fieldOfficeRepository = fieldOfficeRepository;
        _regionalConfigurationService = regionalConfigurationService;
    }

    public async Task<VacatePositionResultDto> Handle(
        VacateTenantMemberPositionCommand request,
        CancellationToken cancellationToken)
    {
        await _tenantContextService.EnsureUserActiveMemberAsync(
            request.TenantId,
            "You are only authorized to vacate positions in your own regional tenant.",
            cancellationToken);

        var member = await _memberRepository.GetByIdAsync(request.MemberId, cancellationToken);
        if (member == null || member.IsDeleted || member.TenantId != request.TenantId)
        {
            throw new KeyNotFoundException(
                $"Tenant position '{request.MemberId}' was not found in Tenant '{request.TenantId}'.");
        }

        if (member.IsVacant || !member.UserId.HasValue)
        {
            throw new InvalidOperationException("This position is already vacant.");
        }

        var previousUserId = member.UserId.Value;
        var previousUser = member.User ?? await _userRepository.GetByIdAsync(previousUserId, cancellationToken);
        var previousFullName = FormatFullName(previousUser);
        var previousEmail = previousUser?.Email ?? string.Empty;
        var tenantName = member.Tenant?.Name ?? string.Empty;

        // Validate reassignment target BEFORE mutating state
        TenantMember? targetVacantSeat = null;
        Role? newRole = null;
        Guid? resolvedNewFieldOfficeId = null;
        string? resolvedNewFieldOfficeName = null;

        if (request.ReassignInTenant)
        {
            if (request.TargetVacantMemberId.HasValue && request.TargetVacantMemberId.Value != Guid.Empty)
            {
                targetVacantSeat = await _memberRepository.GetByIdAsync(request.TargetVacantMemberId.Value, cancellationToken);
                if (targetVacantSeat == null || targetVacantSeat.IsDeleted || targetVacantSeat.TenantId != request.TenantId)
                {
                    throw new KeyNotFoundException(
                        $"Target vacant position '{request.TargetVacantMemberId}' was not found in Tenant '{request.TenantId}'.");
                }
                if (!targetVacantSeat.IsVacant || targetVacantSeat.UserId.HasValue)
                {
                    throw new InvalidOperationException(
                        "The selected target position is currently occupied. Please choose a vacant position.");
                }
            }
            else
            {
                if (!request.NewRoleId.HasValue || request.NewRoleId.Value == Guid.Empty)
                {
                    throw new InvalidOperationException("A valid Security Role is required for reassignment.");
                }

                newRole = await _roleRepository.GetByIdAsync(request.NewRoleId.Value, cancellationToken);
                if (newRole == null || (newRole.TenantId != null && newRole.TenantId != request.TenantId))
                {
                    throw new InvalidOperationException($"Role '{request.NewRoleId}' is not valid for tenant '{request.TenantId}'.");
                }

                if (_fieldOfficeRepository != null)
                {
                    var tenantOffices = await _fieldOfficeRepository.GetByTenantIdAsync(request.TenantId, cancellationToken);
                    if (request.NewFieldOfficeId.HasValue && request.NewFieldOfficeId.Value != Guid.Empty)
                    {
                        var selectedOffice = tenantOffices.FirstOrDefault(f => f.Id == request.NewFieldOfficeId.Value)
                                             ?? await _fieldOfficeRepository.GetByIdAsync(request.NewFieldOfficeId.Value, cancellationToken);
                        if (selectedOffice == null || selectedOffice.TenantId != request.TenantId)
                        {
                            throw new InvalidOperationException("The selected field office does not belong to the specified regional tenant.");
                        }
                        resolvedNewFieldOfficeId = selectedOffice.Id;
                        resolvedNewFieldOfficeName = selectedOffice.Name;
                    }
                    else if (member.FieldOfficeId.HasValue)
                    {
                        resolvedNewFieldOfficeId = member.FieldOfficeId;
                        resolvedNewFieldOfficeName = member.FieldOffice?.Name;
                    }
                    else
                    {
                        var mainOffice = tenantOffices.FirstOrDefault(f => f.Category == FieldOfficeCategory.Main)
                                         ?? tenantOffices.FirstOrDefault();
                        resolvedNewFieldOfficeId = mainOffice?.Id;
                        resolvedNewFieldOfficeName = mainOffice?.Name;
                    }
                }
                else
                {
                    resolvedNewFieldOfficeId = request.NewFieldOfficeId ?? member.FieldOfficeId;
                }
            }
        }

        // 1. Vacate the current position (frees the filtered unique index on TenantId + UserId)
        member.UserId = null;
        member.User = null;
        member.IsVacant = true;
        member.VacatedAt = DateTime.UtcNow;
        member.VacatedReason = request.Reason.Trim();
        member.VacatedRemarks = string.IsNullOrWhiteSpace(request.Remarks) ? null : request.Remarks.Trim();
        member.PreviousOccupantUserId = previousUserId;
        member.PreviousOccupantName = previousFullName;
        member.PreviousOccupantEmail = previousEmail;

        await _unitOfWork.SaveChangesAsync(cancellationToken);

        // 2. Optionally reassign/promote the previous occupant inside the same tenant
        TenantMemberDto? reassignedDto = null;
        if (request.ReassignInTenant)
        {
            if (targetVacantSeat != null)
            {
                targetVacantSeat.UserId = previousUserId;
                targetVacantSeat.IsVacant = false;
                targetVacantSeat.VacatedAt = null;
                targetVacantSeat.VacatedReason = null;
                targetVacantSeat.VacatedRemarks = null;

                await _unitOfWork.SaveChangesAsync(cancellationToken);

                var refreshedTarget = await _memberRepository.GetByIdAsync(targetVacantSeat.Id, cancellationToken) ?? targetVacantSeat;
                reassignedDto = MapToDto(refreshedTarget, previousUser, tenantName);
            }
            else if (newRole != null)
            {
                var newSeat = new TenantMember
                {
                    TenantId = request.TenantId,
                    UserId = previousUserId,
                    RoleId = newRole.Id,
                    FieldOfficeId = resolvedNewFieldOfficeId,
                    JobTitle = string.IsNullOrWhiteSpace(request.NewJobTitle) ? null : request.NewJobTitle.Trim(),
                    Level = string.IsNullOrWhiteSpace(request.NewLevel) ? null : request.NewLevel.Trim(),
                    Division = request.NewDivision!.Trim(),
                    Position = request.NewPosition!.Trim(),
                    Designation = string.IsNullOrWhiteSpace(request.NewDesignation) ? null : request.NewDesignation.Trim(),
                    IsVacant = false
                };

                await _memberRepository.AddAsync(newSeat, cancellationToken);
                await _unitOfWork.SaveChangesAsync(cancellationToken);

                var savedNewSeat = await _memberRepository.GetByIdAsync(newSeat.Id, cancellationToken) ?? newSeat;
                reassignedDto = MapToDto(savedNewSeat, previousUser, tenantName, newRole, resolvedNewFieldOfficeName);
            }
        }

        // 3. Optionally clear matching regional statutory report signatory entry
        var clearedSlots = new List<string>();
        if (request.ClearMatchingRegionalSignatory &&
            _regionalConfigurationService != null &&
            !string.IsNullOrWhiteSpace(previousFullName))
        {
            clearedSlots = await ClearMatchingSignatoriesAsync(
                request.TenantId,
                previousUser,
                previousFullName,
                cancellationToken);
        }

        return new VacatePositionResultDto
        {
            VacatedPosition = MapToDto(member, null, tenantName),
            ReassignedPosition = reassignedDto,
            ClearedSignatorySlots = clearedSlots
        };
    }

    private async Task<List<string>> ClearMatchingSignatoriesAsync(
        Guid tenantId,
        User? previousUser,
        string previousFullName,
        CancellationToken cancellationToken)
    {
        var cleared = new List<string>();
        var config = await _regionalConfigurationService!.GetConfigurationAsync(tenantId, cancellationToken);
        var sig = config.ReportSignatories;
        if (sig == null)
        {
            return cleared;
        }

        var candidateNames = BuildCandidateNames(previousUser, previousFullName);
        bool Matches(string? configured) =>
            !string.IsNullOrWhiteSpace(configured) &&
            candidateNames.Any(c => string.Equals(configured.Trim(), c, StringComparison.OrdinalIgnoreCase));

        if (Matches(sig.RegionalDirectorName))
        {
            sig.RegionalDirectorName = string.Empty;
            cleared.Add("Regional Director");
        }
        if (Matches(sig.ChiefEodName))
        {
            sig.ChiefEodName = string.Empty;
            cleared.Add("Chief, EOD");
        }
        if (Matches(sig.RegionalAccountantName))
        {
            sig.RegionalAccountantName = string.Empty;
            cleared.Add("Regional Accountant");
        }
        if (Matches(sig.CollectingOfficerName))
        {
            sig.CollectingOfficerName = string.Empty;
            cleared.Add("Collecting Officer / Cashier");
        }
        if (Matches(sig.MisOfficerName))
        {
            sig.MisOfficerName = string.Empty;
            cleared.Add("MIS Officer");
        }
        if (Matches(sig.ExamProctorName))
        {
            sig.ExamProctorName = string.Empty;
            cleared.Add("Exam Proctor");
        }

        if (cleared.Count > 0)
        {
            config.TenantId = tenantId;
            await _regionalConfigurationService.UpdateConfigurationAsync(config, cancellationToken);
        }

        return cleared;
    }

    private static List<string> BuildCandidateNames(User? user, string fullName)
    {
        var names = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        if (!string.IsNullOrWhiteSpace(fullName))
        {
            names.Add(fullName.Trim());
        }
        if (user != null)
        {
            var first = (user.FirstName ?? string.Empty).Trim();
            var last = (user.LastName ?? string.Empty).Trim();
            var middle = (user.MiddleName ?? string.Empty).Trim();
            var suffix = (user.Suffix ?? string.Empty).Trim();

            var simple = $"{first} {last}".Trim();
            if (!string.IsNullOrWhiteSpace(simple)) names.Add(simple);

            if (!string.IsNullOrWhiteSpace(middle))
            {
                var withInitial = $"{first} {middle[0]}. {last}".Trim();
                var withMiddle = $"{first} {middle} {last}".Trim();
                names.Add(withInitial);
                names.Add(withMiddle);
                if (!string.IsNullOrWhiteSpace(suffix))
                {
                    names.Add($"{withInitial} {suffix}".Trim());
                    names.Add($"{withMiddle} {suffix}".Trim());
                }
            }
            if (!string.IsNullOrWhiteSpace(suffix))
            {
                names.Add($"{simple} {suffix}".Trim());
            }
        }
        return names.ToList();
    }

    private static string FormatFullName(User? user)
    {
        if (user == null)
        {
            return "Former Employee";
        }
        var parts = new[] { user.FirstName, user.MiddleName, user.LastName, user.Suffix }
            .Where(p => !string.IsNullOrWhiteSpace(p))
            .Select(p => p!.Trim());
        var joined = string.Join(" ", parts);
        return string.IsNullOrWhiteSpace(joined) ? (user.Email ?? "Former Employee") : joined;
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
