// SPDX-License-Identifier: AGPL-3.0-only
namespace Askwerk.Infrastructure.Results;

/// <summary>
/// A survey's Results overview, kept ready (AWK-122): the aggregates of every response, computed once and read many
/// times, because at 1 M responses computing them takes many seconds. A survey has one per status it was opened with.
/// </summary>
public sealed class ResultsSummaryRow
{
    /// <summary>The survey.</summary>
    public Guid SurveyId { get; set; }

    /// <summary>Which responses it counts: all, complete (the overview's default) or partial; with the survey, the key.</summary>
    public string Status { get; set; } = "all";

    /// <summary>The organisation.</summary>
    public Guid TenantId { get; set; }

    /// <summary>The published version the overview shows.</summary>
    public int Version { get; set; }

    /// <summary>The newest response change it includes (response.change_seq); a newer one means it is behind.</summary>
    public long ChangeSeq { get; set; }

    /// <summary>How many responses it counts.</summary>
    public int Responses { get; set; }

    /// <summary>When it was computed (UTC).</summary>
    public DateTimeOffset ComputedAt { get; set; }

    /// <summary>How long computing it took, in seconds; a slow survey is refreshed less often.</summary>
    public double Seconds { get; set; }

    /// <summary>The aggregates as JSON, without labels, so every language reads the same row.</summary>
    public string Payload { get; set; } = "{}";
}
