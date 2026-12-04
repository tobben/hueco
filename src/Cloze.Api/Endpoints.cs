using Microsoft.Extensions.Options;
using Cloze.Api.Auth;
using Cloze.Api.Content;
using Cloze.Api.Demo;
using Cloze.Api.Support;
using Cloze.Api.Services;
using Cloze.Core.Fsrs;
using Cloze.Core.Grading;
using Cloze.Data;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Cloze.Api;

public static class Endpoints
{
    private static IResult NoCourse() => Results.NotFound(new ErrorDto("Kursen finns inte."));

    public static void MapClozeApi(this IEndpointRouteBuilder app)
    {
        app.MapGet("/healthz", async (ClozeDb db, CancellationToken ct) =>
                await db.Database.CanConnectAsync(ct)
                    ? Results.Ok(new HealthDto("ok"))
                    : Results.Json(new HealthDto("databasen svarar inte"), statusCode: StatusCodes.Status503ServiceUnavailable))
            .AllowAnonymous().Produces<HealthDto>().WithTags("Hälsa");

        // Anonym och utan /auth-gränsen (den delas med inloggningen och ska inte tas i anspråk av sidladdningar). Svarar bara med läget,
        // aldrig med koder eller adresser.
        app.MapGet("/api/v1/auth/registration", (RegistrationGate gate) => Results.Ok(new RegistrationDto(RegistrationPolicy.ToWire(gate.Mode))))
            .AllowAnonymous().WithTags("Inloggning").Produces<RegistrationDto>();

        MapAuth(app.MapGroup("/api/v1/auth").AllowAnonymous().RequireRateLimiting("auth").WithTags("Inloggning"));

        var api = app.MapGroup("/api/v1").RequireAuthorization();

        api.MapPost("/auth/logout-all", async (ICurrentUser user, AuthService auth, CancellationToken ct) =>
        {
            await auth.LogoutAllAsync(user.Required(), ct);
            return Results.NoContent();
        }).WithTags("Inloggning").Produces(StatusCodes.Status204NoContent).RejectDemoAccount();

        api.MapPost("/auth/resend-verification", async (ICurrentUser user, AccountService accounts, CancellationToken ct) =>
        {
            await accounts.SendVerificationAsync(user.Required(), ct);
            return Results.NoContent();
        }).WithTags("Inloggning").Produces(StatusCodes.Status204NoContent);

        MapMe(api.MapGroup("/me").WithTags("Konto"));

        // Prestationer (E6): härledda ur historiken, ingen lagrad status. Per kurs, som statistiken.
        api.MapGet("/me/achievements", async (int? course, AchievementService achievements, CourseContext courses, CancellationToken ct) =>
                await courses.ResolveAsync(course, ct) is { } courseId
                    ? Results.Ok(await achievements.GetAsync(courseId, ct))
                    : NoCourse())
            .WithTags("Statistik").RequireRateLimiting(Policies.UserReads).Produces<AchievementsDto>().Produces<ErrorDto>(404).Produces<ErrorDto>(429);

        // Mina ord (ADR 0014): sparade ord ur ordboken. Samlingen "mina-ord" syns i /collections och tränas via /session?collection=mina-ord.
        api.MapGet("/me/words", async (int? course, MyWordsService words, CourseContext courses, CancellationToken ct) =>
                await courses.ResolveAsync(course, ct) is { } courseId ? Results.Ok(await words.ListAsync(courseId, ct)) : NoCourse())
            .WithTags("Mina ord").RequireRateLimiting(Policies.UserReads).Produces<UserWordsDto>().Produces<ErrorDto>(404).Produces<ErrorDto>(429);
        api.MapPut("/me/words/{word}", async (string word, long? clozeId, int? course, MyWordsService words, CourseContext courses, CancellationToken ct) =>
            {
                if (LookupService.Normalize(word) is null) return Results.BadRequest(new ErrorDto($"Skriv ett ord på högst {LookupService.MaxWordLength} tecken.", "invalid_word"));
                if (await courses.ResolveAsync(course, ct) is not { } courseId) return NoCourse();
                return await words.SaveAsync(courseId, word, clozeId, ct) switch
                {
                    MyWordsService.SaveOutcome.Saved s => Results.Ok(s.Word),
                    MyWordsService.SaveOutcome.LimitReached => Results.Json(new ErrorDto($"Du kan spara högst {MyWordsService.MaxWords} ord. Ta bort några först.", "words_limit"), statusCode: StatusCodes.Status409Conflict),
                    MyWordsService.SaveOutcome.Invalid => Results.BadRequest(new ErrorDto($"Skriv ett ord på högst {LookupService.MaxWordLength} tecken.", "invalid_word")),
                    _ => Results.NotFound(new ErrorDto("Ordet finns inte i ordboken.", "unknown_word")),
                };
            }).WithTags("Mina ord").RequireRateLimiting(Policies.UserWrites)
            .Produces<UserWordDto>().Produces<ErrorDto>(400).Produces<ErrorDto>(404).Produces<ErrorDto>(409).Produces<ErrorDto>(429);
        api.MapDelete("/me/words/{lemma}", async (string lemma, int? course, MyWordsService words, CourseContext courses, CancellationToken ct) =>
            {
                if (await courses.ResolveAsync(course, ct) is not { } courseId) return NoCourse();
                await words.RemoveAsync(courseId, lemma, ct);
                return Results.NoContent();
            }).WithTags("Mina ord").RequireRateLimiting(Policies.UserWrites)
            .Produces(StatusCodes.Status204NoContent).Produces<ErrorDto>(404).Produces<ErrorDto>(429);

        api.MapGet("/session", async (string? mode, int? size, string? collection, string? focus, bool? smart, int? course, bool? tts, string? errorKind,
                SessionService sessions, SmartRoundService smartRound, CourseContext courses, CancellationToken ct) =>
            {
                if (!PlayModeExtensions.TryParse(mode ?? "choice", out var m))
                    return Results.BadRequest(new ErrorDto("mode måste vara choice, type, listen, translate eller dictate."));
                if (focus is not (null or "" or "hard")) return Results.BadRequest(new ErrorDto("focus måste vara hard eller utelämnas."));
                // Dagens runda (ADR 0016): servern väljer blandningen, så samling och fokus har ingen betydelse och får inte anges.
                if (smart == true && (!string.IsNullOrEmpty(collection) || !string.IsNullOrEmpty(focus)))
                    return Results.BadRequest(new ErrorDto("smart kan inte kombineras med collection eller focus.", "invalid_smart"));
                if (await courses.ResolveAsync(course, ct) is not { } courseId) return NoCourse();
                if (smart == true && !string.IsNullOrEmpty(errorKind)) return Results.BadRequest(new ErrorDto("errorKind kan inte kombineras med smart."));
                // Träna ett felmönster (ADR 0015): eget valfritt fält, fristående från collection och focus.
                if (!string.IsNullOrEmpty(errorKind))
                {
                    if (!Cloze.Core.Grading.ErrorKinds.IsValid(errorKind)) return Results.BadRequest(new ErrorDto("errorKind är okänd."));
                    if (!string.IsNullOrEmpty(collection) || !string.IsNullOrEmpty(focus)) return Results.BadRequest(new ErrorDto("errorKind kan inte kombineras med collection eller focus."));
                    return Results.Ok(await sessions.BuildErrorPracticeAsync(m, size, errorKind, courseId, ct, clientSpeech: tts == true));
                }
                if (smart == true) return Results.Ok(await smartRound.BuildAsync(m, size, courseId, ct, clientSpeech: tts == true));
                return Results.Ok(await sessions.BuildAsync(m, size, collection, courseId, ct, hardOnly: focus == "hard", clientSpeech: tts == true));
            }).WithTags("Övning").RequireRateLimiting(Policies.UserReads)
            .Produces<SessionDto>().Produces<ErrorDto>(400).Produces<ErrorDto>(404).Produces<ErrorDto>(429);

        // Böj verbet (E15-06, ADR 0017): verbformer bekräftade i datat. Ingen skrivning; klienten rättar och minns. `tense` utelämnad = Anpassat.
        api.MapGet("/conjugation", async (string? tense, int? size, string? skip, string? retry, int? course, ConjugationService conj, CourseContext courses, CancellationToken ct) =>
            {
                if (await courses.ResolveAsync(course, ct) is not { } courseId) return NoCourse();
                return await conj.BuildAsync(courseId, tense, size, skip, retry, ct) switch
                {
                    ConjugationService.Outcome.Ok ok => Results.Ok(ok.Set),
                    ConjugationService.Outcome.InvalidTense => Results.BadRequest(new ErrorDto("tense är okänt.", "invalid_tense")),
                    _ => Results.BadRequest(new ErrorDto("skip och retry är kommaseparerade id:n, högst 150 respektive 10.", "invalid_list")),
                };
            }).WithTags("Övning")
            .Produces<ConjugationSetDto>().Produces<ErrorDto>(400).Produces<ErrorDto>(404);

        // Skrivande endpoints delar en gräns per användare (Security:UserRateLimitPerMinute).
        var writes = Policies.UserWrites;

        api.MapPost("/reviews", async (ReviewRequest req, ReviewService reviews, CancellationToken ct) =>
                await reviews.SubmitAsync(req, ct) switch
                {
                    ReviewService.Outcome.Ok ok => Results.Ok(ok.Response),
                    ReviewService.Outcome.Invalid bad => Results.BadRequest(new ErrorDto(bad.Error)),
                    _ => Results.NotFound(new ErrorDto("Clozen finns inte.")),
                }).WithTags("Övning").RequireRateLimiting(writes)
            .Produces<ReviewResponse>().Produces<ErrorDto>(400).Produces<ErrorDto>(404).Produces<ErrorDto>(429);

        api.MapPost("/reviews/{clientId}/undo", async (string clientId, ReviewService reviews, CancellationToken ct) =>
                await reviews.UndoAsync(clientId, ct) switch
                {
                    ReviewService.UndoOutcome.Done => Results.NoContent(),
                    ReviewService.UndoOutcome.NotFound => Results.NotFound(new ErrorDto("Svaret finns inte.")),
                    ReviewService.UndoOutcome.TooLate => Results.Conflict(new ErrorDto("Det är för sent att ångra svaret.")),
                    ReviewService.UndoOutcome.NotLatest => Results.Conflict(new ErrorDto("Kortet har ändrats sedan svaret, så det går inte att ångra.")),
                    _ => Results.Conflict(new ErrorDto("Det här svaret går inte att ångra.")),
                }).WithTags("Övning").RequireRateLimiting(writes)
            .Produces(StatusCodes.Status204NoContent).Produces<ErrorDto>(404).Produces<ErrorDto>(409).Produces<ErrorDto>(429);

        var cardMeta = api.MapGroup("/cards/{clozeId:long}").WithTags("Meningar").RequireRateLimiting(writes);
        static IResult Meta(CardMetaService.Outcome o) => o switch
        {
            CardMetaService.Outcome.Ok => Results.NoContent(),
            CardMetaService.Outcome.Invalid i => Results.BadRequest(new ErrorDto(i.Error)),
            CardMetaService.Outcome.LimitReached => Results.Json(new ErrorDto("Du har rapporterat många meningar idag. Försök igen i morgon.", "limit_reached"), statusCode: StatusCodes.Status429TooManyRequests),
            _ => Results.NotFound(new ErrorDto("Meningen finns inte.")),
        };

        cardMeta.MapPut("/note", async (long clozeId, CardNoteRequest r, CardMetaService svc, CancellationToken ct) =>
            Meta(await svc.SetNoteAsync(clozeId, r.Text, ct))).Produces(StatusCodes.Status204NoContent).Produces<ErrorDto>(400).Produces<ErrorDto>(404);
        cardMeta.MapPost("/hide", async (long clozeId, CardMetaService svc, CancellationToken ct) =>
            Meta(await svc.HideAsync(clozeId, ct))).Produces(StatusCodes.Status204NoContent).Produces<ErrorDto>(404);
        cardMeta.MapDelete("/hide", async (long clozeId, CardMetaService svc, CancellationToken ct) =>
            Meta(await svc.UnhideAsync(clozeId, ct))).Produces(StatusCodes.Status204NoContent);
        cardMeta.MapPost("/report", async (long clozeId, ReportRequest r, CardMetaService svc, CancellationToken ct) =>
            Meta(await svc.ReportAsync(clozeId, r.Reason, r.Comment, ct))).Produces(StatusCodes.Status204NoContent).Produces<ErrorDto>(400).Produces<ErrorDto>(404).Produces<ErrorDto>(429);

        api.MapGet("/cards/hidden", async (CardMetaService svc, CancellationToken ct) => Results.Ok(await svc.ListHiddenAsync(ct)))
            .WithTags("Meningar").Produces<List<HiddenClozeDto>>();

        var admin = api.MapGroup("/admin").RequireAuthorization("admin").WithTags("Administration");
        admin.MapGet("/reports", async (bool? resolved, CardMetaService svc, CancellationToken ct) => Results.Ok(await svc.ListReportsAsync(resolved ?? false, ct)))
            .Produces<List<AdminReportDto>>().Produces(StatusCodes.Status403Forbidden);
        admin.MapPost("/reports/{clozeId:long}/resolve", async (long clozeId, CardMetaService svc, CancellationToken ct) =>
            { await svc.ResolveReportsAsync(clozeId, ct); return Results.NoContent(); }).Produces(StatusCodes.Status204NoContent).Produces(StatusCodes.Status403Forbidden);
        admin.MapGet("/feedback", async (string? kind, bool? handled, int? page, int? pageSize, FeedbackService svc, CancellationToken ct) =>
            {
                if (kind is not null && !Feedback.Kinds.Contains(kind)) return Results.BadRequest(new ErrorDto($"kind måste vara någon av: {string.Join(", ", Feedback.Kinds)}."));
                return Results.Ok(await svc.ListAsync(kind, handled ?? false, page ?? 1, pageSize ?? 20, ct));
            }).Produces<AdminFeedbackPageDto>().Produces<ErrorDto>(400).Produces(StatusCodes.Status403Forbidden);
        // Produktmätning för ägaren (E14-12, ADR 0027): bara aggregat.
        admin.MapGet("/metrics", async (ProductMetricsService svc, CancellationToken ct) => Results.Ok(await svc.GetAsync(ct)))
            .Produces<AdminMetricsDto>().Produces(StatusCodes.Status403Forbidden);
        admin.MapPost("/feedback/{id:long}/handled", async (long id, FeedbackService svc, CancellationToken ct) =>
                await svc.MarkHandledAsync(id, ct) ? Results.NoContent() : Results.NotFound(new ErrorDto("Feedbacken finns inte.")))
            .Produces(StatusCodes.Status204NoContent).Produces<ErrorDto>(404).Produces(StatusCodes.Status403Forbidden);
        admin.MapPut("/clozes/{clozeId:long}/disabled", async (long clozeId, SetDisabledRequest r, CardMetaService svc, CancellationToken ct) =>
            await svc.SetDisabledAsync(clozeId, r.Disabled, ct) ? Results.NoContent() : Results.NotFound(new ErrorDto("Meningen finns inte.")))
            .Produces(StatusCodes.Status204NoContent).Produces<ErrorDto>(404).Produces(StatusCodes.Status403Forbidden);

        admin.MapPost("/clozes/{clozeId:long}/alternatives", async (long clozeId, AddAlternativeRequest r, CardMetaService svc, CancellationToken ct) =>
                Meta(await svc.AddAlternativeAsync(clozeId, r.Answer, ct)))
            .Produces(StatusCodes.Status204NoContent).Produces<ErrorDto>(400).Produces<ErrorDto>(404).Produces(StatusCodes.Status403Forbidden);
        admin.MapDelete("/clozes/{clozeId:long}/alternatives/{form}", async (long clozeId, string form, CardMetaService svc, CancellationToken ct) =>
                await svc.RemoveAlternativeAsync(clozeId, form, ct) ? Results.NoContent() : Results.NotFound(new ErrorDto("Alternativet finns inte.")))
            .Produces(StatusCodes.Status204NoContent).Produces<ErrorDto>(404).Produces(StatusCodes.Status403Forbidden);

        api.MapPost("/feedback", async (FeedbackRequest r, HttpContext http, FeedbackService svc, CancellationToken ct) =>
                await svc.SubmitAsync(r, http.Request.Headers.UserAgent.ToString(), ct) switch
                {
                    FeedbackService.Outcome.Ok => Results.NoContent(),
                    FeedbackService.Outcome.Invalid i => Results.BadRequest(new ErrorDto(i.Error, i.Code)),
                    _ => Results.BadRequest(new ErrorDto("Något gick fel.")),
                }).WithTags("Feedback").RequireRateLimiting(Policies.Feedback).RejectDemoAccount()
            .Produces(StatusCodes.Status204NoContent).Produces<ErrorDto>(400).Produces<ErrorDto>(429);

        api.MapPost("/cards/{clozeId:long}/known", async (long clozeId, ReviewService reviews, CancellationToken ct) =>
                await reviews.MarkKnownAsync(clozeId, ct) is { } r
                    ? Results.Ok(r)
                    : Results.NotFound(new ErrorDto("Clozen finns inte.")))
            .WithTags("Övning").RequireRateLimiting(writes).Produces<KnownResponse>().Produces<ErrorDto>(404).Produces<ErrorDto>(429);

        // Push och daglig påminnelse (ADR 0013). Prenumerationer och val är privata; utskicket är en senare etapp.
        static IResult PushOutcome(PushService.Outcome o) => o switch
        {
            PushService.Outcome.Ok => Results.NoContent(),
            PushService.Outcome.Invalid i => Results.BadRequest(new ErrorDto(i.Error)),
            _ => Results.Json(new ErrorDto("Påminnelser är inte påslagna på servern.", "push_unavailable"), statusCode: StatusCodes.Status409Conflict),
        };
        api.MapGet("/reminders", async (PushService push, CancellationToken ct) => Results.Ok(await push.GetReminderAsync(ct)))
            .WithTags("Påminnelser").Produces<ReminderDto>();
        api.MapPut("/reminders", async (ReminderRequest r, PushService push, CancellationToken ct) =>
            {
                var (outcome, dto) = await push.SetReminderAsync(r.Enabled, r.Time, r.PausedUntil, ct);
                return dto is not null ? Results.Ok(dto) : PushOutcome(outcome);
            }).WithTags("Påminnelser").RequireRateLimiting(writes).RejectDemoAccount()
            .Produces<ReminderDto>().Produces<ErrorDto>(400).Produces<ErrorDto>(409).Produces<ErrorDto>(429);
        api.MapPut("/push/subscription", async (PushSubscriptionRequest r, HttpContext http, PushService push, CancellationToken ct) =>
                PushOutcome(await push.SubscribeAsync(r.Kind, r.Endpoint, r.P256dh, r.Auth, http.Request.Headers.UserAgent.ToString(), ct)))
            .WithTags("Påminnelser").RequireRateLimiting(writes).RejectDemoAccount()
            .Produces(StatusCodes.Status204NoContent).Produces<ErrorDto>(400).Produces<ErrorDto>(409).Produces<ErrorDto>(429);
        api.MapPost("/push/unsubscribe", async (PushUnsubscribeRequest r, PushService push, CancellationToken ct) =>
            {
                await push.UnsubscribeAsync(r.Endpoint, ct);
                return Results.NoContent();
            }).WithTags("Påminnelser").RequireRateLimiting(writes)
            .Produces(StatusCodes.Status204NoContent).Produces<ErrorDto>(429);

        var explain = api.MapGroup("/explain").WithTags("Förklaringar");

        explain.MapGet("/status", async (ExplainService svc, CancellationToken ct) => Results.Ok(await svc.StatusAsync(ct)))
            .Produces<ExplainStatusDto>();

        explain.MapPost("", async (ExplainRequest req, ExplainService svc, CancellationToken ct) =>
                await svc.ExplainAsync(req, ct) switch
                {
                    ExplainService.Outcome.Ok ok => Results.Ok(ok.Result),
                    ExplainService.Outcome.Invalid i => Results.BadRequest(new ErrorDto(i.Error)),
                    ExplainService.Outcome.NotFound => Results.NotFound(new ErrorDto("Clozen finns inte.")),
                    ExplainService.Outcome.Disabled => Results.Json(new ErrorDto("Förklaringar är inte påslagna.", "feature_disabled"), statusCode: StatusCodes.Status501NotImplemented),
                    ExplainService.Outcome.NotVerified => Results.Json(new ErrorDto("Bekräfta din e-postadress först.", "email_not_verified"), statusCode: StatusCodes.Status403Forbidden),
                    ExplainService.Outcome.GlobalLimitReached => Results.Json(new ErrorDto("Dagens förklaringar är slut för alla användare just nu. Försök igen senare. Redan hämtade förklaringar går fortfarande att läsa.", "global_limit_reached"), statusCode: StatusCodes.Status429TooManyRequests),
                    ExplainService.Outcome.Busy => Results.Json(new ErrorDto("Många förklaringar skapas just nu. Försök igen om en liten stund.", "busy"), statusCode: StatusCodes.Status429TooManyRequests),
                    ExplainService.Outcome.LimitReached l => Results.Json(new ErrorDto($"Du har nått dagens gräns på {l.Limit} nya förklaringar. Redan hämtade förklaringar går fortfarande att läsa.", "limit_reached"), statusCode: StatusCodes.Status429TooManyRequests),
                    _ => Results.Json(new ErrorDto("Förklaringen kunde inte skapas just nu. Försök igen senare.", "explain_failed"), statusCode: StatusCodes.Status502BadGateway),
                })
            .Produces<ExplanationDto>().Produces<ErrorDto>(400).Produces<ErrorDto>(403).Produces<ErrorDto>(404).Produces<ErrorDto>(429).Produces<ErrorDto>(501).Produces<ErrorDto>(502);

        var placement = api.MapGroup("/placement").WithTags("Placeringstest");

        placement.MapGet("", async (int? course, PlacementService svc, CourseContext courses, CancellationToken ct) =>
                await courses.ResolveAsync(course, ct) is { } courseId ? Results.Ok(await svc.StartAsync(courseId, ct)) : NoCourse())
            .Produces<PlacementStartDto>().Produces<ErrorDto>(404);

        placement.MapPost("/results", async (PlacementSubmitRequest req, int? course, PlacementService svc, CourseContext courses, CancellationToken ct) =>
            {
                if (await courses.ResolveAsync(course, ct) is not { } courseId) return NoCourse();
                return await svc.SubmitAsync(courseId, req, ct) switch
                {
                    PlacementService.Outcome.Ok ok => Results.Ok(ok.Result),
                    PlacementService.Outcome.Invalid bad => Results.BadRequest(new ErrorDto(bad.Error)),
                    _ => Results.StatusCode(500),
                };
            }).Produces<PlacementResultDto>().Produces<ErrorDto>(400).Produces<ErrorDto>(404);

        placement.MapGet("/results", async (int? course, PlacementService svc, CourseContext courses, CancellationToken ct) =>
                await courses.ResolveAsync(course, ct) is { } courseId ? Results.Ok(await svc.ListAsync(courseId, ct)) : NoCourse())
            .Produces<List<PlacementResultDto>>().Produces<ErrorDto>(404);

        api.MapPut("/courses/{courseId:int}/start-rank", async (int courseId, StartRankRequest req, PlacementService svc, CancellationToken ct) =>
            {
                if (req.StartRank is < 0 or > PlacementService.MaxStartRank)
                    return Results.BadRequest(new ErrorDto($"startRank måste vara 0–{PlacementService.MaxStartRank}."));
                return await svc.SetStartRankAsync(courseId, req.StartRank, ct) ? Results.NoContent() : NoCourse();
            }).WithTags("Kurser").Produces(StatusCodes.Status204NoContent).Produces<ErrorDto>(400).Produces<ErrorDto>(404);

        api.MapGet("/stats", async (int? course, bool? progress, StatsService stats, CourseContext courses, CancellationToken ct) =>
                await courses.ResolveAsync(course, ct) is { } courseId
                    ? Results.Ok(await stats.GetAsync(courseId, progress == true, ct))
                    : NoCourse())
            .WithTags("Statistik").RequireRateLimiting(Policies.UserReads).Produces<StatsDto>().Produces<ErrorDto>(404).Produces<ErrorDto>(429);

        // Ordslagning (E3): bara orden i en besvarad mening ska gå att trycka på (klientens ansvar, ADR 0012). Per användare: 60/min.
        // ADR 0023: ett okänt ord ger 200 med found=false, en förklaring och förslag (aldrig 404), så att uppslaget inte är en återvändsgränd.
        // start=true: ordet står först i sin mening, så en stor bokstav säger inget om att det är ett namn.
        api.MapGet("/lookup", async (string? word, bool? start, int? course, LookupService lookup, CourseContext courses, CancellationToken ct) =>
            {
                if (LookupService.Normalize(word) is null) return Results.BadRequest(new ErrorDto($"Skriv ett ord på högst {LookupService.MaxWordLength} tecken.", "invalid_word"));
                if (await courses.ResolveAsync(course, ct) is not { } courseId) return NoCourse();
                return await lookup.LookupAsync(courseId, word, ct, start == true) switch
                {
                    LookupService.Outcome.Found f => Results.Ok(f.Result),
                    LookupService.Outcome.Info i => Results.Ok(i.Result),
                    _ => Results.BadRequest(new ErrorDto($"Skriv ett ord på högst {LookupService.MaxWordLength} tecken.", "invalid_word")),
                };
            }).WithTags("Ordbok").RequireRateLimiting(Policies.Lookup)
            .Produces<LookupDto>().Produces<ErrorDto>(400).Produces<ErrorDto>(404).Produces<ErrorDto>(429);
        api.MapGet("/stats/grammar", async (int? course, StatsService stats, CourseContext courses, CancellationToken ct) =>
                await courses.ResolveAsync(course, ct) is { } courseId ? Results.Ok(await stats.WeakPointsAsync(courseId, ct)) : NoCourse())
            .WithTags("Statistik").RequireRateLimiting(Policies.UserReads).Produces<List<WeakPointDto>>().Produces<ErrorDto>(404).Produces<ErrorDto>(429);

        // Dina vanligaste fel (ADR 0015): härlett ur ReviewLog.ErrorKind. days = 30 (standard) eller 90.
        api.MapGet("/stats/errors", async (int? days, int? course, ErrorStatsService errors, CourseContext courses, CancellationToken ct) =>
            {
                if (days is not (null or 30 or 90)) return Results.BadRequest(new ErrorDto("days måste vara 30 eller 90."));
                return await courses.ResolveAsync(course, ct) is { } courseId ? Results.Ok(await errors.GetAsync(courseId, days ?? 30, ct)) : NoCourse();
            }).WithTags("Statistik").RequireRateLimiting(Policies.UserReads).Produces<ErrorStatsDto>().Produces<ErrorDto>(400).Produces<ErrorDto>(404).Produces<ErrorDto>(429);

        // Framsteg över tid (E14-03, ADR 0027): serien av dagliga ögonblicksbilder. Anropet ser till att dagens bild finns.
        api.MapGet("/stats/progress", async (int? days, int? course, ProgressService progress, CourseContext courses, CancellationToken ct) =>
            {
                if (days is < 1 or > ProgressService.MaxDays) return Results.BadRequest(new ErrorDto($"days måste vara 1-{ProgressService.MaxDays}."));
                if (await courses.ResolveAsync(course, ct) is not { } courseId) return NoCourse();
                try { await progress.EnsureTodayAsync(courseId, ct); }
                catch (Exception e) when (e is not OperationCanceledException) { /* serien visas ändå, utan dagens bild */ }
                return Results.Ok(await progress.GetAsync(courseId, days ?? ProgressService.DefaultDays, ct));
            }).WithTags("Statistik").RequireRateLimiting(Policies.UserReads).Produces<ProgressDto>().Produces<ErrorDto>(400).Produces<ErrorDto>(404).Produces<ErrorDto>(429);

        // Veckorapporten (E15-07, ADR 0018). offset = 0 (pågående vecka, standard), -1 (förra) eller -2 (förra-förra); veckan är måndag–söndag i användarens tidszon.
        api.MapGet("/stats/week", async (int? offset, int? course, WeekReportService report, CourseContext courses, CancellationToken ct) =>
            {
                if (!WeekWindow.IsValidOffset(offset ?? 0)) return Results.BadRequest(new ErrorDto("offset måste vara 0, -1 eller -2."));
                return await courses.ResolveAsync(course, ct) is { } courseId ? Results.Ok(await report.GetAsync(courseId, offset ?? 0, ct)) : NoCourse();
            }).WithTags("Statistik").Produces<WeekReportDto>().Produces<ErrorDto>(400).Produces<ErrorDto>(404);

        api.MapGet("/collections", async (int? course, ClozeDb db, MyWordsService myWords, CourseContext courses, CancellationToken ct) =>
            {
                if (await courses.ResolveAsync(course, ct) is not { } courseId) return NoCourse();
                var totals = await db.Clozes.AsNoTracking().Where(z => z.Sentence.CourseId == courseId && (z.RetiredAt == null || db.Cards.Any(c => c.ClozeId == z.Id)))
                    .GroupBy(z => z.Collection)
                    .Select(g => new { Slug = g.Key, Total = g.Count(), MinRank = g.Min(z => z.Rank) })
                    .ToListAsync(ct);
                var seen = await db.Cards.AsNoTracking().Where(c => c.Cloze.Sentence.CourseId == courseId)
                    .GroupBy(c => c.Cloze.Collection)
                    .Select(g => new { Slug = g.Key, Seen = g.Count() })
                    .ToDictionaryAsync(x => x.Slug, x => x.Seen, ct);
                var learned = await db.Cards.AsNoTracking()
                    .Where(c => c.Cloze.Sentence.CourseId == courseId && c.State == CardState.Review && c.Stability >= Mastery.LearnedStabilityDays)
                    .GroupBy(c => c.Cloze.Collection)
                    .Select(g => new { Slug = g.Key, N = g.Count() })
                    .ToDictionaryAsync(x => x.Slug, x => x.N, ct);

                // Frekvenssamlingarna efter lägsta rang, därefter grammatikspåren i fast ordning (se GrammarTracks).
                var mine = await myWords.CollectionAsync(courseId, ct);
                var list = totals
                    .OrderBy(t => GrammarTracks.Find(t.Slug) is null ? 0 : 1).ThenBy(t => GrammarTracks.OrderOf(t.Slug) is var o and >= 0 ? o : 0)
                    .ThenBy(t => t.MinRank).ThenBy(t => t.Slug)
                    .Select(t => GrammarTracks.Find(t.Slug) is { } g
                        ? new CollectionDto(t.Slug, g.Name, t.Total, seen.GetValueOrDefault(t.Slug), learned.GetValueOrDefault(t.Slug), "grammar", g.Description, g.Level)
                        : new CollectionDto(t.Slug, CollectionNames.Display(t.Slug), t.Total, seen.GetValueOrDefault(t.Slug), learned.GetValueOrDefault(t.Slug))).ToList();
                if (mine is not null) list.Insert(0, mine);
                return Results.Ok(list);
            }).WithTags("Samlingar").RequireRateLimiting(Policies.UserReads).Produces<List<CollectionDto>>().Produces<ErrorDto>(404).Produces<ErrorDto>(429);

        api.MapGet("/settings", async (SettingsService settings, CancellationToken ct) =>
                Results.Ok(SettingsService.ToDto(await settings.GetAsync(ct))))
            .WithTags("Inställningar").Produces<SettingsDto>();

        api.MapPut("/settings", async (SettingsDto dto, SettingsService settings, ClozeDb db, CancellationToken ct) =>
            {
                if (SettingsService.Validate(dto) is { } error) return Results.BadRequest(new ErrorDto(error));
                var s = await settings.GetAsync(ct);
                s.NewPerDay = dto.NewPerDay;
                s.MaxReviewsPerDay = dto.MaxReviewsPerDay;
                s.TargetRetention = dto.TargetRetention;
                s.PreferredVoice = dto.PreferredVoice;
                s.TimeZone = dto.TimeZone;
                s.RoundSize = dto.RoundSize;
                s.MaxReviewsPerRound = dto.MaxReviewsPerRound;
                s.DailyGoalPoints = dto.DailyGoalPoints;
                if (dto.Accents is not null) s.Accents = dto.Accents.ToLowerInvariant();
                if (dto.WeeklyDays is { } wd) s.WeeklyDays = wd;
                if (dto.GoalTheme is { } gt) s.GoalTheme = gt.Length == 0 ? null : gt;
                if (dto.DailyMinutes is { } dm) s.DailyMinutes = dm == 0 ? null : dm;
                if (dto.Dialect is { } dl) s.Dialect = dl.Length == 0 ? null : dl;
                await db.SaveChangesAsync(ct);
                return Results.Ok(SettingsService.ToDto(s));
            }).WithTags("Inställningar").Produces<SettingsDto>().Produces<ErrorDto>(400);

        api.MapGet("/about", async (IHostEnvironment env, IOptions<SupportOptions> support, ContentStatus content, ClozeDb db, CancellationToken ct) => Results.Ok(new AboutDto([
                new AboutSource("Tatoeba", "https://tatoeba.org", "CC BY 2.0 FR", "https://creativecommons.org/licenses/by/2.0/fr/",
                    "Meningar och översättningar. Författare anges på varje kort."),
                new AboutSource("FrequencyWords (Hermit Dave)", "https://github.com/hermitdave/FrequencyWords", "CC BY-SA 4.0", "https://creativecommons.org/licenses/by-sa/4.0/",
                    "Frekvenslista byggd på filmundertexter (OpenSubtitles). Används bara för att rangordna orden efter hur vanliga de är och för att räkna ut hur stor del av vanlig text dina ord täcker; själva listan delas inte vidare."),
                new AboutSource("Wiktionary via doozan/spanish_data", "https://github.com/doozan/spanish_data", "CC BY-SA 3.0", "https://creativecommons.org/licenses/by-sa/3.0/",
                    "Ordbok för ordslagning: grundform, ordklass, genus och engelska översättningar, ur den spansk–engelska Wiktionary-ordboken. Ordboken delas inte som fil, bara som uppslag i appen. Ordet kan slås upp direkt på Wiktionary, som har originalet och dess författare."),
            ], new AboutVersion(BuildInfo.BuildTimeUtc, env.EnvironmentName), await content.GetAsync(db, ct),
            SupportPolicy.PublicUrl(support.Value), SupportPolicy.PublicUrl(support.Value) is null ? null : SupportPolicy.EffectiveLabel(support.Value)))).AllowAnonymous().WithTags("Om").Produces<AboutDto>();
    }

    private static void MapAuth(RouteGroupBuilder g)
    {
        static IResult Map(AuthOutcome o) => o switch
        {
            AuthOutcome.Ok ok => Results.Ok(ok.Response),
            AuthOutcome.Invalid i => Results.BadRequest(new ErrorDto(i.Error)),
            AuthOutcome.Conflict c => Results.Conflict(new ErrorDto(c.Error)),
            AuthOutcome.RegistrationDenied { Reason: RegistrationDenial.Closed } => Results.Json(
                new ErrorDto("Registreringen är stängd.", "registration_closed"), statusCode: StatusCodes.Status403Forbidden),
            AuthOutcome.RegistrationDenied => Results.Json(
                new ErrorDto("Registreringen kräver en inbjudningskod", "invite_required"), statusCode: StatusCodes.Status403Forbidden),
            _ => Results.Json(new ErrorDto("Fel e-post eller lösenord, eller ogiltig inloggning."), statusCode: StatusCodes.Status401Unauthorized),
        };

        g.MapPost("/register", async (RegisterRequest r, AuthService auth, AccountService accounts, CancellationToken ct) =>
            {
                var outcome = await auth.RegisterAsync(r.Email, r.Password, r.DisplayName, r.InviteCode, ct);
                if (outcome is not AuthOutcome.Ok ok) return Map(outcome);
                await accounts.SendVerificationAsync(ok.Response.User.Id, ct);   // ett misslyckat mejl får inte fälla registreringen
                return Results.Json(ok.Response, statusCode: StatusCodes.Status201Created);
            }).Produces<AuthResponse>(201).Produces<ErrorDto>(400).Produces<ErrorDto>(403).Produces<ErrorDto>(409);

        // Utöver IP-gränsen: högst RateLimitPerEmail försök per adress och 15 minuter, oavsett varifrån de kommer.
        g.MapPost("/login", async (LoginRequest r, HttpContext http, AuthService auth, EmailThrottle throttle, CancellationToken ct) =>
            {
                if (!throttle.TryAcquire("login", r.Email, out var retry)) return TooManyAttempts(http, retry);
                return Map(await auth.LoginAsync(r.Email, r.Password, ct));
            })
            .Produces<AuthResponse>().Produces<ErrorDto>(401).Produces<ErrorDto>(429);

        // Egen, högre gräns: appen förnyar i bakgrunden och ska inte dela budget med (eller strypas av) inloggningsförsök.
        g.MapPost("/refresh", async (RefreshRequest r, AuthService auth, CancellationToken ct) =>
                Map(await auth.RefreshAsync(r.RefreshToken, ct)))
            .RequireRateLimiting("refresh")
            .Produces<AuthResponse>().Produces<ErrorDto>(401);

        g.MapPost("/verify-email", async (VerifyEmailRequest r, AccountService accounts, CancellationToken ct) =>
            Acc(await accounts.VerifyEmailAsync(r.Token, ct))).Produces(StatusCodes.Status204NoContent).Produces<ErrorDto>(400);

        // Svarar alltid 204 direkt, oavsett om adressen finns, så att varken svaret eller svarstiden avslöjar något. Allt arbete
        // (uppslag, token, mejl) sker i bakgrunden.
        g.MapPost("/forgot-password", (ForgotPasswordRequest r, HttpContext http, EmailThrottle throttle, BackgroundJobs jobs) =>
        {
            if (!throttle.TryAcquire("forgot-password", r.Email, out var retry)) return TooManyAttempts(http, retry);
            var email = r.Email;
            jobs.TryEnqueue("glömt lösenord", (sp, ct) => sp.GetRequiredService<AccountService>().ForgotPasswordAsync(email, ct));
            return Results.NoContent();
        }).Produces(StatusCodes.Status204NoContent).Produces<ErrorDto>(429);

        g.MapPost("/reset-password", async (ResetPasswordRequest r, AccountService accounts, CancellationToken ct) =>
            Acc(await accounts.ResetPasswordAsync(r.Token, r.NewPassword, ct))).Produces(StatusCodes.Status204NoContent).Produces<ErrorDto>(400);

        g.MapPost("/confirm-email-change", async (ConfirmEmailChangeRequest r, AccountService accounts, CancellationToken ct) =>
            Acc(await accounts.ConfirmEmailChangeAsync(r.Token, ct))).Produces(StatusCodes.Status204NoContent).Produces<ErrorDto>(400).Produces<ErrorDto>(409);

        g.MapPost("/logout", async (LogoutRequest r, AuthService auth, CancellationToken ct) =>
            {
                await auth.LogoutAsync(r.RefreshToken, ct);
                return Results.NoContent();
            }).Produces(StatusCodes.Status204NoContent);
    }

    private static IResult TooManyAttempts(HttpContext http, TimeSpan retryAfter)
    {
        http.Response.Headers.RetryAfter = Math.Max(1, (int)Math.Ceiling(retryAfter.TotalSeconds)).ToString(System.Globalization.CultureInfo.InvariantCulture);
        return Results.Json(new ErrorDto("För många försök. Vänta en stund och försök igen."), statusCode: StatusCodes.Status429TooManyRequests);
    }

    private static IResult Acc(AccountOutcome o) => o switch
    {
        AccountOutcome.Ok => Results.NoContent(),
        AccountOutcome.InvalidToken => Results.BadRequest(new ErrorDto("Länken är ogiltig eller har gått ut.", "invalid_token")),
        AccountOutcome.Invalid i => Results.BadRequest(new ErrorDto(i.Error)),
        AccountOutcome.Forbidden f => Results.Json(new ErrorDto(f.Error), statusCode: StatusCodes.Status403Forbidden),
        AccountOutcome.Conflict c => Results.Conflict(new ErrorDto(c.Error)),
        _ => Results.StatusCode(StatusCodes.Status500InternalServerError),
    };

    private static async Task<MeDto> BuildMe(ClozeDb db, AuthOptions auth, Guid userId, CancellationToken ct)
    {
        var user = await db.Users.AsNoTracking().FirstAsync(u => u.Id == userId, ct);
        var rows = await db.UserCourses.AsNoTracking().Where(uc => uc.UserId == userId)
            .OrderBy(uc => uc.CourseId)
            .Select(uc => new { uc.Course.Id, uc.Course.Name, uc.Course.TargetLanguage, uc.Course.SupportLanguage, uc.StartRank })
            .ToListAsync(ct);
        var latest = (await db.PlacementResults.AsNoTracking().OrderByDescending(p => p.TakenAt).ThenByDescending(p => p.Id)
            .Select(p => new { p.CourseId, p.Vocabulary, p.Cefr, p.TakenAt }).ToListAsync(ct))
            .GroupBy(p => p.CourseId).ToDictionary(g => g.Key, g => g.First());
        var courses = rows.Select(r => latest.TryGetValue(r.Id, out var p)
            ? new CourseInfoDto(r.Id, r.Name, r.TargetLanguage, r.SupportLanguage, r.StartRank, p.Vocabulary, p.Cefr, DateTime.SpecifyKind(p.TakenAt, DateTimeKind.Utc))
            : new CourseInfoDto(r.Id, r.Name, r.TargetLanguage, r.SupportLanguage, r.StartRank)).ToList();
        var active = user.ActiveCourseId is { } a && courses.Any(c => c.Id == a) ? a : courses.FirstOrDefault()?.Id;
        return new MeDto(user.Id, user.Email, user.DisplayName, RoleResolver.For(user, auth), courses, active, user.EmailVerifiedAt is not null, DateTime.SpecifyKind(user.CreatedAt, DateTimeKind.Utc));
    }

    private static void MapMe(RouteGroupBuilder g)
    {
        g.MapGet("", async (ICurrentUser user, ClozeDb db, IOptions<AuthOptions> auth, CancellationToken ct) =>
            Results.Ok(await BuildMe(db, auth.Value, user.Required(), ct))).Produces<MeDto>();

        g.MapPut("", async (UpdateMeRequest r, ICurrentUser user, ClozeDb db, IOptions<AuthOptions> auth, CancellationToken ct) =>
        {
            var (name, nameError) = DisplayNames.Normalize(r.DisplayName);
            if (nameError is not null) return Results.BadRequest(new ErrorDto(nameError));
            var id = user.Required();
            var u = await db.Users.FirstAsync(x => x.Id == id, ct);
            u.DisplayName = name!;
            await db.SaveChangesAsync(ct);
            return Results.Ok(await BuildMe(db, auth.Value, id, ct));
        }).Produces<MeDto>().Produces<ErrorDto>(400);

        // Känsliga åtgärder som kräver det nuvarande lösenordet har samma hastighetsgräns som inloggning: en stulen access-token
        // ska inte kunna användas för att gissa lösenordet obegränsat.
        g.MapPost("/change-password", async (ChangePasswordRequest r, ICurrentUser user, AccountService accounts, CancellationToken ct) =>
        {
            var (outcome, session) = await accounts.ChangePasswordAsync(user.Required(), r.CurrentPassword, r.NewPassword, ct);
            return outcome is AccountOutcome.Ok ? Results.Ok(session) : Acc(outcome);
        }).Produces<AuthResponse>().Produces<ErrorDto>(400).Produces<ErrorDto>(403).RequireRateLimiting("auth").RejectDemoAccount();

        g.MapPost("/change-email", async (ChangeEmailRequest r, ICurrentUser user, AccountService accounts, CancellationToken ct) =>
            Acc(await accounts.ChangeEmailAsync(user.Required(), r.NewEmail, r.Password, ct)))
            .Produces(StatusCodes.Status204NoContent).Produces<ErrorDto>(400).Produces<ErrorDto>(403).Produces<ErrorDto>(409).RequireRateLimiting("auth").RejectDemoAccount();

        g.MapGet("/export", async (ICurrentUser user, ClozeDb db, IOptions<AuthOptions> authOptions, SettingsService settings, PlacementService placementSvc, MyWordsService myWords, TimeProvider clock, CancellationToken ct) =>
        {
            var id = user.Required();
            var u = await db.Users.AsNoTracking().FirstAsync(x => x.Id == id, ct);
            var cards = await db.Cards.AsNoTracking().OrderBy(c => c.ClozeId)
                .Select(c => new ExportCardDto(c.ClozeId, c.State.ToString(), c.Stability, c.Difficulty, c.Due, c.LastReview, c.Reps, c.Lapses))
                .ToListAsync(ct);
            var reviews = await db.ReviewLogs.AsNoTracking().OrderBy(l => l.ReviewedAt)
                .Select(l => new ExportReviewDto(l.ClozeId, l.Mode, l.Rating, l.Verdict, l.Answer, l.ElapsedMs, l.HintUsed, l.WasNew, l.ReviewedAt))
                .ToListAsync(ct);
            var notes = await db.CardNotes.AsNoTracking().OrderBy(n => n.ClozeId).Select(n => new ExportNoteDto(n.ClozeId, n.Text, n.UpdatedAt)).ToListAsync(ct);
            var hidden = await db.HiddenClozes.AsNoTracking().OrderBy(h => h.ClozeId).Select(h => h.ClozeId).ToListAsync(ct);
            var reports = await db.SentenceReports.AsNoTracking().Where(r => r.UserId == id).OrderBy(r => r.CreatedAt)
                .Select(r => new ExportReportDto(r.ClozeId, r.Reason, r.Comment, r.CreatedAt, r.Resolved)).ToListAsync(ct);
            var feedback = await db.Feedbacks.AsNoTracking().Where(f => f.UserId == id).OrderBy(f => f.CreatedAt)
                .Select(f => new ExportFeedbackDto(f.Kind, f.Message, f.Context, f.CreatedAt, f.Handled)).ToListAsync(ct);
            var placements = await placementSvc.ListAllAsync(ct);
            var progress = await db.ProgressSnapshots.AsNoTracking().OrderBy(x => x.CourseId).ThenBy(x => x.Date)
                .Select(x => new ExportProgressDto(x.CourseId, x.Date.ToString("yyyy-MM-dd"), x.KnownLemmas, x.EstimatedVocab, x.CoveragePct, x.RetentionPct, x.StudyMinutes)).ToListAsync(ct);
            var usage = await db.LlmUsages.AsNoTracking().OrderBy(x => x.At).Select(x => new ExportUsageDto(x.Kind, x.At, x.InputTokens, x.OutputTokens)).ToListAsync(ct);
            var export = new ExportDto(clock.GetUtcNow().UtcDateTime, new UserDto(u.Id, u.Email, u.DisplayName, RoleResolver.For(u, authOptions.Value)),
                SettingsService.ToDto(await settings.GetAsync(ct)), cards, reviews, notes, hidden, reports, placements, usage, await myWords.ExportAsync(ct), feedback, progress);
            return Results.File(System.Text.Json.JsonSerializer.SerializeToUtf8Bytes(export, new System.Text.Json.JsonSerializerOptions(System.Text.Json.JsonSerializerDefaults.Web) { WriteIndented = true }),
                "application/json", "hueco-data.json");
        }).RequireRateLimiting(Policies.Export).Produces<ExportDto>().Produces<ErrorDto>(429);

        // Export till Anki (E2-10): en textfil som Ankis egen import läser. Samma gräns som dataexporten (1 per minut och användare).
        // Svaret strömmas rad för rad; antalet kontrolleras innan något skrivs, så fel kommer som vanliga JSON-fel och inte mitt i en fil.
        g.MapGet("/export/anki", async (string? scope, string? collection, int? course, bool? tags, HttpContext http, AnkiExportService anki,
                CourseContext courses, SettingsService settings, TimeProvider clock, CancellationToken ct) =>
        {
            if (!AnkiExportService.TryParseScope(scope, out var sc))
                return Results.BadRequest(new ErrorDto("scope måste vara learned, seen, hard eller collection."));
            if (sc == AnkiScope.Collection && string.IsNullOrWhiteSpace(collection))
                return Results.BadRequest(new ErrorDto("collection krävs när scope=collection."));
            if (await courses.ResolveAsync(course, ct) is not { } courseId) return NoCourse();

            var count = await anki.CountAsync(sc, collection, courseId, ct);
            if (count == 0) return Results.NotFound(new ErrorDto("Inga kort att exportera.", "nothing_to_export"));
            if (count > anki.MaxRows)
                return Results.Json(new ErrorDto($"För många kort för en fil (högst {anki.MaxRows}). Välj ett snävare omfång, till exempel en samling.", "export_too_large"),
                    statusCode: StatusCodes.Status422UnprocessableEntity);

            var day = DayWindow.For((await settings.GetAsync(ct)).TimeZone, clock.GetUtcNow().UtcDateTime).Today;
            http.Response.Headers.ContentDisposition = $"attachment; filename=\"hueco-anki-{day:yyyy-MM-dd}.txt\"";
            var withTags = tags == true;
            return Results.Stream(stream => anki.WriteAsync(stream, sc, collection, courseId, withTags, ct), "text/plain; charset=utf-8");
        }).Produces<string>(200, "text/plain").Produces<ErrorDto>(400).Produces<ErrorDto>(404).Produces<ErrorDto>(422).Produces<ErrorDto>(429)
          .RequireRateLimiting(Policies.Export);

        g.MapDelete("", async ([FromBody] DeleteMeRequest r, ICurrentUser user, ClozeDb db, AuthService auth, CancellationToken ct) =>
        {
            var id = user.Required();
            var u = await db.Users.AsNoTracking().FirstAsync(x => x.Id == id, ct);
            if (!auth.VerifyPassword(u, r.Password))
                return Results.Json(new ErrorDto("Fel lösenord."), statusCode: StatusCodes.Status403Forbidden);
            // Främmande nycklar med cascade tar bort kort, repetitioner, inställningar, kurser och refresh-tokens.
            await db.Users.Where(x => x.Id == id).ExecuteDeleteAsync(ct);
            return Results.NoContent();
        }).Produces(StatusCodes.Status204NoContent).Produces<ErrorDto>(403).RequireRateLimiting("auth").RejectDemoAccount();
    }
}

public static class CollectionNames
{
    public static string Display(string slug)
    {
        if (slug.StartsWith("top-", StringComparison.Ordinal) && int.TryParse(slug[4..], out var n))
            return $"Topp {n:N0} ord".Replace(' ', ' ').Replace(',', ' ');
        return slug switch
        {
            "fast-track" => "Fast Track",
            _ when slug.StartsWith("cefr-", StringComparison.Ordinal) => "CEFR " + slug[5..].ToUpperInvariant(),
            _ => char.ToUpperInvariant(slug[0]) + slug[1..].Replace('-', ' '),
        };
    }
}
