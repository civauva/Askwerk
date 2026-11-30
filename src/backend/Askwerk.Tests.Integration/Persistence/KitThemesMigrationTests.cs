// SPDX-License-Identifier: AGPL-3.0-only
using Askwerk.Domain.Identity;
using Askwerk.Domain.Surveys;
using Askwerk.Domain.Themes;
using Askwerk.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace Askwerk.Tests.Integration.Persistence;

/// <summary>
/// The KitThemes migration (W49c, AWK-82): a kit has no look of its own any more. A kit whose editing survey had one
/// gets a theme named after the kit, with that look, so nothing looks different after the update; kits that used a
/// theme keep it.
/// </summary>
public sealed class KitThemesMigrationTests(PostgresServer server)
{
    private const string Previous = "20261113143242_SurveyDemos";
    private const string Look = """{"schemaVersion":1,"colours":{"accent":"#1f5f8b"}}""";
    private static readonly DateTimeOffset Now = new(2026, 11, 13, 12, 0, 0, TimeSpan.Zero);

    private static CancellationToken Cancel => TestContext.Current.CancellationToken;

    [Fact]
    public async Task Up_TurnsAKitsOwnLookIntoATheme_NamedAfterTheKit_AndKitsWithAThemeKeepIt()
    {
        var database = await TestDatabase.CreateMigratedAsync(server, Cancel);
        var tenantId = Guid.CreateVersion7(Now);
        var userId = Guid.CreateVersion7(Now);
        var panorama = Theme.Create(Guid.CreateVersion7(Now), tenantId, "Panorama", Look, true, userId, Now);
        var taken = Theme.Create(Guid.CreateVersion7(Now), tenantId, "Event feedback", Look, false, userId, Now);
        var (ownLook, ownLookDraft) = Survey.Create(Guid.CreateVersion7(Now), tenantId, "Event feedback", ["en"], "en", userId, Now);
        ownLook.UseLook(Look, "preset:konfetti", Now);
        var (withTheme, withThemeDraft) = Survey.Create(Guid.CreateVersion7(Now), tenantId, "Employee pulse", ["en"], "en", userId, Now);
        withTheme.UseTheme(panorama.Id, Now);
        var eventKit = SurveyTemplate.Create(Guid.CreateVersion7(Now), tenantId, "Event feedback", "{}", userId, Now);
        eventKit.EditIn(ownLook.Id);
        var pulseKit = SurveyTemplate.Create(Guid.CreateVersion7(Now), tenantId, "Employee pulse", "{}", userId, Now);
        pulseKit.EditIn(withTheme.Id);

        await using (var context = AskwerkDbContext.Create(database.OwnerConnectionString))
        {
            context.Tenants.Add(Tenant.Create(tenantId, "Acme GmbH", "acme", Now));
            context.Users.Add(User.Create(userId, "anna@acme.at", "Anna Berger", Now));
            context.Themes.AddRange(panorama, taken);
            context.Surveys.AddRange(ownLook, withTheme);
            context.SurveyVersions.AddRange(ownLookDraft, withThemeDraft);
            context.SurveyTemplates.AddRange(eventKit, pulseKit);
            await context.SaveChangesAsync(Cancel);
            await context.GetService<IMigrator>().MigrateAsync(Previous, cancellationToken: Cancel);
        }

        await using (var context = AskwerkDbContext.Create(database.OwnerConnectionString))
        {
            await context.Database.MigrateAsync(Cancel);
        }

        await using var after = AskwerkDbContext.Create(database.OwnerConnectionString);
        var surveys = await after.Surveys.AsNoTracking().ToDictionaryAsync(row => row.Id, Cancel);
        var made = await after.Themes.AsNoTracking().SingleAsync(row => row.Id == surveys[ownLook.Id].ThemeId, Cancel);

        Assert.Equal(("Event feedback 2", false, tenantId, userId), (made.Name, made.IsDefault, made.TenantId, made.CreatedBy));
        Assert.Contains("#1f5f8b", made.Tokens, StringComparison.Ordinal);
        Assert.Equal((null, null), (surveys[ownLook.Id].Look, surveys[ownLook.Id].LookBase));
        Assert.Equal(panorama.Id, surveys[withTheme.Id].ThemeId);
        Assert.Equal(3, await after.Themes.CountAsync(Cancel));
    }
}
