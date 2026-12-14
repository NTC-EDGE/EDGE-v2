using System.Threading;
using System.Threading.Tasks;
using MediatR;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.SystemConfigs.DTOs;
using EDGE.Domain.Entities;

namespace EDGE.Application.SystemConfigs.Commands.UpdateSystemConfig;

public class UpdateSystemConfigCommandHandler : IRequestHandler<UpdateSystemConfigCommand, SystemConfigDto>
{
    private readonly ISystemConfigRepository _repository;
    private readonly IUnitOfWork _unitOfWork;
    private readonly IReportLogoProvider? _reportLogoProvider;
    private readonly IVerificationUrlResolver? _verificationUrlResolver;

    public UpdateSystemConfigCommandHandler(
        ISystemConfigRepository repository,
        IUnitOfWork unitOfWork,
        IReportLogoProvider? reportLogoProvider = null,
        IVerificationUrlResolver? verificationUrlResolver = null)
    {
        _repository = repository;
        _unitOfWork = unitOfWork;
        _reportLogoProvider = reportLogoProvider;
        _verificationUrlResolver = verificationUrlResolver;
    }

    private static bool IsPublicSafeConfigKey(string key)
    {
        if (string.IsNullOrWhiteSpace(key)) return false;
        return !key.StartsWith("SMTP_", System.StringComparison.OrdinalIgnoreCase) &&
               !key.Contains("PASSWORD", System.StringComparison.OrdinalIgnoreCase) &&
               !key.Contains("SECRET", System.StringComparison.OrdinalIgnoreCase) &&
               !key.EndsWith("_STORAGE_KEY", System.StringComparison.OrdinalIgnoreCase) &&
               !string.Equals(key, "EMAIL_ENABLED", System.StringComparison.OrdinalIgnoreCase);
    }

    public async Task<SystemConfigDto> Handle(UpdateSystemConfigCommand request, CancellationToken cancellationToken)
    {
        var isPublicKey = IsPublicSafeConfigKey(request.Key);
        var isSensitiveKey = SystemConfigSecrets.IsSensitiveKey(request.Key);
        var incomingIsMask = isSensitiveKey && SystemConfigSecrets.IsMaskedPlaceholder(request.Value);
        var config = await _repository.GetByKeyAsync(request.Key, cancellationToken);
        if (config == null)
        {
            config = new SystemConfig
            {
                Key = request.Key,
                Value = incomingIsMask ? string.Empty : request.Value,
                Description = request.Description ?? "Application configuration setting",
                Category = request.Category ?? "General",
                DataType = "String",
                IsPublic = isPublicKey
            };
            await _repository.AddAsync(config, cancellationToken);
        }
        else
        {
            if (!incomingIsMask)
            {
                config.Value = request.Value;
            }
            if (!string.IsNullOrWhiteSpace(request.Description))
            {
                config.Description = request.Description;
            }
            if (!string.IsNullOrWhiteSpace(request.Category))
            {
                config.Category = request.Category;
            }
            if (isPublicKey && !config.IsPublic)
            {
                config.IsPublic = true;
            }
            _repository.Update(config);
        }

        await _unitOfWork.SaveChangesAsync(cancellationToken);

        if (request.Key.StartsWith("REPORT_LOGO_", System.StringComparison.OrdinalIgnoreCase))
        {
            _reportLogoProvider?.InvalidateCache();
        }

        if (string.Equals(request.Key, "CLIENT_PORTAL_BASE_URL", System.StringComparison.OrdinalIgnoreCase))
        {
            _verificationUrlResolver?.InvalidateCache();
        }

        return new SystemConfigDto
        {
            Id = config.Id,
            Category = config.Category,
            Key = config.Key,
            Value = SystemConfigSecrets.MaskIfSensitive(config.Key, config.Value),
            Description = config.Description,
            DataType = config.DataType,
            IsPublic = config.IsPublic,
            LastModifiedAt = config.LastModifiedAt
        };
    }
}
