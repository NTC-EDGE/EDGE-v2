using MediatR;
using EDGE.Application.Common.Models;
using EDGE.Application.Forms.Dtos;

namespace EDGE.Application.Forms.Commands.ImportForms;

public record PreviewImportFormsCommand(
    FormExportPackageDto Package,
    FormImportOptionsDto? Options = null
) : IRequest<ApiResponse<FormImportPreviewResultDto>>;

public record ImportFormsCommand(
    FormExportPackageDto Package,
    FormImportOptionsDto? Options = null
) : IRequest<ApiResponse<FormImportCommitResultDto>>;
