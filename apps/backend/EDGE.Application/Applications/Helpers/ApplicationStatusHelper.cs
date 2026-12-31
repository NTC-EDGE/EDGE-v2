using System;
using EDGE.Domain.Authorization;
using EDGE.Domain.Enums;

namespace EDGE.Application.Applications.Helpers;

public static class ApplicationStatusHelper
{
    public const string MultiStageRolePrefix = "multi:";

    public static string? BuildMultiStageRoleToken(bool canEvaluate, bool canAccountant, bool canCashier)
    {
        var stages = new System.Collections.Generic.List<string>(3);
        if (canEvaluate) stages.Add("evaluator");
        if (canAccountant) stages.Add("accountant");
        if (canCashier) stages.Add("cashier");
        return stages.Count > 0 ? MultiStageRolePrefix + string.Join(",", stages) : null;
    }

    public static bool TryParseMultiStageRole(
        string? role,
        out bool canEvaluate,
        out bool canAccountant,
        out bool canCashier)
    {
        canEvaluate = false;
        canAccountant = false;
        canCashier = false;

        if (string.IsNullOrWhiteSpace(role) ||
            !role.StartsWith(MultiStageRolePrefix, StringComparison.OrdinalIgnoreCase))
        {
            return false;
        }

        var parts = role[MultiStageRolePrefix.Length..]
            .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);

        foreach (var part in parts)
        {
            if (part.Equals("evaluator", StringComparison.OrdinalIgnoreCase)) canEvaluate = true;
            else if (part.Equals("accountant", StringComparison.OrdinalIgnoreCase)) canAccountant = true;
            else if (part.Equals("cashier", StringComparison.OrdinalIgnoreCase)) canCashier = true;
        }

        return canEvaluate || canAccountant || canCashier;
    }

    public static string DetermineQueueTab(
        ApplicationStatus status,
        string? role = null,
        bool hasSoa = false,
        bool hasOp = false,
        string? remarks = null,
        bool hasAccountantHistory = false,
        bool hasCashierHistory = false,
        bool isArchived = false)
    {
        if (isArchived || status == ApplicationStatus.Returned)
        {
            return "archived";
        }

        if (status == ApplicationStatus.ForIssuance)
        {
            return "issuance";
        }

        if (TryParseMultiStageRole(role, out var canEval, out var canAcc, out var canCash))
        {
            if (canEval && (status == ApplicationStatus.Submitted || status == ApplicationStatus.Evaluating || status == ApplicationStatus.ReturnedForEvaluation))
            {
                return "pending";
            }
            if (canAcc && (status == ApplicationStatus.ForAccountant || status == ApplicationStatus.ReturnedForOp))
            {
                return "pending";
            }
            if (canCash && status == ApplicationStatus.PendingPayment)
            {
                return "pending";
            }

            if (status == ApplicationStatus.Approved ||
                status == ApplicationStatus.Completed ||
                status == ApplicationStatus.ForIssuance ||
                (canEval && (status == ApplicationStatus.ForAccountant || status == ApplicationStatus.ReturnedForOp || status == ApplicationStatus.PendingPayment)) ||
                (canAcc && (hasSoa || hasAccountantHistory || status == ApplicationStatus.PendingPayment || status == ApplicationStatus.ReturnedForEvaluation)) ||
                (canCash && (hasOp || hasCashierHistory)))
            {
                return "history";
            }

            return "activity";
        }

        if (IsAccountantRole(role))
        {
            if (status == ApplicationStatus.ForAccountant || status == ApplicationStatus.ReturnedForOp) return "pending";
            bool hasPassedAccountant = hasSoa ||
                                       hasAccountantHistory ||
                                       (remarks != null && remarks.Contains("Accountant", StringComparison.OrdinalIgnoreCase)) ||
                                       status == ApplicationStatus.PendingPayment ||
                                       status == ApplicationStatus.ForIssuance ||
                                       status == ApplicationStatus.Approved ||
                                       status == ApplicationStatus.Completed ||
                                       status == ApplicationStatus.ReturnedForEvaluation;
            if (hasPassedAccountant) return "history";
            return "activity";
        }

        if (IsCashierRole(role))
        {
            if (status == ApplicationStatus.PendingPayment) return "pending";
            bool hasPassedCashier = hasOp ||
                                    hasCashierHistory ||
                                    (remarks != null && remarks.Contains("Cashier", StringComparison.OrdinalIgnoreCase)) ||
                                    status == ApplicationStatus.ForIssuance ||
                                    status == ApplicationStatus.Completed ||
                                    status == ApplicationStatus.Approved;
            if (hasPassedCashier) return "history";
            return "activity";
        }

        if (IsEvaluatorOrSupervisorRole(role))
        {
            if (status == ApplicationStatus.Submitted || status == ApplicationStatus.Evaluating || status == ApplicationStatus.ReturnedForEvaluation) return "pending";
            if (status == ApplicationStatus.ForAccountant || status == ApplicationStatus.ReturnedForOp || status == ApplicationStatus.PendingPayment || status == ApplicationStatus.Approved || status == ApplicationStatus.Completed) return "history";
            return "activity";
        }

        // Default / Admin
        if (status == ApplicationStatus.Submitted ||
            status == ApplicationStatus.Evaluating ||
            status == ApplicationStatus.ReturnedForEvaluation ||
            status == ApplicationStatus.ForAccountant ||
            status == ApplicationStatus.ReturnedForOp ||
            status == ApplicationStatus.PendingPayment)
        {
            return "pending";
        }
        if (status == ApplicationStatus.Approved || status == ApplicationStatus.Completed)
        {
            return "history";
        }
        return "activity";
    }

    public static bool IsAccountantRole(string? role) =>
        string.Equals(role, SystemRoles.Accountant, StringComparison.OrdinalIgnoreCase);

    public static bool IsCashierRole(string? role) =>
        string.Equals(role, SystemRoles.Cashier, StringComparison.OrdinalIgnoreCase);

    public static bool IsEvaluatorRole(string? role) =>
        string.Equals(role, SystemRoles.Evaluator, StringComparison.OrdinalIgnoreCase);

    public static bool IsSupervisorOrDirectorRole(string? role) =>
        string.Equals(role, SystemRoles.ChiefOfEod, StringComparison.OrdinalIgnoreCase) ||
        string.Equals(role, SystemRoles.RegionalDirector, StringComparison.OrdinalIgnoreCase);

    public static bool IsLegalRole(string? role) =>
        string.Equals(role, SystemRoles.Legal, StringComparison.OrdinalIgnoreCase);

    public static bool IsEvaluatorOrSupervisorRole(string? role) =>
        IsEvaluatorRole(role) || IsSupervisorOrDirectorRole(role);
}
