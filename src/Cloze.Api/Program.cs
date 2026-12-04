using System.Net;
using System.Threading.RateLimiting;
using Cloze.Api;
using Cloze.Api.Auth;
using Cloze.Api.Content;
using Cloze.Api.Demo;
using Cloze.Api.Email;
using Cloze.Api.Explain;
using Cloze.Api.Push;
using Cloze.Api.Support;
using Cloze.Api.Services;
using Cloze.Data;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Options;
using Microsoft.IdentityModel.Tokens;
using Microsoft.OpenApi.Models;

var builder = WebApplication.CreateBuilder(args);

// API-anropen är små. En låg gräns skyddar mot onödigt stora kroppar.
builder.WebHost.ConfigureKestrel(o => o.Limits.MaxRequestBodySize = 256 * 1024);

// ---- konfiguration ----
builder.Services.Configure<AuthOptions>(builder.Configuration.GetSection(AuthOptions.Section));
var auth = builder.Configuration.GetSection(AuthOptions.Section).Get<AuthOptions>() ?? new AuthOptions();
var isDevelopment = builder.Environment.IsDevelopment();
if (string.IsNullOrWhiteSpace(auth.SigningKey))
{
    if (!isDevelopment)
        throw new InvalidOperationException("Auth:SigningKey saknas. Sätt en slumpad nyckel på minst 32 tecken. " + SecretPolicy.HowToGenerate);
    // Utveckling: tillfällig nyckel. Inloggningar gäller bara tills API:t startas om.
    auth.SigningKey = Convert.ToBase64String(System.Security.Cryptography.RandomNumberGenerator.GetBytes(48));
    builder.Services.PostConfigure<AuthOptions>(o => o.SigningKey = auth.SigningKey);
    Console.WriteLine("VARNING: Auth:SigningKey saknas, använder en tillfällig nyckel (utveckling).");
}
else if (SecretPolicy.CheckSigningKey(auth.SigningKey, isDevelopment) is { } keyError)
{
    // Utanför Development vägras också kända platshållare och nycklar med låg entropi: en nyckel som står i en exempelfil är publik.
    throw new InvalidOperationException(keyError);
}

// Demokontot (ADR 0007): av som standard, utan standardvärden. Påslaget utan adress eller lösenord, eller med ett svagt lösenord utanför Development, startar inte.
var demo = builder.Configuration.GetSection(DemoOptions.Section).Get<DemoOptions>() ?? new DemoOptions();
if (DemoPolicy.Check(demo, isDevelopment) is { } demoError) throw new InvalidOperationException(demoError);
builder.Services.Configure<DemoOptions>(builder.Configuration.GetSection(DemoOptions.Section));
if (demo.Enabled)
{
    // Demokontot kan aldrig bli admin, även om adressen står i Auth__AdminEmails.
    builder.Services.PostConfigure<AuthOptions>(o =>
        o.AdminEmails = o.AdminEmails.Where(a => !string.Equals(a?.Trim(), demo.NormalizedEmail, StringComparison.OrdinalIgnoreCase)).ToArray());
    builder.Services.AddScoped<DemoAccountService>();
    if (demo.ResetDaily) builder.Services.AddHostedService<DemoResetService>();
}
else if (!string.IsNullOrWhiteSpace(demo.Email))
    builder.Services.AddScoped<DemoAccountService>();   // avstängt men adressen finns kvar: ett tidigare demokonto görs obrukbart vid uppstart

// Ogiltigt registreringsläge, eller en svag inbjudningskod utanför Development: API:t startar inte (felet nämner aldrig själva koden).
if (RegistrationPolicy.Validate(auth, isDevelopment) is { } registrationError)
    throw new InvalidOperationException(registrationError);
if (SecretPolicy.CheckDatabasePassword(builder.Configuration.GetConnectionString("Cloze"), isDevelopment) is { } dbError)
    throw new InvalidOperationException(dbError);
// Daglig påminnelse (ADR 0013): påslaget utan VAPID-nycklar i Production startar inte.
var pushOptions = builder.Configuration.GetSection(PushOptions.Section).Get<PushOptions>() ?? new PushOptions();
if (PushPolicy.Check(pushOptions, isDevelopment) is { } pushError)
    throw new InvalidOperationException(pushError);
// Frivilliga donationer: tomt = av. En ogiltig adress (http, för lång, ingen webbadress) startar inte API:t.
var supportOptions = builder.Configuration.GetSection(SupportOptions.Section).Get<SupportOptions>() ?? new SupportOptions();
if (SupportPolicy.Check(supportOptions) is { } supportError)
    throw new InvalidOperationException(supportError);
builder.Services.Configure<SupportOptions>(builder.Configuration.GetSection(SupportOptions.Section));

// ---- tjänster ----
builder.Services.AddHttpContextAccessor();
builder.Services.AddScoped<ICurrentUser, HttpCurrentUser>();
builder.Services.AddDbContext<ClozeDb>(o =>
    o.UseNpgsql(builder.Configuration.GetConnectionString("Cloze")
                ?? "Host=localhost;Database=cloze;Username=cloze;Password=cloze"));
builder.Services.AddSingleton(TimeProvider.System);
builder.Services.AddSingleton<BackgroundJobs>();
builder.Services.AddHostedService(sp => sp.GetRequiredService<BackgroundJobs>());
builder.Services.AddSingleton<EmailThrottle>();
builder.Services.AddSingleton<TokenService>();
builder.Services.Configure<SecurityOptions>(builder.Configuration.GetSection(SecurityOptions.Section));
builder.Services.AddSingleton<RegistrationGate>();
builder.Services.AddScoped<AuthService>();
builder.Services.AddScoped<AccountService>();
builder.Services.Configure<EmailOptions>(builder.Configuration.GetSection(EmailOptions.Section));
builder.Services.AddScoped<CourseContext>();
builder.Services.AddScoped<SettingsService>();
builder.Services.AddSingleton<WordLists>();
// Innehållet (docs/CONTENT.md): saknas det vid uppstart läser ContentSeeder in paketet i bakgrunden. Av med Content__AutoSeed=false.
builder.Services.Configure<ContentSeedOptions>(builder.Configuration.GetSection(ContentSeedOptions.Section));
builder.Services.AddSingleton<ContentStatus>();
builder.Services.AddSingleton<ContentSeeder>();
builder.Services.AddHostedService(sp => sp.GetRequiredService<ContentSeeder>());
builder.Services.AddSingleton<CoverageService>();
builder.Services.AddScoped<LookupService>();
builder.Services.AddScoped<MyWordsService>();
builder.Services.AddScoped<SessionService>();
builder.Services.AddScoped<SmartRoundService>();
builder.Services.AddSingleton<ConjugationBank>();
builder.Services.AddScoped<ConjugationService>();
builder.Services.AddScoped<PlacementService>();
builder.Services.AddScoped<CardMetaService>();
builder.Services.AddScoped<FeedbackService>();
builder.Services.AddSingleton<FeedbackDigest>();
builder.Services.AddHostedService(sp => sp.GetRequiredService<FeedbackDigest>());
builder.Services.Configure<PushOptions>(builder.Configuration.GetSection(PushOptions.Section));
builder.Services.AddScoped<PushService>();
// Utskicket: en vaktpost per minut. Egen HttpClient med tidsgräns, utan omdirigeringar och utan anslutning till privata adresser.
builder.Services.AddHttpClient(WebPushSender.ClientName, c => c.Timeout = TimeSpan.FromSeconds(Math.Clamp(pushOptions.TimeoutSeconds, 1, 120)))
    .ConfigurePrimaryHttpMessageHandler(() => WebPushSender.CreateHandler(pushOptions));
builder.Services.AddSingleton<IPushSender, WebPushSender>();
builder.Services.AddSingleton<ReminderDispatcher>();
builder.Services.AddHostedService<ReminderScheduler>();
builder.Services.AddScoped<ExplainService>();
builder.Services.AddSingleton<ExplainGate>();
builder.Services.Configure<ExplainOptions>(builder.Configuration.GetSection(ExplainOptions.Section));
// Förklaringar är avstängda utan provider och nyckel. Då visar klienten ingen knapp (se /explain/status).
if (builder.Configuration["Explain:Provider"] == "anthropic")
    builder.Services.AddHttpClient<IExplainer, ClaudeExplainer>(c => c.Timeout = TimeSpan.FromSeconds(40));
else
    builder.Services.AddSingleton<IExplainer, DisabledExplainer>();
builder.Services.AddScoped<ReviewService>();
builder.Services.AddScoped<StatsService>();
builder.Services.AddScoped<ProgressService>();
builder.Services.AddScoped<ProductMetricsService>();
builder.Services.AddScoped<ErrorStatsService>();
builder.Services.AddScoped<AchievementService>();
builder.Services.AddScoped<WeekReportService>();
builder.Services.AddScoped<AnkiExportService>();

// E-post: "log" bara för utveckling (länkarna är hemligheter), "smtp" på riktigt. Produktion kräver ett uttryckligt val.
var emailProvider = builder.Configuration["Email:Provider"];
if (string.IsNullOrEmpty(emailProvider))
    emailProvider = builder.Environment.IsDevelopment()
        ? "log"
        : throw new InvalidOperationException("Email:Provider saknas. Sätt 'smtp' (och Email:SmtpHost) eller 'log' (endast för prov: länkar hamnar i loggen).");
// I Production skickas verifierings- och återställningslänkar bara på riktigt: "log" lägger dem (hemligheter) i API-loggen.
if (emailProvider != "smtp" && builder.Environment.IsProduction() && !builder.Configuration.GetValue<bool>("Email:AllowLogProviderInProduction"))
    throw new InvalidOperationException(
        "Email:Provider måste vara 'smtp' i Production (med Email:SmtpHost m.fl.). Providern 'log' skriver länkar för verifiering och " +
        "lösenordsåterställning i API-loggen, där alla med loggåtkomst kan ta över konton. Vill du ändå prova med 'log', sätt " +
        "Email:AllowLogProviderInProduction=true uttryckligen.");
if (emailProvider == "smtp") builder.Services.AddSingleton<IEmailSender, SmtpEmailSender>();
else builder.Services.AddSingleton<IEmailSender, LogEmailSender>();

builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme).AddJwtBearer(o =>
{
    o.MapInboundClaims = false; // behåll "sub" och "role" som de står i token
    o.Events = new JwtBearerEvents
    {
        // En token gäller bara så länge användaren finns kvar (raderat konto ger direkt 401), och bara om den utfärdades efter
        // användarens SessionsValidFrom (logout-all, lösenordsbyte och återställning slår igenom direkt, inte först när token går ut).
        // Rollen läses härifrån, inte ur token: den räknas ut ur databasen och AdminEmails vid varje anrop.
        OnTokenValidated = async ctx =>
        {
            var sub = ctx.Principal?.FindFirst("sub")?.Value;
            var db = ctx.HttpContext.RequestServices.GetRequiredService<ClozeDb>();
            if (!Guid.TryParse(sub, out var id) || ctx.Principal?.Identity is not System.Security.Claims.ClaimsIdentity identity)
            {
                ctx.Fail("Ogiltig token.");
                return;
            }
            var user = await db.Users.Where(u => u.Id == id).Select(u => new { u.Email, u.EmailVerifiedAt, u.SessionsValidFrom })
                .FirstOrDefaultAsync(ctx.HttpContext.RequestAborted);
            if (user is null)
            {
                ctx.Fail("Användaren finns inte.");
                return;
            }

            // iat har sekundupplösning. Jämförelsen sker på hela sekunder (golvat), så en token som utfärdas samma sekund EFTER en
            // återkallelse (till exempel sessionen som lösenordsbytet ger) inte avvisas. Priset: en token som utfärdades tidigare under
            // samma sekund som återkallelsen överlever den sekunden. Tokens utan giltig iat (äldre versioner) avvisas; klienten förnyar.
            var validFrom = new DateTimeOffset(DateTime.SpecifyKind(user.SessionsValidFrom, DateTimeKind.Utc)).ToUnixTimeSeconds();
            if (!long.TryParse(ctx.Principal.FindFirst("iat")?.Value, System.Globalization.NumberStyles.None, System.Globalization.CultureInfo.InvariantCulture, out var issuedAt)
                || issuedAt < validFrom)
            {
                ctx.Fail("Sessionen har avslutats.");
                return;
            }

            // Åsidosätt alla roll-claims i token (äldre tokens kan ha role=admin) med den aktuella rollen.
            foreach (var old in identity.FindAll("role").ToList()) identity.RemoveClaim(old);
            var opts = ctx.HttpContext.RequestServices.GetRequiredService<IOptions<AuthOptions>>().Value;
            identity.AddClaim(new System.Security.Claims.Claim("role", RoleResolver.For(user.Email, user.EmailVerifiedAt, opts)));
            ctx.HttpContext.Items[EmailVerificationGate.VerifiedItem] = user.EmailVerifiedAt is not null;
            // Demokontot (avgörs av adressen i konfigurationen) får inte radera kontot, byta lösenord eller adress eller logga ut överallt.
            ctx.HttpContext.Items[DemoGuard.Item] = DemoPolicy.IsDemo(ctx.HttpContext.RequestServices.GetRequiredService<IOptions<DemoOptions>>().Value, user.Email);
        },
        OnChallenge = async ctx =>
        {
            ctx.HandleResponse();
            ctx.Response.StatusCode = StatusCodes.Status401Unauthorized;
            await ctx.Response.WriteAsJsonAsync(new ErrorDto("Ogiltig eller saknad inloggning."));
        },
    };
});

// Parametrarna läses från IOptions<AuthOptions> vid första användning (inte från en kopia tagen vid uppstart), och
// giltigheten kontrolleras mot samma klocka som resten av appen (JwtBearer använder annars systemklockan).
builder.Services.AddOptions<JwtBearerOptions>(JwtBearerDefaults.AuthenticationScheme)
    .Configure<IOptions<AuthOptions>, TimeProvider>((o, authOptions, clock) =>
    {
        var a = authOptions.Value;
        o.TokenValidationParameters = new TokenValidationParameters
        {
            ValidateIssuer = true,
            ValidIssuer = a.Issuer,
            ValidateAudience = true,
            ValidAudience = a.Audience,
            ValidateIssuerSigningKey = true,
            IssuerSigningKey = TokenService.KeyFrom(a.SigningKey),
            ValidateLifetime = true,
            ClockSkew = TimeSpan.FromSeconds(30),
            RoleClaimType = "role",
            NameClaimType = "sub",
            LifetimeValidator = (notBefore, expires, _, p) =>
            {
                var now = clock.GetUtcNow().UtcDateTime;
                return (notBefore is null || notBefore <= now + p.ClockSkew) && (expires is null || expires > now - p.ClockSkew);
            },
        };
    });
builder.Services.AddAuthorization(o => o.AddPolicy("admin", p => p.RequireAuthenticatedUser().RequireClaim("role", Roles.Admin)));

builder.Services.AddRateLimiter(o =>
{
    o.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    // Alla 429 från gränserna: svensk text och Retry-After, så att klienten (offlinekön) vet hur länge den ska vänta.
    o.OnRejected = async (ctx, ct) =>
    {
        var seconds = ctx.Lease.TryGetMetadata(MetadataName.RetryAfter, out var retry) ? Math.Max(1, (int)Math.Ceiling(retry.TotalSeconds)) : 60;
        ctx.HttpContext.Response.StatusCode = StatusCodes.Status429TooManyRequests;
        ctx.HttpContext.Response.Headers.RetryAfter = seconds.ToString(System.Globalization.CultureInfo.InvariantCulture);
        await ctx.HttpContext.Response.WriteAsJsonAsync(new ErrorDto($"För många anrop. Försök igen om {seconds} sekunder.", "rate_limited"), ct);
    };
    // Skrivande endpoints (svar, anteckningar, dölj, rapportera, ångra): per inloggad användare. Generös, så att vanligt spelande
    // och en offlinekö som töms inte märker den, men en skript-loop stoppas.
    o.AddPolicy(Policies.UserWrites, ctx =>
    {
        var limit = ctx.RequestServices.GetRequiredService<IOptions<SecurityOptions>>().Value.UserRateLimitPerMinute;
        return RateLimitPartition.GetFixedWindowLimiter(UserKey(ctx),
            _ => new FixedWindowRateLimiterOptions { PermitLimit = Math.Max(1, limit), Window = TimeSpan.FromMinutes(1) });
    });
    // Läsande endpoints (sessioner, statistik, mina ord, prestationer, samlingar): per inloggad användare, egen räknare. 0 = av.
    o.AddPolicy(Policies.UserReads, ctx =>
    {
        var limit = ctx.RequestServices.GetRequiredService<IOptions<SecurityOptions>>().Value.ReadRateLimitPerMinute;
        return limit <= 0
            ? RateLimitPartition.GetNoLimiter("reads-off")
            : RateLimitPartition.GetFixedWindowLimiter("reads:" + UserKey(ctx),
                _ => new FixedWindowRateLimiterOptions { PermitLimit = limit, Window = TimeSpan.FromMinutes(1) });
    });
    // Ordslagning läser bara, men en användare kan skriva ett script som tömmer ordboken: 60 uppslag per minut och användare räcker gott
    // för att trycka sig igenom en mening i taget.
    o.AddPolicy(Policies.Lookup, ctx =>
    {
        var limit = ctx.RequestServices.GetRequiredService<IOptions<SecurityOptions>>().Value.LookupRateLimitPerMinute;
        return RateLimitPartition.GetFixedWindowLimiter("lookup:" + UserKey(ctx),
            _ => new FixedWindowRateLimiterOptions { PermitLimit = Math.Max(1, limit), Window = TimeSpan.FromMinutes(1) });
    });
    // Dataexporten läser hela historiken: ett anrop per minut och användare.
    o.AddPolicy(Policies.Export, ctx =>
    {
        var limit = ctx.RequestServices.GetRequiredService<IOptions<SecurityOptions>>().Value.ExportRateLimitPerMinute;
        return RateLimitPartition.GetFixedWindowLimiter("export:" + UserKey(ctx),
            _ => new FixedWindowRateLimiterOptions { PermitLimit = Math.Max(1, limit), Window = TimeSpan.FromMinutes(1) });
    });
    // Feedback till administratören: 10 per timme och användare (Security:FeedbackRateLimitPerHour). Ett meddelande är fritext, så gränsen är snål.
    o.AddPolicy(Policies.Feedback, ctx =>
    {
        var limit = ctx.RequestServices.GetRequiredService<IOptions<SecurityOptions>>().Value.FeedbackRateLimitPerHour;
        return RateLimitPartition.GetFixedWindowLimiter("feedback:" + UserKey(ctx),
            _ => new FixedWindowRateLimiterOptions { PermitLimit = Math.Max(1, limit), Window = TimeSpan.FromHours(1) });
    });
    // IP-gräns för /auth/* (utom /refresh) och känsliga kontoåtgärder. IPv6 räknas per /64. Per-adress-gränsen ligger i EmailThrottle.
    o.AddPolicy("auth", ctx =>
    {
        var limit = ctx.RequestServices.GetRequiredService<IOptions<AuthOptions>>().Value.RateLimitPerMinute;
        return RateLimitPartition.GetFixedWindowLimiter(
            RateLimitKeys.Ip(ctx.Connection.RemoteIpAddress),
            _ => new FixedWindowRateLimiterOptions { PermitLimit = Math.Max(1, limit), Window = TimeSpan.FromMinutes(1) });
    });
    o.AddPolicy("refresh", ctx =>
    {
        var limit = ctx.RequestServices.GetRequiredService<IOptions<AuthOptions>>().Value.RefreshRateLimitPerMinute;
        return RateLimitPartition.GetFixedWindowLimiter(
            RateLimitKeys.Ip(ctx.Connection.RemoteIpAddress),
            _ => new FixedWindowRateLimiterOptions { PermitLimit = Math.Max(1, limit), Window = TimeSpan.FromMinutes(1) });
    });
});

static string UserKey(HttpContext ctx) =>
    ctx.User.FindFirst("sub")?.Value is { Length: > 0 } sub ? "u:" + sub : "ip:" + (ctx.Connection.RemoteIpAddress?.ToString() ?? IPAddress.None.ToString());

var origins = builder.Configuration.GetSection("Cors:Origins").Get<string[]>() ?? [];
if (origins.Length > 0)
{
    builder.Services.AddCors(o => o.AddDefaultPolicy(p =>
        p.WithOrigins(origins).WithHeaders("Content-Type", "Authorization").AllowAnyMethod()));
}

builder.Services.AddEndpointsApiExplorer();
builder.Services.AddSwaggerGen(o =>
{
    o.SwaggerDoc("v1", new OpenApiInfo { Title = "Hueco API", Version = "v1" });
    o.AddSecurityDefinition("bearer", new OpenApiSecurityScheme
    {
        Type = SecuritySchemeType.Http, Scheme = "bearer", BearerFormat = "JWT", Description = "Access-token från /api/v1/auth/login.",
    });
    o.AddSecurityRequirement(new OpenApiSecurityRequirement
    {
        [new OpenApiSecurityScheme { Reference = new OpenApiReference { Type = ReferenceType.SecurityScheme, Id = "bearer" } }] = [],
    });
    o.SupportNonNullableReferenceTypes();
    o.SchemaFilter<NullableObjectSchemaFilter>();
    o.CustomSchemaIds(t => t.Name);
});

var app = builder.Build();

if (builder.Configuration.GetValue("Database:MigrateOnStartup", true))
{
    using var scope = app.Services.CreateScope();
    var db = scope.ServiceProvider.GetRequiredService<ClozeDb>();
    if (db.Database.IsNpgsql()) await db.Database.MigrateAsync();
}

if (demo.Enabled || !string.IsNullOrWhiteSpace(demo.Email))
{
    using var scope = app.Services.CreateScope();
    var demoDb = scope.ServiceProvider.GetRequiredService<ClozeDb>();
    var migrated = builder.Configuration.GetValue("Database:MigrateOnStartup", true);
    var demoService = scope.ServiceProvider.GetRequiredService<DemoAccountService>();
    if (demo.Enabled)
    {
        if (!demoDb.Database.IsNpgsql()) await demoDb.Database.EnsureCreatedAsync();   // tester mot SQLite: schemat finns inte förrän nu
        app.Logger.LogWarning("Demokontot är PÅSLAGET (Demo__Enabled=true). Det är en medveten, tillfällig bakdörr: stäng av det före publik lansering.");
        await demoService.EnsureAsync(demo.ResetOnStartup, CancellationToken.None);
    }
    else if (migrated)
        await demoService.DeactivateAsync(CancellationToken.None);
}

app.UseMiddleware<TrustedProxyMiddleware>();
if (app.Environment.IsProduction()) app.UseHsts();   // header läggs bara till på https-anrop
app.UseMiddleware<SecurityHeadersMiddleware>();
app.UseMiddleware<InvalidTextMiddleware>();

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

app.UseAuthentication();
app.UseMiddleware<EmailVerificationGate>();
// Efter autentiseringen: användarbaserade gränser behöver veta vem som anropar (IP-baserade /auth-gränsen påverkas inte).
app.UseRateLimiter();
app.UseAuthorization();

// OpenAPI-specen är bara till för utveckling och för scripts/gen-openapi.sh (som kör Development). Inte anonymt i Production.
if (app.Environment.IsDevelopment() || app.Environment.IsEnvironment("Testing"))
    app.UseSwagger(o => o.RouteTemplate = "openapi/{documentName}.json");
app.MapClozeApi();

// Okända API-vägar ger 404 som JSON, inte index.html (som PWA-fallbacken nedan annars skulle svara med).
app.MapFallback("/api/{**rest}", () => Results.Json(new ErrorDto("Vägen finns inte."), statusCode: StatusCodes.Status404NotFound))
    .AllowAnonymous().ExcludeFromDescription();

// Bygger du PWA:n (web/dist) kan samma container servera den.
var webDir = builder.Configuration["Web:Directory"];
if (!string.IsNullOrWhiteSpace(webDir) && Directory.Exists(webDir))
{
    var files = new PhysicalFileProvider(Path.GetFullPath(webDir));
    app.UseDefaultFiles(new DefaultFilesOptions { FileProvider = files });
    // Cache: hashade filer under /assets är oföränderliga. Skalet (index.html), service workern och manifestet måste alltid
    // kontrolleras mot servern, annars kan iOS Safari fastna på en gammal version (en cachad sw.js eller push-sw.js uppdateras aldrig).
    var webOptions = new StaticFileOptions
    {
        FileProvider = files,
        OnPrepareResponse = c => c.Context.Response.Headers.CacheControl = PwaCache.For(c.File.Name, c.Context.Request.Path),
    };
    app.UseStaticFiles(webOptions);
    app.MapFallbackToFile("index.html", webOptions);
}

app.Run();

public partial class Program;
