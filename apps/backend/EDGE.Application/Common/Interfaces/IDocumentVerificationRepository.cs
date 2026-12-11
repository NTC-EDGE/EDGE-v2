using System.Threading;
using System.Threading.Tasks;
using EDGE.Application.Verification.DTOs;

namespace EDGE.Application.Common.Interfaces;

public interface IDocumentVerificationRepository
{
    Task<DocumentVerificationDto?> FindByVerificationCodeAsync(
        string normalizedCode,
        CancellationToken cancellationToken = default);
}
