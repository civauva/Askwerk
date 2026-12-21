// SPDX-License-Identifier: AGPL-3.0-only
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Askwerk.Api.App.Assets;
using Askwerk.Api.App.Themes;
using Askwerk.Application.Storage;
using Askwerk.Domain.Participants;
using Askwerk.Domain.Surveys;
using Askwerk.Domain.Themes;
using Askwerk.Infrastructure.Persistence;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Askwerk.Api.App.Run;

/// <summary>
/// The runner's side of the App API (AWK-6, W8): respondents open a published survey by its link, answer page by
/// page and finish. No account is needed; a resume token in an HttpOnly cookie, scoped to this survey, finds the
/// response again. The survey's organisation comes from <c>run_survey_tenant</c>, so row-level security still applies.
/// </summary>
[ApiController]
[ApiExplorerSettings(GroupName = "app")]
[AllowAnonymous]
[Route("api/app/run/{surveyId:guid}")]
public sealed partial class RunController(AskwerkDbContext context, DbSessionContext session, TimeProvider time, Askwerk.Api.Identity.HandoverKeys handoverKeys, IFileStorage storage, ILogger<RunController> logger, Askwerk.Api.App.Diagnostics.AskwerkMetrics metrics) : ControllerBase
{
    /// <summary>The largest upload request: one file of 10 MB and the form around it.</summary>
    private const long UploadRequestLimit = FileUploads.MaxBytes + (256 * 1024);

    private static readonly TimeSpan ResumeFor = TimeSpan.FromDays(30);
    private static readonly TimeSpan AnsweredFor = TimeSpan.FromDays(365);

    /// <summary>The published survey and, in a browser that started it, the response so far.</summary>
    /// <param name="surveyId">The survey from the link.</param>
    /// <param name="t">A personal link's token (AWK-7): its first opening is recorded.</param>
    /// <param name="settings">The instance's time zone, for the closing date.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The survey for respondents; 404 when it is not published.</returns>
    [HttpGet]
    [ProducesResponseType<RunSurveyResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<ActionResult<RunSurveyResponse>> Open(Guid surveyId, [FromQuery] string? t, [FromServices] Askwerk.Application.Setup.IInstanceSettingsRepository settings, CancellationToken cancellationToken)
    {
        var found = await FindAsync(surveyId, cancellationToken);

        if (found is not var (survey, version, organisation))
        {
            return NotFound();
        }

        if (await ParticipantAsync(surveyId, t, cancellationToken) is { OpenedAt: null } participant)
        {
            participant.Opened(time.GetUtcNow());
            await context.SaveChangesAsync(cancellationToken);
        }

        var response = await CurrentResponseAsync(surveyId, t, cancellationToken);
        var definition = version.ReadDefinition();
        var now = time.GetUtcNow();
        var person = PersonValues(survey, await ParticipantAsync(surveyId, t, cancellationToken), definition);
        var hostLook = await context.Tenants.Where(tenant => tenant.Id == survey.TenantId).Select(tenant => tenant.HostLook).SingleOrDefaultAsync(cancellationToken);

        return new RunSurveyResponse(
            new RunSurvey(
                survey.Id,
                organisation,
                survey.IsCollecting(now) ? "open" : "closed",
                JsonDocument.Parse(version.Definition).RootElement,
                SurveyThemes.ToJson(await SurveyThemes.ShownAsync(context, survey, cancellationToken)),
                survey.ClosesAt <= now ? survey.ClosesAt : null,
                (await settings.FindAsync(cancellationToken))?.TimeZone ?? "UTC",
                survey.OneResponsePerPerson,
                survey.Anonymous,
                person),
            response is null ? null : new RunResponse(Lower(response.Status), response.PageKey, response.Language, await AnswersOfAsync(response, definition, cancellationToken)),
            Askwerk.Api.App.Domains.HostLook.Read(hostLook));
    }

    /// <summary>The survey a short link names (AWK-7): /s/{code}. Only published or closed surveys are found.</summary>
    /// <param name="code">The code from the link.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The survey's id; 404 otherwise.</returns>
    [HttpGet("~/api/app/run/code/{code}")]
    [ProducesResponseType<RunCodeResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<ActionResult<RunCodeResponse>> Code(string code, CancellationToken cancellationToken)
    {
        var surveyId = code.Length > 16
            ? null
            : await context.Database.SqlQuery<Guid?>($"SELECT run_survey_id({code.ToLowerInvariant()}) AS \"Value\"").SingleAsync(cancellationToken);

        return surveyId is { } id ? new RunCodeResponse(id) : NotFound();
    }

    /// <summary>A file the survey shows (its theme's logo, images and fonts, its own header image); any other file is not found.</summary>
    /// <param name="surveyId">The survey.</param>
    /// <param name="assetId">The file.</param>
    /// <param name="w">Images: the width the page needs.</param>
    /// <param name="storage">File storage.</param>
    /// <param name="images">Resizes images.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The bytes; 404 when the survey does not show it.</returns>
    [HttpGet("assets/{assetId:guid}")]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> Asset(Guid surveyId, Guid assetId, [FromQuery] int? w, [FromServices] IFileStorage storage, [FromServices] IImageProcessor images, CancellationToken cancellationToken)
    {
        var found = await FindAsync(surveyId, cancellationToken);

        if (found is not var (survey, version, _))
        {
            return NotFound();
        }

        var shown = DefaultTheme.AssetsOf(await SurveyThemes.ShownAsync(context, survey, cancellationToken))
            .Concat(ImagesOf(version.ReadDefinition()))
            .ToList();

        if (!shown.Contains(assetId.ToString()) && !shown.Contains(assetId.ToString("N")))
        {
            return NotFound();
        }

        var asset = await context.Assets.FirstOrDefaultAsync(row => row.Id == assetId, cancellationToken);

        if (asset is null)
        {
            return NotFound();
        }

        // The id never changes its content; the theme may stop using it, so caches keep it a day.
        Response.Headers.CacheControl = "public, max-age=86400";

        return await AssetsController.ServeAsync(asset, w, storage, images, cancellationToken);
    }

    /// <summary>
    /// Starts a response on the first page and gives the browser its resume token. A personal link has one response
    /// (AWK-100): starting it again, on any device, goes on with that person's unfinished response. Answers given with
    /// the start (an answer clicked in the invitation email) are checked one by one and stored at once. A survey whose
    /// privacy notice must be agreed to (AWK-101) starts only with that agreement, and nothing else is taken with the
    /// start: nothing is stored for someone who did not agree. A person's unfinished response that holds the agreement
    /// goes on without it being given again.
    /// </summary>
    /// <param name="surveyId">The survey.</param>
    /// <param name="request">The language the respondent chose, a personal link's token, answers to store at once.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>201 with the first page, or 200 with the person's response so far; 400 for an answer that does not fit (privacy-required without the agreement a survey needs, answer-in-email-privacy for any other answer to such a survey); 404 when not published; 409 when closed.</returns>
    [HttpPost("response")]
    [ProducesResponseType<RunResponse>(StatusCodes.Status201Created)]
    [ProducesResponseType<RunResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType<ValidationProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType<RunProblem>(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> Start(Guid surveyId, StartResponseRequest request, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);
        var found = await FindAsync(surveyId, cancellationToken);

        if (found is not var (survey, version, _))
        {
            return NotFound();
        }

        if (!survey.IsCollecting(time.GetUtcNow()))
        {
            return Refused("closed");
        }

        var participant = await ParticipantAsync(surveyId, request.Token, cancellationToken);

        // One response per person (W24): a browser that finished does not start again. A personal link is its person's,
        // whoever finished in this browser before: that person is checked below.
        if (participant is null && survey.OneResponsePerPerson && await CurrentResponseAsync(surveyId, null, cancellationToken) is { Status: ResponseStatus.Complete })
        {
            return Refused("already-answered");
        }
        var definition = version.ReadDefinition();
        var given = request.Answers ?? new Dictionary<string, AnswerValue>();

        // "Must agree" (AWK-101): the agreement comes with the start, or is already in the person's unfinished response.
        if (PrivacyNotice.Of(definition) is { Privacy.Mode: PrivacyMode.Required } notice)
        {
            foreach (var questionId in given.Keys.Where(questionId => questionId != notice.Id))
            {
                ModelState.AddModelError(questionId, "answer-in-email-privacy");
            }

            if (!PrivacyNotice.Agreed(notice, given) && !await AgreedBeforeAsync(participant, notice, definition, cancellationToken))
            {
                ModelState.AddModelError(notice.Id, "privacy-required");
            }
        }

        foreach (var (questionId, problem) in StartAnswerProblems(definition, given, DateOnly.FromDateTime(time.GetUtcNow().UtcDateTime), PersonValues(survey, participant, definition)))
        {
            ModelState.AddModelError(questionId, problem);
        }

        if (!ModelState.IsValid)
        {
            return ValidationProblem(ModelState);
        }
        var identified = request.Identity is null ? null : await IdentifiedAsync(survey, request.Identity, cancellationToken);

        if (request.Identity is not null && identified is null)
        {
            return StatusCode(StatusCodes.Status401Unauthorized, new RunProblem("identity-invalid", System.Diagnostics.Activity.Current?.TraceId.ToHexString()));
        }

        if (participant is not null && (participant.Answered || await context.Responses.AnyAsync(row => row.ParticipantId == participant.Id && row.Status == ResponseStatus.Complete, cancellationToken)))
        {
            return Refused("already-answered");
        }

        // A personal link has one response (AWK-100): opened again, on this or another device, it goes on with it.
        if (participant is not null && await ParticipantResponseAsync(participant.Id, cancellationToken) is { Status: ResponseStatus.Partial } unfinished)
        {
            await StoreAsync(unfinished, definition, given, cancellationToken);
            await context.SaveChangesAsync(cancellationToken);

            return Ok(new RunResponse(Lower(unfinished.Status), unfinished.PageKey, unfinished.Language, await AnswersOfAsync(unfinished, definition, cancellationToken)));
        }

        var language = request.Language is { } chosen && definition.Languages.Contains(chosen) ? chosen : definition.DefaultLanguage;
        var token = Convert.ToBase64String(RandomNumberGenerator.GetBytes(32)).TrimEnd('=').Replace('+', '-').Replace('/', '_');
        var now = time.GetUtcNow();
        var response = SurveyResponse.Start(Guid.CreateVersion7(now), survey.TenantId, survey.Id, version.Id, language, definition.Pages[0].Id, Hash(token), now);
        metrics.ResponseStarted();

        // An anonymous survey (W65, AWK-113) keeps no link to the invited person or to who a host app says it is.
        if (participant is not null && !survey.Anonymous)
        {
            response.StartedBy(participant.Id);
        }

        if (identified is not null && !survey.Anonymous)
        {
            response.IdentifiedBy(identified.Subject, identified.Email);
        }

        context.Responses.Add(response);
        await StoreAsync(response, definition, given, cancellationToken);
        await Askwerk.Api.Integrations.WebhookService.RaiseAsync(context, response.TenantId, "response.started", new { surveyId, responseId = response.Id, participantId = response.ParticipantId, version = version.Number }, now, cancellationToken, surveyId);
        await context.SaveChangesAsync(cancellationToken);
        Response.Cookies.Append(CookieName(surveyId), token, ResumeCookie(surveyId, ResumeFor));

        return StatusCode(StatusCodes.Status201Created, new RunResponse(Lower(response.Status), response.PageKey, response.Language, given.Where(answer => !answer.Value.IsEmpty).ToDictionary()));
    }

    /// <summary>
    /// The problems with answers given at the start, by question id: each must be a question that the respondent's way
    /// shows with these answers, and fit it. Nothing else on its page is required yet.
    /// </summary>
    private static Dictionary<string, string> StartAnswerProblems(SurveyDefinition definition, IReadOnlyDictionary<string, AnswerValue> given, DateOnly today, IReadOnlyDictionary<string, string>? person)
    {
        if (given.Count == 0)
        {
            return [];
        }

        var shown = SurveyLogic.Route(definition, given, person).SelectMany(page => page.Questions).ToDictionary(question => question.Id);
        var problems = new Dictionary<string, string>();

        foreach (var (questionId, value) in given)
        {
            // A file needs a response to belong to (AWK-102), so none comes with the start.
            if (!shown.TryGetValue(questionId, out var question) || !TakesAnswers(question) || question.Type == QuestionType.File)
            {
                problems[questionId] = "answer-invalid";
            }
            else if (!value.IsEmpty && AnswerRules.Check(question, value, today) is { } problem and not "required" and not "rows-missing")
            {
                problems[questionId] = problem;
            }
        }

        return problems;
    }

    /// <summary>Whether a question stores answers: not text blocks, pictures or an "Information only" privacy notice (AWK-101).</summary>
    private static bool TakesAnswers(Question question) => question.Type switch
    {
        QuestionType.TextBlock or QuestionType.Image => false,
        QuestionType.Privacy => (question.Privacy?.Mode ?? PrivacyMode.Inform) != PrivacyMode.Inform,
        _ => true,
    };

    /// <summary>Whether the invited person's unfinished response already holds the agreement to the notice.</summary>
    private async Task<bool> AgreedBeforeAsync(Participant? participant, Question notice, SurveyDefinition definition, CancellationToken cancellationToken) =>
        participant is not null
        && await ParticipantResponseAsync(participant.Id, cancellationToken) is { Status: ResponseStatus.Partial } unfinished
        && PrivacyNotice.Agreed(notice, await AnswersOfAsync(unfinished, definition, cancellationToken));

    /// <summary>Stores answers given at the start into a response; empty ones are left out.</summary>
    private async Task StoreAsync(SurveyResponse response, SurveyDefinition definition, IReadOnlyDictionary<string, AnswerValue> given, CancellationToken cancellationToken)
    {
        if (!given.Any(answer => !answer.Value.IsEmpty))
        {
            return;
        }

        var now = time.GetUtcNow();
        var index = await QuestionIndexAsync(response.SurveyVersionId, cancellationToken);
        var types = definition.Pages.SelectMany(page => page.Questions).ToDictionary(question => question.Id, question => question.Type);
        var stored = await context.Answers.Where(answer => answer.ResponseId == response.Id).ToDictionaryAsync(answer => answer.QuestionId, cancellationToken);

        foreach (var (questionId, value) in given.Where(answer => !answer.Value.IsEmpty))
        {
            if (!stored.TryGetValue(index[questionId], out var existing))
            {
                existing = Answer.Create(Guid.CreateVersion7(now), response.TenantId, response.Id, index[questionId]);
                context.Answers.Add(existing);
            }

            existing.Set(types[questionId], value, now);
        }
    }

    /// <summary>
    /// Saves one page after checking every answer on it; the response continues on the next page. Without agreement to
    /// a "May agree to contact" notice (AWK-101), the contact questions' answers are not stored, and those stored
    /// before on any page are deleted.
    /// </summary>
    /// <param name="surveyId">The survey.</param>
    /// <param name="pageId">The page's id in the definition.</param>
    /// <param name="request">Answers by question id.</param>
    /// <param name="t">A personal link's token: its response, on whatever device it is answered.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>204; 400 with the problems per question; 409 when not started or already complete.</returns>
    [HttpPut("response/pages/{pageId}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType<ValidationProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType<RunProblem>(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> SavePage(Guid surveyId, string pageId, SavePageRequest request, [FromQuery] string? t, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);
        var found = await FindAsync(surveyId, cancellationToken);

        if (found is not var (survey, version, _))
        {
            return NotFound();
        }

        var response = await CurrentResponseAsync(surveyId, t, cancellationToken);

        if (response is null)
        {
            return Refused("not-started");
        }

        if (response.Status == ResponseStatus.Complete)
        {
            return Refused("already-completed");
        }

        // Unfinished responses stop too once the survey closed (W24).
        if (!survey.IsCollecting(time.GetUtcNow()))
        {
            return Refused("closed");
        }

        var definition = version.ReadDefinition();
        var pageIndex = definition.Pages.ToList().FindIndex(page => page.Id == pageId);

        if (pageIndex < 0)
        {
            return NotFound();
        }

        var answers = request.Answers ?? new Dictionary<string, AnswerValue>();
        var today = DateOnly.FromDateTime(time.GetUtcNow().UtcDateTime);
        var questions = definition.Pages[pageIndex].Questions.Where(TakesAnswers).ToList();

        // Logic (AWK-31): only the questions shown with the answers so far are checked and stored; the way decides the next page.
        var known = await AnswersOfAsync(response, definition, cancellationToken);

        foreach (var question in definition.Pages[pageIndex].Questions)
        {
            known.Remove(question.Id);

            if (answers.TryGetValue(question.Id, out var given))
            {
                known[question.Id] = given;
            }
        }

        var way = SurveyLogic.Route(definition, known, await ResponsePersonAsync(survey, response, definition, cancellationToken));
        var here = way.ToList().FindIndex(routed => routed.Page.Id == pageId);
        var keptHere = here >= 0 ? way[here].Kept : null;

        // Without agreement to be contacted (AWK-101) the contact questions are never stored, on or off the way.
        var notice = PrivacyNotice.Of(definition);
        var withheld = notice is { Privacy.Mode: PrivacyMode.Contact } && !PrivacyNotice.Agreed(notice, known)
            ? PrivacyNotice.ContactQuestionIds(definition, notice)
            : new HashSet<string>(StringComparer.Ordinal);
        var shown = (here < 0 ? definition.Pages[pageIndex].Questions : way[here].Questions).Where(question => !withheld.Contains(question.Id)).ToList();
        var nextPageId = here >= 0 && here + 1 < way.Count ? way[here + 1].Page.Id : pageId;

        foreach (var (questionId, problem) in AnswerRules.CheckPage(definition.Pages[pageIndex] with { Questions = shown }, answers, today))
        {
            ModelState.AddModelError(questionId, problem);
        }

        if (!ModelState.IsValid)
        {
            return ValidationProblem(ModelState);
        }

        // File uploads (AWK-102): the files named must be this response's, for this question; their names and sizes
        // are taken from what was stored, never from the request.
        var uploads = await context.ResponseFiles.Where(file => file.ResponseId == response.Id).ToListAsync(cancellationToken);
        var checkedAnswers = answers.ToDictionary(StringComparer.Ordinal);

        foreach (var question in shown.Where(question => question.Type == QuestionType.File))
        {
            if (answers.GetValueOrDefault(question.Id)?.Files is not { Count: > 0 } named)
            {
                continue;
            }

            var own = uploads.Where(file => file.QuestionKey == question.Id).ToDictionary(file => file.Id);

            if (named.Any(file => !own.ContainsKey(file.Id)))
            {
                ModelState.AddModelError(question.Id, "file-unknown");
                continue;
            }

            checkedAnswers[question.Id] = new AnswerValue(Files: [.. named.Select(file => new AnswerFile(file.Id, own[file.Id].OriginalName, own[file.Id].Size))]);
        }

        if (!ModelState.IsValid)
        {
            return ValidationProblem(ModelState);
        }

        answers = checkedAnswers;
        var now = time.GetUtcNow();
        var index = await QuestionIndexAsync(version.Id, cancellationToken);
        var stored = await context.Answers.Where(answer => answer.ResponseId == response.Id).ToDictionaryAsync(answer => answer.QuestionId, cancellationToken);

        foreach (var question in questions)
        {
            var questionId = index[question.Id];
            // A hidden starting answer the person has (AWK-132) is stored as kept, never taken from the request.
            var value = shown.Contains(question) ? answers.GetValueOrDefault(question.Id) : keptHere?.GetValueOrDefault(question.Id);
            stored.TryGetValue(questionId, out var existing);

            if (value is null || value.IsEmpty)
            {
                if (existing is not null)
                {
                    context.Answers.Remove(existing);
                }

                continue;
            }

            if (existing is null)
            {
                existing = Answer.Create(Guid.CreateVersion7(now), response.TenantId, response.Id, questionId);
                context.Answers.Add(existing);
            }

            existing.Set(question.Type, value, now);
        }

        // Agreement to be contacted taken back (AWK-101): the contact answers go on every other page too (this page's
        // went in the loop above, as they are not shown).
        var onThisPage = questions.Select(question => question.Id).ToHashSet(StringComparer.Ordinal);

        foreach (var contactId in withheld.Where(contactId => !onThisPage.Contains(contactId)))
        {
            if (index.TryGetValue(contactId, out var contactRow) && stored.TryGetValue(contactRow, out var contactAnswer))
            {
                context.Answers.Remove(contactAnswer);
            }
        }

        // Files of this page's questions that the saved answers no longer name are deleted (AWK-102).
        var kept = questions.Where(question => question.Type == QuestionType.File && shown.Contains(question))
            .SelectMany(question => answers.GetValueOrDefault(question.Id)?.Files ?? [])
            .Select(file => file.Id)
            .ToHashSet();
        var onPage = questions.Where(question => question.Type == QuestionType.File).Select(question => question.Id).ToHashSet(StringComparer.Ordinal);
        var dropped = uploads.Where(file => onPage.Contains(file.QuestionKey) && !kept.Contains(file.Id)).ToList();
        context.ResponseFiles.RemoveRange(dropped);

        response.PageSaved(pageId, nextPageId, now);
        await Askwerk.Api.Integrations.WebhookService.RaiseAsync(context, response.TenantId, "response.updated", new { surveyId, responseId = response.Id }, now, cancellationToken, surveyId);
        await context.SaveChangesAsync(cancellationToken);
        DeleteStored(dropped.Select(file => file.StorageKey));

        return NoContent();
    }

    /// <summary>
    /// Attaches a file to a file upload question of the caller's unfinished response (AWK-102). The file is told by its
    /// content, never by its name: it must be one of the kinds the question takes, at most 10 MB, and the question must
    /// have room for it. The answer names the file once its page is saved.
    /// </summary>
    /// <param name="surveyId">The survey.</param>
    /// <param name="file">The file.</param>
    /// <param name="question">The question's id in the definition.</param>
    /// <param name="t">A personal link's token: its response, on whatever device it is answered.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>201 with the stored file; 400 at the field (question: answer-invalid; file: file-required, file-too-large, file-type-not-allowed, files-too-many); 404 when not published; 409 when not started, complete or closed.</returns>
    [HttpPost("response/files")]
    [Consumes("multipart/form-data")]
    [RequestSizeLimit(UploadRequestLimit)]
    [RequestFormLimits(MultipartBodyLengthLimit = UploadRequestLimit)]
    [ProducesResponseType<RunFile>(StatusCodes.Status201Created)]
    [ProducesResponseType<ValidationProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType<RunProblem>(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> Upload(Guid surveyId, IFormFile? file, [FromForm] string? question, [FromQuery] string? t, CancellationToken cancellationToken)
    {
        if (await FindAsync(surveyId, cancellationToken) is not var (survey, version, _))
        {
            return NotFound();
        }

        var response = await CurrentResponseAsync(surveyId, t, cancellationToken);

        if (RefusedChange(survey, response) is { } refused)
        {
            return refused;
        }

        var asked = version.ReadDefinition().Pages.SelectMany(page => page.Questions).FirstOrDefault(each => each.Id == question && each.Type == QuestionType.File);

        if (asked is null)
        {
            ModelState.AddModelError("question", "answer-invalid");
            return ValidationProblem(ModelState);
        }

        var problem = file is null || file.Length == 0 ? "file-required"
            : file.Length > FileUploads.MaxBytes ? "file-too-large"
            : await context.ResponseFiles.CountAsync(row => row.ResponseId == response!.Id && row.QuestionKey == asked.Id, cancellationToken) >= FileUploads.CountOf(asked) ? "files-too-many"
            : null;

        if (problem is not null)
        {
            ModelState.AddModelError("file", problem);
            return ValidationProblem(ModelState);
        }

        using var buffer = new MemoryStream((int)file!.Length);
        await file.CopyToAsync(buffer, cancellationToken);
        var bytes = buffer.ToArray();

        if (FileUploads.Detect(bytes) is not { } detected || !FileUploads.KindsOf(asked).Contains(detected.Kind))
        {
            ModelState.AddModelError("file", "file-type-not-allowed");
            return ValidationProblem(ModelState);
        }

        var now = time.GetUtcNow();
        var id = Guid.CreateVersion7(now);
        var key = $"{response!.TenantId:N}/{id:N}-response";
        buffer.Position = 0;
        await storage.SaveAsync(key, buffer, cancellationToken);
        var stored = ResponseFile.Create(id, response.TenantId, surveyId, response.Id, asked.Id, file.FileName, detected.ContentType, bytes.LongLength, Convert.ToHexStringLower(SHA256.HashData(bytes)), key, now);
        context.ResponseFiles.Add(stored);
        await context.SaveChangesAsync(cancellationToken);

        return StatusCode(StatusCodes.Status201Created, new RunFile(stored.Id, stored.OriginalName, stored.Size, stored.ContentType));
    }

    /// <summary>Removes a file from the caller's unfinished response (AWK-102): the file is deleted and the answer no longer names it.</summary>
    /// <param name="surveyId">The survey.</param>
    /// <param name="fileId">The file.</param>
    /// <param name="t">A personal link's token: its response, on whatever device it is answered.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>204; 404 when it is not a file of the caller's response; 409 when complete or closed.</returns>
    [HttpDelete("response/files/{fileId:guid}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType<RunProblem>(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> RemoveFile(Guid surveyId, Guid fileId, [FromQuery] string? t, CancellationToken cancellationToken)
    {
        if (await FindAsync(surveyId, cancellationToken) is not var (survey, _, _)
            || await CurrentResponseAsync(surveyId, t, cancellationToken) is not { } response
            || await context.ResponseFiles.FirstOrDefaultAsync(file => file.Id == fileId && file.ResponseId == response.Id, cancellationToken) is not { } stored)
        {
            return NotFound();
        }

        if (RefusedChange(survey, response) is { } refused)
        {
            return refused;
        }

        context.ResponseFiles.Remove(stored);
        var index = await context.SurveyQuestions.Where(question => question.SurveyVersionId == response.SurveyVersionId && question.QuestionKey == stored.QuestionKey).Select(question => (Guid?)question.Id).FirstOrDefaultAsync(cancellationToken);

        if (index is { } questionRow && await context.Answers.FirstOrDefaultAsync(answer => answer.ResponseId == response.Id && answer.QuestionId == questionRow, cancellationToken) is { } answer)
        {
            var left = answer.ToValue(QuestionType.File).Files?.Where(file => file.Id != fileId).ToList() ?? [];

            if (left.Count == 0)
            {
                context.Answers.Remove(answer);
            }
            else
            {
                answer.Set(QuestionType.File, new AnswerValue(Files: left), time.GetUtcNow());
            }
        }

        await context.SaveChangesAsync(cancellationToken);
        storage.Delete(stored.StorageKey);

        return NoContent();
    }

    /// <summary>Why a response may not change now: not started, already complete, or the survey closed; null when it may.</summary>
    private ObjectResult? RefusedChange(Survey survey, SurveyResponse? response) =>
        response is null ? Refused("not-started")
            : response.Status == ResponseStatus.Complete ? Refused("already-completed")
            : !survey.IsCollecting(time.GetUtcNow()) ? Refused("closed")
            : null;

    /// <summary>Deletes stored bytes after their rows are gone.</summary>
    private void DeleteStored(IEnumerable<string> keys)
    {
        foreach (var key in keys)
        {
            storage.Delete(key);
        }
    }

    /// <summary>Finishes the response once every required question has an answer.</summary>
    /// <param name="surveyId">The survey.</param>
    /// <param name="t">A personal link's token: its response, on whatever device it is answered.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>204; 400 naming the questions still missing; 409 when not started or already complete.</returns>
    [HttpPost("response/complete")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType<ValidationProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType<RunProblem>(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> Complete(Guid surveyId, [FromQuery] string? t, CancellationToken cancellationToken)
    {
        var found = await FindAsync(surveyId, cancellationToken);

        if (found is not var (survey, version, _))
        {
            return NotFound();
        }

        var response = await CurrentResponseAsync(surveyId, t, cancellationToken);

        if (response is null)
        {
            return Refused("not-started");
        }

        if (response.Status == ResponseStatus.Complete)
        {
            return Refused("already-completed");
        }

        if (!survey.IsCollecting(time.GetUtcNow()))
        {
            return Refused("closed");
        }

        // Only the questions on the respondent's way are required (AWK-31). A privacy notice's mode alone decides about agreement (AWK-101).
        var definition = version.ReadDefinition();
        var answers = await AnswersOfAsync(response, definition, cancellationToken);

        foreach (var question in SurveyLogic.Route(definition, answers, await ResponsePersonAsync(survey, response, definition, cancellationToken)).SelectMany(page => page.Questions).Where(question => question.Required && question.Type != QuestionType.Privacy && !answers.ContainsKey(question.Id)))
        {
            ModelState.AddModelError(question.Id, "required");
        }

        if (!ModelState.IsValid)
        {
            return ValidationProblem(ModelState);
        }

        response.Complete(time.GetUtcNow());
        metrics.ResponseFinished();

        // An anonymous survey's invited person is only marked as having answered (W65, AWK-113), so reminders stop.
        if (survey.Anonymous && await ParticipantAsync(surveyId, t, cancellationToken) is { } invited)
        {
            invited.MarkAnswered();
        }

        await Askwerk.Api.Integrations.WebhookService.RaiseAsync(context, response.TenantId, "response.completed", new { surveyId, responseId = response.Id, version = version.Number, completedAt = time.GetUtcNow() }, time.GetUtcNow(), cancellationToken, surveyId);
        await context.SaveChangesAsync(cancellationToken);

        // One response per person (W24): the browser keeps its finished response a year, so it is not asked again.
        if (survey.OneResponsePerPerson && Request.Cookies.TryGetValue(CookieName(surveyId), out var cookie) && !string.IsNullOrEmpty(cookie))
        {
            Response.Cookies.Append(CookieName(surveyId), cookie, ResumeCookie(surveyId, AnsweredFor));
        }

        return NoContent();
    }

    /// <summary>
    /// Withdraws the caller's own unfinished response (AWK-101): the response and its answers are deleted, and so is the
    /// resume cookie. Only the fact is logged, with the survey, nothing about the respondent; webhooks get
    /// response.withdrawn (AWK-102), so systems that copied the response can drop it.
    /// </summary>
    /// <param name="surveyId">The survey.</param>
    /// <param name="t">A personal link's token: its response, on whatever device it is answered.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>204; 404 when there is no response; 409 when it is already complete.</returns>
    [HttpDelete("response")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType<RunProblem>(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> Withdraw(Guid surveyId, [FromQuery] string? t, CancellationToken cancellationToken)
    {
        if (await FindAsync(surveyId, cancellationToken) is null || await CurrentResponseAsync(surveyId, t, cancellationToken) is not { } response)
        {
            return NotFound();
        }

        if (response.Status == ResponseStatus.Complete)
        {
            return Refused("already-completed");
        }

        // The answers and the files' rows go with it (the foreign keys cascade); the files' bytes after it (AWK-102).
        var files = await context.ResponseFiles.Where(file => file.ResponseId == response.Id).Select(file => file.StorageKey).ToListAsync(cancellationToken);
        context.Responses.Remove(response);
        await Askwerk.Api.App.Results.ResultsController.MarkBehindAsync(context, [surveyId], cancellationToken);
        await Askwerk.Api.Integrations.WebhookService.RaiseAsync(context, response.TenantId, "response.withdrawn", new { surveyId, responseId = response.Id, withdrawnAt = time.GetUtcNow() }, time.GetUtcNow(), cancellationToken, surveyId);
        await context.SaveChangesAsync(cancellationToken);
        DeleteStored(files);
        Response.Cookies.Delete(CookieName(surveyId), ResumeCookie(surveyId, TimeSpan.Zero));
        LogWithdrawn(logger, surveyId);

        return NoContent();
    }

    [LoggerMessage(EventId = 6101, EventName = "run.response-withdrawn", Level = LogLevel.Information, Message = "run.response-withdrawn: a response to survey {SurveyId} was withdrawn")]
    private static partial void LogWithdrawn(ILogger logger, Guid surveyId);

    /// <summary>
    /// The resume token's cookie, scoped to this survey. Embedded on another website (AWK-7) the survey runs in a
    /// third-party frame: over HTTPS the cookie is SameSite=None and partitioned (CHIPS), so it works there and only there.
    /// </summary>
    private CookieOptions ResumeCookie(Guid surveyId, TimeSpan maxAge)
    {
        var cookie = new CookieOptions
        {
            HttpOnly = true,
            Secure = Request.IsHttps,
            SameSite = Request.IsHttps ? SameSiteMode.None : SameSiteMode.Lax,
            Path = $"/api/app/run/{surveyId}",
            MaxAge = maxAge,
            IsEssential = true,
        };

        if (Request.IsHttps)
        {
            cookie.Extensions.Add("Partitioned");
        }

        return cookie;
    }

    /// <summary>Every image the definition shows: header image, image blocks and question images, picture choices.</summary>
    private static IEnumerable<string> ImagesOf(SurveyDefinition definition)
    {
        var questions = definition.Pages.SelectMany(page => page.Questions).ToList();

        return new[] { definition.HeaderImage?.Asset }
            .Concat(questions.Select(question => question.Image?.Asset))
            .Concat(questions.SelectMany(question => question.Options ?? []).Select(option => option.Image?.Asset))
            .OfType<string>()
            .Where(asset => asset.Length > 0);
    }

    /// <summary>Who an unsubscribe link belongs to (AWK-7): the organisation and the address, partly hidden.</summary>
    /// <param name="token">The token from the link.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The page's text; 404 for an unknown link.</returns>
    [HttpGet("~/api/app/run/unsubscribe/{token}")]
    [ProducesResponseType<UnsubscribeResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<ActionResult<UnsubscribeResponse>> UnsubscribePage(string token, CancellationToken cancellationToken)
    {
        if (await UnsubscribeParticipantAsync(token, cancellationToken) is not { } participant)
        {
            return NotFound();
        }

        var organisation = await context.Tenants.Where(tenant => tenant.Id == participant.TenantId).Select(tenant => tenant.Name).SingleAsync(cancellationToken);
        var done = await context.Unsubscribes.AnyAsync(row => row.Email == participant.Email, cancellationToken);

        return new UnsubscribeResponse(organisation, Masked(participant.Email), participant.Language, done);
    }

    /// <summary>No more invitations from this organisation to this address (W12 note b); doing it twice is fine.</summary>
    /// <param name="token">The token from the link.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>204; 404 for an unknown link.</returns>
    [HttpPost("~/api/app/run/unsubscribe/{token}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> Unsubscribe(string token, CancellationToken cancellationToken)
    {
        if (await UnsubscribeParticipantAsync(token, cancellationToken) is not { } participant)
        {
            return NotFound();
        }

        if (!await context.Unsubscribes.AnyAsync(row => row.Email == participant.Email, cancellationToken))
        {
            context.Unsubscribes.Add(Domain.Participants.Unsubscribe.Create(Guid.CreateVersion7(time.GetUtcNow()), participant.TenantId, participant.Email, time.GetUtcNow()));
            await context.SaveChangesAsync(cancellationToken);
        }

        return NoContent();
    }

    /// <summary>"a***@acme.at": enough to recognise one's own address, not enough to learn someone else's.</summary>
    private static string Masked(string email) => email.IndexOf('@', StringComparison.Ordinal) is > 0 and var at ? $"{email[0]}***{email[at..]}" : "***";

    /// <summary>
    /// A person's field values for the survey (AWK-132, W73): only the fields its definition uses. None for an anonymous
    /// survey (W65), which keeps no link to the person, and none without a personal link.
    /// </summary>
    internal static Dictionary<string, string>? PersonValues(Survey survey, Participant? participant, SurveyDefinition definition)
    {
        if (participant is null || survey.Anonymous)
        {
            return null;
        }

        var used = PersonFields.Used(definition);

        if (used.Count == 0)
        {
            return null;
        }

        // Field names are matched without regard to case: they are stored in lower case (mannr), and a definition
        // may name them as they read (Mannr). The values go back under the definition's names.
        var all = new Dictionary<string, string>(Askwerk.Api.App.Participants.PersonPlaceholders.PersonFields(participant), StringComparer.OrdinalIgnoreCase);

        if (participant.ExternalId is { } externalId)
        {
            all["external_id"] = externalId;
        }

        return used.Where(all.ContainsKey).ToDictionary(key => key, key => all[key], StringComparer.Ordinal);
    }

    /// <summary>The field values of the person a response belongs to (AWK-132); none for a response without one.</summary>
    private async Task<Dictionary<string, string>?> ResponsePersonAsync(Survey survey, SurveyResponse response, SurveyDefinition definition, CancellationToken cancellationToken) =>
        response.ParticipantId is { } participantId
            ? PersonValues(survey, await context.Participants.FirstOrDefaultAsync(row => row.Id == participantId, cancellationToken), definition)
            : null;

    /// <summary>The invited person of a personal link to this survey; null without one. The survey's organisation is set.</summary>
    private async Task<Participant?> ParticipantAsync(Guid surveyId, string? token, CancellationToken cancellationToken) =>
        string.IsNullOrEmpty(token) || token.Length > 100
            ? null
            : await context.Participants.Where(row => row.SurveyId == surveyId && (row.OwnToken == token || row.Token == token)).OrderBy(row => row.OwnToken == token ? 0 : 1).FirstOrDefaultAsync(cancellationToken);

    private async Task<Participant?> UnsubscribeParticipantAsync(string token, CancellationToken cancellationToken)
    {
        if (token.Length > 64)
        {
            return null;
        }

        var tenantId = await context.Database.SqlQuery<Guid?>($"SELECT run_participant_tenant({token}) AS \"Value\"").SingleAsync(cancellationToken);

        if (tenantId is null)
        {
            return null;
        }

        session.TenantId = tenantId;

        return await context.Participants.SingleAsync(row => row.Token == token, cancellationToken);
    }

    private static string Lower<TEnum>(TEnum value)
        where TEnum : struct, Enum => value.ToString().ToLowerInvariant();

    private static string Hash(string token) => Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(token)));

    private static string CookieName(Guid surveyId) => $"askwerk.run.{surveyId:N}";

    private ObjectResult Refused(string code) =>
        StatusCode(StatusCodes.Status409Conflict, new RunProblem(code, System.Diagnostics.Activity.Current?.TraceId.ToHexString()));

    /// <summary>The survey, its latest published version and the organisation's name; null when it is not published.</summary>
    private async Task<(Survey Survey, SurveyVersion Version, string Organisation)?> FindAsync(Guid surveyId, CancellationToken cancellationToken)
    {
        var tenantId = await context.Database.SqlQuery<Guid?>($"SELECT run_survey_tenant({surveyId}) AS \"Value\"").SingleAsync(cancellationToken);

        if (tenantId is null)
        {
            return null;
        }

        // From here on every query runs in the survey's organisation (row-level security).
        session.TenantId = tenantId;
        var survey = await context.Surveys.SingleAsync(row => row.Id == surveyId, cancellationToken);
        var version = await context.SurveyVersions.SingleAsync(row => row.SurveyId == surveyId && row.Number == survey.PublishedVersion, cancellationToken);
        var organisation = await context.Tenants.Where(tenant => tenant.Id == tenantId).Select(tenant => new { tenant.Name, tenant.Status }).SingleAsync(cancellationToken);

        // A suspended or deleted organisation's surveys answer as unknown (AWK-38).
        return organisation.Status == Askwerk.Domain.Identity.TenantStatus.Active ? (survey, version, organisation.Name) : null;
    }

    /// <summary>
    /// A host product's token naming the respondent (AWK-13, W21): a hand-over token of the survey's organisation with
    /// the claim survey, used once.
    /// </summary>
    private async Task<Askwerk.Api.Identity.HandoverClaims?> IdentifiedAsync(Survey survey, string token, CancellationToken cancellationToken)
    {
        if (token.Length > 16_000 || Askwerk.Api.Identity.HandoverTokens.TenantOf(token) != survey.TenantId)
        {
            return null;
        }

        var settings = await context.TenantSignIns.AsNoTracking().FirstOrDefaultAsync(row => row.TenantId == survey.TenantId, cancellationToken);
        var now = time.GetUtcNow();

        if (settings is not { HandoverEnabled: true, HandoverIssuer: { } issuer }
            || Askwerk.Api.Identity.HandoverTokens.Check(token, survey.TenantId, issuer, await handoverKeys.OfAsync(settings, cancellationToken), now) is not { } claims
            || claims.Survey != survey.Id
            || await context.HandoverTokenUses.AnyAsync(row => row.TenantId == survey.TenantId && row.Jti == claims.Jti, cancellationToken))
        {
            return null;
        }

        context.HandoverTokenUses.Add(new Askwerk.Domain.Identity.HandoverTokenUse(survey.TenantId, claims.Jti, claims.ExpiresAt));

        return claims;
    }

    /// <summary>
    /// The response this request goes on with: a personal link's (AWK-100: one per person, on any device), else the
    /// one this browser's resume cookie names.
    /// </summary>
    private async Task<SurveyResponse?> CurrentResponseAsync(Guid surveyId, string? participantToken, CancellationToken cancellationToken)
    {
        // An anonymous survey's responses have no person (W65, AWK-113): a personal link goes on with this browser's.
        if (await ParticipantAsync(surveyId, participantToken, cancellationToken) is { } participant
            && !await context.Surveys.AnyAsync(survey => survey.Id == surveyId && survey.AnonymityMode == Survey.AnonymousMode, cancellationToken))
        {
            return await ParticipantResponseAsync(participant.Id, cancellationToken);
        }

        if (!Request.Cookies.TryGetValue(CookieName(surveyId), out var token) || string.IsNullOrEmpty(token))
        {
            return null;
        }

        var hash = Hash(token);

        return await context.Responses.SingleOrDefaultAsync(response => response.SurveyId == surveyId && response.ResumeTokenHash == hash, cancellationToken);
    }

    /// <summary>The invited person's response: the finished one, else the latest unfinished one.</summary>
    private Task<SurveyResponse?> ParticipantResponseAsync(Guid participantId, CancellationToken cancellationToken) =>
        context.Responses.Where(response => response.ParticipantId == participantId)
            .OrderBy(response => response.Status == ResponseStatus.Complete ? 0 : 1)
            .ThenByDescending(response => response.StartedAt)
            .FirstOrDefaultAsync(cancellationToken);

    /// <summary>Question id in the definition → question row of the version's index.</summary>
    private Task<Dictionary<string, Guid>> QuestionIndexAsync(Guid versionId, CancellationToken cancellationToken) =>
        context.SurveyQuestions.Where(question => question.SurveyVersionId == versionId).ToDictionaryAsync(question => question.QuestionKey, question => question.Id, cancellationToken);

    private Task<Dictionary<string, AnswerValue>> AnswersOfAsync(SurveyResponse response, SurveyDefinition definition, CancellationToken cancellationToken) =>
        AnswersAsync(context, response, definition, cancellationToken);

    /// <summary>A response's answers by question id in the definition; also for a test opening of a personal link (AWK-130).</summary>
    internal static async Task<Dictionary<string, AnswerValue>> AnswersAsync(AskwerkDbContext context, SurveyResponse response, SurveyDefinition definition, CancellationToken cancellationToken)
    {
        var index = await context.SurveyQuestions.Where(question => question.SurveyVersionId == response.SurveyVersionId).ToDictionaryAsync(question => question.QuestionKey, question => question.Id, cancellationToken);
        var questions = definition.Pages.SelectMany(page => page.Questions).ToDictionary(question => index[question.Id]);
        var answers = await context.Answers.Where(answer => answer.ResponseId == response.Id).ToListAsync(cancellationToken);

        return answers.Where(answer => questions.ContainsKey(answer.QuestionId))
            .ToDictionary(answer => questions[answer.QuestionId].Id, answer => answer.ToValue(questions[answer.QuestionId].Type));
    }
}

/// <summary>What the runner gets when it opens a link.</summary>
/// <param name="Survey">The survey for respondents.</param>
/// <param name="Response">The response so far in this browser, if any.</param>
/// <param name="HostLook">The organisation's host look (W37), for a survey shown by &lt;askwerk-survey look="host"&gt;.</param>
/// <param name="TestAs">A test opening of a personal link (AWK-130): the person's name, for the banner; nothing is stored.</param>
public sealed record RunSurveyResponse(RunSurvey Survey, RunResponse? Response, Askwerk.Api.App.Domains.HostLook? HostLook = null, string? TestAs = null);

/// <summary>A survey as respondents see it: no internal title, only what the definition shows.</summary>
/// <param name="Id">The survey.</param>
/// <param name="Organisation">The organisation's name, shown in the header.</param>
/// <param name="State">open or closed.</param>
/// <param name="Definition">The published definition.</param>
/// <param name="Theme">The look: the survey's theme, the organisation's default, or Werkstatt (AWK-17).</param>
/// <param name="ClosedAt">When it closed by its closing date (W24); null otherwise.</param>
/// <param name="TimeZone">The instance's time zone, for showing that date.</param>
/// <param name="OneResponsePerPerson">Whether a browser that finished may not answer again (W24).</param>
/// <param name="Anonymous">Whether responses are anonymous (W65, AWK-113): the welcome page says so.</param>
/// <param name="Person">A personal link's own field values (AWK-132), only for the fields the survey uses; none when anonymous.</param>
public sealed record RunSurvey(Guid Id, string Organisation, string State, JsonElement Definition, JsonElement Theme, DateTimeOffset? ClosedAt = null, string TimeZone = "UTC", bool OneResponsePerPerson = true, bool Anonymous = false, IReadOnlyDictionary<string, string>? Person = null);

/// <summary>A response in progress or finished.</summary>
/// <param name="Status">partial or complete.</param>
/// <param name="PageId">The page to continue on.</param>
/// <param name="Language">The language answered in.</param>
/// <param name="Answers">Answers so far, by question id.</param>
public sealed record RunResponse(string Status, string PageId, string Language, IReadOnlyDictionary<string, AnswerValue> Answers);

/// <summary>Starts a response.</summary>
/// <param name="Language">The language the respondent chose; the default language when not offered.</param>
/// <param name="Token">A personal link's token (AWK-7): the response stays with that person.</param>
/// <param name="Identity">A host product's hand-over token naming the respondent (AWK-13): the response stays with them.</param>
/// <param name="Answers">Answers to store at once, by question id: an answer clicked in the invitation email (AWK-100).</param>
public sealed record StartResponseRequest(string? Language, string? Token = null, string? Identity = null, IReadOnlyDictionary<string, AnswerValue>? Answers = null);

/// <summary>An unsubscribe link's page.</summary>
/// <param name="Organisation">Who sends the invitations.</param>
/// <param name="Email">The address, partly hidden.</param>
/// <param name="Language">The person's language, if known.</param>
/// <param name="Done">Already unsubscribed.</param>
public sealed record UnsubscribeResponse(string Organisation, string Email, string? Language, bool Done);

/// <summary>One page of answers.</summary>
/// <param name="Answers">By question id.</param>
public sealed record SavePageRequest(IReadOnlyDictionary<string, AnswerValue>? Answers);

/// <summary>A file attached to a response (AWK-102).</summary>
/// <param name="Id">Its id, named in the answer.</param>
/// <param name="Name">Its name as uploaded.</param>
/// <param name="Size">Its size in bytes.</param>
/// <param name="ContentType">The media type found from its content.</param>
public sealed record RunFile(Guid Id, string Name, long Size, string ContentType);

/// <summary>Why the runner refused.</summary>
/// <param name="Code">closed, not-started or already-completed.</param>
/// <param name="TraceId">Reference for support.</param>
public sealed record RunProblem(string Code, string? TraceId);

/// <summary>The survey behind a short link.</summary>
/// <param name="SurveyId">Its id, for the run API.</param>
public sealed record RunCodeResponse(Guid SurveyId);
