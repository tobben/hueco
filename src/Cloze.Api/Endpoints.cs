using Cloze.Api.Services;
using Cloze.Core.Grading;
using Cloze.Data;
using Microsoft.EntityFrameworkCore;

namespace Cloze.Api;

public static class Endpoints
{
    public static void MapClozeApi(this IEndpointRouteBuilder app)
    {
        var api = app.MapGroup("/api");

        api.MapGet("/session", async (string? mode, int? size, string? collection, SessionService sessions, CancellationToken ct) =>
        {
            if (!PlayModeExtensions.TryParse(mode ?? "choice", out var m))
                return Results.BadRequest(new { error = "mode måste vara choice, type eller listen." });
            return Results.Ok(await sessions.BuildAsync(m, size ?? 10, collection, ct));
        });

        api.MapPost("/reviews", async (ReviewRequest req, ReviewService reviews, CancellationToken ct) =>
            await reviews.SubmitAsync(req, ct) switch
            {
                ReviewService.Outcome.Ok ok => Results.Ok(ok.Response),
                ReviewService.Outcome.Invalid bad => Results.BadRequest(new { error = bad.Error }),
                _ => Results.NotFound(new { error = "Clozen finns inte." }),
            });

        api.MapPost("/cards/{clozeId:long}/known", async (long clozeId, ReviewService reviews, CancellationToken ct) =>
            await reviews.MarkKnownAsync(clozeId, ct) is { } r
                ? Results.Ok(r)
                : Results.NotFound(new { error = "Clozen finns inte." }));

        api.MapGet("/stats", async (StatsService stats, CancellationToken ct) => Results.Ok(await stats.GetAsync(ct)));

        api.MapGet("/collections", async (ClozeDb db, CancellationToken ct) =>
        {
            var totals = await db.Clozes.AsNoTracking()
                .GroupBy(z => z.Collection)
                .Select(g => new { Slug = g.Key, Total = g.Count(), MinRank = g.Min(z => z.Rank) })
                .ToListAsync(ct);
            var seen = await db.Cards.AsNoTracking()
                .GroupBy(c => c.Cloze.Collection)
                .Select(g => new { Slug = g.Key, Seen = g.Count() })
                .ToDictionaryAsync(x => x.Slug, x => x.Seen, ct);

            return Results.Ok(totals.OrderBy(t => t.MinRank).ThenBy(t => t.Slug)
                .Select(t => new CollectionDto(t.Slug, CollectionNames.Display(t.Slug), t.Total, seen.GetValueOrDefault(t.Slug))));
        });

        api.MapGet("/settings", async (SettingsService settings, CancellationToken ct) =>
            Results.Ok(SettingsService.ToDto(await settings.GetAsync(ct))));

        api.MapPut("/settings", async (SettingsDto dto, SettingsService settings, ClozeDb db, CancellationToken ct) =>
        {
            if (SettingsService.Validate(dto) is { } error) return Results.BadRequest(new { error });
            var s = await settings.GetAsync(ct);
            s.NewPerDay = dto.NewPerDay;
            s.MaxReviewsPerDay = dto.MaxReviewsPerDay;
            s.TargetRetention = dto.TargetRetention;
            s.PreferredVoice = dto.PreferredVoice;
            s.TimeZone = dto.TimeZone;
            await db.SaveChangesAsync(ct);
            return Results.Ok(SettingsService.ToDto(s));
        });

        api.MapGet("/about", () => Results.Ok(new AboutDto([
            new AboutSource("Tatoeba", "https://tatoeba.org", "CC BY 2.0 FR", "https://creativecommons.org/licenses/by/2.0/fr/"),
        ])));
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
