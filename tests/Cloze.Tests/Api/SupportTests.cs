using System.Text.Json;
using Cloze.Api.Support;
using Xunit;

namespace Cloze.Tests.Api;

/// <summary>Frivilliga donationer: konfigurationen vitlistas vid start och exponeras bara via den anonyma /about.</summary>
public class SupportTests
{
    private static ApiFactory With(string? url, string? label = null)
    {
        var f = new ApiFactory();
        if (url is not null) f.ExtraSettings["Support:Url"] = url;
        if (label is not null) f.ExtraSettings["Support:Label"] = label;
        return f;
    }

    private static JsonElement About(ApiFactory f) => Blocking.Run(async () =>
    {
        using var anon = f.CreateClient();   // ingen token: /about är anonym
        var res = await anon.GetAsync("/api/v1/about");
        res.EnsureSuccessStatusCode();
        return JsonDocument.Parse(await res.Content.ReadAsStringAsync()).RootElement.Clone();
    });

    [Fact]
    public void Off_by_default_supportUrl_is_null_and_no_label_is_exposed()
    {
        using var f = With(null);
        var about = About(f);
        Assert.Equal(JsonValueKind.Null, about.GetProperty("supportUrl").ValueKind);
        Assert.Equal(JsonValueKind.Null, about.GetProperty("supportLabel").ValueKind);
    }

    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    public void Empty_or_blank_means_off(string url)
    {
        using var f = With(url, "Bjud på kaffe");
        var about = About(f);
        Assert.Equal(JsonValueKind.Null, about.GetProperty("supportUrl").ValueKind);
        Assert.Equal(JsonValueKind.Null, about.GetProperty("supportLabel").ValueKind);
    }

    [Fact]
    public void Valid_https_url_is_exposed_anonymously_with_the_default_label()
    {
        using var f = With(" https://ko-fi.com/hueco ");
        var about = About(f);
        Assert.Equal("https://ko-fi.com/hueco", about.GetProperty("supportUrl").GetString());
        Assert.Equal("Stötta Hueco", about.GetProperty("supportLabel").GetString());
    }

    [Fact]
    public void A_custom_label_is_used_and_trimmed()
    {
        using var f = With("https://www.buymeacoffee.com/hueco", "  Bjud på en kaffe ");
        Assert.Equal("Bjud på en kaffe", About(f).GetProperty("supportLabel").GetString());
    }

    [Fact]
    public void A_url_of_exactly_300_characters_is_accepted()
    {
        var url = "https://example.com/" + new string('a', 300 - "https://example.com/".Length);
        Assert.Equal(300, url.Length);
        using var f = With(url);
        Assert.Equal(url, About(f).GetProperty("supportUrl").GetString());
    }

    [Theory]
    [InlineData("http://ko-fi.com/hueco")]                                  // inte https
    [InlineData("javascript:alert(1)")]
    [InlineData("mailto:jag@example.com")]
    [InlineData("ko-fi.com/hueco")]                                         // ingen schema
    [InlineData("//ko-fi.com/hueco")]
    [InlineData("https://")]
    [InlineData("https://localhost/x")]                                     // inget riktigt värdnamn
    [InlineData("https://user:pw@ko-fi.com/hueco")]                         // inloggningsuppgifter i adressen
    [InlineData("https://ko-fi.com/hu eco")]                                // blanksteg
    [InlineData("https://ko-fi.com/\"onmouseover=x")]
    public void Invalid_urls_stop_the_startup_with_a_clear_message(string url)
    {
        using var f = With(url);
        var ex = Assert.ThrowsAny<Exception>(() => f.CreateClient());
        Assert.Contains("Support__Url", Flatten(ex));
    }

    [Fact]
    public void A_too_long_url_stops_the_startup()
    {
        using var f = With("https://example.com/" + new string('a', 300));
        var ex = Assert.ThrowsAny<Exception>(() => f.CreateClient());
        Assert.Contains("för lång", Flatten(ex));
    }

    [Fact]
    public void A_too_long_label_stops_the_startup()
    {
        using var f = With("https://ko-fi.com/hueco", new string('x', 41));
        var ex = Assert.ThrowsAny<Exception>(() => f.CreateClient());
        Assert.Contains("Support__Label", Flatten(ex));
    }

    [Fact]
    public void Policy_returns_null_for_valid_and_a_message_for_invalid()
    {
        Assert.Null(SupportPolicy.Check(new SupportOptions()));
        Assert.Null(SupportPolicy.Check(new SupportOptions { Url = "https://ko-fi.com/hueco" }));
        Assert.NotNull(SupportPolicy.Check(new SupportOptions { Url = "http://ko-fi.com/hueco" }));
        Assert.Null(SupportPolicy.PublicUrl(new SupportOptions { Url = "http://ko-fi.com/hueco" }));   // aldrig ut ogiltigt
    }

    private static string Flatten(Exception e)
    {
        var parts = new List<string>();
        for (Exception? x = e; x is not null; x = x.InnerException) parts.Add(x.Message);
        return string.Join(" | ", parts);
    }
}
