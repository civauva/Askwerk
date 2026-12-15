// SPDX-License-Identifier: AGPL-3.0-only
using System.Data.Common;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Askwerk.Bridge;
using Askwerk.Tests.Integration;
using DotNet.Testcontainers.Builders;
using DotNet.Testcontainers.Containers;
using Microsoft.Extensions.Logging.Abstractions;

namespace Askwerk.Tests.Api;

/// <summary>
/// The bridge end to end (W50, AWK-106; W51, AWK-107): Askwerk in the test, the bridge's own engine, and a real database
/// of each kind. One table, head and rows, and CRM style (find or create, a key flowing on, translate, per question,
/// custom SQL, CSV and Excel files) write a response; a second round writes nothing twice; a response's old rows are
/// replaced; a skipped response is written again after the fix; a test writes and rolls back. SQL Server and MySQL run
/// in containers in the full run; PostgreSQL always.
/// </summary>
public abstract class BridgeDatabaseTests(PostgresServer server)
{
    private static CancellationToken Cancel => TestContext.Current.CancellationToken;

    private static Uri Url(string path) => new(path, UriKind.Relative);

    /// <summary>The database for the test: provider, connection string and its tables' prefix.</summary>
    /// <returns>The target.</returns>
    protected abstract Task<(string Provider, string ConnectionString, string Prefix)> TargetAsync();

    /// <summary>The tables of the lead system, in its dialect: answer, answer_head, answer_row, campaign, contact, contact_answer and person with P1.</summary>
    protected abstract string[] CreateTables { get; }

    /// <summary>The Askwerk server.</summary>
    protected PostgresServer Server { get; } = server;

    private static async Task<object?> ScalarAsync(Database database, string sql)
    {
        await using var connection = await database.OpenAsync(Cancel);
        await using var command = connection.CreateCommand();
        command.CommandText = sql;

        return await command.ExecuteScalarAsync(Cancel);
    }

    private static async Task ExecuteAsync(Database database, params string[] sql)
    {
        await using var connection = await database.OpenAsync(Cancel);

        foreach (var statement in sql)
        {
            await using var command = connection.CreateCommand();
            command.CommandText = statement;
            await command.ExecuteNonQueryAsync(Cancel);
        }
    }

    private static async Task RespondAsync(AskwerkApiFactory factory, string surveyId, int satisfied)
    {
        using var respondent = await factory.CreateReadyClientAsync();
        (await respondent.PostAsJsonAsync(Url($"/api/app/run/{surveyId}/response"), new { language = "en" }, Cancel)).EnsureSuccessStatusCode();
        (await respondent.PutAsJsonAsync(Url($"/api/app/run/{surveyId}/response/pages/p1"), new { answers = new { q1 = new { number = satisfied } } }, Cancel)).EnsureSuccessStatusCode();
        (await respondent.PutAsJsonAsync(Url($"/api/app/run/{surveyId}/response/pages/p2"), new { answers = new { q3 = new { option = "1" } } }, Cancel)).EnsureSuccessStatusCode();
        (await respondent.PostAsync(Url($"/api/app/run/{surveyId}/response/complete"), null, Cancel)).EnsureSuccessStatusCode();
    }

    private static int Count(object? value) => Convert.ToInt32(value, System.Globalization.CultureInfo.InvariantCulture);

    private static object Column(string column, string from, string? text = null) => new { column, from, text };

    /// <summary>The whole way: pair, report, four mappings, rounds, a skipped response written again, a test.</summary>
    /// <returns>A task.</returns>
    protected async Task RunAsync()
    {
        var target = TargetAsync();
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(Server);
        using var owner = await SurveysApiTests.SignedInOwnerAsync(factory);
        var surveyId = await SurveysApiTests.CreateSurveyAsync(owner);
        (await owner.PutAsJsonAsync(Url($"/api/app/surveys/{surveyId}/draft"), new { definition = RunnerApiTests.Definition() }, Cancel)).EnsureSuccessStatusCode();
        (await owner.PostAsync(Url($"/api/app/surveys/{surveyId}/publish"), null, Cancel)).EnsureSuccessStatusCode();
        await RespondAsync(factory, surveyId, 4);

        var (provider, connectionString, prefix) = await target;
        var database = Database.Of(new ConnectionOptions { Provider = provider, ConnectionString = connectionString });
        await ExecuteAsync(database, CreateTables);
        string T(string table) => database.Quote(prefix + table);
        var drop = Directory.CreateTempSubdirectory("askwerk-bridge-");
        var (http, bridgeId) = await BridgesApiTests.PairedAsync(factory, owner);
        using var _ = http;
        var options = new BridgeOptions
        {
            Connections = new() { ["crm"] = new ConnectionOptions { Provider = provider, ConnectionString = connectionString } },
            Folders = new() { ["drop"] = new FolderOptions { Path = drop.FullName } },
            AllowCustomSql = true,
        };
        var engine = new BridgeEngine(new AskwerkClient(http), options, NullLogger<BridgeEngine>.Instance);
        await engine.ReportAsync(Cancel);

        var reported = (await owner.GetFromJsonAsync<JsonElement>(Url("/api/app/bridges"), Cancel)).GetProperty("bridges")[0];
        var bridge = reported.GetProperty("connections")[0];
        Assert.True(bridge.GetProperty("reachable").GetBoolean(), bridge.GetProperty("error").GetString());
        Assert.True(reported.GetProperty("folders")[0].GetProperty("reachable").GetBoolean());
        Assert.True(reported.GetProperty("customSql").GetBoolean());
        var tables = bridge.GetProperty("tables").EnumerateArray().ToDictionary(table => table.GetProperty("name").GetString()!, table => table.GetProperty("columns"));
        var id = tables[$"{prefix}answer"].EnumerateArray().First(column => column.GetProperty("name").GetString() == "id");
        Assert.True(id.GetProperty("generated").GetBoolean());
        Assert.True(tables[$"{prefix}answer"].EnumerateArray().First(column => column.GetProperty("name").GetString() == "question").GetProperty("required").GetBoolean());

        // An old row of this response, from before: the bridge replaces a response's rows, it never adds twice.
        var oneTable = new
        {
            recipe = "one-table",
            steps = new object[]
            {
                new { kind = "each-answer", name = "answers", table = $"{prefix}answer", columns = new[] { Column("response_id", "response.id"), Column("person_nr", "participant.externalId"), Column("question", "answer.question"), Column("value", "answer.value"), Column("completed_on", "response.completedAt") } },
            },
        };
        var preview = await (await owner.PostAsJsonAsync(Url("/api/app/bridges/mappings/preview"), new { bridgeId, connection = "crm", settings = oneTable, surveyId }, Cancel)).Content.ReadFromJsonAsync<JsonElement>(Cancel);
        var responseId = preview.GetProperty("response").GetProperty("id").GetString();
        await ExecuteAsync(database, $"INSERT INTO {T("answer")} (response_id, question, value) VALUES ('{responseId}', 'OLD', 'x')");

        var headAndRows = new
        {
            recipe = "head-rows",
            steps = new object[]
            {
                new { kind = "create", name = "head", table = $"{prefix}answer_head", key = "id", columns = new[] { Column("response_id", "response.id"), Column("completed_on", "response.completedAt") } },
                new { kind = "each-answer", name = "rows", table = $"{prefix}answer_row", columns = new[] { Column("head_id", "step:head.id"), Column("variable", "answer.variable"), Column("label", "answer.label") } },
            },
        };

        // CRM style: the campaign is found (or made once), a contact gets its key, the answers point to the contact.
        var crm = new
        {
            recipe = "crm",
            steps = new object[]
            {
                new { kind = "find", name = "campaign", table = $"{prefix}campaign", where = new[] { Column("code", "survey.code") }, missing = "create", key = "id" },
                new { kind = "create", name = "contact", table = $"{prefix}contact", key = "id", columns = new[] { Column("campaign_id", "step:campaign.id"), Column("person_nr", "participant.externalId"), Column("type", "fixed", "19"), Column("memo", "fixed", "Askwerk {response.id}") } },
                new { kind = "translate", name = "yn", of = "answer.value", values = new[] { new { from = "1", to = "J" }, new { from = "0", to = "N" } }, otherwise = "keep" },
                new { kind = "each-answer", name = "rows", table = $"{prefix}contact_answer", per = "question", questions = new[] { new { question = "SAT", code = "SATISFACTION" }, new { question = "BEFORE", code = "" } }, others = "text", columns = new[] { Column("contact_id", "step:contact.id"), Column("question", "answer.question"), Column("value", "step:yn"), Column("free_text", "answer.text") } },
                new { kind = "sql", name = "touch", sql = $"UPDATE {T("person")} SET last_survey = @response.completedAt WHERE number = 'P1'" },
                new { kind = "file", name = "csv", folder = "drop", format = "csv", rows = "answer", fileName = "answers-{survey.code}.csv", columns = new[] { Column("response", "response.id"), Column("question", "answer.question"), Column("value", "answer.value") } },
                new { kind = "file", name = "excel", folder = "drop", format = "xlsx", fileName = "answers.xlsx", columns = new[] { Column("response", "response.id"), Column("contact", "step:contact.id") } },
            },
        };

        // A Find that skips: no person P2 yet, so every response waits until it is there and is written again.
        var strict = new
        {
            recipe = "own",
            onChange = "replace",
            steps = new object[]
            {
                new { kind = "find", name = "person", table = $"{prefix}person", where = new[] { Column("number", "fixed", "P2") }, missing = "skip", key = "id" },
                new { kind = "create", name = "contact", table = $"{prefix}contact", key = "id", columns = new[] { Column("campaign_id", "fixed", "0"), Column("person_nr", "step:person.number"), Column("type", "fixed", "7") } },
            },
        };

        async Task<string> CreateAsync(string name, object settings)
        {
            var created = await owner.PostAsJsonAsync(Url("/api/app/bridges/mappings"), new { bridgeId, name, connection = "crm", settings, surveyIds = new[] { surveyId } }, Cancel);
            Assert.True(created.StatusCode == HttpStatusCode.Created, await created.Content.ReadAsStringAsync(Cancel));

            return (await created.Content.ReadFromJsonAsync<JsonElement>(Cancel)).GetProperty("id").GetString()!;
        }

        var mappingId = await CreateAsync("Answers", oneTable);
        await CreateAsync("Heads and rows", headAndRows);
        var crmId = await CreateAsync("CRM", crm);
        var strictId = await CreateAsync("Strict", strict);

        await engine.RunOnceAsync(Cancel);

        foreach (var written in new[] { mappingId, crmId })
        {
            var detail = await owner.GetFromJsonAsync<JsonElement>(Url($"/api/app/bridges/mappings/{written}"), Cancel);
            Assert.True(detail.GetProperty("mapping").GetProperty("lastStatus").GetString() == "ok", detail.GetProperty("mapping").GetProperty("lastMessage").GetString());
        }

        var answers = Count(await ScalarAsync(database, $"SELECT COUNT(*) FROM {T("answer")}"));
        Assert.True(answers >= 2);
        Assert.Equal(0, Count(await ScalarAsync(database, $"SELECT COUNT(*) FROM {T("answer")} WHERE question = 'OLD'")));
        Assert.Equal("4", await ScalarAsync(database, $"SELECT value FROM {T("answer")} WHERE question = 'SAT'"));
        Assert.NotEqual(DBNull.Value, await ScalarAsync(database, $"SELECT completed_on FROM {T("answer")} WHERE question = 'SAT'"));
        Assert.Equal(1, Count(await ScalarAsync(database, $"SELECT COUNT(*) FROM {T("answer_head")}")));
        Assert.Equal(answers, Count(await ScalarAsync(database, $"SELECT COUNT(*) FROM {T("answer_row")} r JOIN {T("answer_head")} h ON h.id = r.head_id")));

        Assert.Equal(1, Count(await ScalarAsync(database, $"SELECT COUNT(*) FROM {T("campaign")}")));
        Assert.Equal($"Askwerk {responseId}", await ScalarAsync(database, $"SELECT memo FROM {T("contact")} WHERE type = 19"));
        Assert.Equal("4", await ScalarAsync(database, $"SELECT a.value FROM {T("contact_answer")} a JOIN {T("contact")} c ON c.id = a.contact_id WHERE a.question = 'SATISFACTION'"));
        Assert.Equal("J", await ScalarAsync(database, $"SELECT value FROM {T("contact_answer")} WHERE question = 'BEFORE'"));
        Assert.Equal(0, Count(await ScalarAsync(database, $"SELECT COUNT(*) FROM {T("contact_answer")} WHERE free_text IS NULL AND value IS NULL")));
        Assert.NotEqual(DBNull.Value, await ScalarAsync(database, $"SELECT last_survey FROM {T("person")} WHERE number = 'P1'"));
        var csv = await File.ReadAllLinesAsync(Directory.GetFiles(drop.FullName, "answers-*.csv").Single(), Cancel);
        Assert.Equal("response;question;value", csv[0]);
        Assert.Contains(csv, line => line.EndsWith(";SAT;4", StringComparison.Ordinal));
        Assert.Equal(2, Xlsx.Read(await File.ReadAllBytesAsync(Path.Combine(drop.FullName, "answers.xlsx"), Cancel)).Count);

        var skipped = await owner.GetFromJsonAsync<JsonElement>(Url($"/api/app/bridges/mappings/{strictId}"), Cancel);
        Assert.Equal(("skipped", $"no row in {prefix}person with number P2"), (skipped.GetProperty("writes")[0].GetProperty("status").GetString(), skipped.GetProperty("writes")[0].GetProperty("message").GetString()));
        Assert.Equal(1, skipped.GetProperty("stats").GetProperty("skipped").GetInt32());

        // A second round has nothing new; a new response is added beside the first; the campaign is found this time.
        await engine.RunOnceAsync(Cancel);
        Assert.Equal(answers, Count(await ScalarAsync(database, $"SELECT COUNT(*) FROM {T("answer")}")));
        await RespondAsync(factory, surveyId, 2);
        await engine.RunOnceAsync(Cancel);
        Assert.Equal(answers * 2, Count(await ScalarAsync(database, $"SELECT COUNT(*) FROM {T("answer")}")));
        Assert.Equal(2, Count(await ScalarAsync(database, $"SELECT COUNT(*) FROM {T("answer_head")}")));
        Assert.Equal(1, Count(await ScalarAsync(database, $"SELECT COUNT(*) FROM {T("campaign")}")));
        Assert.Equal(2, Count(await ScalarAsync(database, $"SELECT COUNT(*) FROM {T("contact")} WHERE type = 19")));
        Assert.Equal(3, Xlsx.Read(await File.ReadAllBytesAsync(Path.Combine(drop.FullName, "answers.xlsx"), Cancel)).Count);

        // After the fix (person P2 is there), the skipped responses are written again with one click.
        await ExecuteAsync(database, $"INSERT INTO {T("person")} (number) VALUES ('P2')");
        Assert.Equal(HttpStatusCode.Accepted, (await owner.PostAsync(Url($"/api/app/bridges/mappings/{strictId}/replay"), null, Cancel)).StatusCode);
        await engine.RunOnceAsync(Cancel);
        var replayed = await owner.GetFromJsonAsync<JsonElement>(Url($"/api/app/bridges/mappings/{strictId}"), Cancel);
        Assert.All(replayed.GetProperty("writes").EnumerateArray(), write => Assert.Equal("written", write.GetProperty("status").GetString()));
        Assert.Equal(2, Count(await ScalarAsync(database, $"SELECT COUNT(*) FROM {T("contact")} WHERE type = 7 AND person_nr = 'P2'")));
        Assert.False(replayed.GetProperty("mapping").GetProperty("replayWaiting").GetBoolean());

        // A test writes the newest responses and rolls them back.
        Assert.Equal(HttpStatusCode.Accepted, (await owner.PostAsync(Url($"/api/app/bridges/mappings/{mappingId}/test"), null, Cancel)).StatusCode);
        await engine.RunOnceAsync(Cancel);
        var runs = (await owner.GetFromJsonAsync<JsonElement>(Url($"/api/app/bridges/mappings/{mappingId}"), Cancel)).GetProperty("runs");
        var test = runs.EnumerateArray().First(run => run.GetProperty("test").GetBoolean());
        Assert.Equal(("ok", "Test: 2 responses written and rolled back."), (test.GetProperty("status").GetString(), test.GetProperty("message").GetString()));
        Assert.Equal(answers * 2, Count(await ScalarAsync(database, $"SELECT COUNT(*) FROM {T("answer")}")));
        drop.Delete(recursive: true);
    }

    /// <summary>Fetch people (W62, AWK-111): a view is reported and read by conditions; a test sends nobody and shows
    /// the first rows, by External ID, empty ones last; Run now invites, by letter; a row without an External ID is refused with its number.</summary>
    /// <returns>A task.</returns>
    protected async Task FetchPeopleAsync()
    {
        var target = TargetAsync();
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(Server);
        using var owner = await SurveysApiTests.SignedInOwnerAsync(factory);
        var surveyId = await SurveysApiTests.CreateSurveyAsync(owner);
        (await owner.PutAsJsonAsync(Url($"/api/app/surveys/{surveyId}/draft"), new { definition = RunnerApiTests.Definition() }, Cancel)).EnsureSuccessStatusCode();
        (await owner.PostAsync(Url($"/api/app/surveys/{surveyId}/publish"), null, Cancel)).EnsureSuccessStatusCode();

        var (provider, connectionString, prefix) = await target;
        var database = Database.Of(new ConnectionOptions { Provider = provider, ConnectionString = connectionString });
        await ExecuteAsync(database, CreateTables);
        string Row(string? person, string first, string last, int list, long contact) =>
            $"INSERT INTO {database.Quote(prefix + "prospect")} (person_no, first_name, last_name, list_no, contact_no) VALUES ({(person is null ? "NULL" : $"'{person}'")}, '{first}', '{last}', {list}, {contact})";
        await ExecuteAsync(database, Row("100482", "Anna", "Berger", 4, 880112), Row("100517", "Josef", "Huber", 4, 880113), Row(null, "Maria", "Gruber", 4, 880114), Row("100530", "Karl", "Wolf", 7, 880115), Row("100611", "Eva", "Lang", 9, 880116));
        var (http, bridgeId) = await BridgesApiTests.PairedAsync(factory, owner);
        using var _ = http;
        var options = new BridgeOptions { Connections = new() { ["crm"] = new ConnectionOptions { Provider = provider, ConnectionString = connectionString } } };
        var engine = new BridgeEngine(new AskwerkClient(http), options, NullLogger<BridgeEngine>.Instance);
        await engine.ReportAsync(Cancel);
        var view = $"{prefix}prospect_open";
        var reported = (await owner.GetFromJsonAsync<JsonElement>(Url("/api/app/bridges"), Cancel)).GetProperty("bridges")[0].GetProperty("connections")[0];
        Assert.Contains(view, reported.GetProperty("tables").EnumerateArray().Select(table => table.GetProperty("name").GetString()));

        var settings = new
        {
            recipe = "people",
            steps = Array.Empty<object>(),
            people = new
            {
                table = view,
                where = new[] { new { column = "list_no", values = new[] { "4", "7" } } },
                externalId = "person_no",
                firstName = "first_name",
                lastName = "last_name",
                fields = new[] { new { column = "contact_no", name = "contact_no" } },
            },
        };
        var created = await owner.PostAsJsonAsync(Url("/api/app/bridges/mappings"), new { bridgeId, name = "Donors", connection = "crm", settings, surveyIds = new[] { surveyId } }, Cancel);
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        var mappingId = (await created.Content.ReadFromJsonAsync<JsonElement>(Cancel)).GetProperty("id").GetString();
        async Task<JsonElement> RunsAsync() => (await owner.GetFromJsonAsync<JsonElement>(Url($"/api/app/bridges/mappings/{mappingId}"), Cancel)).GetProperty("runs");

        // Manual and not asked: a round does nothing.
        await engine.RunOnceAsync(Cancel);
        Assert.Equal(0, (await RunsAsync()).GetArrayLength());

        // A test: counts, the first rows as a sample, nobody invited.
        Assert.Equal(HttpStatusCode.Accepted, (await owner.PostAsync(Url($"/api/app/bridges/mappings/{mappingId}/test"), null, Cancel)).StatusCode);
        await engine.RunOnceAsync(Cancel);
        var test = (await RunsAsync())[0];
        Assert.True(test.GetProperty("test").GetBoolean());
        var counted = test.GetProperty("people");
        Assert.Equal((4, 3, 0), (counted.GetProperty("matched").GetInt32(), counted.GetProperty("invited").GetInt32(), counted.GetProperty("updated").GetInt32()));
        var sample = counted.GetProperty("sample");
        Assert.Equal(4, sample.GetArrayLength());
        Assert.Equal(("100482", "880112"), (sample[0].GetProperty("externalId").GetString(), sample[0].GetProperty("fields").GetProperty("contact_no").GetString()));
        Assert.Equal(0, (await owner.GetFromJsonAsync<JsonElement>(Url($"/api/app/surveys/{surveyId}/participants"), Cancel)).GetProperty("total").GetInt32());

        // Run now: three invited by letter, the row without a person number refused with its number.
        Assert.Equal(HttpStatusCode.Accepted, (await owner.PostAsync(Url($"/api/app/bridges/mappings/{mappingId}/run"), null, Cancel)).StatusCode);
        await engine.RunOnceAsync(Cancel);
        var run = (await RunsAsync())[0];
        Assert.False(run.GetProperty("test").GetBoolean());
        Assert.Equal("warning", run.GetProperty("status").GetString());
        Assert.Equal((4, 3), (run.GetProperty("people").GetProperty("matched").GetInt32(), run.GetProperty("people").GetProperty("invited").GetInt32()));
        var refused = Assert.Single(run.GetProperty("people").GetProperty("refused").EnumerateArray());
        Assert.Equal((4, "external-id-required"), (refused.GetProperty("row").GetInt32(), refused.GetProperty("code").GetString()));
        var people = await owner.GetFromJsonAsync<JsonElement>(Url($"/api/app/surveys/{surveyId}/participants"), Cancel);
        Assert.Equal(["100482", "100517", "100530"], people.GetProperty("items").EnumerateArray().Select(person => person.GetProperty("externalId").GetString()).Order(StringComparer.Ordinal));

        // Done: the next round does nothing again.
        await engine.RunOnceAsync(Cancel);
        Assert.Equal(2, (await RunsAsync()).GetArrayLength());
    }
}

/// <summary>The bridge on PostgreSQL: an empty database on the test server.</summary>
/// <param name="server">The test server.</param>
public sealed class BridgePostgresTests(PostgresServer server) : BridgeDatabaseTests(server)
{
    /// <inheritdoc />
    protected override string[] CreateTables =>
    [
        "CREATE TABLE public.answer (id serial PRIMARY KEY, response_id text NOT NULL, person_nr text, question text NOT NULL, value text, completed_on timestamp)",
        "CREATE TABLE public.answer_head (id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY, response_id uuid NOT NULL, completed_on timestamptz)",
        "CREATE TABLE public.answer_row (head_id int NOT NULL REFERENCES public.answer_head (id), variable text NOT NULL, label text)",
        "CREATE TABLE public.campaign (id serial PRIMARY KEY, code text NOT NULL)",
        "CREATE TABLE public.contact (id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY, campaign_id int NOT NULL, person_nr text, type int NOT NULL, memo varchar(200))",
        "CREATE TABLE public.contact_answer (contact_id int NOT NULL REFERENCES public.contact (id), question text NOT NULL, value text, free_text text)",
        "CREATE TABLE public.person (id serial PRIMARY KEY, number text NOT NULL, last_survey timestamp)",
        "INSERT INTO public.person (number) VALUES ('P1')",
        "CREATE TABLE public.prospect (id serial PRIMARY KEY, person_no varchar(20), first_name text, last_name text, list_no int NOT NULL, contact_no bigint)",
        "CREATE VIEW public.prospect_open AS SELECT person_no, first_name, last_name, list_no, contact_no FROM public.prospect",
    ];

    /// <inheritdoc />
    protected override async Task<(string Provider, string ConnectionString, string Prefix)> TargetAsync() =>
        ("postgresql", await Server.CreateDatabaseAsync(migrated: false), "public.");

    [Fact]
    public Task EveryStepKind_WritesEachResponseOnce_SkippedOnesAgain_AndATestRollsBack() => RunAsync();

    [Fact]
    public Task FetchPeople_ReadsAView_TestsWithASample_AndInvitesOnRunNow() => FetchPeopleAsync();
}

/// <summary>The bridge on SQL Server, in a container.</summary>
/// <param name="server">The test server.</param>
public sealed class BridgeSqlServerTests(PostgresServer server) : BridgeDatabaseTests(server), IAsyncLifetime
{
    private const string Password = "Askwerk-Bridge-1";

    private readonly IContainer sql = new ContainerBuilder("mcr.microsoft.com/mssql/server:2022-latest")
        .WithEnvironment("ACCEPT_EULA", "Y")
        .WithEnvironment("MSSQL_PID", "Developer")
        .WithEnvironment("MSSQL_SA_PASSWORD", Password)
        .WithPortBinding(1433, true)
        .Build();

    public static bool Enabled => Environment.GetEnvironmentVariable("ASKWERK_TEST_SQLSERVER") == "1";

    /// <inheritdoc />
    protected override string[] CreateTables =>
    [
        "CREATE TABLE dbo.answer (id int IDENTITY PRIMARY KEY, response_id nvarchar(64) NOT NULL, person_nr nvarchar(50) NULL, question nvarchar(100) NOT NULL, value nvarchar(400) NULL, completed_on datetime2 NULL)",
        "CREATE TABLE dbo.answer_head (id int IDENTITY PRIMARY KEY, response_id uniqueidentifier NOT NULL, completed_on datetimeoffset NULL)",
        "CREATE TABLE dbo.answer_row (head_id int NOT NULL REFERENCES dbo.answer_head (id), variable nvarchar(100) NOT NULL, label nvarchar(400) NULL)",
        "CREATE TABLE dbo.campaign (id int IDENTITY PRIMARY KEY, code nvarchar(20) NOT NULL)",
        "CREATE TABLE dbo.contact (id int IDENTITY PRIMARY KEY, campaign_id int NOT NULL, person_nr nvarchar(50) NULL, type int NOT NULL, memo nvarchar(200) NULL)",
        "CREATE TABLE dbo.contact_answer (contact_id int NOT NULL REFERENCES dbo.contact (id), question nvarchar(100) NOT NULL, value nvarchar(400) NULL, free_text nvarchar(400) NULL)",
        "CREATE TABLE dbo.person (id int IDENTITY PRIMARY KEY, number nvarchar(20) NOT NULL, last_survey datetime2 NULL)",
        "INSERT INTO dbo.person (number) VALUES ('P1')",
        "CREATE TABLE dbo.prospect (id int IDENTITY PRIMARY KEY, person_no nvarchar(20) NULL, first_name nvarchar(50) NULL, last_name nvarchar(50) NULL, list_no int NOT NULL, contact_no bigint NULL)",
        "CREATE VIEW dbo.prospect_open AS SELECT person_no, first_name, last_name, list_no, contact_no FROM dbo.prospect",
    ];

    /// <inheritdoc />
    public async ValueTask InitializeAsync()
    {
        if (Enabled)
        {
            await sql.StartAsync(TestContext.Current.CancellationToken);
        }
    }

    /// <inheritdoc />
    public async ValueTask DisposeAsync()
    {
        await sql.DisposeAsync();
        GC.SuppressFinalize(this);
    }

    /// <inheritdoc />
    protected override async Task<(string Provider, string ConnectionString, string Prefix)> TargetAsync()
    {
        var master = $"Server={sql.Hostname},{sql.GetMappedPublicPort(1433)};User Id=sa;Password={Password};TrustServerCertificate=true";
        await ReadyAsync(new SqlServerDatabase(master), "CREATE DATABASE crm");

        return ("sqlserver", master + ";Database=crm", "dbo.");
    }

    [Fact(SkipUnless = nameof(Enabled), Skip = "SQL Server runs in the full run only (ASKWERK_TEST_SQLSERVER=1).")]
    public Task EveryStepKind_WritesEachResponseOnce_SkippedOnesAgain_AndATestRollsBack() => RunAsync();

    [Fact(SkipUnless = nameof(Enabled), Skip = "SQL Server runs in the full run only (ASKWERK_TEST_SQLSERVER=1).")]
    public Task FetchPeople_ReadsAView_TestsWithASample_AndInvitesOnRunNow() => FetchPeopleAsync();

    internal static async Task ReadyAsync(Database database, string sql)
    {
        for (var attempt = 0; ; attempt++)
        {
            try
            {
                await using var connection = await database.OpenAsync(TestContext.Current.CancellationToken);
                await using var command = connection.CreateCommand();
                command.CommandText = sql;
                await command.ExecuteNonQueryAsync(TestContext.Current.CancellationToken);

                return;
            }
            catch (DbException) when (attempt < 90)
            {
                await Task.Delay(1000, TestContext.Current.CancellationToken);
            }
        }
    }
}

/// <summary>The bridge on MySQL (MariaDB speaks the same), in a container.</summary>
/// <param name="server">The test server.</param>
public sealed class BridgeMySqlTests(PostgresServer server) : BridgeDatabaseTests(server), IAsyncLifetime
{
    private readonly IContainer mysql = new ContainerBuilder("mysql:8.4")
        .WithEnvironment("MYSQL_ROOT_PASSWORD", "askwerk")
        .WithEnvironment("MYSQL_DATABASE", "crm")
        .WithPortBinding(3306, true)
        .Build();

    public static bool Enabled => Environment.GetEnvironmentVariable("ASKWERK_TEST_MYSQL") == "1";

    /// <inheritdoc />
    protected override string[] CreateTables =>
    [
        "CREATE TABLE answer (id int AUTO_INCREMENT PRIMARY KEY, response_id varchar(64) NOT NULL, person_nr varchar(50) NULL, question varchar(100) NOT NULL, value varchar(400) NULL, completed_on datetime NULL)",
        "CREATE TABLE answer_head (id int AUTO_INCREMENT PRIMARY KEY, response_id char(36) NOT NULL, completed_on timestamp NULL)",
        "CREATE TABLE answer_row (head_id int NOT NULL, variable varchar(100) NOT NULL, label varchar(400) NULL, FOREIGN KEY (head_id) REFERENCES answer_head (id))",
        "CREATE TABLE campaign (id int AUTO_INCREMENT PRIMARY KEY, code varchar(20) NOT NULL)",
        "CREATE TABLE contact (id int AUTO_INCREMENT PRIMARY KEY, campaign_id int NOT NULL, person_nr varchar(50) NULL, type int NOT NULL, memo varchar(200) NULL)",
        "CREATE TABLE contact_answer (contact_id int NOT NULL, question varchar(100) NOT NULL, value varchar(400) NULL, free_text varchar(400) NULL, FOREIGN KEY (contact_id) REFERENCES contact (id))",
        "CREATE TABLE person (id int AUTO_INCREMENT PRIMARY KEY, number varchar(20) NOT NULL, last_survey datetime NULL)",
        "INSERT INTO person (number) VALUES ('P1')",
        "CREATE TABLE prospect (id int AUTO_INCREMENT PRIMARY KEY, person_no varchar(20) NULL, first_name varchar(50) NULL, last_name varchar(50) NULL, list_no int NOT NULL, contact_no bigint NULL)",
        "CREATE VIEW prospect_open AS SELECT person_no, first_name, last_name, list_no, contact_no FROM prospect",
    ];

    /// <inheritdoc />
    public async ValueTask InitializeAsync()
    {
        if (Enabled)
        {
            await mysql.StartAsync(TestContext.Current.CancellationToken);
        }
    }

    /// <inheritdoc />
    public async ValueTask DisposeAsync()
    {
        await mysql.DisposeAsync();
        GC.SuppressFinalize(this);
    }

    /// <inheritdoc />
    protected override async Task<(string Provider, string ConnectionString, string Prefix)> TargetAsync()
    {
        var connectionString = $"Server={mysql.Hostname};Port={mysql.GetMappedPublicPort(3306)};User ID=root;Password=askwerk;Database=crm";
        await BridgeSqlServerTests.ReadyAsync(new MySqlDatabase(connectionString), "SELECT 1");

        return ("mysql", connectionString, "");
    }

    [Fact(SkipUnless = nameof(Enabled), Skip = "MySQL runs in the full run only (ASKWERK_TEST_MYSQL=1).")]
    public Task EveryStepKind_WritesEachResponseOnce_SkippedOnesAgain_AndATestRollsBack() => RunAsync();

    [Fact(SkipUnless = nameof(Enabled), Skip = "MySQL runs in the full run only (ASKWERK_TEST_MYSQL=1).")]
    public Task FetchPeople_ReadsAView_TestsWithASample_AndInvitesOnRunNow() => FetchPeopleAsync();
}
