// SPDX-License-Identifier: AGPL-3.0-only
namespace Askwerk.Domain.Participants;

/// <summary>
/// Who a person from another system is (AWK-127): their External ID within their External Customer ID. Lead systems
/// number people per customer, so the same External ID under two customer numbers is two people.
/// </summary>
public static class PersonKey
{
    /// <summary>
    /// The one row that is this person: the same External ID and customer number; else, when one side has no customer
    /// number, the only row with that External ID that fits.
    /// </summary>
    /// <typeparam name="T">The rows' type.</typeparam>
    /// <param name="rows">Where to look.</param>
    /// <param name="externalId">The person's External ID; null finds nobody.</param>
    /// <param name="customerId">The person's External Customer ID, if any.</param>
    /// <param name="external">A row's External ID.</param>
    /// <param name="customer">A row's External Customer ID.</param>
    /// <returns>The row, or null.</returns>
    public static T? Find<T>(IEnumerable<T> rows, string? externalId, string? customerId, Func<T, string?> external, Func<T, string?> customer)
        where T : class
    {
        ArgumentNullException.ThrowIfNull(external);
        ArgumentNullException.ThrowIfNull(customer);
        var id = Clean(externalId);

        if (id is null)
        {
            return null;
        }

        var number = Clean(customerId);
        var same = rows.Where(row => Clean(external(row)) == id).ToList();

        if (same.Find(row => Clean(customer(row)) == number) is { } exact)
        {
            return exact;
        }

        var fitting = number is null ? same : [.. same.Where(row => Clean(customer(row)) is null)];

        return fitting.Count == 1 ? fitting[0] : null;
    }

    /// <summary>A key that tells people apart in a set: the customer number and the External ID.</summary>
    /// <param name="externalId">The External ID.</param>
    /// <param name="customerId">The External Customer ID.</param>
    /// <returns>The key, or null without an External ID.</returns>
    public static string? Of(string? externalId, string? customerId) =>
        Clean(externalId) is { } id ? $"{Clean(customerId)}\u001f{id}" : null;

    private static string? Clean(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();
}
