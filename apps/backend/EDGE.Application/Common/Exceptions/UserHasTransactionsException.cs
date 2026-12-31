using System;
using System.Collections.Generic;
using System.Linq;

namespace EDGE.Application.Common.Exceptions;

/// <summary>
/// Thrown when an attempt is made to delete a user account that has existing
/// client or internal operational transactions.
/// </summary>
public class UserHasTransactionsException : InvalidOperationException
{
    public IReadOnlyList<string> Categories { get; }

    public UserHasTransactionsException(IReadOnlyList<string> categories)
        : base(BuildMessage(categories))
    {
        Categories = categories ?? Array.Empty<string>();
    }

    private static string BuildMessage(IReadOnlyList<string>? categories)
    {
        var nonEmpty = categories?
            .Where(c => !string.IsNullOrWhiteSpace(c))
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToList();

        if (nonEmpty == null || nonEmpty.Count == 0)
        {
            return "This account cannot be deleted because it has existing transactions. You can change their password instead if they have sign-in issues.";
        }

        return $"This account cannot be deleted because it has existing transactions ({string.Join(", ", nonEmpty)}). You can change their password instead if they have sign-in issues.";
    }
}
