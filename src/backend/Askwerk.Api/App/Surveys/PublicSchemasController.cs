// SPDX-License-Identifier: AGPL-3.0-only
using Askwerk.Api.Integrations;
using Askwerk.Domain.Surveys;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace Askwerk.Api.App.Surveys;

/// <summary>Public API: the JSON schema of Askwerk JSON, for any tool that writes or reads survey definitions (AWK-125).</summary>
[ApiController]
[ApiExplorerSettings(GroupName = PublicApi.Group)]
[AllowAnonymous]
[Route("api/v1/schemas")]
public sealed class PublicSchemasController : ControllerBase
{
    /// <summary>The JSON schema (2020-12) of a survey definition in Askwerk JSON.</summary>
    /// <remarks>
    /// No key needed. Generated from the definition Askwerk itself reads, so it always matches this version of the
    /// API. Its $id is https://askwerk.org/schemas/survey.json; packages/schema ships the same file.
    /// </remarks>
    /// <returns>The schema.</returns>
    /// <response code="200">The schema.</response>
    [HttpGet("survey.json")]
    [ProducesResponseType<System.Text.Json.JsonElement>(StatusCodes.Status200OK, "application/schema+json")]
    public IActionResult Survey() => Content(SurveyDefinitionJson.SchemaJson(), "application/schema+json");
}
