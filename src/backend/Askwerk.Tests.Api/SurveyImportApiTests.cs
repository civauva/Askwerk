// SPDX-License-Identifier: AGPL-3.0-only
using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using Askwerk.Tests.Integration;

namespace Askwerk.Tests.Api;

/// <summary>
/// New survey → From a file (AWK-123, W67): the file is checked first (what was found and what changed), then the draft
/// is made with its import note, which the designer shows until someone closes it. Audited.
/// </summary>
public sealed class SurveyImportApiTests(PostgresServer server)
{
    private const string LimeSurvey = """
        <?xml version="1.0" encoding="UTF-8"?>
        <document>
         <LimeSurveyDocType>Survey</LimeSurveyDocType>
         <DBVersion>359</DBVersion>
         <languages><language>de</language></languages>
         <answers><rows>
          <row><qid>2</qid><code>A</code><answer>Auto</answer><sortorder>1</sortorder><language>de</language><scale_id>0</scale_id></row>
          <row><qid>2</qid><code>B</code><answer>Bus</answer><sortorder>2</sortorder><language>de</language><scale_id>0</scale_id></row>
         </rows></answers>
         <groups><rows><row><gid>1</gid><group_name>Anreise</group_name><group_order>0</group_order><language>de</language></row></rows></groups>
         <questions><rows>
          <row><qid>1</qid><parent_qid>0</parent_qid><gid>1</gid><type>T</type><title>Q1</title><question>Wie war deine Anreise?</question><mandatory>N</mandatory><question_order>0</question_order><language>de</language><scale_id>0</scale_id></row>
          <row><qid>2</qid><parent_qid>0</parent_qid><gid>1</gid><type>!</type><title>2nd</title><question>Womit bist du gekommen?</question><mandatory>N</mandatory><question_order>1</question_order><language>de</language><scale_id>0</scale_id></row>
         </rows></questions>
         <surveys><rows><row><sid>11</sid><language>de</language></row></rows></surveys>
         <surveys_languagesettings><rows><row><surveyls_language>de</surveyls_language><surveyls_title>Anreise</surveyls_title></row></rows></surveys_languagesettings>
        </document>
        """;

    private static CancellationToken Cancel => TestContext.Current.CancellationToken;

    private static Uri Url(string path) => new(path, UriKind.Relative);

    [Fact]
    public async Task Check_SaysWhatTheFileHoldsAndWhatChanges_WithoutMakingASurvey()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var client = await SurveysApiTests.SignedInOwnerAsync(factory);

        var response = await client.PostAsync(Url("/api/app/surveys/import/check"), File(LimeSurvey, "anreise.lss"), Cancel);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var preview = await response.Content.ReadFromJsonAsync<JsonElement>(Cancel);
        Assert.Equal("limesurvey", preview.GetProperty("source").GetString());
        Assert.Equal("3", preview.GetProperty("version").GetString());
        Assert.Equal("Anreise", preview.GetProperty("title").GetString());
        Assert.Equal(["de"], preview.GetProperty("languages").EnumerateArray().Select(language => language.GetString()));
        Assert.Equal((1, 2, 1, 1, 0), (preview.GetProperty("pages").GetInt32(), preview.GetProperty("questions").GetInt32(), preview.GetProperty("taken").GetInt32(), preview.GetProperty("simplified").GetInt32(), preview.GetProperty("leftOut").GetInt32()));
        var line = Assert.Single(preview.GetProperty("lines").EnumerateArray());
        Assert.Equal(("Q2ND", "simplified", "variable-renamed", "2nd"), (line.GetProperty("question").GetString(), line.GetProperty("kind").GetString(), line.GetProperty("code").GetString(), line.GetProperty("detail").GetString()));
        Assert.Equal(0L, (long)(await SurveysApiTests.ScalarAsync(factory, "SELECT count(*) FROM survey"))!);
    }

    [Theory]
    [InlineData("<html><body>Hello</body></html>", "not-a-survey-export")]
    [InlineData("<?xml version=\"1.0\"?><document><LimeSurveyDocType>Survey</LimeSurveyDocType><DBVersion>178</DBVersion></document>", "too-old")]
    public async Task Files_ThatCannotBeRead_AreRefusedAtTheFile(string content, string error)
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var client = await SurveysApiTests.SignedInOwnerAsync(factory);

        foreach (var path in new[] { "/api/app/surveys/import/check", "/api/app/surveys/import" })
        {
            var response = await client.PostAsync(Url(path), File(content, "export.xml"), Cancel);

            Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
            var problem = await response.Content.ReadFromJsonAsync<JsonElement>(Cancel);
            Assert.Equal(error, problem.GetProperty("errors").GetProperty("file")[0].GetString());
        }

        Assert.Equal(0L, (long)(await SurveysApiTests.ScalarAsync(factory, "SELECT count(*) FROM survey"))!);
    }

    [Fact]
    public async Task Files_OverTenMegabytes_AreRefused()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var client = await SurveysApiTests.SignedInOwnerAsync(factory);

        var response = await client.PostAsync(Url("/api/app/surveys/import/check"), File(new string(' ', (10 * 1024 * 1024) + 1), "big.lss"), Cancel);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal("file-too-large", (await response.Content.ReadFromJsonAsync<JsonElement>(Cancel)).GetProperty("errors").GetProperty("file")[0].GetString());
    }

    [Fact]
    public async Task Import_MakesTheDraftWithItsNote_AndTheNoteStaysUntilClosed()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var client = await SurveysApiTests.SignedInOwnerAsync(factory);

        var form = File(LimeSurvey, "anreise.lss");
        form.Add(new StringContent("Meine Anreise"), "title");
        var created = await client.PostAsync(Url("/api/app/surveys/import"), form, Cancel);

        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        var id = (await created.Content.ReadFromJsonAsync<JsonElement>(Cancel)).GetProperty("id").GetString();
        var draft = await client.GetFromJsonAsync<JsonElement>(Url($"/api/app/surveys/{id}/draft"), Cancel);

        Assert.Equal("Meine Anreise", draft.GetProperty("title").GetString());
        Assert.Equal(["Q1", "Q2ND"], draft.GetProperty("definition").GetProperty("pages")[0].GetProperty("questions").EnumerateArray().Select(question => question.GetProperty("variable").GetString()));
        var note = draft.GetProperty("importNote");
        Assert.Equal(("limesurvey", "anreise.lss"), (note.GetProperty("source").GetString(), note.GetProperty("fileName").GetString()));
        Assert.Equal("variable-renamed", Assert.Single(note.GetProperty("lines").EnumerateArray()).GetProperty("code").GetString());
        Assert.Equal(1L, (long)(await SurveysApiTests.ScalarAsync(factory, "SELECT count(*) FROM audit_log WHERE action = 'survey.imported' AND diff::jsonb ->> 'fileName' = 'anreise.lss' AND diff::jsonb ->> 'source' = 'limesurvey'"))!);

        var closed = await client.DeleteAsync(Url($"/api/app/surveys/{id}/import-note"), Cancel);

        Assert.Equal(HttpStatusCode.NoContent, closed.StatusCode);
        draft = await client.GetFromJsonAsync<JsonElement>(Url($"/api/app/surveys/{id}/draft"), Cancel);
        Assert.False(draft.TryGetProperty("importNote", out var gone) && gone.ValueKind != JsonValueKind.Null);
        Assert.Equal(1L, (long)(await SurveysApiTests.ScalarAsync(factory, "SELECT count(*) FROM audit_log WHERE action = 'survey.import-note-closed'"))!);
    }

    [Fact]
    public async Task Import_WithoutATitle_TakesTheFilesTitle()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var client = await SurveysApiTests.SignedInOwnerAsync(factory);

        var created = await client.PostAsync(Url("/api/app/surveys/import"), File(LimeSurvey, "anreise.lss"), Cancel);
        var id = (await created.Content.ReadFromJsonAsync<JsonElement>(Cancel)).GetProperty("id").GetString();

        Assert.Equal("Anreise", (await client.GetFromJsonAsync<JsonElement>(Url($"/api/app/surveys/{id}/draft"), Cancel)).GetProperty("title").GetString());
    }

    private static MultipartFormDataContent File(string content, string name)
    {
        var form = new MultipartFormDataContent();
        form.Add(new ByteArrayContent(Encoding.UTF8.GetBytes(content)), "file", name);
        return form;
    }
}
