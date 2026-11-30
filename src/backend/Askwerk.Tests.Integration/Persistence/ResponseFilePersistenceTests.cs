// SPDX-License-Identifier: AGPL-3.0-only
using Askwerk.Domain.Identity;
using Askwerk.Domain.Surveys;
using Askwerk.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace Askwerk.Tests.Integration.Persistence;

/// <summary>Files respondents attach (AWK-102): seen only in their organisation, and gone with their response.</summary>
public sealed class ResponseFilePersistenceTests(PostgresServer server)
{
    private static readonly DateTimeOffset Now = new(2026, 11, 26, 9, 0, 0, TimeSpan.Zero);
    private static readonly Guid AcmeId = Guid.Parse("0199f000-0000-7000-8000-0000000000a1");
    private static readonly Guid OtherId = Guid.Parse("0199f000-0000-7000-8000-0000000000c1");
    private static readonly Guid AnnaId = Guid.Parse("0199f000-0000-7000-8000-0000000000f1");
    private static readonly Guid ResponseId = Guid.Parse("0199f000-0000-7000-8000-0000000000e1");

    private static CancellationToken Cancel => TestContext.Current.CancellationToken;

    [Fact]
    public async Task ResponseFiles_AreSeenOnlyInTheirOrganisation()
    {
        var database = await SeededAsync();
        await using var acme = database.CreateAppContext(new DbSessionContext { TenantId = AcmeId });
        await using var other = database.CreateAppContext(new DbSessionContext { TenantId = OtherId });

        var inAcme = await acme.ResponseFiles.Select(file => file.OriginalName).ToListAsync(Cancel);
        var inOther = await other.ResponseFiles.CountAsync(Cancel);

        Assert.Equal(["Beleg.pdf"], inAcme);
        Assert.Equal(0, inOther);
    }

    [Fact]
    public async Task ResponseFiles_GoWithTheirResponse()
    {
        var database = await SeededAsync();
        await using var acme = database.CreateAppContext(new DbSessionContext { TenantId = AcmeId });

        await acme.Responses.Where(response => response.Id == ResponseId).ExecuteDeleteAsync(Cancel);
        var left = await acme.ResponseFiles.CountAsync(Cancel);

        Assert.Equal(0, left);
    }

    private async Task<TestDatabase> SeededAsync()
    {
        var database = await TestDatabase.CreateMigratedAsync(server, Cancel);
        var (survey, draft) = Survey.Create(Guid.CreateVersion7(Now), AcmeId, "Donations 2026", ["en"], "en", AnnaId, Now);

        await using var context = AskwerkDbContext.Create(database.OwnerConnectionString);
        context.Tenants.Add(Tenant.Create(AcmeId, "Acme Spendenwerk", "acme", Now));
        context.Tenants.Add(Tenant.Create(OtherId, "Other GmbH", "other", Now));
        context.Users.Add(User.Create(AnnaId, "anna@acme.example", "Anna Berger", Now));
        context.Surveys.Add(survey);
        context.SurveyVersions.Add(draft);
        context.Responses.Add(SurveyResponse.Start(ResponseId, AcmeId, survey.Id, draft.Id, "en", "p1", "hash", Now));
        context.ResponseFiles.Add(ResponseFile.Create(Guid.CreateVersion7(Now), AcmeId, survey.Id, ResponseId, "q1", "Beleg.pdf", "application/pdf", 1200, "ab", $"{AcmeId:N}/responses/x", Now));
        await context.SaveChangesAsync(Cancel);

        return database;
    }
}
