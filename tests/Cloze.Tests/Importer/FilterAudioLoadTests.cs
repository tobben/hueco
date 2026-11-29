using System.Net;
using System.Text;
using System.Text.Json;
using Cloze.Core.Fsrs;
using Cloze.Data;
using Cloze.Importer;
using Cloze.Importer.Steps;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Cloze.Tests.Importer;

public class FilterStepTests
{
    [Fact]
    public void ParseResponse_accepts_text_around_the_json_and_ignores_unknown_ids()
    {
        var text = """
            Här är betygen:
            [{"id": 1, "score": 3}, {"id": 2, "score": 1, "note": "dålig översättning"}, {"id": 99, "score": 3}, {"id": 3, "score": 7}]
            Klart!
            """;
        var parsed = FilterStep.ParseResponse(text, new HashSet<long> { 1, 2, 3 });

        Assert.Equal([1L, 2L, 3L], parsed.Select(p => p.SentenceId).ToArray());
        Assert.Equal(3, parsed[2].Score);              // 7 klampas till 3
        Assert.Equal("dålig översättning", parsed[1].Note);
    }

    [Theory]
    [InlineData("")]
    [InlineData("inget json här")]
    [InlineData("[{trasig")]
    public void ParseResponse_returns_empty_on_garbage(string text) =>
        Assert.Empty(FilterStep.ParseResponse(text, new HashSet<long> { 1 }));

    [Fact]
    public void GapText_replaces_only_the_gap()
    {
        var pair = new PairRecord(1, "Quiero comer una manzana.", 2, "I want to eat an apple.", "a", "b");
        var cloze = new ClozeRecord(1, "comer", "comer", "VERB", 1, 7, 5, "comer", [], 100, "top-1000");
        Assert.Equal("Quiero ____ una manzana.", FilterStep.GapText(pair, cloze));
    }

    [Fact]
    public void Prompt_lists_every_sentence_with_gap_answer_and_translation()
    {
        var prompt = FilterStep.BuildPrompt([new ScoreItem(42, "Yo ____ café.", "Yo ____ café.", "bebo", "I drink coffee.", ["como", "veo", "leo"])]);
        Assert.Contains("\"id\":42", prompt);
        Assert.Contains("bebo", prompt);
        Assert.Contains("I drink coffee.", prompt);
        Assert.Contains("como", prompt);
    }

    [Fact]
    public async Task Constant_scorer_marks_everything_as_unfiltered()
    {
        var r = await new ConstantScorer().ScoreAsync([new ScoreItem(1, "", "", "", "", [])], CancellationToken.None);
        Assert.Equal("ofiltrerad", r[1].Note);
        Assert.True(r[1].Score >= FilterStep.MinScore);
    }

    private sealed class Scripted(Func<HttpRequestMessage, string, (HttpStatusCode, string)> handle) : HttpMessageHandler
    {
        public List<(HttpMethod Method, string Url, string Body, IEnumerable<string> Key)> Calls { get; } = [];

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            var body = request.Content is null ? "" : await request.Content.ReadAsStringAsync(ct);
            Calls.Add((request.Method, request.RequestUri!.ToString(), body, request.Headers.GetValues("x-api-key")));
            var (code, content) = handle(request, body);
            return new HttpResponseMessage(code) { Content = new StringContent(content, Encoding.UTF8, "application/json") };
        }
    }

    [Fact]
    public async Task Batch_scorer_creates_batch_polls_until_ended_and_maps_results_back_to_ids()
    {
        var items = Enumerable.Range(1, 120)
            .Select(i => new ScoreItem(i, $"es {i}", $"gap {i}", "x", $"en {i}", ["a", "b", "c"])).ToList();
        var polls = 0;

        var handler = new Scripted((req, body) =>
        {
            var url = req.RequestUri!.ToString();
            if (req.Method == HttpMethod.Post && url.EndsWith("/v1/messages/batches"))
                return (HttpStatusCode.OK, """{"id":"msgbatch_1","processing_status":"in_progress"}""");

            if (url.EndsWith("/msgbatch_1"))
            {
                polls++;
                return polls < 2
                    ? (HttpStatusCode.OK, """{"processing_status":"in_progress","request_counts":{"succeeded":0,"errored":0}}""")
                    : (HttpStatusCode.OK, """{"processing_status":"ended","results_url":"https://api.anthropic.com/v1/messages/batches/msgbatch_1/results","request_counts":{"succeeded":3,"errored":0}}""");
            }

            // resultat: tre omgångar (50 + 50 + 20); den andra misslyckas, den tredje svarar med text runt JSON.
            string Result(int idx, long from, long to, int score)
            {
                var arr = JsonSerializer.Serialize(Enumerable.Range((int)from, (int)(to - from + 1)).Select(id => new { id, score }));
                var message = new { content = new[] { new { type = "text", text = "Betyg:\n" + arr } } };
                return JsonSerializer.Serialize(new { custom_id = $"b{idx}", result = new { type = "succeeded", message } });
            }
            var lines = new[]
            {
                Result(0, 1, 50, 3),
                JsonSerializer.Serialize(new { custom_id = "b1", result = new { type = "errored" } }),
                Result(2, 101, 120, 1),
            };
            return (HttpStatusCode.OK, string.Join("\n", lines));
        });

        var scorer = new ClaudeBatchScorer(new HttpClient(handler), "sk-test", "claude-haiku-5-5", TimeSpan.Zero);
        var scores = await scorer.ScoreAsync(items, CancellationToken.None);

        Assert.Equal(70, scores.Count);                          // omgång 1 (50) + omgång 3 (20); omgång 2 saknas
        Assert.Equal(3, scores[1].Score);
        Assert.Equal(1, scores[120].Score);
        Assert.False(scores.ContainsKey(75));

        var create = handler.Calls[0];
        Assert.All(handler.Calls, c => Assert.Equal("sk-test", c.Key.Single()));
        using var doc = JsonDocument.Parse(create.Body);
        var requests = doc.RootElement.GetProperty("requests");
        Assert.Equal(3, requests.GetArrayLength());
        Assert.Equal("claude-haiku-5-5", requests[0].GetProperty("params").GetProperty("model").GetString());
        Assert.Contains("\"id\":1,", requests[0].GetProperty("params").GetProperty("messages")[0].GetProperty("content").GetString());
    }
}

public class AudioStepTests
{
    [Fact]
    public void Ssml_escapes_text_and_sets_language_from_the_voice()
    {
        var ssml = AudioStep.BuildSsml("Tom & Jerry <dicen> \"hola\"", "es-MX-DaliaNeural");
        Assert.Contains("xml:lang=\"es-MX\"", ssml);
        Assert.Contains("<voice name=\"es-MX-DaliaNeural\">", ssml);
        Assert.Contains("Tom &amp; Jerry &lt;dicen&gt;", ssml);
        System.Xml.Linq.XDocument.Parse(ssml);   // måste vara välformad XML
    }

    [Fact]
    public void Voices_alternate_between_es_ES_and_es_MX_by_sentence_id()
    {
        var v = AudioStep.DefaultVoices;
        Assert.Equal("es-ES-ElviraNeural", AudioStep.VoiceFor(2, v));
        Assert.Equal("es-MX-DaliaNeural", AudioStep.VoiceFor(3, v));
        Assert.Equal(AudioStep.VoiceFor(1000, v), AudioStep.VoiceFor(1000, v));
    }

    private sealed class Tts : HttpMessageHandler
    {
        public int Calls;
        public List<string> Bodies { get; } = [];
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage r, CancellationToken ct)
        {
            Interlocked.Increment(ref Calls);
            var body = await r.Content!.ReadAsStringAsync(ct);
            lock (Bodies) Bodies.Add(body);
            Assert.Equal("audio-24khz-48kbitrate-mono-mp3", r.Headers.GetValues("X-Microsoft-OutputFormat").Single());
            Assert.Equal("nyckel", r.Headers.GetValues("Ocp-Apim-Subscription-Key").Single());
            return new HttpResponseMessage(HttpStatusCode.OK) { Content = new ByteArrayContent([0xFF, 0xFB, 0x90]) };
        }
    }

    [Fact]
    public async Task Generates_audio_only_for_clozes_that_passed_the_filter_and_resumes_without_redoing_work()
    {
        var dir = Directory.CreateTempSubdirectory("hueco-audio");
        try
        {
            var work = new WorkDir(dir.FullName);
            Jsonl.Write(work.Pairs, new[]
            {
                new PairRecord(10, "Hola amigo mío.", 1, "Hi my friend.", "a", "b"),
                new PairRecord(11, "Buenos días a todos.", 2, "Good morning all.", "a", "b"),
                new PairRecord(12, "Me gusta mucho esto.", 3, "I like this a lot.", "a", "b"),
            });
            Jsonl.Write(work.Clozes, new[]
            {
                new ClozeRecord(10, "amigo", "amigo", "NOUN", 1, 5, 5, "amigo", [], 100, "top-1000"),
                new ClozeRecord(11, "día", "días", "NOUN", 1, 7, 4, "días", [], 100, "top-1000"),
                new ClozeRecord(12, "gustar", "gusta", "VERB", 1, 3, 5, "gusta", [], 100, "top-1000"),
            });
            Jsonl.Write(work.Quality, new[] { new QualityRecord(10, 3, null), new QualityRecord(11, 1, null), new QualityRecord(12, 2, null) });

            var tts = new Tts();
            var sink = new LocalAudioSink(work.AudioDir, "/audio");
            await AudioStep.RunAsync(work, new HttpClient(tts), "swedencentral", "nyckel", sink, AudioStep.DefaultVoices, null, 2, CancellationToken.None);

            Assert.Equal(2, tts.Calls);                                   // 11 har betyg 1 och hoppas över
            Assert.True(File.Exists(Path.Combine(work.AudioDir, "10.mp3")));
            Assert.False(File.Exists(Path.Combine(work.AudioDir, "11.mp3")));
            var audio = Jsonl.Read<AudioRecord>(work.AudioResults).ToDictionary(a => a.SentenceId);
            Assert.Equal("/audio/10.mp3", audio[10].Url);
            Assert.Equal(AudioStep.VoiceFor(12, AudioStep.DefaultVoices), audio[12].Voice);

            await AudioStep.RunAsync(work, new HttpClient(tts), "swedencentral", "nyckel", sink, AudioStep.DefaultVoices, null, 2, CancellationToken.None);
            Assert.Equal(2, tts.Calls);                                   // inget nytt arbete
        }
        finally { dir.Delete(true); }
    }
}

public sealed class LoadStepTests : IDisposable
{
    private readonly SqliteConnection _conn = new("DataSource=:memory:");
    private readonly ClozeDb _db;

    public LoadStepTests()
    {
        _conn.Open();
        _db = new ClozeDb(new DbContextOptionsBuilder<ClozeDb>().UseSqlite(_conn).Options);
        _db.Database.EnsureCreated();
    }

    public void Dispose() { _db.Dispose(); _conn.Dispose(); }

    private static PairRecord P(long id, string text = "Quiero comer pan hoy.") => new(id, text, id + 5000, "I want to eat bread today.", "ana", "bob");
    private static ClozeRecord C(long sid, string answer = "pan", int rank = 300, string collection = "top-1000") =>
        new(sid, answer, answer, "NOUN", 3, 13, answer.Length, answer, ["vino", "agua", "sal"], rank, collection);
    private static QualityRecord Q(long sid, int score = 3) => new(sid, score, null);

    private Task<LoadSummary> Load(PairRecord[] pairs, ClozeRecord[] clozes, QualityRecord[] q, AudioRecord[]? audio = null) =>
        LoadStep.LoadAsync(_db, pairs.ToDictionary(p => p.Id), clozes, q.ToDictionary(x => x.SentenceId), (audio ?? []).ToDictionary(a => a.SentenceId));

    [Fact]
    public async Task Loads_sentences_words_and_clozes_and_skips_low_quality()
    {
        var s = await Load([P(1), P(2)], [C(1), C(2)], [Q(1, 3), Q(2, 1)], [new AudioRecord(1, "/audio/1.mp3", "es-ES-ElviraNeural")]);

        Assert.Equal(1, s.NewClozes);
        Assert.Equal(1, s.SkippedLowQuality);
        var sentence = _db.Sentences.Single();
        Assert.Equal(1, sentence.Id);
        Assert.Equal("ana", sentence.AuthorEs);
        Assert.Equal("/audio/1.mp3", sentence.AudioUrl);
        var cloze = _db.Clozes.Include(c => c.Word).Single();
        Assert.Equal("pan", cloze.Answer);
        Assert.Equal(["vino", "agua", "sal"], cloze.Distractors);
        Assert.Equal(300, cloze.Rank);
        Assert.Equal(300, cloze.Word.FrequencyRank);
    }

    [Fact]
    public async Task Running_again_updates_in_place_without_duplicates_and_keeps_existing_audio()
    {
        await Load([P(1)], [C(1)], [Q(1)], [new AudioRecord(1, "/audio/1.mp3", "es-ES-ElviraNeural")]);
        var clozeId = _db.Clozes.Single().Id;

        var second = await Load([P(1, "Quiero comer pan hoy mismo.")], [C(1, rank: 250)], [Q(1)]);

        Assert.Equal(0, second.NewClozes);
        Assert.Equal(1, second.UpdatedClozes);
        Assert.Equal(1, _db.Sentences.Count());
        Assert.Equal(1, _db.Words.Count());
        Assert.Equal(clozeId, _db.Clozes.Single().Id);            // samma id => FSRS-historiken följer med
        Assert.Equal("Quiero comer pan hoy mismo.", _db.Sentences.Single().Text);
        Assert.Equal("/audio/1.mp3", _db.Sentences.Single().AudioUrl);
        Assert.Equal(250, _db.Clozes.Single().Rank);
    }

    [Fact]
    public async Task Changed_gap_resets_only_that_card_and_never_touches_the_review_log()
    {
        await Load([P(1), P(2)], [C(1), C(2)], [Q(1), Q(2)]);
        var ids = _db.Clozes.OrderBy(c => c.SentenceId).Select(c => c.Id).ToList();
        foreach (var id in ids)
        {
            _db.Cards.Add(new Card { UserId = User.LegacyId, ClozeId = id, State = CardState.Review, Stability = 9, Difficulty = 5, Due = DateTime.UtcNow, Reps = 3 });
            _db.ReviewLogs.Add(new ReviewLog { UserId = User.LegacyId, ClozeId = id, Mode = "type", Rating = 3, Verdict = "correct", ReviewedAt = DateTime.UtcNow });
        }
        await _db.SaveChangesAsync();

        // Mening 1 får ett annat luckord; mening 2 är oförändrad.
        var s = await Load([P(1), P(2)], [C(1, answer: "comer", rank: 100), C(2)], [Q(1), Q(2)]);

        Assert.Equal(1, s.ResetCards);
        Assert.False(_db.Cards.IgnoreQueryFilters().Any(c => c.ClozeId == ids[0]));
        Assert.True(_db.Cards.IgnoreQueryFilters().Any(c => c.ClozeId == ids[1]));
        Assert.Equal(2, _db.ReviewLogs.IgnoreQueryFilters().Count());
        Assert.Equal("comer", _db.Clozes.Single(c => c.Id == ids[0]).Answer);
    }

    [Fact]
    public async Task Same_sentence_can_sit_in_two_collections_but_only_once_per_collection()
    {
        await Load([P(1)], [C(1, collection: "top-1000"), C(1, answer: "comer", collection: "top-2000")], [Q(1)]);
        Assert.Equal(2, _db.Clozes.Count());
        Assert.Equal(1, _db.Sentences.Count());
    }
}

public class ArgsTests
{
    [Fact]
    public void Parses_flags_and_values()
    {
        var a = Args.Parse(["--work", "mapp", "--force", "--limit", "5"]);
        Assert.Equal("mapp", a.Get("work"));
        Assert.True(a.Has("force"));
        Assert.Null(a.Get("force"));
        Assert.Equal(5, a.GetInt("limit"));
        Assert.Null(a.GetInt("nej"));
    }

    [Fact]
    public void Rejects_stray_arguments_and_non_numeric_ints()
    {
        Assert.Throws<ArgumentException>(() => Args.Parse(["lösryckt"]));
        Assert.Throws<ArgumentException>(() => Args.Parse(["--limit", "många"]).GetInt("limit"));
    }
}
