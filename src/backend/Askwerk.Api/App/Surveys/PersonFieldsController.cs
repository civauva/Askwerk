// SPDX-License-Identifier: AGPL-3.0-only
using System.Globalization;
using Askwerk.Api.App.Participants;
using Askwerk.Api.Identity;
using Askwerk.Domain.Participants;
using Askwerk.Infrastructure.Persistence;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Askwerk.Api.App.Surveys;

/// <summary>
/// The fields a survey's people have (AWK-132, W73): what the designer offers in Insert field, in logic, as a starting
/// answer and in results. Each comes with an example value from the first person who has it, and the values the people
/// have, most common first. Without people yet, the organisation's field names are offered without values.
/// </summary>
[ApiController]
[ApiExplorerSettings(GroupName = "app")]
[Authorize(Policy = Sessions.SignedIn)]
[Route("api/app/surveys/{surveyId:guid}/person-fields")]
public sealed class PersonFieldsController(AskwerkDbContext context) : ControllerBase
{
    private const int MaxValues = 20;
    private const int MaxSamples = 20;

    /// <summary>The survey's fields: the person's details first, then the fields from your system.</summary>
    /// <param name="surveyId">The survey.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The fields, how many people the survey has, and whether it is anonymous; 404 when not found.</returns>
    [HttpGet]
    [ProducesResponseType<PersonFieldsResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<ActionResult<PersonFieldsResponse>> List(Guid surveyId, CancellationToken cancellationToken)
    {
        var survey = await context.Surveys.FirstOrDefaultAsync(row => row.Id == surveyId && row.DeletedAt == null, cancellationToken);

        if (survey is null)
        {
            return NotFound();
        }

        var people = await context.Participants.Where(row => row.SurveyId == surveyId).OrderBy(row => row.CreatedAt).ToListAsync(cancellationToken);
        var values = new Dictionary<string, List<string>>(StringComparer.Ordinal);
        var samples = new List<PersonSample>();

        foreach (var person in people)
        {
            var fields = PersonPlaceholders.PersonFields(person);

            if (person.ExternalId is { } externalId)
            {
                fields["external_id"] = externalId;
            }

            // The first people, for the designer's preview of texts with fields (W73 A).
            if (samples.Count < MaxSamples)
            {
                var name = string.Join(' ', new[] { person.FirstName, person.LastName }.Where(part => !string.IsNullOrWhiteSpace(part)));
                samples.Add(new PersonSample(name.Length > 0 ? name : person.Name ?? person.Email, fields.Where(field => !string.IsNullOrWhiteSpace(field.Value)).ToDictionary(StringComparer.Ordinal)));
            }

            foreach (var (key, value) in fields)
            {
                if (!string.IsNullOrWhiteSpace(value))
                {
                    (values.TryGetValue(key, out var list) ? list : values[key] = []).Add(value.Trim());
                }
            }
        }

        // Without people yet: the organisation's field names (as in messages), so a survey can be prepared before the import.
        if (people.Count == 0)
        {
            var keys = await context.Database
                .SqlQuery<string>($"SELECT DISTINCT jsonb_object_keys(fields) AS \"Value\" FROM participant UNION SELECT DISTINCT jsonb_object_keys(fields) FROM contact")
                .ToListAsync(cancellationToken);

            foreach (var key in keys)
            {
                values.TryAdd(key, []);
            }
        }

        // The fields the draft uses (in texts, logic and starting answers): result columns start with them.
        var draft = await context.SurveyVersions.Where(version => version.SurveyId == surveyId && version.State == Domain.Surveys.SurveyVersionState.Draft).FirstOrDefaultAsync(cancellationToken);
        var used = draft is null ? [] : Domain.Surveys.PersonFields.Used(draft.ReadDefinition()).ToHashSet(StringComparer.OrdinalIgnoreCase);
        var details = Domain.Surveys.PersonFields.DetailKeys;
        var fieldsOut = details.Select(key => Field(key, "person", values.GetValueOrDefault(key) ?? [], used))
            .Concat(values.Keys.Where(key => !details.Contains(key)).Order(StringComparer.OrdinalIgnoreCase).Select(key => Field(key, "system", values[key], used)))
            .ToList();

        return new PersonFieldsResponse(fieldsOut, people.Count, survey.Anonymous, samples);
    }

    private static PersonField Field(string key, string group, List<string> values, HashSet<string> used)
    {
        var counted = values.GroupBy(value => value, StringComparer.Ordinal)
            .Select(each => new PersonFieldValue(each.Key, each.Count()))
            .OrderByDescending(each => each.Count)
            .ThenBy(each => each.Value, StringComparer.Ordinal)
            .ToList();
        var numeric = values.Count > 0 && values.All(value => decimal.TryParse(value.Replace(',', '.'), NumberStyles.Number, CultureInfo.InvariantCulture, out _));

        return new PersonField(key, group, values.FirstOrDefault(), values.Count, numeric, counted.Count, [.. counted.Take(MaxValues)], used.Contains(key));
    }
}

/// <summary>A survey's fields (AWK-132).</summary>
/// <param name="Fields">The person's details first (first_name, …), then the fields from your system by name.</param>
/// <param name="People">How many people the survey has.</param>
/// <param name="Anonymous">An anonymous survey (W65) keeps no link to its people: fields stay empty in it.</param>
/// <param name="Samples">The first people (at most 20) with their values, for the preview of texts with fields.</param>
public sealed record PersonFieldsResponse(IReadOnlyList<PersonField> Fields, int People, bool Anonymous, IReadOnlyList<PersonSample> Samples);

/// <summary>A person for the preview.</summary>
/// <param name="Name">Their name, or address.</param>
/// <param name="Values">Their field values by key.</param>
public sealed record PersonSample(string Name, IReadOnlyDictionary<string, string> Values);

/// <summary>One field.</summary>
/// <param name="Key">The key used in texts and logic, e.g. first_name or Vbpk.</param>
/// <param name="Group">person for the built-in details, system for the fields from your system.</param>
/// <param name="Example">The value of the first person who has it.</param>
/// <param name="Filled">How many people have a value.</param>
/// <param name="Numeric">Every value is a number: number tests are offered.</param>
/// <param name="Distinct">How many different values there are.</param>
/// <param name="Values">The most common values (at most 20), most common first.</param>
/// <param name="Used">The survey's draft uses it in a text, a condition or a starting answer.</param>
public sealed record PersonField(string Key, string Group, string? Example, int Filled, bool Numeric, int Distinct, IReadOnlyList<PersonFieldValue> Values, bool Used = false);

/// <summary>A value and how many people have it.</summary>
/// <param name="Value">The value.</param>
/// <param name="Count">How many people.</param>
public sealed record PersonFieldValue(string Value, int Count);
