using Azure.Storage.Blobs;
using Cloze.Importer;
using Cloze.Importer.Steps;

const string Usage = """
    Cloze.Importer – bygger cloze-kort ur Tatoeba. Varje steg läser och skriver filer i --work så att det går att köra om ett steg.

    Användning: Cloze.Importer <steg> [flaggor]

    Steg (i ordning):
      fetch        1  Hämta Tatoeba-exporter och frekvenslista (kräver bzip2 och tar)       [--force] [--source tatoeba|doozan]
                      --source doozan hämtar i stället doozan/spanish_data från GitHub (när tatoeba.org inte går att nå)
                      --source wiktionary hämtar bara ordboken es-en.data (18 MB, Wiktionary, CC BY-SA 3.0) för ordslagningen
      pair         2  Para spanska meningar med den kortaste engelska översättningen          [--source tatoeba|doozan] [--min-level 5]
                      --source doozan konverterar doozans sentences.tsv (spansk författarnivå >= --min-level)
      lemmatize    3  Tokenisera och lemmatisera med spaCy                                   [--python python3] [--script sökväg]
      rank         4  Ranka lemman mot frekvenslistan (topp 20 000); skriver också antalen (täckningens nämnare)
      cloze        5  Välj lucka och distraktorer, tilldela samling och gör urval                [--max 10000] [--per-lemma 2]
                      [--legacy] hoppar över innehållsreglerna (E16: olämpligt, egennamn, nästan-dubbletter, distraktorkrav); [--allow-sensitive] släpper igenom sex/nakenhet/självmord
                      [--distractor-check trigram|bigrams|sentence|off] [--distractor-min-count 1]
                      avvisar distraktorer vars sammanhang finns i korpusen (standard trigram)
      grammar      5b Grammatikspår: luckor för tempus/modus, ser/estar och por/para (samlingar gram-*)  [--max-per-collection 1500] [--per-lemma 3] [--distractor-check ...]
                      körs efter cloze och lägger till luckorna i clozes.jsonl (gamla gram-luckor ersätts)
      filter       6  LLM-filter, betyg 0–3 (Anthropic batch)                                 [--limit N] [--no-llm [--strict|--no-heuristics]] [--force]
      audio        7  Generera MP3 med Azure Neural TTS                                      [--limit N] [--voices a,b] [--audio-base-url URL]
      gloss        8  Bygg ordboken för ordslagning ur es-en.data (kräver fetch --source wiktionary) för de ord som behövs
      audit        Innehållsgranskning: audit sample|report|scan (se docs/CONTENT-QUALITY.md)
                      sample --out fil [--per-collection 75] [--per-track 20] [--seed q3-2026]   drar ett upprepbart stickprov
                      report --verdicts fil [--per-collection 75] [--per-track 20] [--seed ..]    felandel per kategori ur granskarens bedömningar
                      scan   [--out fil]                                                         de automatiska reglerna över hela urvalet
      load         9  Skriv till Postgres                                                    [--connection ...] [--no-migrate] [--course 1]
                      [--no-retire] [--force-retire] [--legacy] [--allow-sensitive]
                      dra tillbaka (RetiredAt) luckor som lämnat urvalet eller har blockerat innehåll, och återställ de som kommit med igen (ADR 0021);
                      stoppar om mer än 30 % av kursens aktiva luckor skulle dras tillbaka (--force-retire hoppar över skyddet); --legacy/--no-retire drar inget tillbaka
      retire       Dra tillbaka luckor i en befintlig databas utan ny inläsning                  [--dry-run] [--blocklist] [--force-retire] [--allow-sensitive] [--course 1] [--connection ...]
                      --blocklist: bara blocklistan (svordomar m.m., blockerade ord), kräver inga arbetsfiler; utan: också luckor som inte ingår i urvalet i --work
                      --dry-run: skriv antal per orsak, ändra ingenting
      lookup-coverage  Mät hur stor andel av ordformerna i meningarna som ordslagningen löser, före och efter fallback-kedjan (ADR 0023)   [--connection ...] [--course 1] [--out olosta.tsv] [--top 15]
      all          Kör 2–9 i ordning (fetch körs separat; gloss hoppas över om es-en.data saknas)

    Gemensamt: --work <katalog> (standard ./work)

    Miljövariabler:
      ConnectionStrings__Cloze      Postgres (alternativt --connection)
      ANTHROPIC_API_KEY, ANTHROPIC_MODEL (standard claude-haiku-5-5)
      AZURE_SPEECH_KEY, AZURE_SPEECH_REGION
      AZURE_STORAGE_CONNECTION_STRING + --blob-container <namn> --audio-base-url <CDN-URL> för Blob Storage;
        utan dem sparas ljudet i <work>/audio och --audio-base-url blir /audio.
    """;

if (args.Length == 0 || args[0] is "-h" or "--help" or "help") { Console.WriteLine(Usage); return 0; }

var command = args[0];
var auditMode = command == "audit" && args.Length > 1 ? args[1] : null;
var opts = Args.Parse(args.Skip(auditMode is null ? 1 : 2));
var work = new WorkDir(opts.Get("work") ?? "work");
using var cts = new CancellationTokenSource();
Console.CancelKeyPress += (_, e) => { e.Cancel = true; cts.Cancel(); };

try
{
    switch (command)
    {
        case "fetch":
            if (Source() == "doozan") await DoozanStep.FetchAsync(work, opts.Has("force"), ct: cts.Token);
            else if (Source() == "wiktionary") await GlossStep.FetchAsync(work, opts.Has("force"), ct: cts.Token);
            else await FetchStep.RunAsync(work, opts.Has("force"));
            break;
        case "pair": Pair(); break;
        case "lemmatize": await LemmatizeStep.RunAsync(work, opts.Get("python") ?? "python3", opts.Get("script")); break;
        case "rank": RankStep.Run(work); break;
        case "gloss": GlossStep.Run(work); break;
        case "cloze": RunCloze(); break;
        case "grammar": RunGrammar(); break;
        case "filter": await Filter(); break;
        case "audio": await Audio(); break;
        case "load": await Load(); break;
        case "retire": await Retire(); break;
        case "lookup-coverage":
            await LookupCoverageStep.RunAsync(opts.Get("connection") ?? Environment.GetEnvironmentVariable("ConnectionStrings__Cloze") ?? "Host=localhost;Database=cloze;Username=cloze;Password=cloze",
                opts.GetInt("course") ?? Cloze.Data.Course.SpanishFromEnglishId, opts.Get("out"), opts.GetInt("top") ?? 15, cts.Token);
            break;
        case "audit": Audit(auditMode); break;
        case "all":
            Pair();
            await LemmatizeStep.RunAsync(work, opts.Get("python") ?? "python3", opts.Get("script"));
            RankStep.Run(work);
            RunCloze();
            RunGrammar();
            await Filter();
            await Audio();
            if (File.Exists(work.Dictionary)) GlossStep.Run(work);
            else Console.WriteLine("Hoppar över gloss: raw/es-en.data saknas (fetch --source wiktionary).");
            await Load();
            break;
        default:
            Console.Error.WriteLine($"Okänt steg: {command}\n\n{Usage}");
            return 2;
    }
    return 0;
}
catch (Exception ex) when (ex is FileNotFoundException or InvalidOperationException or HttpRequestException or ArgumentException)
{
    Console.Error.WriteLine($"Fel: {ex.Message}");
    return 1;
}

string Source() => (opts.Get("source") ?? "tatoeba").ToLowerInvariant() is var s and ("tatoeba" or "doozan" or "wiktionary")
    ? s
    : throw new ArgumentException("--source måste vara tatoeba, doozan eller wiktionary.");

void Pair()
{
    if (Source() == "wiktionary") throw new ArgumentException("--source wiktionary gäller bara fetch (ordboken är inga meningar).");
    if (Source() == "doozan") DoozanStep.Run(work, opts.GetInt("min-level") ?? DoozanStep.DefaultMinLevel);
    else PairStep.Run(work);
}

void RunCloze()
{
    var mode = DistractorCheckMode.Trigram;
    if (opts.Get("distractor-check") is { } m && !DistractorCheckOptions.TryParseMode(m, out mode))
        throw new ArgumentException("--distractor-check måste vara trigram, bigrams, sentence eller off.");
    var check = new DistractorCheckOptions(mode, opts.GetInt("distractor-min-count") ?? 1);
    ClozeStep.Run(work, opts.GetInt("max") ?? ClozeStep.DefaultMaxSentences, opts.GetInt("per-lemma") ?? ClozeStep.DefaultPerLemma, check,
        new ContentOptions(opts.Has("allow-sensitive")), opts.Has("legacy"));
}

void RunGrammar()
{
    var mode = DistractorCheckMode.Trigram;
    if (opts.Get("distractor-check") is { } m && !DistractorCheckOptions.TryParseMode(m, out mode))
        throw new ArgumentException("--distractor-check måste vara trigram, bigrams, sentence eller off.");
    var defaults = new GrammarStep.Options();
    GrammarStep.Run(work,
        new GrammarStep.Options(opts.GetInt("max-per-collection") ?? defaults.MaxPerCollection, opts.GetInt("per-lemma") ?? defaults.PerLemma, defaults.PerForm, defaults.MaxPerPreposition),
        new DistractorCheckOptions(mode, opts.GetInt("distractor-min-count") ?? 1),
        new ContentOptions(opts.Has("allow-sensitive")), opts.Has("legacy"));
}

void Audit(string? sub)
{
    var pairs = Jsonl.Read<PairRecord>(work.Pairs).ToDictionary(p => p.Id);
    var clozes = Jsonl.Read<ClozeRecord>(work.Clozes).ToList();
    var seed = opts.Get("seed") ?? ContentAudit.DefaultSeed;
    var sample = ContentAudit.Sample(clozes, pairs, opts.GetInt("per-collection") ?? 75, opts.GetInt("per-track") ?? 20, seed);
    switch (sub)
    {
        case "sample":
            File.WriteAllLines(opts.Get("out") ?? throw new ArgumentException("--out saknas."), sample.Select(ContentAudit.ReviewLine));
            Console.WriteLine($"{sample.Count} luckor i stickprovet (frö {seed}).");
            break;
        case "report":
            var verdicts = ContentAudit.ParseVerdicts(File.ReadLines(opts.Get("verdicts") ?? throw new ArgumentException("--verdicts saknas.")));
            Console.WriteLine(ContentAudit.Report(sample, verdicts));
            break;
        case "scan":
            Console.WriteLine(ContentAudit.ScanReport(ContentAudit.Scan(clozes, pairs)));
            break;
        case "compare":
            var vd = ContentAudit.ParseVerdicts(File.ReadLines(opts.Get("verdicts") ?? throw new ArgumentException("--verdicts saknas.")));
            var afterPath = opts.Get("after") ?? throw new ArgumentException("--after (clozes.jsonl efter ändringen) saknas.");
            var cmp = ContentAudit.Compare(sample, vd, Jsonl.Read<ClozeRecord>(afterPath));
            Console.WriteLine($"Bedömda {cmp.Judged}: borta {cmp.Removed}, ändrade {cmp.Changed}, oförändrade {cmp.Unchanged}.");
            Console.WriteLine($"Med fel före: {cmp.ErrorsBefore} -> borta {cmp.ErrorsRemoved}, ändrade (måste bedömas om) {cmp.ErrorsChanged}, kvar oförändrade {cmp.ErrorsKept}.");
            Console.WriteLine($"Utan fel före: borta {cmp.CleanRemoved}, ändrade {cmp.CleanChanged}.");
            break;
        default:
            throw new ArgumentException("audit kräver sample, report, compare eller scan.");
    }
}

async Task Filter()
{
    IQualityScorer scorer;
    if (opts.Has("no-llm"))
    {
        if (opts.Has("no-heuristics"))
        {
            Console.WriteLine("VARNING: --no-llm --no-heuristics ger alla meningar betyg 2 utan granskning. Använd bara för att prova kedjan.");
            scorer = new ConstantScorer();
        }
        else
        {
            Console.WriteLine("Filter utan LLM: enkla regler ger betyg 0-2 (formella brister). Det ersätter inte en granskning av naturlighet och översättning.");
            scorer = new HeuristicScorer(opts.Has("strict") ? HeuristicOptions.Strict : null);
        }
    }
    else
    {
        var key = Environment.GetEnvironmentVariable("ANTHROPIC_API_KEY")
                  ?? throw new InvalidOperationException("ANTHROPIC_API_KEY saknas (eller använd --no-llm).");
        var model = Environment.GetEnvironmentVariable("ANTHROPIC_MODEL") ?? "claude-haiku-5-5";
        scorer = new ClaudeBatchScorer(new HttpClient { Timeout = TimeSpan.FromMinutes(5) }, key, model);
    }
    await FilterStep.RunAsync(work, scorer, opts.GetInt("limit"), cts.Token, opts.Has("force"));
}

async Task Audio()
{
    var key = Environment.GetEnvironmentVariable("AZURE_SPEECH_KEY");
    var region = Environment.GetEnvironmentVariable("AZURE_SPEECH_REGION");
    if (string.IsNullOrEmpty(key) || string.IsNullOrEmpty(region))
        throw new InvalidOperationException("AZURE_SPEECH_KEY och AZURE_SPEECH_REGION måste vara satta.");

    var baseUrl = opts.Get("audio-base-url") ?? "/audio";
    IAudioSink sink;
    var blobConn = Environment.GetEnvironmentVariable("AZURE_STORAGE_CONNECTION_STRING");
    if (!string.IsNullOrEmpty(blobConn) && opts.Get("blob-container") is { } container)
    {
        var client = new BlobContainerClient(blobConn, container);
        await client.CreateIfNotExistsAsync(cancellationToken: cts.Token);
        sink = new BlobAudioSink(client, baseUrl);
    }
    else
    {
        sink = new LocalAudioSink(work.AudioDir, baseUrl);
    }

    var voices = opts.Get("voices")?.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
                 ?? AudioStep.DefaultVoices;
    await AudioStep.RunAsync(work, new HttpClient { Timeout = TimeSpan.FromMinutes(2) }, region, key, sink, voices,
        opts.GetInt("limit"), opts.GetInt("concurrency") ?? 4, cts.Token);
}

async Task Load()
{
    var conn = opts.Get("connection")
               ?? Environment.GetEnvironmentVariable("ConnectionStrings__Cloze")
               ?? "Host=localhost;Database=cloze;Username=cloze;Password=cloze";
    // --legacy (som i cloze/grammar): innehållsreglerna var av när filen byggdes, så blocklistan prövas inte och ingenting dras tillbaka.
    var legacy = opts.Has("legacy");
    var retire = new RetireOptions(Retire: !opts.Has("no-retire") && !legacy, Blocklist: !legacy, AllowSensitive: opts.Has("allow-sensitive"), Force: opts.Has("force-retire"));
    await LoadStep.RunAsync(work, conn, !opts.Has("no-migrate"), opts.GetInt("course") ?? Cloze.Data.Course.SpanishFromEnglishId, cts.Token, retire);
}

async Task Retire()
{
    var conn = opts.Get("connection")
               ?? Environment.GetEnvironmentVariable("ConnectionStrings__Cloze")
               ?? "Host=localhost;Database=cloze;Username=cloze;Password=cloze";
    await RetireStep.RunCommandAsync(work, conn, opts.GetInt("course") ?? Cloze.Data.Course.SpanishFromEnglishId, opts.Has("blocklist"),
        new RetireOptions(AllowSensitive: opts.Has("allow-sensitive"), Force: opts.Has("force-retire"), DryRun: opts.Has("dry-run")), cts.Token);
}
