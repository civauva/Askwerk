// SPDX-License-Identifier: AGPL-3.0-only
using System.Security.Cryptography;
using System.Text;
using Askwerk.Domain.Identity;

namespace Askwerk.Domain.Integrations;

/// <summary>
/// A bridge (W50, AWK-106): a small program in an organisation's network that writes answers into a lead system's
/// database. It talks to Askwerk only through the Public API, with a key made when it was paired; it keeps the database
/// passwords and reports only table and column names. Askwerk knows nothing of the lead system but these names.
/// </summary>
public sealed class Bridge
{
    /// <summary>Most bridges per organisation.</summary>
    public const int MaxPerOrganisation = 10;

    /// <summary>A bridge not seen for this long shows as not seen.</summary>
    public static readonly TimeSpan SeenWithin = TimeSpan.FromMinutes(3);

    // For EF Core.
    private Bridge()
    {
        Name = "";
        Report = "{}";
    }

    /// <summary>Gets the id.</summary>
    public Guid Id { get; private set; }

    /// <summary>Gets the organisation; row-level security key.</summary>
    public Guid TenantId { get; private set; }

    /// <summary>Gets what the organisation calls it, e.g. Head office.</summary>
    public string Name { get; private set; }

    /// <summary>Gets the API key the bridge calls with.</summary>
    public Guid ApiKeyId { get; private set; }

    /// <summary>Gets the bridge program's version.</summary>
    public string? Version { get; private set; }

    /// <summary>Gets when the bridge last called (UTC).</summary>
    public DateTimeOffset? LastSeenAt { get; private set; }

    /// <summary>Gets what the bridge reaches, as it reported: its connections with their tables and columns (JSON).</summary>
    public string Report { get; private set; }

    /// <summary>Gets when the bridge last reported its tables (UTC).</summary>
    public DateTimeOffset? ReportedAt { get; private set; }

    /// <summary>Gets who paired it.</summary>
    public Guid CreatedBy { get; private set; }

    /// <summary>Gets when it was paired (UTC).</summary>
    public DateTimeOffset CreatedAt { get; private set; }

    /// <summary>Pairs a bridge.</summary>
    /// <param name="id">New id.</param>
    /// <param name="tenantId">The organisation.</param>
    /// <param name="name">What it is called.</param>
    /// <param name="apiKeyId">Its key.</param>
    /// <param name="version">The program's version.</param>
    /// <param name="createdBy">Who pairs it.</param>
    /// <param name="now">Now.</param>
    /// <returns>The bridge.</returns>
    public static Bridge Pair(Guid id, Guid tenantId, string name, Guid apiKeyId, string? version, Guid createdBy, DateTimeOffset now)
    {
        var bridge = new Bridge { Id = id, TenantId = tenantId, ApiKeyId = apiKeyId, Version = version, CreatedBy = createdBy, CreatedAt = now, LastSeenAt = now };
        bridge.Rename(name);

        return bridge;
    }

    /// <summary>Renames it.</summary>
    /// <param name="name">The name.</param>
    public void Rename(string name)
    {
        if (string.IsNullOrWhiteSpace(name))
        {
            throw new DomainValidationException("name", "name-required");
        }

        Name = name.Trim().Length > 100 ? throw new DomainValidationException("name", "name-too-long") : name.Trim();
    }

    /// <summary>Notes a call.</summary>
    /// <param name="version">The program's version.</param>
    /// <param name="now">Now.</param>
    public void Seen(string? version, DateTimeOffset now)
    {
        LastSeenAt = now;
        Version = string.IsNullOrWhiteSpace(version) ? Version : version.Trim()[..Math.Min(version.Trim().Length, 40)];
    }

    /// <summary>Keeps what the bridge reaches.</summary>
    /// <param name="report">Connections, tables and columns (JSON).</param>
    /// <param name="now">Now.</param>
    public void Reported(string report, DateTimeOffset now)
    {
        Report = report;
        ReportedAt = now;
        LastSeenAt = now;
    }
}

/// <summary>
/// A bridge waiting to be paired (W50): it showed a one-time code and polls with its own secret until someone types
/// the code in Askwerk. The code works once and for fifteen minutes. Not tied to an organisation until then.
/// </summary>
public sealed class BridgePairing
{
    /// <summary>How long a code works.</summary>
    public static readonly TimeSpan Lifetime = TimeSpan.FromMinutes(15);

    // Letters and digits that cannot be mistaken for each other.
    private const string Alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

    // For EF Core.
    private BridgePairing()
    {
        Code = "";
        SecretHash = "";
    }

    /// <summary>Gets the id.</summary>
    public Guid Id { get; private set; }

    /// <summary>Gets the code the bridge shows, without its dash, e.g. K7Q4WX9P.</summary>
    public string Code { get; private set; }

    /// <summary>Gets the SHA-256 of the secret the bridge polls with.</summary>
    public string SecretHash { get; private set; }

    /// <summary>Gets the program's version.</summary>
    public string? Version { get; private set; }

    /// <summary>Gets when the code was made (UTC).</summary>
    public DateTimeOffset CreatedAt { get; private set; }

    /// <summary>Gets the organisation it was paired with.</summary>
    public Guid? TenantId { get; private set; }

    /// <summary>Gets the bridge it became.</summary>
    public Guid? BridgeId { get; private set; }

    /// <summary>Gets the key's secret, encrypted, until the bridge has fetched it once.</summary>
    public string? KeySecret { get; private set; }

    /// <summary>Gets when the bridge fetched its key (UTC).</summary>
    public DateTimeOffset? FetchedAt { get; private set; }

    /// <summary>Starts a pairing.</summary>
    /// <param name="id">New id.</param>
    /// <param name="version">The program's version.</param>
    /// <param name="now">Now.</param>
    /// <returns>The pairing and the secret the bridge polls with (shown once).</returns>
    public static (BridgePairing Pairing, string Secret) Start(Guid id, string? version, DateTimeOffset now)
    {
        var code = string.Concat(RandomNumberGenerator.GetItems(Alphabet.AsSpan(), 8));
        var secret = "awp_" + Convert.ToBase64String(RandomNumberGenerator.GetBytes(32)).TrimEnd('=').Replace('+', '-').Replace('/', '_');

        return (new BridgePairing { Id = id, Code = code, SecretHash = Hash(secret), Version = version?.Trim()[..Math.Min(version.Trim().Length, 40)], CreatedAt = now }, secret);
    }

    /// <summary>The code as the bridge shows it, e.g. K7Q-4WX-9P.</summary>
    public string Shown => $"{Code[..3]}-{Code[3..6]}-{Code[6..]}";

    /// <summary>A typed code in its stored form: upper case, no dashes or spaces.</summary>
    /// <param name="typed">What someone typed.</param>
    /// <returns>The code.</returns>
    public static string Normalize(string? typed) =>
        new((typed ?? "").ToUpperInvariant().Where(character => char.IsAsciiLetterOrDigit(character)).ToArray());

    /// <summary>The SHA-256 of a secret, lower-case hex.</summary>
    /// <param name="secret">The secret.</param>
    /// <returns>The hash.</returns>
    public static string Hash(string secret) => Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(secret)));

    /// <summary>Whether the code still works.</summary>
    /// <param name="now">Now.</param>
    /// <returns>True while not paired and within its lifetime.</returns>
    public bool Open(DateTimeOffset now) => TenantId is null && now - CreatedAt < Lifetime;

    /// <summary>Pairs it with a bridge of an organisation; the key's secret waits for the bridge.</summary>
    /// <param name="tenantId">The organisation.</param>
    /// <param name="bridgeId">The new bridge.</param>
    /// <param name="protectedKeySecret">The key's secret, encrypted.</param>
    public void Paired(Guid tenantId, Guid bridgeId, string protectedKeySecret)
    {
        TenantId = tenantId;
        BridgeId = bridgeId;
        KeySecret = protectedKeySecret;
    }

    /// <summary>The bridge fetched its key: it is not kept any longer.</summary>
    /// <param name="now">Now.</param>
    public void Fetched(DateTimeOffset now)
    {
        KeySecret = null;
        FetchedAt = now;
    }
}

/// <summary>
/// What a bridge writes, and where (W50, W51): its steps (JSON, checked by the recipes library), for some surveys. Each
/// save is a new version, kept for the diff and the way back; every change, pausing too, a new revision. Where it stands
/// per survey is kept here, so Askwerk shows it.
/// </summary>
public sealed class BridgeMapping
{
    /// <summary>Most mappings per bridge.</summary>
    public const int MaxPerBridge = 20;

    // For EF Core.
    private BridgeMapping()
    {
        Name = "";
        Recipe = "";
        Connection = "";
        Settings = "{}";
        SurveyIds = [];
        Positions = "{}";
    }

    /// <summary>Gets the id.</summary>
    public Guid Id { get; private set; }

    /// <summary>Gets the organisation; row-level security key.</summary>
    public Guid TenantId { get; private set; }

    /// <summary>Gets the bridge.</summary>
    public Guid BridgeId { get; private set; }

    /// <summary>Gets what the organisation calls it, e.g. Answers into the CRM.</summary>
    public string Name { get; private set; }

    /// <summary>Gets the start it came from: one-table, head-rows, crm, wide, files or own.</summary>
    public string Recipe { get; private set; }

    /// <summary>Gets the bridge's connection it writes to, by the name the bridge gave it; empty for files only.</summary>
    public string Connection { get; private set; }

    /// <summary>Gets the steps (JSON).</summary>
    public string Settings { get; private set; }

    /// <summary>Gets the surveys whose answers it writes.</summary>
    public Guid[] SurveyIds { get; private set; }

    /// <summary>Gets the revision: every change counts it up.</summary>
    public int Revision { get; private set; }

    /// <summary>Gets the saved version: every save counts it up.</summary>
    public int Version { get; private set; }

    /// <summary>Gets when the skipped and failed responses were asked to be written again, until the bridge did.</summary>
    public DateTimeOffset? ReplayRequestedAt { get; private set; }

    /// <summary>Gets where it stands per survey: the last change sequence written (JSON object).</summary>
    public string Positions { get; private set; }

    /// <summary>Gets when it was paused; null while it runs.</summary>
    public DateTimeOffset? PausedAt { get; private set; }

    /// <summary>Gets when a test was asked for and not yet run (UTC).</summary>
    public DateTimeOffset? TestRequestedAt { get; private set; }

    /// <summary>Gets when it last ran (UTC).</summary>
    public DateTimeOffset? LastRunAt { get; private set; }

    /// <summary>Gets when Run now was pressed and the bridge has not run yet (W62, AWK-111).</summary>
    public DateTimeOffset? RunRequestedAt { get; private set; }

    /// <summary>Gets when it last ran for real, not as a test (UTC); the schedule counts from there.</summary>
    public DateTimeOffset? LastRealRunAt { get; private set; }

    /// <summary>Gets how the last run went: ok, nothing, warning or failed.</summary>
    public string? LastStatus { get; private set; }

    /// <summary>Gets what the last run did.</summary>
    public string? LastMessage { get; private set; }

    /// <summary>Gets who made it.</summary>
    public Guid CreatedBy { get; private set; }

    /// <summary>Gets when it was made (UTC).</summary>
    public DateTimeOffset CreatedAt { get; private set; }

    /// <summary>Makes a mapping.</summary>
    /// <param name="id">New id.</param>
    /// <param name="bridge">The bridge.</param>
    /// <param name="name">Name.</param>
    /// <param name="recipe">one-table or head-rows.</param>
    /// <param name="connection">The bridge's connection.</param>
    /// <param name="settings">Tables and columns (JSON), already checked.</param>
    /// <param name="surveyIds">The surveys; at least one.</param>
    /// <param name="createdBy">Who makes it.</param>
    /// <param name="now">Now.</param>
    /// <returns>The mapping.</returns>
    public static BridgeMapping Create(Guid id, Bridge bridge, string name, string recipe, string connection, string settings, IReadOnlyCollection<Guid> surveyIds, Guid createdBy, DateTimeOffset now)
    {
        ArgumentNullException.ThrowIfNull(bridge);
        var mapping = new BridgeMapping { Id = id, TenantId = bridge.TenantId, BridgeId = bridge.Id, CreatedBy = createdBy, CreatedAt = now };
        mapping.Change(name, recipe, connection, settings, surveyIds);

        return mapping;
    }

    /// <summary>Changes it; a new version. Where it stands is kept, so nothing is written twice.</summary>
    /// <param name="name">Name.</param>
    /// <param name="recipe">Recipe.</param>
    /// <param name="connection">Connection.</param>
    /// <param name="settings">Tables and columns (JSON), already checked.</param>
    /// <param name="surveyIds">Surveys.</param>
    public void Change(string name, string recipe, string connection, string settings, IReadOnlyCollection<Guid> surveyIds)
    {
        ArgumentNullException.ThrowIfNull(surveyIds);

        if (string.IsNullOrWhiteSpace(name))
        {
            throw new DomainValidationException("name", "name-required");
        }

        if (surveyIds.Count == 0)
        {
            throw new DomainValidationException("surveyIds", "surveys-required");
        }

        Name = name.Trim()[..Math.Min(name.Trim().Length, 100)];
        Recipe = recipe;
        Connection = (connection ?? "").Trim();
        Settings = settings;
        SurveyIds = [.. surveyIds.Distinct()];
        Revision++;
        Version++;
    }

    /// <summary>Pauses it, or lets it run again.</summary>
    /// <param name="paused">Whether it is paused.</param>
    /// <param name="now">Now.</param>
    public void Pause(bool paused, DateTimeOffset now)
    {
        PausedAt = paused ? PausedAt ?? now : null;
        Revision++;
    }

    /// <summary>Asks the bridge for a test (a dry run, rolled back).</summary>
    /// <param name="now">Now.</param>
    public void RequestTest(DateTimeOffset now) => TestRequestedAt = now;

    /// <summary>Asks the bridge for a run now (Fetch people, W62, AWK-111).</summary>
    /// <param name="now">Now.</param>
    public void RequestRun(DateTimeOffset now) => RunRequestedAt = now;

    /// <summary>Asks the bridge to write the skipped and failed responses again, after a fix.</summary>
    /// <param name="now">Now.</param>
    public void RequestReplay(DateTimeOffset now) => ReplayRequestedAt = now;

    /// <summary>Records what the bridge did.</summary>
    /// <param name="status">ok, nothing, warning or failed.</param>
    /// <param name="message">What it did.</param>
    /// <param name="positions">Where it stands now (JSON), for a real run.</param>
    /// <param name="test">Whether it was the test asked for.</param>
    /// <param name="now">Now.</param>
    /// <param name="replay">Whether it wrote the skipped and failed again, as asked.</param>
    public void Ran(string status, string message, string? positions, bool test, DateTimeOffset now, bool replay = false)
    {
        ArgumentNullException.ThrowIfNull(message);
        LastRunAt = now;
        LastStatus = status;
        LastMessage = message.Length > 500 ? message[..500] : message;

        if (positions is not null)
        {
            Positions = positions;
        }

        if (test)
        {
            TestRequestedAt = null;
        }
        else
        {
            RunRequestedAt = null;
            LastRealRunAt = now;
        }

        if (replay)
        {
            ReplayRequestedAt = null;
        }
    }
}

/// <summary>One run of a bridge mapping, for its activity.</summary>
public sealed class BridgeRun
{
    /// <summary>Runs kept per mapping.</summary>
    public const int Kept = 50;

    // For EF Core.
    private BridgeRun()
    {
        Status = "";
        Message = "";
    }

    /// <summary>Gets the id.</summary>
    public Guid Id { get; private set; }

    /// <summary>Gets the organisation; row-level security key.</summary>
    public Guid TenantId { get; private set; }

    /// <summary>Gets the mapping.</summary>
    public Guid MappingId { get; private set; }

    /// <summary>Gets when it ran (UTC).</summary>
    public DateTimeOffset At { get; private set; }

    /// <summary>Gets how it went.</summary>
    public string Status { get; private set; }

    /// <summary>Gets whether it was a test.</summary>
    public bool Test { get; private set; }

    /// <summary>Gets the responses written.</summary>
    public int Written { get; private set; }

    /// <summary>Gets the responses skipped or failed.</summary>
    public int Failed { get; private set; }

    /// <summary>Gets what it did.</summary>
    public string Message { get; private set; }

    /// <summary>Gets the mapping's version it ran.</summary>
    public int Version { get; private set; }

    /// <summary>Gets what a Fetch people run counted, as JSON (W62, AWK-111); null for other runs.</summary>
    public string? People { get; private set; }

    /// <summary>Records a run.</summary>
    /// <param name="id">New id.</param>
    /// <param name="mapping">The mapping.</param>
    /// <param name="status">ok, nothing, warning or failed.</param>
    /// <param name="test">A test.</param>
    /// <param name="written">Responses written.</param>
    /// <param name="failed">Responses that failed.</param>
    /// <param name="message">What it did.</param>
    /// <param name="now">Now.</param>
    /// <param name="version">The mapping's version it ran.</param>
    /// <param name="people">What a Fetch people run counted, as JSON.</param>
    /// <returns>The run.</returns>
    public static BridgeRun Record(Guid id, BridgeMapping mapping, string status, bool test, int written, int failed, string message, DateTimeOffset now, int version = 0, string? people = null)
    {
        ArgumentNullException.ThrowIfNull(mapping);
        ArgumentNullException.ThrowIfNull(message);

        return new BridgeRun { Id = id, TenantId = mapping.TenantId, MappingId = mapping.Id, At = now, Status = status, Test = test, Written = written, Failed = failed, Message = message.Length > 1000 ? message[..1000] : message, Version = version, People = people };
    }
}

/// <summary>A saved version of a bridge mapping (W51, AWK-107), for the diff and the way back.</summary>
public sealed class BridgeMappingVersion
{
    /// <summary>Versions kept per mapping.</summary>
    public const int Kept = 50;

    // For EF Core.
    private BridgeMappingVersion()
    {
        Name = "";
        Connection = "";
        Settings = "{}";
        SurveyIds = [];
        Note = "";
    }

    /// <summary>Gets the id.</summary>
    public Guid Id { get; private set; }

    /// <summary>Gets the organisation; row-level security key.</summary>
    public Guid TenantId { get; private set; }

    /// <summary>Gets the mapping.</summary>
    public Guid MappingId { get; private set; }

    /// <summary>Gets the version's number, from 1.</summary>
    public int Number { get; private set; }

    /// <summary>Gets the mapping's name then.</summary>
    public string Name { get; private set; }

    /// <summary>Gets the connection then.</summary>
    public string Connection { get; private set; }

    /// <summary>Gets the steps then (JSON).</summary>
    public string Settings { get; private set; }

    /// <summary>Gets the surveys then.</summary>
    public Guid[] SurveyIds { get; private set; }

    /// <summary>Gets what it says about itself: "from the recipe CRM style", "back to v2", or nothing.</summary>
    public string Note { get; private set; }

    /// <summary>Gets who saved it.</summary>
    public Guid SavedBy { get; private set; }

    /// <summary>Gets when (UTC).</summary>
    public DateTimeOffset SavedAt { get; private set; }

    /// <summary>Keeps the mapping as it is now.</summary>
    /// <param name="id">New id.</param>
    /// <param name="mapping">The mapping, just saved.</param>
    /// <param name="note">What it says about itself.</param>
    /// <param name="savedBy">Who saved it.</param>
    /// <param name="now">Now.</param>
    /// <returns>The version.</returns>
    public static BridgeMappingVersion Of(Guid id, BridgeMapping mapping, string? note, Guid savedBy, DateTimeOffset now)
    {
        ArgumentNullException.ThrowIfNull(mapping);

        return new BridgeMappingVersion
        {
            Id = id,
            TenantId = mapping.TenantId,
            MappingId = mapping.Id,
            Number = mapping.Version,
            Name = mapping.Name,
            Connection = mapping.Connection,
            Settings = mapping.Settings,
            SurveyIds = [.. mapping.SurveyIds],
            Note = (note ?? "").Trim()[..Math.Min((note ?? "").Trim().Length, 200)],
            SavedBy = savedBy,
            SavedAt = now,
        };
    }
}

/// <summary>
/// What a bridge mapping did with one response (W51, AWK-107): written, skipped or failed, with the reason, and the keys
/// of the rows it created, so a changed response replaces exactly those. Only the latest state per response is kept.
/// </summary>
public sealed class BridgeWrite
{
    // For EF Core.
    private BridgeWrite()
    {
        Status = "";
        Keys = "{}";
    }

    /// <summary>Gets the id.</summary>
    public Guid Id { get; private set; }

    /// <summary>Gets the organisation; row-level security key.</summary>
    public Guid TenantId { get; private set; }

    /// <summary>Gets the mapping.</summary>
    public Guid MappingId { get; private set; }

    /// <summary>Gets the response.</summary>
    public Guid ResponseId { get; private set; }

    /// <summary>Gets its survey.</summary>
    public Guid SurveyId { get; private set; }

    /// <summary>Gets written, skipped or failed.</summary>
    public string Status { get; private set; }

    /// <summary>Gets why, when skipped or failed.</summary>
    public string? Message { get; private set; }

    /// <summary>Gets the rows written.</summary>
    public int Rows { get; private set; }

    /// <summary>Gets the keys of the rows created, per step (JSON).</summary>
    public string Keys { get; private set; }

    /// <summary>Gets the mapping's version that wrote it.</summary>
    public int Version { get; private set; }

    /// <summary>Gets when (UTC).</summary>
    public DateTimeOffset At { get; private set; }

    /// <summary>Records what happened to a response for the first time.</summary>
    /// <param name="id">New id.</param>
    /// <param name="mapping">The mapping.</param>
    /// <param name="responseId">The response.</param>
    /// <param name="surveyId">Its survey.</param>
    /// <returns>The record, to be filled with <see cref="Record"/>.</returns>
    public static BridgeWrite For(Guid id, BridgeMapping mapping, Guid responseId, Guid surveyId)
    {
        ArgumentNullException.ThrowIfNull(mapping);

        return new BridgeWrite { Id = id, TenantId = mapping.TenantId, MappingId = mapping.Id, ResponseId = responseId, SurveyId = surveyId };
    }

    /// <summary>Records what happened this time.</summary>
    /// <param name="status">written, skipped or failed.</param>
    /// <param name="message">Why.</param>
    /// <param name="rows">Rows written.</param>
    /// <param name="keys">The keys per step (JSON); kept from before when a response failed or was skipped.</param>
    /// <param name="version">The mapping's version.</param>
    /// <param name="now">Now.</param>
    public void Record(string status, string? message, int rows, string? keys, int version, DateTimeOffset now)
    {
        Status = status is "written" or "skipped" ? status : "failed";
        Message = message is null ? null : message.Length > 500 ? message[..500] : message;
        Rows = Math.Max(0, rows);
        Keys = Status == "written" ? keys ?? "{}" : Keys;
        Version = version;
        At = now;
    }
}

/// <summary>
/// A recipe an organisation keeps (W51, AWK-107): the steps of a mapping, saved from one or imported from a file, to
/// start the next mapping for the same kind of lead system. Customer settings, stored as data.
/// </summary>
public sealed class BridgeRecipe
{
    /// <summary>Most recipes per organisation.</summary>
    public const int MaxPerOrganisation = 50;

    // For EF Core.
    private BridgeRecipe()
    {
        Name = "";
        Settings = "{}";
    }

    /// <summary>Gets the id.</summary>
    public Guid Id { get; private set; }

    /// <summary>Gets the organisation; row-level security key.</summary>
    public Guid TenantId { get; private set; }

    /// <summary>Gets its name, e.g. Donor CRM, contacts and answers.</summary>
    public string Name { get; private set; }

    /// <summary>Gets the steps (JSON).</summary>
    public string Settings { get; private set; }

    /// <summary>Gets who saved it.</summary>
    public Guid CreatedBy { get; private set; }

    /// <summary>Gets when (UTC).</summary>
    public DateTimeOffset CreatedAt { get; private set; }

    /// <summary>Keeps a recipe.</summary>
    /// <param name="id">New id.</param>
    /// <param name="tenantId">The organisation.</param>
    /// <param name="name">Its name.</param>
    /// <param name="settings">The steps (JSON), already read.</param>
    /// <param name="createdBy">Who.</param>
    /// <param name="now">Now.</param>
    /// <returns>The recipe.</returns>
    public static BridgeRecipe Create(Guid id, Guid tenantId, string name, string settings, Guid createdBy, DateTimeOffset now)
    {
        if (string.IsNullOrWhiteSpace(name))
        {
            throw new DomainValidationException("name", "name-required");
        }

        return new BridgeRecipe { Id = id, TenantId = tenantId, Name = name.Trim()[..Math.Min(name.Trim().Length, 100)], Settings = settings, CreatedBy = createdBy, CreatedAt = now };
    }
}
