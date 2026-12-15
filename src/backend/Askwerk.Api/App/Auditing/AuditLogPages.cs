// SPDX-License-Identifier: AGPL-3.0-only
using System.Globalization;
using System.Text;
using System.Text.Json;
using Askwerk.Domain.Auditing;
using Askwerk.Infrastructure.Auditing;
using Askwerk.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace Askwerk.Api.App.Auditing;

/// <summary>What the list asks for (W64): search, who, which kind, when, and the page.</summary>
/// <param name="Q">Search in names and items.</param>
/// <param name="Actor">One actor as <c>kind:id</c>, e.g. <c>user:…</c> or <c>job:backup-schedule</c>.</param>
/// <param name="Kind">people, surveys, results, settings or integrations.</param>
/// <param name="From">Not before (UTC).</param>
/// <param name="To">Before (UTC).</param>
/// <param name="Before">Entries with a lower number than this, for the next page.</param>
/// <param name="Language">de or en, for the sentences.</param>
public sealed record AuditQuery(string? Q, string? Actor, string? Kind, DateTimeOffset? From, DateTimeOffset? To, long? Before, string Language);

/// <summary>
/// Reads one audit chain for the Audit log screen (W64, AWK-112): newest first, filtered, with the people's, keys'
/// and items' names looked up. The context decides what can be read: the request's for an organisation (row-level
/// security keeps it to its own chain), the owner's for the installation.
/// </summary>
/// <param name="context">The database context.</param>
/// <param name="tenantId">The organisation, or null for the installation's chain.</param>
public sealed class AuditLogPages(AskwerkDbContext context, Guid? tenantId)
{
    /// <summary>Entries per page.</summary>
    public const int PageSize = 50;

    private static readonly JsonSerializerOptions Indented = new(JsonSerializerOptions.Web) { WriteIndented = true };

    /// <summary>The most an export holds.</summary>
    public const int ExportLimit = 100_000;

    /// <summary>One page of the list.</summary>
    /// <param name="query">The filters.</param>
    /// <param name="check">The chain's last check, if any.</param>
    /// <param name="cancellationToken">Cancels the reads.</param>
    /// <returns>The page.</returns>
    public async Task<AuditPageResponse> PageAsync(AuditQuery query, AuditCheckRow? check, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(query);
        var filtered = await FilteredAsync(query with { Before = null }, cancellationToken);
        var total = await filtered.CountAsync(cancellationToken);
        var page = query.Before is { } before ? filtered.Where(row => row.Sequence < before) : filtered;
        var rows = await page.OrderByDescending(row => row.Sequence).Take(PageSize + 1).ToListAsync(cancellationToken);
        var more = rows.Count > PageSize;
        rows = [.. rows.Take(PageSize)];
        var names = await NamesAsync(rows, cancellationToken);

        return new AuditPageResponse(
            [.. rows.Select(row => Item(row, names, query.Language))],
            total,
            more ? rows[^1].Sequence : null,
            check is null ? null : Check(check),
            await ActorsAsync(cancellationToken));
    }

    /// <summary>Every entry the filters keep, newest first, for an export.</summary>
    /// <param name="query">The filters.</param>
    /// <param name="cancellationToken">Cancels the reads.</param>
    /// <returns>The entries with their stored rows (for the hashes).</returns>
    public async Task<IReadOnlyList<(AuditItem Item, AuditLogRow Row)>> AllAsync(AuditQuery query, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(query);
        var filtered = await FilteredAsync(query with { Before = null }, cancellationToken);
        var rows = await filtered.OrderByDescending(row => row.Sequence).Take(ExportLimit).ToListAsync(cancellationToken);
        var names = await NamesAsync(rows, cancellationToken);

        return [.. rows.Select(row => (Item(row, names, query.Language), row))];
    }

    /// <summary>The check as the screen shows it.</summary>
    /// <param name="check">The stored check.</param>
    /// <returns>When, how many and where it breaks.</returns>
    public static AuditCheckResponse Check(AuditCheckRow check)
    {
        ArgumentNullException.ThrowIfNull(check);

        return new AuditCheckResponse(check.CheckedAt, check.BrokenAt is null, check.Entries, check.BrokenAt);
    }

    /// <summary>The filtered list as CSV for spreadsheets: when, who, what, item, changes.</summary>
    /// <param name="entries">The entries.</param>
    /// <param name="language">de or en, for the headings.</param>
    /// <returns>UTF-8 with a byte order mark, so spreadsheets read the umlauts.</returns>
    public static byte[] Csv(IReadOnlyList<(AuditItem Item, AuditLogRow Row)> entries, string language)
    {
        ArgumentNullException.ThrowIfNull(entries);
        var german = AuditTexts.German(language);
        var text = new StringBuilder();
        Line(text, german ? ["Nr.", "Wann (UTC)", "Wer", "E-Mail", "Was", "Woran", "Änderungen", "Aktion"] : ["No.", "When (UTC)", "Who", "Email", "What", "Item", "Changes", "Action"]);

        foreach (var (item, _) in entries)
        {
            Line(text,
            [
                item.Sequence.ToString(CultureInfo.InvariantCulture),
                item.OccurredAt.UtcDateTime.ToString("yyyy-MM-dd HH:mm:ss", CultureInfo.InvariantCulture),
                Who(item, german),
                item.ActorEmail ?? "",
                item.What,
                item.Item ?? "",
                Changes(item.Diff),
                item.Action,
            ]);
        }

        return [.. Encoding.UTF8.GetPreamble(), .. Encoding.UTF8.GetBytes(text.ToString())];
    }

    /// <summary>The filtered list as JSON: every field as stored, the names, and the chain's hashes.</summary>
    /// <param name="entries">The entries.</param>
    /// <returns>UTF-8 JSON.</returns>
    public static byte[] Json(IReadOnlyList<(AuditItem Item, AuditLogRow Row)> entries)
    {
        ArgumentNullException.ThrowIfNull(entries);

        return JsonSerializer.SerializeToUtf8Bytes(
            entries.Select(entry => new
            {
                sequence = entry.Row.Sequence,
                occurredAt = entry.Row.OccurredAt,
                actorKind = entry.Item.ActorKind,
                actorId = entry.Row.ActorId,
                actorName = entry.Item.ActorName,
                actorEmail = entry.Item.ActorEmail,
                action = entry.Row.Action,
                what = entry.Item.What,
                entityType = entry.Row.EntityType,
                entityId = entry.Row.EntityId,
                item = entry.Item.Item,
                diff = entry.Row.Diff is { } diff && TryParse(diff) is { } parsed ? parsed : (JsonElement?)null,
                traceId = entry.Row.TraceId,
                previousHash = entry.Row.PreviousHash,
                hash = entry.Row.Hash,
            }),
            Indented);
    }

    private static string Who(AuditItem item, bool german) => item.ActorKind switch
    {
        "job" => german ? "Askwerk (Auftrag)" : "Askwerk (job)",
        "system" => "Askwerk",
        _ => item.ActorName ?? item.ActorId ?? "",
    };

    /// <summary>The stored details as one line of text: "role: editor → admin; email: anna@example.org".</summary>
    private static string Changes(string? diff)
    {
        if (diff is null || TryParse(diff) is not { ValueKind: JsonValueKind.Object } root)
        {
            return diff ?? "";
        }

        if (FromTo(root) is { } change)
        {
            return change;
        }

        return string.Join("; ", root.EnumerateObject().Select(property => FromTo(property.Value) is { } inner ? $"{property.Name}: {inner}" : $"{property.Name}: {Plain(property.Value)}"));
    }

    private static string? FromTo(JsonElement value) =>
        value.ValueKind == JsonValueKind.Object && (Pair(value, "from", "to") ?? Pair(value, "before", "after")) is { } pair ? $"{Plain(pair.Old)} → {Plain(pair.New)}" : null;

    private static (JsonElement Old, JsonElement New)? Pair(JsonElement value, string old, string @new) =>
        value.TryGetProperty(old, out var before) && value.TryGetProperty(@new, out var after) ? (before, after) : null;

    private static string Plain(JsonElement value) => value.ValueKind switch
    {
        JsonValueKind.String => value.GetString() ?? "",
        JsonValueKind.Null => "—",
        _ => value.GetRawText(),
    };

    private static JsonElement? TryParse(string json)
    {
        try
        {
            using var document = JsonDocument.Parse(json);

            return document.RootElement.Clone();
        }
        catch (JsonException)
        {
            return null;
        }
    }

    private static void Line(StringBuilder text, IReadOnlyList<string> cells)
    {
        text.Append(string.Join(',', cells.Select(Field)));
        text.Append("\r\n");
    }

    private static string Field(string cell)
    {
        // Text a spreadsheet would run as a formula is kept as text (CSV injection).
        var text = cell.Length > 0 && cell[0] is '=' or '+' or '-' or '@' or '\t' or '\r' ? "'" + cell : cell;

        return text.AsSpan().IndexOfAny(",\"\r\n") >= 0 || text.StartsWith(' ') || text.EndsWith(' ')
            ? "\"" + text.Replace("\"", "\"\"", StringComparison.Ordinal) + "\""
            : text;
    }

    private async Task<IQueryable<AuditLogRow>> FilteredAsync(AuditQuery query, CancellationToken cancellationToken)
    {
        var rows = context.AuditLog.AsNoTracking().Where(row => row.TenantId == tenantId);

        if (query.From is { } from)
        {
            rows = rows.Where(row => row.OccurredAt >= from);
        }

        if (query.To is { } to)
        {
            rows = rows.Where(row => row.OccurredAt < to);
        }

        if (ParseActor(query.Actor) is { } actor)
        {
            rows = actor.Id is null
                ? rows.Where(row => row.ActorKind == actor.Kind && row.ActorId == null)
                : rows.Where(row => row.ActorKind == actor.Kind && row.ActorId == actor.Id);
        }

        if (query.Kind is { Length: > 0 } kind && AuditTexts.Kinds.Contains(kind))
        {
            var stored = await context.AuditLog.Where(row => row.TenantId == tenantId).Select(row => row.Action).Distinct().ToListAsync(cancellationToken);
            var actions = AuditTexts.ActionsOf(kind, stored).ToList();
            rows = rows.Where(row => actions.Contains(row.Action));
        }

        if (query.Q?.Trim() is { Length: > 0 } search)
        {
            var ids = await MatchingIdsAsync(search, cancellationToken);
            var pattern = "%" + search.Replace("\\", "\\\\", StringComparison.Ordinal).Replace("%", "\\%", StringComparison.Ordinal).Replace("_", "\\_", StringComparison.Ordinal) + "%";
            rows = rows.Where(row => (row.ActorId != null && ids.Contains(row.ActorId)) || ids.Contains(row.EntityId) || EF.Functions.ILike(row.EntityId, pattern));
        }

        return rows;
    }

    private static (string Kind, string? Id)? ParseActor(string? actor)
    {
        if (actor is not { Length: > 0 })
        {
            return null;
        }

        var colon = actor.IndexOf(':', StringComparison.Ordinal);
        var kindText = colon < 0 ? actor : actor[..colon];
        var id = colon < 0 || colon == actor.Length - 1 ? null : actor[(colon + 1)..];

        return Enum.TryParse<AuditActorKind>(kindText, ignoreCase: true, out var kind) && Enum.IsDefined(kind) ? (kind.ToString(), id) : null;
    }

    /// <summary>The ids of people, keys and items whose name contains the search.</summary>
    private async Task<List<string>> MatchingIdsAsync(string search, CancellationToken cancellationToken)
    {
        var pattern = "%" + search.Replace("\\", "\\\\", StringComparison.Ordinal).Replace("%", "\\%", StringComparison.Ordinal).Replace("_", "\\_", StringComparison.Ordinal) + "%";
        var guids = new List<Guid>();
        var users = await context.Users.AsNoTracking().Where(user => EF.Functions.ILike(user.DisplayName, pattern) || EF.Functions.ILike(user.Email, pattern)).Select(user => user.Id).Take(500).ToListAsync(cancellationToken);
        guids.AddRange(users);
        guids.AddRange(await context.Memberships.AsNoTracking().Where(row => users.Contains(row.UserId)).Select(row => row.Id).Take(500).ToListAsync(cancellationToken));
        guids.AddRange(await context.Surveys.AsNoTracking().Where(row => EF.Functions.ILike(row.Title, pattern)).Select(row => row.Id).Take(500).ToListAsync(cancellationToken));
        guids.AddRange(await context.Themes.AsNoTracking().Where(row => EF.Functions.ILike(row.Name, pattern)).Select(row => row.Id).Take(500).ToListAsync(cancellationToken));
        guids.AddRange(await context.SurveyTemplates.AsNoTracking().Where(row => EF.Functions.ILike(row.Name, pattern)).Select(row => row.Id).Take(500).ToListAsync(cancellationToken));
        guids.AddRange(await context.ApiKeys.AsNoTracking().Where(row => EF.Functions.ILike(row.Name, pattern)).Select(row => row.Id).Take(500).ToListAsync(cancellationToken));
        guids.AddRange(await context.OAuthClients.AsNoTracking().Where(row => EF.Functions.ILike(row.Name, pattern)).Select(row => row.Id).Take(500).ToListAsync(cancellationToken));
        guids.AddRange(await context.Connections.AsNoTracking().Where(row => EF.Functions.ILike(row.Name, pattern)).Select(row => row.Id).Take(500).ToListAsync(cancellationToken));
        guids.AddRange(await context.Bridges.AsNoTracking().Where(row => EF.Functions.ILike(row.Name, pattern)).Select(row => row.Id).Take(500).ToListAsync(cancellationToken));
        guids.AddRange(await context.FileDeliveries.AsNoTracking().Where(row => EF.Functions.ILike(row.Name, pattern)).Select(row => row.Id).Take(500).ToListAsync(cancellationToken));

        if (tenantId is null)
        {
            guids.AddRange(await context.Tenants.AsNoTracking().Where(row => EF.Functions.ILike(row.Name, pattern)).Select(row => row.Id).Take(500).ToListAsync(cancellationToken));
        }

        return [.. guids.Select(id => id.ToString())];
    }

    /// <summary>Everyone and everything that acted in this chain, for the "Anyone" filter.</summary>
    private async Task<IReadOnlyList<AuditActorOption>> ActorsAsync(CancellationToken cancellationToken)
    {
        var actors = await context.AuditLog.AsNoTracking()
            .Where(row => row.TenantId == tenantId)
            .GroupBy(row => new { row.ActorKind, row.ActorId })
            .Select(group => new { group.Key.ActorKind, group.Key.ActorId, Last = group.Max(row => row.Sequence) })
            .ToListAsync(cancellationToken);
        var names = await ActorNamesAsync(actors.Select(actor => (actor.ActorKind, actor.ActorId)), cancellationToken);

        return
        [
            .. actors
                .Select(actor => new AuditActorOption(Key(actor.ActorKind, actor.ActorId), KindName(actor.ActorKind), names.GetValueOrDefault(Key(actor.ActorKind, actor.ActorId)).Name ?? actor.ActorId))
                .OrderBy(actor => actor.Kind is "job" or "system" ? 1 : 0)
                .ThenBy(actor => actor.Name, StringComparer.CurrentCultureIgnoreCase),
        ];
    }

    private sealed record Names(Dictionary<string, (string? Name, string? Email)> Actors, Dictionary<string, string> Items);

    private async Task<Names> NamesAsync(IReadOnlyList<AuditLogRow> rows, CancellationToken cancellationToken)
    {
        var actors = await ActorNamesAsync(rows.Select(row => (row.ActorKind, row.ActorId)), cancellationToken);
        var items = new Dictionary<string, string>(StringComparer.Ordinal);

        List<Guid> Ids(params string[] types) => [.. rows.Where(row => types.Contains(row.EntityType)).Select(row => Guid.TryParse(row.EntityId, out var id) ? id : Guid.Empty).Where(id => id != Guid.Empty).Distinct()];

        void Add<TKey>(IEnumerable<(TKey Id, string Name)> found)
            where TKey : notnull
        {
            foreach (var (id, name) in found)
            {
                items[id.ToString()!] = name;
            }
        }

        var surveys = Ids("Survey");

        if (surveys.Count > 0)
        {
            Add((await context.Surveys.AsNoTracking().Where(row => surveys.Contains(row.Id)).Select(row => new { row.Id, row.Title }).ToListAsync(cancellationToken)).Select(row => (row.Id, row.Title)));
        }

        var themes = Ids("Theme");

        if (themes.Count > 0)
        {
            Add((await context.Themes.AsNoTracking().Where(row => themes.Contains(row.Id)).Select(row => new { row.Id, row.Name }).ToListAsync(cancellationToken)).Select(row => (row.Id, row.Name)));
        }

        var kits = Ids("SurveyTemplate");

        if (kits.Count > 0)
        {
            Add((await context.SurveyTemplates.AsNoTracking().Where(row => kits.Contains(row.Id)).Select(row => new { row.Id, row.Name }).ToListAsync(cancellationToken)).Select(row => (row.Id, row.Name)));
        }

        var keys = Ids("ApiKey");

        if (keys.Count > 0)
        {
            Add((await context.ApiKeys.AsNoTracking().Where(row => keys.Contains(row.Id)).Select(row => new { row.Id, row.Name }).ToListAsync(cancellationToken)).Select(row => (row.Id, row.Name)));
        }

        var clients = Ids("OAuthClient");

        if (clients.Count > 0)
        {
            Add((await context.OAuthClients.AsNoTracking().Where(row => clients.Contains(row.Id)).Select(row => new { row.Id, row.Name }).ToListAsync(cancellationToken)).Select(row => (row.Id, row.Name)));
        }

        var connections = Ids("Connection");

        if (connections.Count > 0)
        {
            Add((await context.Connections.AsNoTracking().Where(row => connections.Contains(row.Id)).Select(row => new { row.Id, row.Name }).ToListAsync(cancellationToken)).Select(row => (row.Id, row.Name)));
        }

        var bridges = Ids("Bridge");

        if (bridges.Count > 0)
        {
            Add((await context.Bridges.AsNoTracking().Where(row => bridges.Contains(row.Id)).Select(row => new { row.Id, row.Name }).ToListAsync(cancellationToken)).Select(row => (row.Id, row.Name)));
        }

        var deliveries = Ids("FileDelivery");

        if (deliveries.Count > 0)
        {
            Add((await context.FileDeliveries.AsNoTracking().Where(row => deliveries.Contains(row.Id)).Select(row => new { row.Id, row.Name }).ToListAsync(cancellationToken)).Select(row => (row.Id, row.Name)));
        }

        var tenants = Ids("Tenant");

        if (tenants.Count > 0)
        {
            Add((await context.Tenants.AsNoTracking().Where(row => tenants.Contains(row.Id)).Select(row => new { row.Id, row.Name }).ToListAsync(cancellationToken)).Select(row => (row.Id, row.Name)));
        }

        var users = Ids("User");

        if (users.Count > 0)
        {
            Add((await context.Users.AsNoTracking().Where(row => users.Contains(row.Id)).Select(row => new { row.Id, row.DisplayName }).ToListAsync(cancellationToken)).Select(row => (row.Id, row.DisplayName)));
        }

        var memberships = Ids("Membership");

        if (memberships.Count > 0)
        {
            Add((await context.Memberships.AsNoTracking().Where(row => memberships.Contains(row.Id)).Join(context.Users, row => row.UserId, user => user.Id, (row, user) => new { row.Id, user.DisplayName }).ToListAsync(cancellationToken)).Select(row => (row.Id, row.DisplayName)));
        }

        var invitations = Ids("MemberInvitation");

        if (invitations.Count > 0)
        {
            Add((await context.MemberInvitations.AsNoTracking().Where(row => invitations.Contains(row.Id)).Select(row => new { row.Id, row.Email }).ToListAsync(cancellationToken)).Select(row => (row.Id, row.Email)));
        }

        var backups = Ids("Backup");

        if (backups.Count > 0)
        {
            Add((await context.Backups.AsNoTracking().Where(row => backups.Contains(row.Id)).Select(row => new { row.Id, row.FileName }).ToListAsync(cancellationToken)).Select(row => (row.Id, row.FileName)));
        }


        foreach (var row in rows.Where(row => row.EntityType == "Domain"))
        {
            items[row.EntityId] = row.EntityId;
        }

        return new Names(actors.ToDictionary(pair => pair.Key, pair => pair.Value, StringComparer.Ordinal), items);
    }

    private async Task<Dictionary<string, (string? Name, string? Email)>> ActorNamesAsync(IEnumerable<(string Kind, string? Id)> actors, CancellationToken cancellationToken)
    {
        var list = actors.Distinct().ToList();
        var names = new Dictionary<string, (string? Name, string? Email)>(StringComparer.Ordinal);

        List<Guid> Ids(AuditActorKind kind) => [.. list.Where(actor => actor.Kind == kind.ToString() && Guid.TryParse(actor.Id, out _)).Select(actor => Guid.Parse(actor.Id!))];

        var users = Ids(AuditActorKind.User);

        foreach (var user in await context.Users.AsNoTracking().Where(row => users.Contains(row.Id)).Select(row => new { row.Id, row.DisplayName, row.Email }).ToListAsync(cancellationToken))
        {
            names[Key(nameof(AuditActorKind.User), user.Id.ToString())] = (user.DisplayName, user.Email);
        }

        var keys = Ids(AuditActorKind.ApiKey);

        foreach (var key in await context.ApiKeys.AsNoTracking().Where(row => keys.Contains(row.Id)).Select(row => new { row.Id, row.Name }).ToListAsync(cancellationToken))
        {
            names[Key(nameof(AuditActorKind.ApiKey), key.Id.ToString())] = (key.Name, null);
        }

        var clients = Ids(AuditActorKind.OAuthClient);

        foreach (var client in await context.OAuthClients.AsNoTracking().Where(row => clients.Contains(row.Id)).Select(row => new { row.Id, row.Name }).ToListAsync(cancellationToken))
        {
            names[Key(nameof(AuditActorKind.OAuthClient), client.Id.ToString())] = (client.Name, null);
        }

        return names;
    }

    private static string Key(string kind, string? id) => $"{KindName(kind)}:{id}";

    /// <summary>user, apiKey, oauthClient, job or system.</summary>
    private static string KindName(string kind) => kind.Length == 0 ? kind : char.ToLowerInvariant(kind[0]) + kind[1..];

    private static AuditItem Item(AuditLogRow row, Names names, string language)
    {
        var actor = names.Actors.GetValueOrDefault(Key(row.ActorKind, row.ActorId));

        return new AuditItem(
            row.Sequence,
            row.OccurredAt,
            KindName(row.ActorKind),
            row.ActorId,
            actor.Name,
            actor.Email,
            row.Action,
            AuditTexts.What(row.Action, language),
            AuditTexts.KindOf(row.Action),
            row.EntityType,
            row.EntityId,
            // A person's own sign-in or password change is about themselves: the item would repeat the name.
            row.EntityType == "User" && row.EntityId == row.ActorId ? null : names.Items.GetValueOrDefault(row.EntityId),
            row.Diff,
            row.TraceId);
    }
}

/// <summary>One page of the Audit log (W64 A).</summary>
/// <param name="Items">Newest first.</param>
/// <param name="Total">How many entries the filters keep.</param>
/// <param name="Next">Pass as <c>before</c> for the next page; null on the last.</param>
/// <param name="Check">The last integrity check; null before the first.</param>
/// <param name="Actors">Who acted in this log, for the filter.</param>
public sealed record AuditPageResponse(IReadOnlyList<AuditItem> Items, int Total, long? Next, AuditCheckResponse? Check, IReadOnlyList<AuditActorOption> Actors);

/// <summary>One entry (W64 A and B).</summary>
/// <param name="Sequence">Its number in the log.</param>
/// <param name="OccurredAt">When (UTC).</param>
/// <param name="ActorKind">user, apiKey, oauthClient, job or system.</param>
/// <param name="ActorId">The person's, key's or job's id.</param>
/// <param name="ActorName">The person's or key's name; null for Askwerk itself or someone since deleted.</param>
/// <param name="ActorEmail">The person's email.</param>
/// <param name="Action">The stable code, e.g. survey.published.</param>
/// <param name="What">The action in words, e.g. "Published a survey".</param>
/// <param name="Kind">people, surveys, results, settings or integrations.</param>
/// <param name="EntityType">What it was done to, e.g. Survey.</param>
/// <param name="EntityId">Its id.</param>
/// <param name="Item">Its name, when Askwerk still knows it.</param>
/// <param name="Diff">The stored details as JSON, e.g. what changed from what to what.</param>
/// <param name="TraceId">The request's trace id.</param>
public sealed record AuditItem(
    long Sequence,
    DateTimeOffset OccurredAt,
    string ActorKind,
    string? ActorId,
    string? ActorName,
    string? ActorEmail,
    string Action,
    string What,
    string Kind,
    string EntityType,
    string EntityId,
    string? Item,
    string? Diff,
    string? TraceId);

/// <summary>Someone or something that acted, for the "Anyone" filter.</summary>
/// <param name="Key">Pass as <c>actor</c>.</param>
/// <param name="Kind">user, apiKey, oauthClient, job or system.</param>
/// <param name="Name">The name, or the id when the name is gone.</param>
public sealed record AuditActorOption(string Key, string Kind, string? Name);

/// <summary>The last integrity check (W64: "Intact · checked today 03:30").</summary>
/// <param name="CheckedAt">When.</param>
/// <param name="Intact">True when no entry was changed, removed or inserted.</param>
/// <param name="Entries">How many entries were checked.</param>
/// <param name="BrokenAt">The first entry that does not match.</param>
public sealed record AuditCheckResponse(DateTimeOffset CheckedAt, bool Intact, int Entries, long? BrokenAt);
