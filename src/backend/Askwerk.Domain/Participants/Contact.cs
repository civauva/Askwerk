// SPDX-License-Identifier: AGPL-3.0-only
using System.Text.Json;

namespace Askwerk.Domain.Participants;

/// <summary>
/// A person in the organisation's address book (W35): invited to many surveys with the same fields. The External ID
/// links them to another system (CRM, HR) and wins over the email when people are matched.
/// </summary>
public sealed class Contact
{
    // For EF Core.
    private Contact()
    {
        Email = "";
        Fields = "{}";
        Groups = [];
    }

    /// <summary>Stable id.</summary>
    public Guid Id { get; private set; }

    /// <summary>The organisation; row-level security key.</summary>
    public Guid TenantId { get; private set; }

    /// <summary>Lower case; unique in the organisation.</summary>
    public string Email { get; private set; }

    /// <summary>For {name}.</summary>
    public string? Name { get; private set; }

    /// <summary>Their language, e.g. de.</summary>
    public string? Language { get; private set; }

    /// <summary>Their id in another system; unique in the organisation when set.</summary>
    public string? ExternalId { get; private set; }

    /// <summary>Further fields as a JSON object of texts, e.g. {"department":"Sales"}; placeholders in messages.</summary>
    public string Fields { get; private set; }

    /// <summary>First name (W59).</summary>
    public string? FirstName { get; private set; }

    /// <summary>Last name (W59).</summary>
    public string? LastName { get; private set; }

    /// <summary>Birthdate (W59).</summary>
    public DateOnly? Birthdate { get; private set; }

    /// <summary>Street and number (W59).</summary>
    public string? Street { get; private set; }

    /// <summary>ZIP code (W59).</summary>
    public string? Zip { get; private set; }

    /// <summary>City (W59).</summary>
    public string? City { get; private set; }

    /// <summary>The External Customer ID (W59): the customer they belong to in another system.</summary>
    public string? CustomerId { get; private set; }

    /// <summary>What is known about them, as details.</summary>
    public PersonDetails Details() => new(Email, null, Language, ExternalId, PersonDetails.ReadFields(Fields), FirstName, LastName, Birthdate, Street, Zip, City, CustomerId);

    /// <summary>The groups they are in.</summary>
    public string[] Groups { get; private set; }

    /// <summary>Created (UTC).</summary>
    public DateTimeOffset CreatedAt { get; private set; }

    /// <summary>Last change (UTC).</summary>
    public DateTimeOffset UpdatedAt { get; private set; }

    /// <summary>A new contact.</summary>
    public static Contact Create(Guid id, Guid tenantId, PersonDetails details, IEnumerable<string>? groups, DateTimeOffset now)
    {
        ArgumentNullException.ThrowIfNull(details);
        var contact = new Contact { Id = id, TenantId = tenantId, CreatedAt = now };
        contact.Change(details, now);
        contact.Groups = [.. (groups ?? []).Select(group => group.Trim()).Where(group => group.Length > 0).Distinct(StringComparer.Ordinal)];

        return contact;
    }

    /// <summary>Changes the details; empty texts clear them.</summary>
    public void Change(PersonDetails details, DateTimeOffset now)
    {
        ArgumentNullException.ThrowIfNull(details);
        Email = details.Email;
        Name = details.Name;
        Language = details.Language;
        ExternalId = details.ExternalId;
        Fields = details.FieldsJson;
        FirstName = details.FirstName;
        LastName = details.LastName;
        Birthdate = details.Birthdate;
        Street = details.Street;
        Zip = details.Zip;
        City = details.City;
        CustomerId = details.CustomerId;
        UpdatedAt = now;
    }

    /// <summary>Adds the details given, keeping what is not given (an import that knows less).</summary>
    public void Merge(PersonDetails details, DateTimeOffset now)
    {
        ArgumentNullException.ThrowIfNull(details);
        var fields = PersonDetails.ReadFields(Fields);

        foreach (var (key, value) in details.Fields)
        {
            fields[key] = value;
        }

        Change(details.Or(Details(), fields), now);
    }

    /// <summary>Sets their groups.</summary>
    public void SetGroups(IEnumerable<string> groups, DateTimeOffset now)
    {
        Groups = [.. groups.Select(group => group.Trim()).Where(group => group.Length > 0).Distinct(StringComparer.Ordinal)];
        UpdatedAt = now;
    }

    /// <summary>Puts them into groups as well.</summary>
    public void Join(IEnumerable<string> groups, DateTimeOffset now)
    {
        Groups = [.. Groups.Concat(groups.Select(group => group.Trim()).Where(group => group.Length > 0)).Distinct(StringComparer.Ordinal)];
        UpdatedAt = now;
    }
}

/// <summary>
/// What is known about a person (W35, W59): address, first and last name, birthdate, postal address, language, External
/// Person ID, External Customer ID and further fields, cleaned up. The name is first and last name together; a name
/// given alone (as before W59) is split at its last space.
/// </summary>
public sealed record PersonDetails
{
    /// <summary>Cleans the details: the email lower case, empty texts null, the language two letters, field keys lower case with underscores.</summary>
    public PersonDetails(string email, string? name, string? language, string? externalId, IReadOnlyDictionary<string, string>? fields, string? firstName = null, string? lastName = null, DateOnly? birthdate = null, string? street = null, string? zip = null, string? city = null, string? customerId = null)
    {
        ArgumentNullException.ThrowIfNull(email);
        Email = email.Trim().ToLowerInvariant();
        (FirstName, LastName) = Clean(firstName, 100) is null && Clean(lastName, 100) is null ? SplitName(name) : (Clean(firstName, 100), Clean(lastName, 100));
        Name = FirstName is null && LastName is null ? null : string.Join(' ', new[] { FirstName, LastName }.OfType<string>());
        Language = Clean(language, 16)?.ToLowerInvariant();
        ExternalId = Clean(externalId, 200);
        Birthdate = birthdate;
        Street = Clean(street, 200);
        Zip = Clean(zip, 20);
        City = Clean(city, 100);
        CustomerId = Clean(customerId, 200);
        Fields = (fields ?? new Dictionary<string, string>())
            .Select(field => (Key: FieldKey(field.Key), Value: Clean(field.Value, 1000)))
            .Where(field => field.Key.Length > 0 && field.Value is not null)
            .GroupBy(field => field.Key, StringComparer.Ordinal)
            .ToDictionary(group => group.Key, group => group.Last().Value!, StringComparer.Ordinal);
    }

    /// <summary>Lower case.</summary>
    public string Email { get; }

    /// <summary>First and last name together, for {name}.</summary>
    public string? Name { get; }

    /// <summary>For {first_name}.</summary>
    public string? FirstName { get; }

    /// <summary>For {last_name}.</summary>
    public string? LastName { get; }

    /// <summary>Their birthdate (W59).</summary>
    public DateOnly? Birthdate { get; }

    /// <summary>Street and number (W59).</summary>
    public string? Street { get; }

    /// <summary>ZIP code (W59).</summary>
    public string? Zip { get; }

    /// <summary>City (W59).</summary>
    public string? City { get; }

    /// <summary>E.g. de.</summary>
    public string? Language { get; }

    /// <summary>Their id in another system: the External Person ID.</summary>
    public string? ExternalId { get; }

    /// <summary>The External Customer ID (W59): the customer they belong to in another system.</summary>
    public string? CustomerId { get; }

    /// <summary>Further fields.</summary>
    public IReadOnlyDictionary<string, string> Fields { get; }

    /// <summary>The fields as stored.</summary>
    public string FieldsJson => JsonSerializer.Serialize(Fields);

    /// <summary>Both first and last name are there (W59): a participant needs them.</summary>
    public bool HasNames => FirstName is not null && LastName is not null;

    /// <summary>These details, with what they do not give taken from what was known.</summary>
    /// <param name="known">The details known so far.</param>
    /// <param name="fields">The fields to keep.</param>
    /// <returns>The details together.</returns>
    public PersonDetails Or(PersonDetails known, IReadOnlyDictionary<string, string> fields)
    {
        ArgumentNullException.ThrowIfNull(known);

        return new PersonDetails(Email, null, Language ?? known.Language, ExternalId ?? known.ExternalId, fields, FirstName ?? known.FirstName, LastName ?? known.LastName, Birthdate ?? known.Birthdate, Street ?? known.Street, Zip ?? known.Zip, City ?? known.City, CustomerId ?? known.CustomerId);
    }

    /// <summary>A whole name as first and last name: split at the last space; one word is a first name.</summary>
    /// <param name="name">The name.</param>
    /// <returns>First and last name.</returns>
    public static (string? First, string? Last) SplitName(string? name)
    {
        var whole = Clean(name, 200);

        if (whole is null)
        {
            return (null, null);
        }

        var space = whole.LastIndexOf(' ');

        return space < 0 ? (whole[..Math.Min(whole.Length, 100)], null) : (Clean(whole[..space], 100), Clean(whole[(space + 1)..], 100));
    }

    /// <summary>
    /// A birthdate as people write it (W59): 1986-03-14, 14.03.1986, 14/03/1986, or an Excel date number; null when it
    /// cannot be read or is not a plausible birthdate.
    /// </summary>
    /// <param name="text">The text.</param>
    /// <returns>The date, or null.</returns>
    public static DateOnly? ReadDate(string? text)
    {
        var value = text?.Trim();

        if (string.IsNullOrEmpty(value))
        {
            return null;
        }

        DateOnly? date = DateOnly.TryParseExact(value, ["yyyy-MM-dd", "d.M.yyyy", "dd.MM.yyyy", "d/M/yyyy", "dd/MM/yyyy", "yyyy-MM-ddTHH:mm:ss", "yyyy-MM-ddTHH:mm:ssZ"], System.Globalization.CultureInfo.InvariantCulture, System.Globalization.DateTimeStyles.None, out var parsed)
            ? parsed
            : int.TryParse(value, System.Globalization.NumberStyles.None, System.Globalization.CultureInfo.InvariantCulture, out var serial) && serial is > 1 and < 80000
                ? DateOnly.FromDateTime(new DateTime(1899, 12, 30).AddDays(serial))
                : null;

        return date is { Year: >= 1900 and <= 2100 } ? date : null;
    }

    /// <summary>A field's key as placeholders use it: "Customer no." becomes customer_no.</summary>
    public static string FieldKey(string name)
    {
        ArgumentNullException.ThrowIfNull(name);
        var key = new string([.. name.Trim().ToLowerInvariant().Select(character => char.IsLetterOrDigit(character) ? character : '_')]);

        while (key.Contains("__", StringComparison.Ordinal))
        {
            key = key.Replace("__", "_", StringComparison.Ordinal);
        }

        return key.Trim('_');
    }

    /// <summary>Stored fields as a dictionary.</summary>
    public static Dictionary<string, string> ReadFields(string? json) =>
        string.IsNullOrWhiteSpace(json) ? new Dictionary<string, string>(StringComparer.Ordinal) : new Dictionary<string, string>(JsonSerializer.Deserialize<Dictionary<string, string>>(json) ?? [], StringComparer.Ordinal);

    private static string? Clean(string? text, int max) => string.IsNullOrWhiteSpace(text) ? null : text.Trim()[..Math.Min(text.Trim().Length, max)];
}
