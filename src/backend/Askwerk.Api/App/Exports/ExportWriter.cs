// SPDX-License-Identifier: AGPL-3.0-only
using System.Runtime.CompilerServices;
using System.Text;
using System.Text.Json;
using Askwerk.Api.App.Results;
using Askwerk.Application.Exports;
using Askwerk.Domain.Surveys;
using Askwerk.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using NpgsqlTypes;

namespace Askwerk.Api.App.Exports;

/// <summary>
/// Writes a survey's results to a file in a chosen format (AWK-24, AWK-25): the questions of the shown version,
/// the codebook in the chosen language, and the responses the filter selects, oldest first, read in batches of 500
/// while the file is written.
/// </summary>
public sealed class ExportWriter(AskwerkDbContext context, IEnumerable<IExporter> exporters)
{
    private const int Batch = 500;
    private static readonly DateTimeOffset Beginning = new(1970, 1, 1, 0, 0, 0, TimeSpan.Zero);
    private static readonly DateTimeOffset End = new(9999, 1, 1, 0, 0, 0, TimeSpan.Zero);

    // The responses a filter selects; the survey, status, time and version are parameters.
    private const string Responses =
        """

        FROM response r JOIN survey_version v ON v.id = r.survey_version_id
        WHERE r.survey_id = @survey AND (@status = 'all' OR r.status = @status)
          AND r.started_at >= @from AND r.started_at < @to AND (@version = 0 OR v.number = @version)
          AND (NOT @byPerson OR r.participant_id = ANY(@people))
        """;

    /// <summary>The exporter of a format's name, or null for an unknown one.</summary>
    /// <param name="format">excel, csv, spss, stata or json.</param>
    /// <returns>The exporter.</returns>
    public IExporter? ExporterOf(string? format) =>
        Enum.TryParse<ExportFormat>(format, ignoreCase: true, out var parsed) && Enum.IsDefined(parsed) && !int.TryParse(format, out _)
            ? exporters.FirstOrDefault(each => each.Format == parsed)
            : null;

    /// <summary>The published versions of a survey, oldest first.</summary>
    /// <param name="surveyId">The survey.</param>
    /// <param name="cancellationToken">Cancels the query.</param>
    /// <returns>The versions.</returns>
    public Task<List<SurveyVersion>> PublishedVersionsAsync(Guid surveyId, CancellationToken cancellationToken) =>
        context.SurveyVersions
            .Where(version => version.SurveyId == surveyId && version.State != SurveyVersionState.Draft)
            .OrderBy(version => version.Number)
            .ToListAsync(cancellationToken);

    /// <summary>The version an export shows: the chosen one, else the latest published.</summary>
    /// <param name="versions">The published versions.</param>
    /// <param name="number">The chosen version, if any.</param>
    /// <returns>The version, or null before publishing.</returns>
    public static SurveyVersion? Shown(List<SurveyVersion> versions, int? number) =>
        number is > 0 ? versions.FirstOrDefault(version => version.Number == number) : versions.LastOrDefault();

    /// <summary>How many responses the filter selects.</summary>
    /// <param name="surveyId">The survey.</param>
    /// <param name="filter">The filter.</param>
    /// <param name="cancellationToken">Cancels the query.</param>
    /// <returns>The count.</returns>
    /// <param name="people">Only the responses of these people (a filter on a person's field, AWK-132); all when null.</param>
    public async Task<int> CountAsync(Guid surveyId, ResultsFilter filter, CancellationToken cancellationToken, Guid[]? people = null) =>
        (await QueryAsync<CountRow>("SELECT count(*)::int AS \"Value\"" + Responses, surveyId, filter, people, cancellationToken)).Single().Value;

    /// <summary>
    /// The people of a survey whose field has a value (AWK-132), as Results → Responses filters them; null without a
    /// field. An empty value finds the people without the field. Field names are matched without regard to case.
    /// </summary>
    /// <param name="surveyId">The survey.</param>
    /// <param name="field">The field, e.g. mannr.</param>
    /// <param name="value">Its value.</param>
    /// <param name="cancellationToken">Cancels the query.</param>
    /// <returns>The people's ids.</returns>
    public async Task<Guid[]?> PeopleWithAsync(Guid surveyId, string? field, string? value, CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(field))
        {
            return null;
        }

        var wanted = value?.Trim() ?? "";

        return [.. (await PeopleAsync(surveyId, cancellationToken))
            .Where(person => (person.Value.GetValueOrDefault(field.Trim())?.Trim() ?? "") == wanted)
            .Select(person => person.Key)];
    }

    /// <summary>Writes the export.</summary>
    /// <param name="survey">The survey.</param>
    /// <param name="exporter">The format's exporter.</param>
    /// <param name="request">Layout, values, language and filter.</param>
    /// <param name="exportedAt">Now.</param>
    /// <param name="target">Where the file goes.</param>
    /// <param name="progress">Called after every batch with the responses written so far.</param>
    /// <param name="cancellationToken">Cancels the export.</param>
    /// <param name="completed">Only responses completed in this window (after, up to and including), for a file delivery's
    /// new answers (W49, AWK-105); all that the filter selects when null.</param>
    /// <param name="fileLink">File uploads (AWK-102): the absolute link to an attached file, for the _links column.</param>
    /// <returns>The file's name.</returns>
    /// <exception cref="ExportTooLargeException">The format cannot hold the export.</exception>
    public async Task<string> WriteAsync(Survey survey, IExporter exporter, ExportRequest request, DateTimeOffset exportedAt, Stream target, Func<int, Task> progress, CancellationToken cancellationToken, (DateTimeOffset After, DateTimeOffset Until)? completed = null, Func<Guid, string>? fileLink = null)
    {
        ArgumentNullException.ThrowIfNull(survey);
        ArgumentNullException.ThrowIfNull(exporter);
        ArgumentNullException.ThrowIfNull(request);
        var versions = await PublishedVersionsAsync(survey.Id, cancellationToken);
        var shown = Shown(versions, request.Version) ?? throw new InvalidOperationException("The survey is not published.");
        // All versions: a privacy notice removed later keeps its column for the responses that agreed to it (AWK-101).
        var definition = request.Version is > 0
            ? shown.ReadDefinition()
            : PrivacyNotice.WithEarlierNotice(shown.ReadDefinition(), versions.Where(version => version.Id != shown.Id).Select(version => version.ReadDefinition()));
        var language = definition.Languages.Contains(request.Language ?? "") ? request.Language! : definition.DefaultLanguage;
        var versionIds = versions.Select(version => version.Id).ToList();
        var questions = (await context.SurveyQuestions
                .Where(question => versionIds.Contains(question.SurveyVersionId))
                .Select(question => new { question.Id, question.QuestionKey, question.Type })
                .ToListAsync(cancellationToken))
            .ToDictionary(question => question.Id, question => (question.QuestionKey, Type: JsonSerializer.Deserialize<QuestionType>($"\"{question.Type}\"", SurveyDefinitionJson.Options)));
        var options = new ExportOptions(
            Enum.TryParse<ExportLayout>(request.Layout, ignoreCase: true, out var layout) ? layout : ExportLayout.Wide,
            Enum.TryParse<ExportValues>(request.Values, ignoreCase: true, out var values) ? values : ExportValues.Labels);
        var filter = new ResultsFilter(request.Status, request.From, request.To, request.Version);
        var only = await PeopleWithAsync(survey.Id, request.Field, request.FieldValue, cancellationToken);
        var fileName = Slug(survey.Title);
        var codebook = Codebook.Of(definition, language, fileLink);
        var people = request.PersonFields == true && !survey.Anonymous ? await PeopleAsync(survey.Id, cancellationToken) : null;

        // The person's fields (AWK-132, W73 D): one column per field the survey's people have, after the questions.
        if (people is not null)
        {
            var keys = people.Values.SelectMany(values => values.Keys).Distinct(StringComparer.Ordinal).ToList();
            var ordered = PersonFields.DetailKeys.Where(keys.Contains).Concat(keys.Where(key => !PersonFields.DetailKeys.Contains(key)).Order(StringComparer.OrdinalIgnoreCase));
            codebook = codebook.WithPerson([.. ordered.Select(key => (key, key, people.Values.Select(values => values.GetValueOrDefault(key)).OfType<string>().All(IsNumber)))]);
        }

        var data = new ExportData(survey.Id, survey.Title, fileName, codebook, exportedAt, ReadAsync(survey.Id, filter, only, versions, questions, progress, completed, people, definition, cancellationToken));

        await exporter.WriteAsync(data, options, target, cancellationToken);

        var suffix = exporter.Format switch
        {
            ExportFormat.Spss => "-spss",
            ExportFormat.Stata => "-stata",
            _ => "",
        };

        return fileName + suffix + exporter.Extension;
    }

    /// <summary>The survey's people and their field values (AWK-132), by participant id.</summary>
    private async Task<Dictionary<Guid, Dictionary<string, string>>> PeopleAsync(Guid surveyId, CancellationToken cancellationToken) =>
        (await context.Participants.AsNoTracking().Where(row => row.SurveyId == surveyId).ToListAsync(cancellationToken)).ToDictionary(
            participant => participant.Id,
            participant =>
            {
                var values = Participants.PersonPlaceholders.PersonFields(participant);

                if (participant.ExternalId is { } externalId)
                {
                    values["external_id"] = externalId;
                }

                return values.Where(value => !string.IsNullOrWhiteSpace(value.Value)).ToDictionary(StringComparer.OrdinalIgnoreCase);
            });

    private static bool IsNumber(string value) => decimal.TryParse(value.Replace(',', '.'), System.Globalization.NumberStyles.Number, System.Globalization.CultureInfo.InvariantCulture, out _);

    /// <summary>A file name from a title: lower-case letters and digits, joined by hyphens.</summary>
    private static string Slug(string title)
    {
        var slug = new StringBuilder();

        foreach (var character in title.ToLowerInvariant())
        {
            if (char.IsLetterOrDigit(character))
            {
                slug.Append(character);
            }
            else if (slug.Length > 0 && slug[^1] != '-')
            {
                slug.Append('-');
            }
        }

        var name = slug.ToString().Trim('-');

        return name.Length == 0 ? "results" : name[..Math.Min(name.Length, 80)].TrimEnd('-');
    }

    /// <summary>The filtered responses, oldest first, a batch at a time, with their answers.</summary>
    private async IAsyncEnumerable<ExportResponse> ReadAsync(
        Guid surveyId,
        ResultsFilter filter,
        Guid[]? only,
        List<SurveyVersion> versions,
        Dictionary<Guid, (string QuestionKey, QuestionType Type)> questions,
        Func<int, Task> progress,
        (DateTimeOffset After, DateTimeOffset Until)? completed,
        Dictionary<Guid, Dictionary<string, string>>? people,
        SurveyDefinition definition,
        [EnumeratorCancellation] CancellationToken cancellationToken)
    {
        var started = definition.Pages.SelectMany(page => page.Questions).Where(question => question.StartsWith is { Hidden: not true }).ToList();
        var numbers = versions.ToDictionary(version => version.Id, version => version.Number);
        DateTimeOffset? after = null;
        var afterId = Guid.Empty;
        var written = 0;

        while (true)
        {
            var ids = (await QueryAsync<IdRow>(
                "SELECT r.id AS \"Value\"" + Responses + " AND (NOT @paged OR (r.started_at, r.id) > (@after, @afterId)) AND (NOT @window OR (r.completed_at > @completedAfter AND r.completed_at <= @completedUntil)) ORDER BY r.started_at, r.id LIMIT @take",
                surveyId,
                filter,
                only,
                cancellationToken,
                new NpgsqlParameter("paged", after is not null),
                new NpgsqlParameter("after", NpgsqlDbType.TimestampTz) { Value = after ?? Beginning },
                new NpgsqlParameter("afterId", afterId),
                new NpgsqlParameter("take", Batch),
                new NpgsqlParameter("window", completed is not null),
                new NpgsqlParameter("completedAfter", NpgsqlDbType.TimestampTz) { Value = completed?.After.ToUniversalTime() ?? Beginning },
                new NpgsqlParameter("completedUntil", NpgsqlDbType.TimestampTz) { Value = completed?.Until.ToUniversalTime() ?? End })).Select(row => row.Value).ToList();

            if (ids.Count == 0)
            {
                yield break;
            }

            var responses = await context.Responses.AsNoTracking().Where(response => ids.Contains(response.Id)).ToDictionaryAsync(response => response.Id, cancellationToken);
            var answers = (await context.Answers.AsNoTracking().Where(answer => ids.Contains(answer.ResponseId)).ToListAsync(cancellationToken)).ToLookup(answer => answer.ResponseId);

            // In the database's order: PostgreSQL and .NET sort ids differently.
            foreach (var id in ids)
            {
                var response = responses[id];
                var values = new Dictionary<string, AnswerValue>(StringComparer.Ordinal);

                foreach (var answer in answers[id])
                {
                    if (questions.TryGetValue(answer.QuestionId, out var question))
                    {
                        values[question.QuestionKey] = answer.ToValue(question.Type);
                    }
                }

                // The person's fields and whether starting answers were changed (AWK-132).
                if (people is not null && response.ParticipantId is { } participantId && people.TryGetValue(participantId, out var person))
                {
                    foreach (var question in started)
                    {
                        if (PersonFields.Answer(person.GetValueOrDefault(question.StartsWith!.Field)) is { } field && PersonFields.StartingAnswer(question, field) is { IsEmpty: false } start)
                        {
                            values[PersonFields.ChangedPrefix + question.Id] = new AnswerValue(Option: PersonFields.Changed(start, values.GetValueOrDefault(question.Id)) ? "1" : "0");
                        }
                    }

                    foreach (var (key, value) in person)
                    {
                        values[PersonFields.Prefix + key] = new AnswerValue(Text: value);
                    }
                }

                yield return new ExportResponse(response.Id, response.Status.ToString().ToLowerInvariant(), numbers[response.SurveyVersionId], response.Language, response.StartedAt, response.CompletedAt, values);
            }

            written += ids.Count;
            await progress(written);
            var last = responses[ids[^1]];
            (after, afterId) = (last.StartedAt, last.Id);
        }
    }

    private Task<List<T>> QueryAsync<T>(string sql, Guid surveyId, ResultsFilter filter, Guid[]? people, CancellationToken cancellationToken, params NpgsqlParameter[] extra)
    {
        NpgsqlParameter[] parameters =
        [
            new("byPerson", people is not null),
            new("people", NpgsqlDbType.Array | NpgsqlDbType.Uuid) { Value = people ?? [] },
            new("survey", surveyId),
            new("status", filter.Status is "complete" or "partial" ? filter.Status : "all"),
            new("from", NpgsqlDbType.TimestampTz) { Value = filter.From?.ToUniversalTime() ?? Beginning },
            new("to", NpgsqlDbType.TimestampTz) { Value = filter.To?.ToUniversalTime() ?? End },
            new("version", filter.Version ?? 0),
            .. extra,
        ];

        return context.Database.SqlQueryRaw<T>(sql, parameters).ToListAsync(cancellationToken);
    }

    private sealed class CountRow
    {
        public int Value { get; set; }
    }

    private sealed class IdRow
    {
        public Guid Value { get; set; }
    }
}
