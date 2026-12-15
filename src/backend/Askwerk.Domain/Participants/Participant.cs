// SPDX-License-Identifier: AGPL-3.0-only
using System.Security.Cryptography;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace Askwerk.Domain.Participants;

/// <summary>
/// A person invited to one survey (AWK-7, W12 C; data-model.md Participant): their address, their personal link's
/// token, and what happened to their invitation. Their response points back to them.
/// </summary>
public sealed partial class Participant
{
    // For EF Core.
    private Participant()
    {
        Email = "";
        Token = "";
        Fields = "{}";
        ReminderLog = "[]";
    }

    /// <summary>Stable id.</summary>
    public Guid Id { get; private set; }

    /// <summary>The organisation; row-level security key.</summary>
    public Guid TenantId { get; private set; }

    /// <summary>The survey.</summary>
    public Guid SurveyId { get; private set; }

    /// <summary>The invitation that added them.</summary>
    public Guid InvitationId { get; private set; }

    /// <summary>Lower case.</summary>
    public string Email { get; private set; }

    /// <summary>For {name}; may be empty.</summary>
    public string? Name { get; private set; }

    /// <summary>Their language, when known.</summary>
    public string? Language { get; private set; }

    /// <summary>The secret in their personal link (/s/{code}?t={token}) and their unsubscribe link.</summary>
    public string Token { get; private set; }

    /// <summary>Added (UTC).</summary>
    public DateTimeOffset CreatedAt { get; private set; }

    /// <summary>The invitation was sent (UTC).</summary>
    public DateTimeOffset? SentAt { get; private set; }

    /// <summary>They opened their link (UTC).</summary>
    public DateTimeOffset? OpenedAt { get; private set; }

    /// <summary>The mail server refused their address (UTC).</summary>
    public DateTimeOffset? BouncedAt { get; private set; }

    /// <summary>Reminders sent.</summary>
    public int Reminders { get; private set; }

    /// <summary>Last reminder (UTC).</summary>
    public DateTimeOffset? RemindedAt { get; private set; }

    /// <summary>Their id in another system (W35); matches them before the email does.</summary>
    public string? ExternalId { get; private set; }

    /// <summary>Further fields as a JSON object of texts (W35), e.g. {"department":"Sales"}; placeholders in messages.</summary>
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

    /// <summary>
    /// A token for their link that came with them (W59), from a file or the API; unique in the survey. Their link uses
    /// it instead of <see cref="Token"/>, which stays for the unsubscribe link.
    /// </summary>
    public string? OwnToken { get; private set; }

    /// <summary>The token in their personal link: their own, else Askwerk's.</summary>
    public string LinkToken => OwnToken ?? Token;

    /// <summary>Whether a text can be a link token (W59): 8 to 100 letters, digits, - and _.</summary>
    /// <param name="token">The token.</param>
    /// <returns>True when it can.</returns>
    public static bool IsOwnToken(string? token) => token is not null && OwnTokenPattern().IsMatch(token);

    [GeneratedRegex("^[A-Za-z0-9_-]{8,100}$")]
    private static partial Regex OwnTokenPattern();

    /// <summary>The contact they came from or were saved as (W35), if any.</summary>
    public Guid? ContactId { get; private set; }

    /// <summary>No more reminders for them (W35), chosen by hand.</summary>
    public bool RemindersOff { get; private set; }

    /// <summary>Why the mail server refused their address (W35): mailbox-full, unknown-address or refused.</summary>
    public string? BounceReason { get; private set; }

    /// <summary>Each reminder sent (W35), as a JSON array of {"at": time, "automatic": bool}, oldest first.</summary>
    public string ReminderLog { get; private set; }

    /// <summary>A new participant with a fresh token.</summary>
    public static Participant Add(Guid id, Guid tenantId, Guid surveyId, Guid invitationId, string email, string? name, string? language, DateTimeOffset now) => new()
    {
        Id = id,
        TenantId = tenantId,
        SurveyId = surveyId,
        InvitationId = invitationId,
        Email = email,
        Name = string.IsNullOrWhiteSpace(name) ? null : name.Trim(),
        Language = string.IsNullOrWhiteSpace(language) ? null : language.Trim().ToLowerInvariant(),
        Token = RandomNumberGenerator.GetString("abcdefghijklmnopqrstuvwxyz0123456789", 32),
        CreatedAt = now,
        ReminderLog = "[]",
    };

    /// <summary>A new participant with their details (W35): External ID, fields, the contact they came from, and their own link token (W59) the caller has checked.</summary>
    public static Participant Add(Guid id, Guid tenantId, Guid surveyId, Guid invitationId, PersonDetails details, Guid? contactId, DateTimeOffset now, string? ownToken = null)
    {
        ArgumentNullException.ThrowIfNull(details);
        var participant = Add(id, tenantId, surveyId, invitationId, details.Email, details.Name, details.Language, now);
        participant.Change(details);
        participant.ContactId = contactId;
        participant.OwnToken = string.IsNullOrWhiteSpace(ownToken) ? null : ownToken.Trim();

        return participant;
    }

    /// <summary>Changes their details (W35); their link stays the same.</summary>
    public void Change(PersonDetails details)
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
    }

    /// <summary>Links them to a contact (W35).</summary>
    public void LinkContact(Guid contactId) => ContactId = contactId;

    /// <summary>Turns reminders for them off or on again (W35).</summary>
    public void SetRemindersOff(bool off) => RemindersOff = off;

    /// <summary>The invitation went out.</summary>
    public void Sent(DateTimeOffset now) => SentAt = now;

    /// <summary>The mail server refused the address, and why (W35); no more emails go there.</summary>
    public void Bounced(DateTimeOffset now, string? reason = null)
    {
        BouncedAt = now;
        BounceReason = reason;
    }

    /// <summary>They opened their link; the first time counts.</summary>
    public void Opened(DateTimeOffset now) => OpenedAt ??= now;

    /// <summary>
    /// Gets whether the person finished an anonymous survey (W65, AWK-113): only that, never which response or when, so
    /// reminders stop without linking the answers to them.
    /// </summary>
    public bool Answered { get; private set; }

    /// <summary>Notes that the person finished an anonymous survey.</summary>
    public void MarkAnswered() => Answered = true;

    /// <summary>A reminder went out: sent by the automatic reminders, or by hand (W35).</summary>
    public void Reminded(DateTimeOffset now, bool automatic = false)
    {
        Reminders++;
        RemindedAt = now;
        ReminderLog = JsonSerializer.Serialize(ReadReminderLog().Append(new SentReminder(now, automatic)), JsonSerializerOptions.Web);
    }

    /// <summary>The reminders sent, oldest first; empty for reminders sent before the log existed.</summary>
    public IReadOnlyList<SentReminder> ReadReminderLog() =>
        string.IsNullOrWhiteSpace(ReminderLog) ? [] : JsonSerializer.Deserialize<List<SentReminder>>(ReminderLog, JsonSerializerOptions.Web) ?? [];
}

/// <summary>One sending to a list (W12 C step 2): when, the deadline, and the reminder.</summary>
public sealed class Invitation
{
    // For EF Core.
    private Invitation()
    {
    }

    /// <summary>Stable id.</summary>
    public Guid Id { get; private set; }

    /// <summary>The organisation; row-level security key.</summary>
    public Guid TenantId { get; private set; }

    /// <summary>The survey.</summary>
    public Guid SurveyId { get; private set; }

    /// <summary>Emails are sent; false makes links only (email not set up).</summary>
    public bool Send { get; private set; }

    /// <summary>When the invitations go out (UTC).</summary>
    public DateTimeOffset SendAt { get; private set; }

    /// <summary>"Answer by", for {deadline}.</summary>
    public DateOnly Deadline { get; private set; }

    /// <summary>When the reminder goes out (UTC); null without one.</summary>
    public DateTimeOffset? RemindAt { get; private set; }

    /// <summary>The address for the links (a verified domain or the system address).</summary>
    public string? Host { get; private set; }

    /// <summary>Who sent it.</summary>
    public Guid CreatedBy { get; private set; }

    /// <summary>Created (UTC).</summary>
    public DateTimeOffset CreatedAt { get; private set; }

    /// <summary>Where the people came from (W35): "import:" and the file's name, "contacts", or empty.</summary>
    public string? Source { get; private set; }

    /// <summary>
    /// A new sending. The reminder goes three days before the deadline, at least a day after sending; without a
    /// deadline the invitation asks for an answer within two weeks.
    /// </summary>
    public static Invitation Create(Guid id, Guid tenantId, Guid surveyId, bool send, DateTimeOffset? sendAt, DateOnly? deadline, bool reminder, string? host, Guid createdBy, DateTimeOffset now, string? source = null)
    {
        var when = sendAt is { } later && later > now ? later : now;
        var by = deadline ?? DateOnly.FromDateTime(when.UtcDateTime.AddDays(14));
        var remind = new DateTimeOffset(by.AddDays(-3).ToDateTime(new TimeOnly(8, 0)), TimeSpan.Zero);

        return new Invitation
        {
            Id = id,
            TenantId = tenantId,
            SurveyId = surveyId,
            Send = send,
            SendAt = when,
            Deadline = by,
            RemindAt = send && reminder ? (remind > when.AddDays(1) ? remind : when.AddDays(1)) : null,
            Host = host,
            CreatedBy = createdBy,
            CreatedAt = now,
            Source = string.IsNullOrWhiteSpace(source) ? null : source.Trim()[..Math.Min(source.Trim().Length, 300)],
        };
    }
}

/// <summary>A reminder sent to a person (W35).</summary>
/// <param name="At">When (UTC).</param>
/// <param name="Automatic">Sent by the automatic reminders rather than by hand.</param>
public sealed record SentReminder(DateTimeOffset At, bool Automatic);

/// <summary>An address that asked for no more invitations from the organisation (W12 note b).</summary>
public sealed class Unsubscribe
{
    // For EF Core.
    private Unsubscribe()
    {
        Email = "";
    }

    /// <summary>Stable id.</summary>
    public Guid Id { get; private set; }

    /// <summary>The organisation; row-level security key.</summary>
    public Guid TenantId { get; private set; }

    /// <summary>Lower case.</summary>
    public string Email { get; private set; }

    /// <summary>When (UTC).</summary>
    public DateTimeOffset CreatedAt { get; private set; }

    /// <summary>Records the wish.</summary>
    public static Unsubscribe Create(Guid id, Guid tenantId, string email, DateTimeOffset now) => new() { Id = id, TenantId = tenantId, Email = email, CreatedAt = now };
}
