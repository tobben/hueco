using Cloze.Api.Auth;
using Cloze.Api.Services;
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

        MapAuth(app.MapGroup("/api/v1/auth").AllowAnonymous().RequireRateLimiting("auth").WithTags("Inloggning"));

        var api = app.MapGroup("/api/v1").RequireAuthorization();

        api.MapPost("/auth/logout-all", async (ICurrentUser user, AuthService auth, CancellationToken ct) =>
        {
            await auth.LogoutAllAsync(user.Required(), ct);
            return Results.NoContent();
        }).WithTags("Inloggning").Produces(StatusCodes.Status204NoContent);

        MapMe(api.MapGroup("/me").WithTags("Konto"));

        api.MapGet("/session", async (string? mode, int? size, string? collection, int? course,
                SessionService sessions, CourseContext courses, CancellationToken ct) =>
            {
                if (!PlayModeExtensions.TryParse(mode ?? "choice", out var m))
                    return Results.BadRequest(new ErrorDto("mode måste vara choice, type eller listen."));
                if (await courses.ResolveAsync(course, ct) is not { } courseId) return NoCourse();
                return Results.Ok(await sessions.BuildAsync(m, size ?? 10, collection, courseId, ct));
            }).WithTags("Övning")
            .Produces<SessionDto>().Produces<ErrorDto>(400).Produces<ErrorDto>(404);

        api.MapPost("/reviews", async (ReviewRequest req, ReviewService reviews, CancellationToken ct) =>
                await reviews.SubmitAsync(req, ct) switch
                {
                    ReviewService.Outcome.Ok ok => Results.Ok(ok.Response),
                    ReviewService.Outcome.Invalid bad => Results.BadRequest(new ErrorDto(bad.Error)),
                    _ => Results.NotFound(new ErrorDto("Clozen finns inte.")),
                }).WithTags("Övning")
            .Produces<ReviewResponse>().Produces<ErrorDto>(400).Produces<ErrorDto>(404);

        api.MapPost("/cards/{clozeId:long}/known", async (long clozeId, ReviewService reviews, CancellationToken ct) =>
                await reviews.MarkKnownAsync(clozeId, ct) is { } r
                    ? Results.Ok(r)
                    : Results.NotFound(new ErrorDto("Clozen finns inte.")))
            .WithTags("Övning").Produces<KnownResponse>().Produces<ErrorDto>(404);

        api.MapGet("/stats", async (int? course, StatsService stats, CourseContext courses, CancellationToken ct) =>
                await courses.ResolveAsync(course, ct) is { } courseId
                    ? Results.Ok(await stats.GetAsync(courseId, ct))
                    : NoCourse())
            .WithTags("Statistik").Produces<StatsDto>().Produces<ErrorDto>(404);

        api.MapGet("/collections", async (int? course, ClozeDb db, CourseContext courses, CancellationToken ct) =>
            {
                if (await courses.ResolveAsync(course, ct) is not { } courseId) return NoCourse();
                var totals = await db.Clozes.AsNoTracking().Where(z => z.Sentence.CourseId == courseId)
                    .GroupBy(z => z.Collection)
                    .Select(g => new { Slug = g.Key, Total = g.Count(), MinRank = g.Min(z => z.Rank) })
                    .ToListAsync(ct);
                var seen = await db.Cards.AsNoTracking().Where(c => c.Cloze.Sentence.CourseId == courseId)
                    .GroupBy(c => c.Cloze.Collection)
                    .Select(g => new { Slug = g.Key, Seen = g.Count() })
                    .ToDictionaryAsync(x => x.Slug, x => x.Seen, ct);

                return Results.Ok(totals.OrderBy(t => t.MinRank).ThenBy(t => t.Slug)
                    .Select(t => new CollectionDto(t.Slug, CollectionNames.Display(t.Slug), t.Total, seen.GetValueOrDefault(t.Slug))).ToList());
            }).WithTags("Samlingar").Produces<List<CollectionDto>>().Produces<ErrorDto>(404);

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
                await db.SaveChangesAsync(ct);
                return Results.Ok(SettingsService.ToDto(s));
            }).WithTags("Inställningar").Produces<SettingsDto>().Produces<ErrorDto>(400);

        api.MapGet("/about", () => Results.Ok(new AboutDto([
                new AboutSource("Tatoeba", "https://tatoeba.org", "CC BY 2.0 FR", "https://creativecommons.org/licenses/by/2.0/fr/"),
            ]))).WithTags("Om").Produces<AboutDto>();
    }

    private static void MapAuth(RouteGroupBuilder g)
    {
        static IResult Map(AuthOutcome o) => o switch
        {
            AuthOutcome.Ok ok => Results.Ok(ok.Response),
            AuthOutcome.Invalid i => Results.BadRequest(new ErrorDto(i.Error)),
            AuthOutcome.Conflict c => Results.Conflict(new ErrorDto(c.Error)),
            _ => Results.Json(new ErrorDto("Fel e-post eller lösenord, eller ogiltig inloggning."), statusCode: StatusCodes.Status401Unauthorized),
        };

        g.MapPost("/register", async (RegisterRequest r, AuthService auth, CancellationToken ct) =>
            {
                var outcome = await auth.RegisterAsync(r.Email, r.Password, r.DisplayName, ct);
                return outcome is AuthOutcome.Ok ok ? Results.Json(ok.Response, statusCode: StatusCodes.Status201Created) : Map(outcome);
            }).Produces<AuthResponse>(201).Produces<ErrorDto>(400).Produces<ErrorDto>(409);

        g.MapPost("/login", async (LoginRequest r, AuthService auth, CancellationToken ct) =>
                Map(await auth.LoginAsync(r.Email, r.Password, ct)))
            .Produces<AuthResponse>().Produces<ErrorDto>(401);

        g.MapPost("/refresh", async (RefreshRequest r, AuthService auth, CancellationToken ct) =>
                Map(await auth.RefreshAsync(r.RefreshToken, ct)))
            .Produces<AuthResponse>().Produces<ErrorDto>(401);

        g.MapPost("/logout", async (LogoutRequest r, AuthService auth, CancellationToken ct) =>
            {
                await auth.LogoutAsync(r.RefreshToken, ct);
                return Results.NoContent();
            }).Produces(StatusCodes.Status204NoContent);
    }

    private static async Task<MeDto> BuildMe(ClozeDb db, Guid userId, CancellationToken ct)
    {
        var user = await db.Users.AsNoTracking().FirstAsync(u => u.Id == userId, ct);
        var courses = await db.UserCourses.AsNoTracking().Where(uc => uc.UserId == userId)
            .OrderBy(uc => uc.CourseId)
            .Select(uc => new CourseInfoDto(uc.Course.Id, uc.Course.Name, uc.Course.TargetLanguage, uc.Course.SupportLanguage))
            .ToListAsync(ct);
        var active = user.ActiveCourseId is { } a && courses.Any(c => c.Id == a) ? a : courses.FirstOrDefault()?.Id;
        return new MeDto(user.Id, user.Email, user.DisplayName, user.Role, courses, active);
    }

    private static void MapMe(RouteGroupBuilder g)
    {
        g.MapGet("", async (ICurrentUser user, ClozeDb db, CancellationToken ct) =>
            Results.Ok(await BuildMe(db, user.Required(), ct))).Produces<MeDto>();

        g.MapPut("", async (UpdateMeRequest r, ICurrentUser user, ClozeDb db, CancellationToken ct) =>
        {
            var name = (r.DisplayName ?? "").Trim();
            if (name.Length > 80) return Results.BadRequest(new ErrorDto("Namnet är för långt."));
            var id = user.Required();
            var u = await db.Users.FirstAsync(x => x.Id == id, ct);
            u.DisplayName = name;
            await db.SaveChangesAsync(ct);
            return Results.Ok(await BuildMe(db, id, ct));
        }).Produces<MeDto>().Produces<ErrorDto>(400);

        g.MapGet("/export", async (ICurrentUser user, ClozeDb db, SettingsService settings, TimeProvider clock, CancellationToken ct) =>
        {
            var id = user.Required();
            var u = await db.Users.AsNoTracking().FirstAsync(x => x.Id == id, ct);
            var cards = await db.Cards.AsNoTracking().OrderBy(c => c.ClozeId)
                .Select(c => new ExportCardDto(c.ClozeId, c.State.ToString(), c.Stability, c.Difficulty, c.Due, c.LastReview, c.Reps, c.Lapses))
                .ToListAsync(ct);
            var reviews = await db.ReviewLogs.AsNoTracking().OrderBy(l => l.ReviewedAt)
                .Select(l => new ExportReviewDto(l.ClozeId, l.Mode, l.Rating, l.Verdict, l.Answer, l.ElapsedMs, l.HintUsed, l.WasNew, l.ReviewedAt))
                .ToListAsync(ct);
            var export = new ExportDto(clock.GetUtcNow().UtcDateTime, new UserDto(u.Id, u.Email, u.DisplayName, u.Role),
                SettingsService.ToDto(await settings.GetAsync(ct)), cards, reviews);
            return Results.File(System.Text.Json.JsonSerializer.SerializeToUtf8Bytes(export, new System.Text.Json.JsonSerializerOptions(System.Text.Json.JsonSerializerDefaults.Web) { WriteIndented = true }),
                "application/json", "hueco-data.json");
        }).Produces<ExportDto>();

        g.MapDelete("", async ([FromBody] DeleteMeRequest r, ICurrentUser user, ClozeDb db, AuthService auth, CancellationToken ct) =>
        {
            var id = user.Required();
            var u = await db.Users.AsNoTracking().FirstAsync(x => x.Id == id, ct);
            if (!auth.VerifyPassword(u, r.Password))
                return Results.Json(new ErrorDto("Fel lösenord."), statusCode: StatusCodes.Status403Forbidden);
            // Främmande nycklar med cascade tar bort kort, repetitioner, inställningar, kurser och refresh-tokens.
            await db.Users.Where(x => x.Id == id).ExecuteDeleteAsync(ct);
            return Results.NoContent();
        }).Produces(StatusCodes.Status204NoContent).Produces<ErrorDto>(403);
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
