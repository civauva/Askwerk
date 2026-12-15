// SPDX-License-Identifier: AGPL-3.0-only
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.Json.Schema;
using System.Text.Json.Serialization;
using System.Text.Json.Serialization.Metadata;
using System.Text.RegularExpressions;

namespace Askwerk.Domain.Surveys;

/// <summary>JSON settings for definitions: camelCase properties and kebab-case enum values, as in packages/schema.</summary>
public static partial class SurveyDefinitionJson
{
    /// <summary>The id of Askwerk JSON's schema (AWK-125); exported definitions name it as $schema.</summary>
    public const string SchemaId = "https://askwerk.org/schemas/survey.json";

    private static readonly Lazy<string> SchemaText = new(() => BuildSchema().ToJsonString(new JsonSerializerOptions { WriteIndented = true, Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping }) + "\n");

    /// <summary>The options every reader and writer of a definition uses.</summary>
    public static JsonSerializerOptions Options { get; } = new(JsonSerializerDefaults.Web)
    {
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
        Converters = { new JsonStringEnumConverter(JsonNamingPolicy.KebabCaseLower, allowIntegerValues: false) },
    };

    /// <summary>
    /// The options for a definition from outside (AWK-125): no unknown properties, no missing required ones, and no
    /// null where the definition has no room for it.
    /// </summary>
    private static JsonSerializerOptions StrictOptions { get; } = new(Options)
    {
        TypeInfoResolver = new DefaultJsonTypeInfoResolver(),
        UnmappedMemberHandling = JsonUnmappedMemberHandling.Disallow,
        NumberHandling = JsonNumberHandling.Strict,
        RespectNullableAnnotations = true,
        RespectRequiredConstructorParameters = true,
    };

    /// <summary>
    /// Reads Askwerk JSON from outside (Public API, AWK-125). A $schema property is allowed. Errors are keyed by their
    /// place in the definition (e.g. pages[0].questions[2].text; "" for the whole), with the codes required, unknown,
    /// invalid, languages-required, default-language-not-offered, pages-required and schema-version-unknown. The
    /// publish checks still run at publishing; this only makes sure the designer can open what is stored.
    /// </summary>
    /// <param name="json">The definition.</param>
    /// <returns>The definition, or null and the errors.</returns>
    public static (SurveyDefinition? Definition, IReadOnlyDictionary<string, string[]> Errors) ReadStrict(JsonElement json)
    {
        var errors = new Dictionary<string, string[]>(StringComparer.Ordinal);

        if (json.ValueKind != JsonValueKind.Object)
        {
            errors[""] = ["invalid"];

            return (null, errors);
        }

        var node = JsonObject.Create(json)!;
        node.Remove("$schema");
        SurveyDefinition? definition;

        try
        {
            definition = node.Deserialize<SurveyDefinition>(StrictOptions);
        }
        catch (JsonException exception)
        {
            var at = PlaceOf(exception.Path);

            if (MissingProperties().Match(exception.Message) is { Success: true } missing)
            {
                foreach (var name in missing.Groups[1].Value.Split("', '"))
                {
                    errors[Join(at, name)] = ["required"];
                }
            }
            else if (UnknownProperty().Match(exception.Message) is { Success: true } unknown)
            {
                var name = unknown.Groups[1].Value;
                errors[at == name || at.EndsWith('.' + name, StringComparison.Ordinal) ? at : Join(at, name)] = ["unknown"];
            }
            else
            {
                errors[at] = ["invalid"];
            }

            return (null, errors);
        }

        if (definition is null)
        {
            errors[""] = ["invalid"];

            return (null, errors);
        }

        if (definition.SchemaVersion != 1)
        {
            errors["schemaVersion"] = ["schema-version-unknown"];
        }

        if (definition.Languages.Count == 0)
        {
            errors["languages"] = ["languages-required"];
        }
        else if (!definition.Languages.Contains(definition.DefaultLanguage))
        {
            errors["defaultLanguage"] = ["default-language-not-offered"];
        }

        if (definition.Pages.Count == 0)
        {
            errors["pages"] = ["pages-required"];
        }

        return errors.Count == 0 ? (definition, errors) : (null, errors);
    }

    /// <summary>The JSON schema of Askwerk JSON (JSON Schema 2020-12), generated from the definition's types.</summary>
    /// <returns>A copy of the schema.</returns>
    public static JsonObject Schema() => JsonNode.Parse(SchemaText.Value)!.AsObject();

    /// <summary>The schema as indented text, as served and as committed in packages/schema.</summary>
    /// <returns>The text.</returns>
    public static string SchemaJson() => SchemaText.Value;

    private static JsonObject BuildSchema()
    {
        var exporter = new JsonSchemaExporterOptions
        {
            TreatNullObliviousAsNonNullable = true,
            TransformSchemaNode = (context, schema) =>
            {
                // A text per language: an object of language code to text.
                if (context.TypeInfo.Type == typeof(TranslatedText))
                {
                    var map = new JsonObject { ["type"] = "object", ["additionalProperties"] = new JsonObject { ["type"] = "string" } };

                    if (context.PropertyInfo is { } property && property.IsGetNullable && !property.IsRequired)
                    {
                        map["type"] = new JsonArray("object", "null");
                    }

                    return map;
                }

                if (schema is JsonObject described && described["properties"] is JsonObject)
                {
                    described["additionalProperties"] = false;
                }

                return schema;
            },
        };
        var schema = StrictOptions.GetJsonSchemaAsNode(typeof(SurveyDefinition), exporter).AsObject();
        var root = new JsonObject
        {
            ["$schema"] = "https://json-schema.org/draft/2020-12/schema",
            ["$id"] = SchemaId,
            ["title"] = "Askwerk survey definition",
            ["description"] = "A survey's pages, questions, logic and texts per language, as the Public API and the import and export files use it.",
        };

        foreach (var (name, value) in schema.ToList())
        {
            schema.Remove(name);
            root[name] = value;
        }

        root["properties"]!.AsObject().Insert(0, "$schema", new JsonObject { ["type"] = "string", ["description"] = "The schema's id; ignored on reading." });

        return root;
    }

    private static string PlaceOf(string? path)
    {
        var place = (path ?? "$").TrimStart('$');

        return place.StartsWith('.') ? place[1..] : place;
    }

    private static string Join(string at, string name) => at.Length == 0 ? name : $"{at}.{name}";

    [GeneratedRegex("missing required properties including: '(.+)'")]
    private static partial Regex MissingProperties();

    [GeneratedRegex("The JSON property '([^']+)' could not be mapped")]
    private static partial Regex UnknownProperty();
}
