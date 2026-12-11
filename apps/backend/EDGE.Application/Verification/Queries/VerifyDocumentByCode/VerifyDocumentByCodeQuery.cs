using EDGE.Application.Common.Models;
using EDGE.Application.Verification.DTOs;
using MediatR;

namespace EDGE.Application.Verification.Queries.VerifyDocumentByCode;

public sealed record VerifyDocumentByCodeQuery(string Code) : IRequest<ApiResponse<DocumentVerificationDto>>;
