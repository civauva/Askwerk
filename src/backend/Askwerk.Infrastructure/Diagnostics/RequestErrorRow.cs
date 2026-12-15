// SPDX-License-Identifier: AGPL-3.0-only
namespace Askwerk.Infrastructure.Diagnostics;

/// <summary>
/// A request Askwerk refused or failed (W71, AWK-129), kept 30 days for Diagnostics → Recent errors: who, what, why
/// (the stable code) and the reference people see in the error toast. Installation-wide; only the owner role reads
/// and writes it, the app role has no grant.
/// </summary>
public sealed class RequestErrorRow
{
    /// <summary>Database key.</summary>
    public Guid Id { get; set; }

    /// <summary>When (UTC).</summary>
    public DateTimeOffset At { get; set; }

    /// <summary>The organisation the caller worked in, if any.</summary>
    public Guid? TenantId { get; set; }

    /// <summary>user, api-key, oauth-client or anonymous.</summary>
    public string ActorKind { get; set; } = "anonymous";

    /// <summary>The user, API key or OAuth client; null when anonymous.</summary>
    public Guid? ActorId { get; set; }

    /// <summary>GET, POST, PUT, PATCH or DELETE.</summary>
    public string Method { get; set; } = string.Empty;

    /// <summary>The route template, never the address with its ids: api/app/surveys/{surveyId}/invitations.</summary>
    public string Route { get; set; } = string.Empty;

    /// <summary>The controller and action, e.g. Participants.Invite; empty outside a controller.</summary>
    public string Action { get; set; } = string.Empty;

    /// <summary>The survey (or other thing) the call was about, from the route.</summary>
    public Guid? SubjectId { get; set; }

    /// <summary>The HTTP status.</summary>
    public int Status { get; set; }

    /// <summary>The stable code of the refusal, e.g. not-published; null for server errors.</summary>
    public string? Code { get; set; }

    /// <summary>The request's trace id; its first 8 characters are the reference.</summary>
    public string TraceId { get; set; } = string.Empty;
}
