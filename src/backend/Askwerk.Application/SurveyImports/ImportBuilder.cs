// SPDX-License-Identifier: AGPL-3.0-only
using System.Globalization;
using System.Net;
using System.Text;
using System.Text.RegularExpressions;
using Askwerk.Domain.Surveys;

namespace Askwerk.Application.SurveyImports;

/// <summary>
/// What both readers share: languages, variables, texts from HTML, the report and its counts. A reader calls
/// <see cref="Begin"/> for every question of the file, so the counts say how each question came over.
/// </summary>
internal sealed partial class ImportBuilder(Func<string> newId, IReadOnlyList<string> languages)
{
    private readonly List<ImportLine> lines = [];
    private readonly HashSet<string> variables = new(StringComparer.Ordinal);
    private readonly HashSet<(string?, string)> reported = [];
    private int questions;
    private int simplified;
    private int leftOut;
    private State current = State.None;

    private enum State
    {
        None,
        Taken,
        Simplified,
        LeftOut,
    }

    /// <summary>The survey's languages, the default first.</summary>
    public IReadOnlyList<string> Languages { get; } = languages;

    /// <summary>The report so far.</summary>
    public IReadOnlyList<ImportLine> Lines => lines;

    /// <summary>A new id for a page or question.</summary>
    /// <returns>The id.</returns>
    public string NewId() => newId();

    /// <summary>A language code of the file as Askwerk writes it: "de-informal" and "DE" are "de".</summary>
    /// <param name="code">The code in the file.</param>
    /// <returns>The code.</returns>
    public static string LanguageCode(string code)
    {
        var lower = code.Trim().ToLowerInvariant();
        var dash = lower.IndexOfAny(['-', '_']);
        return dash > 0 ? lower[..dash] : lower;
    }

    /// <summary>Starts the next question of the file.</summary>
    public void Begin()
    {
        End();
        questions++;
        current = State.Taken;
    }

    /// <summary>A free variable for a question code of the file: upper case, letters, digits and _, at most 32, unique.</summary>
    /// <param name="code">The code in the file.</param>
    /// <param name="report">Whether a renamed code gets a line in the report.</param>
    /// <returns>The variable.</returns>
    public string Variable(string code, bool report = true)
    {
        var wanted = code.Trim().ToUpperInvariant();
        var cleaned = NotAllowed().Replace(wanted, "_");

        if (cleaned.Length == 0 || cleaned[0] is < 'A' or > 'Z')
        {
            cleaned = "Q" + cleaned;
        }

        cleaned = cleaned.Length > 32 ? cleaned[..32] : cleaned;
        var variable = cleaned;

        for (var suffix = 2; !variables.Add(variable); suffix++)
        {
            var tail = "_" + suffix.ToString(CultureInfo.InvariantCulture);
            variable = (cleaned.Length + tail.Length > 32 ? cleaned[..(32 - tail.Length)] : cleaned) + tail;
        }

        if (report && variable != wanted)
        {
            Simplify(variable, "variable-renamed", code.Trim());
        }

        return variable;
    }

    /// <summary>Notes that a question came over simplified.</summary>
    /// <param name="variable">The question's variable; null for the survey.</param>
    /// <param name="code">What happened.</param>
    /// <param name="detail">The name in the file, when the sentence needs it.</param>
    public void Simplify(string? variable, string code, string? detail = null)
    {
        if (reported.Add((variable, code)))
        {
            lines.Add(new ImportLine(variable, ImportLineKind.Simplified, code, detail));
        }

        if (current == State.Taken)
        {
            current = State.Simplified;
        }
    }

    /// <summary>Notes that the current question, or something of the survey, was not taken over.</summary>
    /// <param name="code">The question's code in the file; null for the survey.</param>
    /// <param name="why">Why.</param>
    /// <param name="detail">The name in the file, when the sentence needs it.</param>
    public void LeaveOut(string? code, string why, string? detail = null)
    {
        if (reported.Add((code, why)))
        {
            lines.Add(new ImportLine(code, ImportLineKind.LeftOut, why, detail));
        }

        if (code is not null)
        {
            current = State.LeftOut;
        }
    }

    /// <summary>A text from the file per language, as plain text; pictures and piping are noted for the question.</summary>
    /// <param name="texts">The text per language code of the file (already mapped to Askwerk's codes).</param>
    /// <param name="variable">The question it belongs to, for the report; null for page and survey texts.</param>
    /// <returns>The text, or null when it is empty in every language.</returns>
    public TranslatedText? Text(IReadOnlyDictionary<string, string?> texts, string? variable)
    {
        var result = new Dictionary<string, string>(StringComparer.Ordinal);

        foreach (var language in Languages)
        {
            if (texts.GetValueOrDefault(language) is not { Length: > 0 } html)
            {
                continue;
            }

            var text = Plain(html, out var picture);

            if (variable is not null && Piping().IsMatch(text))
            {
                Simplify(variable, "piping-kept-as-text");
            }

            if (variable is not null && picture)
            {
                Simplify(variable, "picture-left-out");
            }

            if (text.Length > 0)
            {
                result[language] = text;
            }
        }

        return result.Count == 0 ? null : new TranslatedText(result);
    }

    /// <summary>The same words in every language, e.g. "Other" for an other option.</summary>
    /// <param name="english">English.</param>
    /// <param name="german">German.</param>
    /// <returns>The text in every language of the survey; English where neither fits.</returns>
    public TranslatedText Words(string english, string german) =>
        new(Languages.ToDictionary(language => language, language => language == "de" ? german : english, StringComparer.Ordinal));

    /// <summary>The survey with its report.</summary>
    /// <param name="source">The tool.</param>
    /// <param name="version">Its major version, or empty.</param>
    /// <param name="title">The title.</param>
    /// <param name="definition">The definition.</param>
    /// <returns>The import.</returns>
    public SurveyImport Finish(ImportSource source, string version, string title, SurveyDefinition definition)
    {
        End();
        var taken = questions - simplified - leftOut;
        return new SurveyImport(source, version, title, definition, questions, taken, simplified, leftOut, lines);
    }

    /// <summary>HTML as plain text: line breaks for br, p, div and li, no tags, entities decoded, no empty lines.</summary>
    /// <param name="html">The HTML.</param>
    /// <param name="picture">Whether it had a picture.</param>
    /// <returns>The text.</returns>
    public static string Plain(string html, out bool picture)
    {
        picture = Picture().IsMatch(html);
        var text = Break().Replace(html, "\n");
        text = Tag().Replace(text, "");
        text = WebUtility.HtmlDecode(text).Replace(' ', ' ');

        var builder = new StringBuilder();

        foreach (var line in text.Split('\n'))
        {
            var trimmed = Spaces().Replace(line, " ").Trim();

            if (trimmed.Length > 0)
            {
                builder.Append(builder.Length > 0 ? "\n" : "").Append(trimmed);
            }
        }

        return builder.ToString();
    }

    private void End()
    {
        switch (current)
        {
            case State.Simplified:
                simplified++;
                break;
            case State.LeftOut:
                leftOut++;
                break;
        }

        current = State.None;
    }

    [GeneratedRegex("[^A-Z0-9_]", RegexOptions.CultureInvariant)]
    private static partial Regex NotAllowed();

    [GeneratedRegex(@"<img\b", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)]
    private static partial Regex Picture();

    [GeneratedRegex(@"<br\s*/?>|</(p|div|li|h[1-6]|tr)\s*>", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)]
    private static partial Regex Break();

    [GeneratedRegex("<[^>]*>", RegexOptions.CultureInvariant)]
    private static partial Regex Tag();

    [GeneratedRegex(@"[ \t\r\f\v]+", RegexOptions.CultureInvariant)]
    private static partial Regex Spaces();

    [GeneratedRegex(@"\{[^\s{}][^{}]*\}", RegexOptions.CultureInvariant)]
    private static partial Regex Piping();
}
