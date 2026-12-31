using System;
using MediatR;
using EDGE.Application.Common.Models;
using EDGE.Application.Forms.Dtos;

namespace EDGE.Application.Forms.Queries.ExportForms;

public record ExportFormsQuery(
    string Scope = "form",
    Guid? FormId = null,
    Guid? ServiceId = null,
    Guid? ServiceVariantId = null,
    bool IncludeCustomizedVariants = true
) : IRequest<ApiResponse<FormExportPackageDto>>;
