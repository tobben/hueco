using Cloze.Api;
using Cloze.Api.Services;
using Cloze.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.FileProviders;

var builder = WebApplication.CreateBuilder(args);

builder.Services.Configure<ApiKeyOptions>(builder.Configuration.GetSection("Auth"));
builder.Services.AddDbContext<ClozeDb>(o =>
    o.UseNpgsql(builder.Configuration.GetConnectionString("Cloze")
                ?? "Host=localhost;Database=cloze;Username=cloze;Password=cloze"));
builder.Services.AddSingleton(TimeProvider.System);
builder.Services.AddScoped<SettingsService>();
builder.Services.AddScoped<SessionService>();
builder.Services.AddScoped<ReviewService>();
builder.Services.AddScoped<StatsService>();

var origins = builder.Configuration.GetSection("Cors:Origins").Get<string[]>() ?? [];
if (origins.Length > 0)
{
    builder.Services.AddCors(o => o.AddDefaultPolicy(p =>
        p.WithOrigins(origins).WithHeaders("Content-Type", ApiKeyMiddleware.HeaderName).AllowAnyMethod()));
}

var app = builder.Build();

if (builder.Configuration.GetValue("Database:MigrateOnStartup", true))
{
    using var scope = app.Services.CreateScope();
    var db = scope.ServiceProvider.GetRequiredService<ClozeDb>();
    if (db.Database.IsNpgsql()) await db.Database.MigrateAsync();
}

if (origins.Length > 0) app.UseCors();

// Förgenererat ljud (lokal mapp). Med Blob Storage + CDN behövs inte detta.
var audioDir = builder.Configuration["Audio:Directory"];
if (!string.IsNullOrWhiteSpace(audioDir) && Directory.Exists(audioDir))
{
    app.UseStaticFiles(new StaticFileOptions
    {
        FileProvider = new PhysicalFileProvider(Path.GetFullPath(audioDir)),
        RequestPath = "/audio",
        OnPrepareResponse = c => c.Context.Response.Headers.CacheControl = "public,max-age=31536000,immutable",
    });
}

app.UseMiddleware<ApiKeyMiddleware>();
app.MapClozeApi();

// Bygger du PWA:n (web/dist) kan samma container servera den.
var webDir = builder.Configuration["Web:Directory"];
if (!string.IsNullOrWhiteSpace(webDir) && Directory.Exists(webDir))
{
    var files = new PhysicalFileProvider(Path.GetFullPath(webDir));
    app.UseDefaultFiles(new DefaultFilesOptions { FileProvider = files });
    app.UseStaticFiles(new StaticFileOptions { FileProvider = files });
    app.MapFallbackToFile("index.html", new StaticFileOptions { FileProvider = files });
}

app.Run();

public partial class Program;
