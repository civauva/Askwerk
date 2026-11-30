// SPDX-License-Identifier: AGPL-3.0-only
using System.Text.Json;
using Askwerk.Domain.Surveys;
using Askwerk.Domain.Themes;
using Askwerk.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace Askwerk.Api.App.Themes;

/// <summary>Which look a survey has (AWK-17, W26): its own look, else its theme, else the organisation's default, else Werkstatt.</summary>
public static class SurveyThemes
{
    /// <summary>The tokens the survey is shown with.</summary>
    /// <param name="context">A context in the survey's organisation.</param>
    /// <param name="survey">The survey.</param>
    /// <param name="cancellationToken">Cancels the query.</param>
    /// <returns>The tokens.</returns>
    public static async Task<ThemeTokens> EffectiveAsync(AskwerkDbContext context, Survey survey, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(context);
        ArgumentNullException.ThrowIfNull(survey);

        if (survey.Look is { } own && ThemeTokensJson.Read(own) is { } ownTokens)
        {
            return ownTokens;
        }

        var rows = await context.Themes
            .Where(theme => theme.Id == survey.ThemeId || theme.IsDefault)
            .Select(theme => new { theme.Id, theme.Tokens })
            .ToListAsync(cancellationToken);
        var stored = rows.FirstOrDefault(row => row.Id == survey.ThemeId)?.Tokens;

        // A partner's theme (W52, AWK-85): the survey picked one, or the organisation has no default of its own and uses
        // its partner's. The partner's current version is read, so its changes reach the survey at once.
        if (stored is null && (survey.ThemeId is not null || rows.Count == 0))
        {
            var partner = await PartnerLibrary.ThemesAsync(context, cancellationToken);
            stored = partner.FirstOrDefault(theme => theme.Id == survey.ThemeId)?.Tokens ?? rows.FirstOrDefault()?.Tokens ?? partner.FirstOrDefault(theme => theme.IsDefault)?.Tokens;
        }

        stored ??= rows.FirstOrDefault()?.Tokens;

        return stored is not null && ThemeTokensJson.Read(stored) is { } tokens ? tokens : DefaultTheme.Werkstatt;
    }

    /// <summary>
    /// The tokens respondents see (AWK-102): <see cref="EffectiveAsync"/>, with the organisation's logo when the look has
    /// none. The look editor keeps working on <see cref="EffectiveAsync"/>, so the logo is never written into a look.
    /// </summary>
    /// <param name="context">A context in the survey's organisation.</param>
    /// <param name="survey">The survey.</param>
    /// <param name="cancellationToken">Cancels the query.</param>
    /// <returns>The tokens.</returns>
    public static async Task<ThemeTokens> ShownAsync(AskwerkDbContext context, Survey survey, CancellationToken cancellationToken)
    {
        var tokens = await EffectiveAsync(context, survey, cancellationToken);

        if (tokens.Logo?.Asset is { Length: > 0 })
        {
            return tokens;
        }

        var logo = await context.Tenants.Where(tenant => tenant.Id == survey.TenantId).Select(tenant => tenant.LogoAssetId).FirstOrDefaultAsync(cancellationToken);

        return logo is { } id ? tokens with { Logo = new ThemeImage(id.ToString()) } : tokens;
    }

    /// <summary>The tokens as JSON in the shared format.</summary>
    /// <param name="tokens">The tokens.</param>
    /// <returns>JSON for a response.</returns>
    public static JsonElement ToJson(ThemeTokens tokens) => JsonSerializer.SerializeToElement(tokens, SurveyDefinitionJson.Options);
}
