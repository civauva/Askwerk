// SPDX-License-Identifier: AGPL-3.0-only
using System.Text.Json;
using System.Text.Json.Nodes;
using Askwerk.Domain.Surveys;

namespace Askwerk.Tests.Domain.Surveys;

/// <summary>Askwerk JSON from outside (AWK-125): read strictly, with each error at its place, and its schema.</summary>
public sealed class SurveyDefinitionJsonTests
{
    private static readonly string CorpusDirectory = Path.Combine(AppContext.BaseDirectory, "corpus", "definition-checks");

    private static JsonObject Minimal() => new()
    {
        ["schemaVersion"] = 1,
        ["languages"] = new JsonArray("de", "en"),
        ["defaultLanguage"] = "de",
        ["pages"] = new JsonArray(new JsonObject
        {
            ["id"] = "p1",
            ["questions"] = new JsonArray(new JsonObject
            {
                ["id"] = "q1",
                ["variable"] = "SAT_1",
                ["type"] = "rating",
                ["text"] = new JsonObject { ["de"] = "Wie zufrieden sind Sie?", ["en"] = "How satisfied are you?" },
                ["required"] = true,
                ["scale"] = new JsonObject { ["min"] = 1, ["max"] = 5 },
            }),
        }),
    };

    private static JsonElement Element(JsonNode node) => JsonSerializer.SerializeToElement(node);

    [Fact]
    public void Read_EveryCorpusDefinition_ComesBackUnchanged()
    {
        foreach (var file in Directory.GetFiles(CorpusDirectory, "*.json"))
        {
            var stored = JsonNode.Parse(File.ReadAllText(file))!["definition"]!;
            var definition = JsonSerializer.Deserialize<SurveyDefinition>(stored.ToJsonString(), SurveyDefinitionJson.Options)!;

            // Cases made to break the publish checks in this way are refused before that.
            if (!definition.Languages.Contains(definition.DefaultLanguage) || definition.Pages.Count == 0)
            {
                continue;
            }

            var exported = JsonSerializer.SerializeToElement(definition, SurveyDefinitionJson.Options);

            var (read, errors) = SurveyDefinitionJson.ReadStrict(exported);

            Assert.True(errors.Count == 0, $"{Path.GetFileName(file)}: {string.Join(", ", errors.Select(error => $"{error.Key}={string.Join('|', error.Value)}"))}");
            Assert.Equal(exported.GetRawText(), JsonSerializer.Serialize(read, SurveyDefinitionJson.Options));
        }
    }

    [Fact]
    public void Read_TheSchemaProperty_IsAllowed()
    {
        var json = Minimal();
        json.Insert(0, "$schema", SurveyDefinitionJson.SchemaId);

        var (read, errors) = SurveyDefinitionJson.ReadStrict(Element(json));

        Assert.Empty(errors);
        Assert.Equal("SAT_1", read!.Pages[0].Questions[0].Variable);
    }

    [Fact]
    public void Read_AMissingText_IsNamedAtItsPlace()
    {
        var json = Minimal();
        json["pages"]![0]!["questions"]![0]!.AsObject().Remove("text");

        var (read, errors) = SurveyDefinitionJson.ReadStrict(Element(json));

        Assert.Null(read);
        Assert.Equal(["required"], errors["pages[0].questions[0].text"]);
    }

    [Fact]
    public void Read_AnUnknownProperty_IsRefused()
    {
        var json = Minimal();
        json["pages"]![0]!["questions"]![0]!["colour"] = "red";

        var (read, errors) = SurveyDefinitionJson.ReadStrict(Element(json));

        Assert.Null(read);
        Assert.Equal(["unknown"], errors["pages[0].questions[0].colour"]);
    }

    [Fact]
    public void Read_AnUnknownQuestionType_IsInvalidAtItsPlace()
    {
        var json = Minimal();
        json["pages"]![0]!["questions"]![0]!["type"] = "slider-3d";

        var (_, errors) = SurveyDefinitionJson.ReadStrict(Element(json));

        Assert.Equal(["invalid"], errors["pages[0].questions[0].type"]);
    }

    [Fact]
    public void Read_ADefaultLanguageThatIsNotOffered_IsRefused()
    {
        var json = Minimal();
        json["defaultLanguage"] = "fr";

        var (read, errors) = SurveyDefinitionJson.ReadStrict(Element(json));

        Assert.Null(read);
        Assert.Equal(["default-language-not-offered"], errors["defaultLanguage"]);
    }

    [Fact]
    public void Read_NoLanguagesOrPages_AndAnotherSchemaVersion_AreRefused()
    {
        var json = Minimal();
        json["languages"] = new JsonArray();
        json["pages"] = new JsonArray();
        json["schemaVersion"] = 2;

        var (_, errors) = SurveyDefinitionJson.ReadStrict(Element(json));

        Assert.Equal(["languages-required"], errors["languages"]);
        Assert.Equal(["pages-required"], errors["pages"]);
        Assert.Equal(["schema-version-unknown"], errors["schemaVersion"]);
    }

    [Fact]
    public void Read_NotAnObject_IsRefusedAsAWhole()
    {
        var (read, errors) = SurveyDefinitionJson.ReadStrict(JsonSerializer.SerializeToElement("a survey"));

        Assert.Null(read);
        Assert.Equal(["invalid"], errors[""]);
    }

    [Fact]
    public void Schema_DescribesTheDefinition_WithTextsAsMapsAndTypesInKebabCase()
    {
        var schema = SurveyDefinitionJson.Schema();

        Assert.Equal(SurveyDefinitionJson.SchemaId, schema["$id"]!.GetValue<string>());
        Assert.Equal("https://json-schema.org/draft/2020-12/schema", schema["$schema"]!.GetValue<string>());
        Assert.Equal(["schemaVersion", "languages", "defaultLanguage", "pages"], schema["required"]!.AsArray().Select(name => name!.GetValue<string>()));
        Assert.False(schema["additionalProperties"]!.GetValue<bool>());
        Assert.NotNull(schema["properties"]!["$schema"]);

        var question = schema["properties"]!["pages"]!["items"]!["properties"]!["questions"]!["items"]!;
        Assert.Equal("object", question["properties"]!["text"]!["type"]!.GetValue<string>());
        Assert.Equal("string", question["properties"]!["text"]!["additionalProperties"]!["type"]!.GetValue<string>());
        Assert.Contains("single", question["properties"]!["type"]!["enum"]!.AsArray().Select(value => value!.GetValue<string>()));
    }
}
