using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Cloze.Core.Game;
using Xunit;

namespace Cloze.Tests.Api;

/// <summary>Dialekt (ADR 0025): <c>dialect</c> i settings-API:t. Null = ej valt, utelämnat i PUT = oförändrat, ogiltigt = 400, per användare.</summary>
public class DialectApiTests
{
    private static JsonElement J(HttpResponseMessage r) { r.EnsureSuccessStatusCode(); return Blocking.Run(() => r.Content.ReadFromJsonAsync<JsonElement>()); }

    private static Dictionary<string, object?> Body(string? dialect = null)
    {
        var b = new Dictionary<string, object?> { ["newPerDay"] = 20, ["maxReviewsPerDay"] = 200, ["targetRetention"] = 0.9, ["preferredVoice"] = "es-ES-ElviraNeural", ["timeZone"] = "Europe/Stockholm" };
        if (dialect is not null) b["dialect"] = dialect;
        return b;
    }

    [Theory]
    [InlineData("es-ES", true)]
    [InlineData("es-MX", true)]
    [InlineData("es-AR", true)]
    [InlineData("es", false)]
    [InlineData("es-CL", false)]
    [InlineData("", false)]
    [InlineData(null, false)]
    public void Only_the_three_dialects_are_valid(string? dialect, bool valid) => Assert.Equal(valid, Dialects.IsValid(dialect));

    [Fact]
    public async Task Dialect_defaults_to_null_is_saved_kept_by_old_clients_cleared_and_validated()
    {
        using var f = new ApiFactory();
        var http = (await f.RegisterAsync()).Http;
        Assert.Equal(JsonValueKind.Null, J(await http.GetAsync("/api/v1/settings")).GetProperty("dialect").ValueKind);

        Assert.Equal("es-AR", J(await http.PutAsJsonAsync("/api/v1/settings", Body("es-AR"))).GetProperty("dialect").GetString());
        Assert.Equal("es-AR", J(await http.GetAsync("/api/v1/settings")).GetProperty("dialect").GetString());

        // Äldre klient (utan fältet) lämnar det oförändrat.
        Assert.Equal("es-AR", J(await http.PutAsJsonAsync("/api/v1/settings", Body())).GetProperty("dialect").GetString());

        Assert.Equal(HttpStatusCode.BadRequest, (await http.PutAsJsonAsync("/api/v1/settings", Body("es-CL"))).StatusCode);
        Assert.Equal("es-AR", J(await http.GetAsync("/api/v1/settings")).GetProperty("dialect").GetString());

        Assert.Equal("es-MX", J(await http.PutAsJsonAsync("/api/v1/settings", Body("es-MX"))).GetProperty("dialect").GetString());
        Assert.Equal(JsonValueKind.Null, J(await http.PutAsJsonAsync("/api/v1/settings", Body(""))).GetProperty("dialect").ValueKind);
    }

    [Fact]
    public async Task Dialect_is_per_user()
    {
        using var f = new ApiFactory();
        var a = (await f.RegisterAsync("a@example.com")).Http;
        var b = (await f.RegisterAsync("b@example.com")).Http;
        J(await a.PutAsJsonAsync("/api/v1/settings", Body("es-MX")));
        Assert.Equal(JsonValueKind.Null, J(await b.GetAsync("/api/v1/settings")).GetProperty("dialect").ValueKind);
        Assert.Equal("es-MX", J(await a.GetAsync("/api/v1/settings")).GetProperty("dialect").GetString());
    }
}
