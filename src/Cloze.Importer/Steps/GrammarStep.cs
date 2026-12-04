using System.Text.Json;
using Cloze.Core.Grading;

namespace Cloze.Importer.Steps;

/// <summary>Mått per spår efter urvalet, för rapporten och ADR 0011.</summary>
public sealed class GrammarTrackStats
{
    public int Candidates { get; set; }
    public int DroppedNoDistractors { get; set; }
    /// <summary>Luckor där minst en distraktor fick fyllas på ur frekvensgrannarna (för få belagda former av samma verb).</summary>
    public int FallbackUsed { get; set; }
    public int FilterChecked { get; set; }
    public int FilterRejected { get; set; }
    public int Selected { get; set; }
}

/// <summary>
/// Steg 5b: grammatiksamlingar (ADR 0011). Varje spår är en egen samling <c>gram-&lt;spår&gt;</c>; en mening får ingå i flera (och i en frekvenssamling)
/// med olika luckor. Distraktorerna tränar rätt sak: andra former av <b>samma verb</b> för tempus- och modusspåren, båda verben för ser/estar,
/// och den andra prepositionen plus en/de/con för por/para.
/// </summary>
public static class GrammarStep
{
    /// <summary>Verb ovanför den här rangen får inte luckor i grammatikspåren: spaCys lemma och morfologi är för opålitliga för sällsynta ord.</summary>
    public const int MaxVerbRank = 6000;

    /// <summary>Ett spår ska ha minst så här många luckor om underlaget räcker (taket per verb släpps tills det är nått).</summary>
    public const int MinFill = 400;

    public sealed record Options(int MaxPerCollection = 1500, int PerLemma = 3, int PerForm = 40, int MaxPerPreposition = 500);

    private sealed record Candidate(long SentenceId, int Index, string Tag, string Morph, TokenRecord Token, int Rank, string Lemma, FormInfo? Info, bool Negative = false);

    internal sealed record FormEntry(string Form, FormInfo Info, int Count);

    /// <summary>Samma ordning som tempus- och modusspåren föredrar sina distraktorer i: det man oftast förväxlar med målformen först.</summary>
    internal static readonly Dictionary<string, string[]> KindOrder = new()
    {
        [GrammarTags.Preteritum] = ["imp", "pres", "fut", "subj", "cnd"],
        [GrammarTags.Imperfekt] = ["pret", "pres", "cnd", "fut", "subj"],
        [GrammarTags.PresensKonjunktiv] = ["pres", "fut", "pret", "imp", "cnd"],
        [GrammarTags.Futurum] = ["pres", "cnd", "pret", "imp", "subj"],
        [GrammarTags.Konditionalis] = ["fut", "imp", "pres", "pret", "subj"],
        [GrammarTags.Imperativ] = ["pres", "inf", "pret", "imp"],   // inte subj: usted/ustedes-imperativen är konjunktivformer och skulle också vara rätt
        [GrammarTags.Participio] = ["inf", "ger", "pret", "pres"],
        [GrammarTags.Gerundio] = ["inf", "part", "pres", "pret"],
        // Imperfecto de subjuntivo: det man oftast förväxlar det med är villkorsformen (si tuviera ... compraría) och presens konjunktiv. -ra/-se av samma verb är samma kind och
        // därmed aldrig en distraktor (de är lika rätta, se alternativen).
        [GrammarTags.ImperfektKonjunktiv] = ["cnd", "subj", "pret", "imp", "pres", "fut"],
        // Pretérito mot imperfecto: bara det andra tempuset av samma verb är poängen, resten är reserv.
        [GrammarTags.PreteritumImperfekt] = ["imp", "pret", "pres", "cnd", "fut"],
    };

    public static (List<ClozeRecord> Clozes, Dictionary<string, GrammarTrackStats> Stats, HashSet<(long SentenceId, string Collection)> Fallbacks) Select(
        IReadOnlyList<SentenceTokens> sentences,
        IReadOnlyDictionary<string, int> lemmaRanks,
        DistractorFilter? filter = null,
        AlternativeFinder? finder = null,
        ContentFilters? content = null)
    {
        var pools = ClozeStep.BuildPools(sentences, lemmaRanks, content);

        // Alla verbformer som korpusen belägger, per lemma: underlag för "andra former av samma verb".
        var forms = new Dictionary<string, Dictionary<string, FormEntry>>(StringComparer.Ordinal);
        foreach (var s in sentences)
            for (var i = 0; i < s.Tokens.Count; i++)
            {
                if (GrammarTagger.Analyze(s.Tokens, i) is not { } info) continue;
                var key = Plain(info.Lemma);
                var form = s.Tokens[i].Text.ToLowerInvariant();
                if (!forms.TryGetValue(key, out var byForm)) forms[key] = byForm = new(StringComparer.Ordinal);
                var id = form + "|" + info.Kind;
                byForm[id] = byForm.TryGetValue(id, out var old) ? old with { Count = old.Count + 1 } : new FormEntry(form, info, 1);
            }

        // Kandidater per spår: högst en per mening och spår (det unika indexet är (mening, samling)).
        var perTag = GrammarTags.All.ToDictionary(t => t, _ => new List<Candidate>());
        foreach (var s in sentences)
        {
            if (content is not null && !content.SentenceOk(s.Id)) continue;
            var formCounts = s.Tokens.GroupBy(t => t.Text.ToLowerInvariant()).ToDictionary(g => g.Key, g => g.Count());
            var best = new Dictionary<string, Candidate>();
            // Pretérito mot imperfecto (ADR 0026): meningar med båda tempusen, så att valet är ett val av aspekt och inte bara av tid.
            var tenses = new HashSet<string>();
            for (var i = 0; i < s.Tokens.Count; i++)
                if (GrammarTagger.Analyze(s.Tokens, i) is { Kind: "pret" or "imp" } k) tenses.Add(k.Kind);
            // Med innehållsreglerna kräver spåret också en tidsangivelse som avgör aspekten (ayer, de repente; siempre, mientras): annars passar det andra tempuset ofta lika bra.
            var contrast = tenses.Count == 2 && (content?.TextOf(s.Id) is not { } text || ContentRules.HasAspectCue(text));
            for (var i = 0; i < s.Tokens.Count; i++)
            {
                var t = s.Tokens[i];
                if (!t.IsAlpha || t.Text.Length < ClozeStep.MinAnswerLength || !string.IsNullOrEmpty(t.Ent)) continue;
                if (formCounts[t.Text.ToLowerInvariant()] > 1) continue;
                if (content is not null && (content.IsNameLike(t.Text) || ContentRules.IsBlockedWord(t.Text) || ContentRules.IsBlockedWord(t.Lemma))) continue;
                var matches = new List<GrammarMatch>();
                var info = GrammarTagger.Analyze(s.Tokens, i);
                if (GrammarTagger.Classify(s.Tokens, i) is { } m)
                {
                    matches.Add(m);
                    if (contrast && m.Tag is GrammarTags.Preteritum or GrammarTags.Imperfekt) matches.Add(new GrammarMatch(GrammarTags.PreteritumImperfekt, m.Morph));
                }
                if (GrammarTagger.SerEstar(s.Tokens, i) is { } se) matches.Add(se);
                if (GrammarTagger.PorPara(s.Tokens, i) is { } pp) matches.Add(pp);
                foreach (var match in matches)
                {
                    // Imperativen kan ha ett rättat lemma (spaCy ger "dame" för dar + me).
                    var lem = match.Tag == GrammarTags.Imperativ && info is not null ? info.Lemma : t.Lemma.ToLowerInvariant();
                    if (!lemmaRanks.TryGetValue(lem, out var rank)) continue;
                    if (GrammarTags.Verbal.Contains(match.Tag) && rank > MaxVerbRank) continue;
                    if (content is not null && match.Tag == GrammarTags.Imperativ && ContentRules.IsDiscourseMarker(s.Tokens, i)) continue;
                    var negative = i > 0 && s.Tokens[i - 1].IsAlpha && s.Tokens[i - 1].Text.Equals("no", StringComparison.OrdinalIgnoreCase);
                    var cand = new Candidate(s.Id, i, match.Tag, match.Morph, t, rank, lem, info, negative);
                    // Det mest sällsynta tillåtna verbet i meningen (som frekvenssamlingarna); för ser/estar och por/para första.
                    if (!best.TryGetValue(match.Tag, out var prev) || (GrammarTags.Verbal.Contains(match.Tag) && rank > prev.Rank))
                        best[match.Tag] = cand;
                }
            }
            foreach (var c in best.Values) perTag[c.Tag].Add(c);
        }

        var stats = GrammarTags.All.ToDictionary(t => t, _ => new GrammarTrackStats());
        var result = new List<ClozeRecord>();
        var fallbacks = new HashSet<(long, string)>();
        foreach (var tag in GrammarTags.All)
        {
            var st = stats[tag];
            st.Candidates = perTag[tag].Count;
            var checkedBefore = filter?.Stats.Checked ?? 0;
            var rejectedBefore = filter?.Stats.Rejected ?? 0;
            foreach (var c in perTag[tag])
            {
                var siblings = finder?.Find(c.SentenceId, c.Token.Start) ?? [];
                // En imperativ utan tilltalsform är lika rätt som tú-, usted- och ustedes-form: de är alternativ och därmed aldrig distraktorer.
                var impAlts = content is not null && tag == GrammarTags.Imperativ && content.TextOf(c.SentenceId) is { } sentenceText && !ContentRules.HasAddresseeCue(sentenceText)
                    ? ContentRules.ImperativeAlternatives(c.Token.Text, c.Lemma, c.Negative) : [];
                bool Rejects(string d) => siblings.Contains(d) || impAlts.Contains(d.ToLowerInvariant()) || (filter?.Rejects(c.SentenceId, c.Token.Start, d) ?? false);

                List<string> distractors;
                var fallback = false;
                if (tag == GrammarTags.SerEstar) distractors = SerEstarDistractors(c.Token, c.SentenceId, Rejects);
                else if (tag == GrammarTags.PorPara) distractors = PorParaDistractors(c.Token, c.SentenceId, Rejects);
                else distractors = PickVerbForms(tag, c.Info!, c.Token, c.Rank, forms, pools, Rejects, out fallback, ExcludedKinds(content, tag, c.SentenceId));
                if (distractors.Count < 3) { st.DroppedNoDistractors++; continue; }
                if (fallback) { st.FallbackUsed++; fallbacks.Add((c.SentenceId, GrammarTags.Collection(tag))); }

                var alternatives = ClozeStep.AcceptableAlternatives(c.Token, siblings, distractors, pools.MorphsOfForm);
                // -ra och -se är samma tempus: hablara och hablase är lika rätta.
                if (tag == GrammarTags.ImperfektKonjunktiv && GrammarTagger.SubjunctiveImperfectCounterpart(c.Token.Text) is { } twin && !distractors.Contains(twin, StringComparer.OrdinalIgnoreCase))
                    alternatives = alternatives.Append(twin).Distinct(StringComparer.OrdinalIgnoreCase).Take(ClozeStep.MaxAlternatives).ToList();
                if (impAlts.Count > 0)
                    alternatives = alternatives.Concat(impAlts).Where(a => !distractors.Contains(a, StringComparer.OrdinalIgnoreCase)).Distinct().Take(ClozeStep.MaxAlternatives).ToList();
                result.Add(new ClozeRecord(
                    c.SentenceId, c.Lemma, c.Token.Text.ToLowerInvariant(), c.Token.Pos, c.Index, c.Token.Start, c.Token.End - c.Token.Start,
                    c.Token.Text, distractors.Select(d => ClozeStep.MatchCase(d, c.Token.Text)).ToList(), c.Rank, GrammarTags.Collection(tag),
                    alternatives, tag, c.Morph.Length > 0 ? c.Morph : null));
            }
            st.FilterChecked = (filter?.Stats.Checked ?? 0) - checkedBefore;
            st.FilterRejected = (filter?.Stats.Rejected ?? 0) - rejectedBefore;
        }
        return (result, stats, fallbacks);
    }

    /// <summary>
    /// Tempus som inte får vara distraktor eftersom de också är rätt i just den här meningen (E16): pretéritum mot imperfekt avgörs bara av en tidsangivelse
    /// (ayer, siempre), presens är lika naturligt som futurum när meningen har en framtida tidsangivelse (mañana, dentro de), och i indirekt tal passar
    /// presens, futurum och imperfekt lika bra som villkorsformen om meningen inte har en villkorssats med "si".
    /// </summary>
    public static ISet<string>? ExcludedKinds(ContentFilters? content, string tag, long sentenceId)
    {
        if (content?.TextOf(sentenceId) is not { } text) return null;
        return tag switch
        {
            GrammarTags.Preteritum => ContentRules.HasAspectCue(text) ? null : new HashSet<string> { "imp" },
            GrammarTags.Imperfekt => ContentRules.HasAspectCue(text) ? null : new HashSet<string> { "pret" },
            GrammarTags.Futurum => ContentRules.HasFutureMarker(text) ? new HashSet<string> { "pres" } : null,
            GrammarTags.Konditionalis => ContentRules.HasIfClause(text) ? null : new HashSet<string> { "imp", "fut", "pres" },
            _ => null,
        };
    }

    /// <summary>I pretéritum-spåret är hablamos/vivimos en dålig distraktor: samma form är pretéritum.</summary>
    private static bool AmbiguousFirstPlural(string tag, string form) =>
        tag == GrammarTags.Preteritum && (form.EndsWith("amos", StringComparison.Ordinal) || form.EndsWith("imos", StringComparison.Ordinal));

    private static string Plain(string s) => AnswerChecker.StripAccents(s.ToLowerInvariant());

    // -------------------------------------------------------------------------------------------------------- verbspår

    /// <summary>Tre former av samma verb i andra tempus/modus; helst samma person och tal så att tempuset är det enda som skiljer.</summary>
    internal static List<string> PickVerbForms(
        string tag, FormInfo answer, TokenRecord token, int rank, Dictionary<string, Dictionary<string, FormEntry>> forms,
        ClozeStep.Pools pools, Func<string, bool> rejects, out bool fallbackUsed, ISet<string>? excludedKinds = null)
    {
        fallbackUsed = false;
        var answerForm = token.Text.ToLowerInvariant();
        var picked = new List<string>();
        var seen = new HashSet<string>(StringComparer.Ordinal) { answerForm };
        var order = KindOrder[tag];

        if (forms.TryGetValue(Plain(answer.Lemma), out var own))
        {
            var all = own.Values.Where(e => e.Form != answerForm && e.Info.Kind != answer.Kind && Array.IndexOf(order, e.Info.Kind) >= 0
                                            && excludedKinds?.Contains(e.Info.Kind) != true).ToList();
            bool Same(FormEntry e) => e.Info.Number.Length == 0 || answer.Number.Length == 0 || e.Info.SamePerson(answer);

            void Pass(Func<FormEntry, bool> include, bool onePerKind)
            {
                var usedKinds = onePerKind ? picked.Select(f => own.Values.First(e => e.Form == f).Info.Kind).ToHashSet() : [];
                foreach (var kind in order)
                {
                    if (picked.Count >= 3) return;
                    if (onePerKind && usedKinds.Contains(kind)) continue;
                    foreach (var e in all.Where(e => e.Info.Kind == kind && include(e) && !AmbiguousFirstPlural(tag, e.Form)).OrderByDescending(e => e.Count).ThenBy(e => e.Form, StringComparer.Ordinal))
                    {
                        if (seen.Contains(e.Form) || rejects(e.Form)) continue;
                        picked.Add(e.Form); seen.Add(e.Form); usedKinds.Add(kind);
                        if (onePerKind) break;
                    }
                }
            }

            Pass(Same, onePerKind: true);
            if (picked.Count < 3) Pass(_ => true, onePerKind: true);
            if (picked.Count < 3) Pass(_ => true, onePerKind: false);
        }

        if (picked.Count < 3)
        {
            // För få belagda former: frekvensgrannar med samma ordklass och böjning, som före grammatikspåren.
            fallbackUsed = true;
            // Bara samma ordklass och böjning (inte vilket verb som helst): spaCy taggar ibland substantiv som verb.
            foreach (var d in ClozeStep.PickDistractors(token, rank, pools.ByMorph, [], rejects))
                if (picked.Count < 3 && seen.Add(d)) picked.Add(d);
        }
        return picked.Take(3).ToList();
    }

    // -------------------------------------------------------------------------------------------------------- ser / estar

    private static (string Form, string Lemma, string Tense, string Person, string Number) SerEstarRow(string form) =>
        GrammarTagger.SerEstarTable.First(r => r.Form == form);

    /// <summary>
    /// Formerna av båda verben så att man väljer verb och inte bara person: (1) det andra verbet i samma tempus och person, (2) samma verb i det andra
    /// tempuset, (3) det andra verbet i det andra tempuset (alla med samma person). Avvisas en av korpuskontrollen fylls det på med andra personer.
    /// </summary>
    public static List<string> SerEstarDistractors(TokenRecord token, long sentenceId, Func<string, bool> rejects)
    {
        var answer = SerEstarRow(token.Text.ToLowerInvariant());
        var other = answer.Lemma == "ser" ? "estar" : "ser";
        var otherTense = answer.Tense == "Pres" ? "Imp" : "Pres";
        var person = answer.Person == "1/3" ? "3" : answer.Person;
        string? Find(string lemma, string tense, string p, string n) =>
            GrammarTagger.SerEstarTable.Where(r => r.Lemma == lemma && r.Tense == tense && r.Number == n && (r.Person == p || (p == "3" && r.Person == "1/3")))
                .Select(r => r.Form).FirstOrDefault();

        var wanted = new List<string?>
        {
            Find(other, answer.Tense, person, answer.Number),
            Find(answer.Lemma, otherTense, person, answer.Number),
            Find(other, otherTense, person, answer.Number),
        };
        // Reserv: samma tempus, andra personer, det andra verbet först.
        foreach (var r in GrammarTagger.SerEstarTable.Where(r => r.Tense == answer.Tense).OrderBy(r => r.Lemma == other ? 0 : 1).ThenBy(r => r.Number != answer.Number).ThenBy(r => r.Form, StringComparer.Ordinal))
            wanted.Add(r.Form);
        foreach (var r in GrammarTagger.SerEstarTable.Where(r => r.Tense != answer.Tense)) wanted.Add(r.Form);
        // Den andra formen i samma tempus och person är hela poängen med spåret: avvisas den av korpuskontrollen (kanske för att den också passar)
        // är luckan inte ett rent val mellan ser och estar, och den utgår i stället för att få en lättare distraktor.
        if (wanted[0] is { } key && rejects(key)) return [];
        return Take(wanted, token.Text.ToLowerInvariant(), rejects);
    }

    private static List<string> Take(IEnumerable<string?> candidates, string answer, Func<string, bool> rejects)
    {
        var picked = new List<string>();
        foreach (var c in candidates)
        {
            if (c is null || c == answer || picked.Contains(c) || rejects(c)) continue;
            picked.Add(c);
            if (picked.Count == 3) break;
        }
        return picked;
    }

    // -------------------------------------------------------------------------------------------------------- por / para

    /// <summary>Den andra prepositionen först, sedan en, de, con (rotationen följer meningens id så att inte samma två alltid följer med).</summary>
    public static List<string> PorParaDistractors(TokenRecord token, long sentenceId, Func<string, bool> rejects)
    {
        var answer = token.Text.ToLowerInvariant();
        string[] rest = ["en", "de", "con"];
        var shift = (int)(sentenceId % 3);
        var candidates = new List<string?> { answer == "por" ? "para" : "por" };
        candidates.AddRange(rest.Skip(shift).Concat(rest.Take(shift)));
        return Take(candidates, answer, rejects);
    }

    // -------------------------------------------------------------------------------------------------------- urval

    /// <summary>
    /// Urval per spår: högst <see cref="Options.PerLemma"/> meningar per verb (per form för ser/estar och por/para), de vars längd ligger närmast
    /// <see cref="ClozeStep.IdealWords"/> först, och sedan de vanligaste verben först upp till taket. Ser/estar och por/para får en ordning som växlar mellan
    /// formerna (annars kommer alla <i>ser</i> före alla <i>estar</i>).
    /// </summary>
    public static List<ClozeRecord> Curate(IEnumerable<ClozeRecord> clozes, IReadOnlyDictionary<long, PairRecord> pairs, Options? options = null, ISet<(long SentenceId, string Collection)>? fallbacks = null,
        bool qualityPenalty = false)
    {
        options ??= new Options();
        // Med innehållsreglerna ersätter kvalitetspoängen (längd, egennamn, siffror, översättning som följer meningen) ren närhet till åtta ord.
        int Words(ClozeRecord c) => !pairs.TryGetValue(c.SentenceId, out var p) ? ClozeStep.IdealWords
            : qualityPenalty ? ContentRules.QualityPenalty(p) + ClozeStep.IdealWords : PairStep.WordCount(p.Text);
        // Luckor som fick reservdistraktorer (för få belagda former av verbet) väljs bara bort när spåret har tillräckligt många utan dem, och kommer annars sist inom sitt verb.
        int Weak(ClozeRecord c) => fallbacks?.Contains((c.SentenceId, c.Collection)) == true ? 1 : 0;
        var result = new List<ClozeRecord>();
        foreach (var g in clozes.GroupBy(c => c.Collection).OrderBy(g => g.Key, StringComparer.Ordinal))
        {
            var tag = g.First().GrammarTag;
            if (tag is GrammarTags.SerEstar or GrammarTags.PorPara)
            {
                var cap = tag == GrammarTags.PorPara ? options.MaxPerPreposition : options.PerForm;
                var perForm = g.GroupBy(c => c.Form)
                    .ToDictionary(f => f.Key, f => f.OrderBy(c => Math.Abs(Words(c) - ClozeStep.IdealWords)).ThenBy(c => c.SentenceId).Take(cap).ToList());
                // Rund-robin över formerna: första meningen av varje form, sedan andra osv.
                var round = new List<ClozeRecord>();
                for (var k = 0; ; k++)
                {
                    var any = false;
                    foreach (var f in perForm.Keys.OrderBy(f => f, StringComparer.Ordinal))
                        if (k < perForm[f].Count) { round.Add(perForm[f][k]); any = true; }
                    if (!any) break;
                }
                result.AddRange(round.Take(options.MaxPerCollection).Select((c, n) => c with { Order = n + 1 }));
            }
            else
            {
                // Taket per verb släpps stegvis (3, 6, 12, ...) tills spåret har minst MinFill luckor, så att ett litet spår (imperativ, där "mira" ensam
                // är en femtedel av underlaget) inte blir mindre än nödvändigt.
                var target = Math.Min(options.MaxPerCollection, MinFill);
                // Luckor som fick reservdistraktorer (för få belagda former av verbet) tas bara med om spåret annars blir för litet.
                var strong = g.Where(c => Weak(c) == 0).ToList();
                var source = strong.Count >= target ? strong : g.ToList();
                List<ClozeRecord> picked = [];
                for (var cap = Math.Max(1, options.PerLemma); ; cap *= 2)
                {
                    picked = source.GroupBy(c => c.Lemma)
                        .SelectMany(l => l.OrderBy(Weak).ThenBy(c => Math.Abs(Words(c) - ClozeStep.IdealWords)).ThenBy(c => c.SentenceId).Take(cap))
                        .OrderBy(c => c.FrequencyRank).ThenBy(c => c.SentenceId)
                        .Take(options.MaxPerCollection).ToList();
                    if (picked.Count >= target || cap > 1000) break;
                }
                result.AddRange(picked);
            }
        }
        return result;
    }

    /// <summary>Läser om clozes.jsonl, tar bort gamla grammatikluckor och lägger till de nya. Frekvenssamlingarna lämnas orörda.</summary>
    /// <summary>Tar bort nästan-dubbletter inom varje spår (en mening med nästan samma ord som en redan vald), i den ordning urvalet gav.</summary>
    internal static List<ClozeRecord> DropNearDuplicates(IEnumerable<ClozeRecord> picked, IReadOnlyDictionary<long, PairRecord> pairs)
    {
        var result = new List<ClozeRecord>();
        foreach (var g in picked.GroupBy(c => c.Collection))
        {
            var index = new ContentRules.DuplicateIndex();
            result.AddRange(g.Where(c => !pairs.TryGetValue(c.SentenceId, out var p) || index.TryAdd(p.Text)));
        }
        return result;
    }

    public static void Run(WorkDir work, Options? options = null, DistractorCheckOptions? check = null, ContentOptions? content = null, bool legacy = false)
    {
        var ranks = JsonSerializer.Deserialize<Dictionary<string, int>>(File.ReadAllText(work.LemmaRanks)) ?? [];
        var sentences = Jsonl.Read<SentenceTokens>(work.Tokens).ToList();
        var pairList = Jsonl.Read<PairRecord>(work.Pairs).ToList();
        var filter = check is { Mode: not DistractorCheckMode.Off } ? new DistractorFilter(pairList, check) : null;
        var finder = new AlternativeFinder(pairList);

        var contentFilters = legacy ? null : ContentFilters.ForWork(work, pairList, sentences, content);
        var (all, stats, fallbacks) = Select(sentences, ranks, filter, finder, contentFilters);
        var pairs = pairList.ToDictionary(p => p.Id);
        var picked = Curate(all, pairs, options, fallbacks, qualityPenalty: !legacy);
        if (!legacy) picked = DropNearDuplicates(picked, pairs);

        var existing = File.Exists(work.Clozes) ? Jsonl.Read<ClozeRecord>(work.Clozes).Where(c => !GrammarTags.IsGrammarCollection(c.Collection)).ToList() : [];
        Jsonl.Write(work.ClozesGrammar, all);
        Jsonl.Write(work.Clozes, existing.Concat(picked));

        Console.WriteLine($"Grammatikluckor: {all.Count} möjliga, {picked.Count} valda -> {work.Clozes}");
        foreach (var tag in GrammarTags.All)
        {
            var st = stats[tag];
            var n = picked.Count(c => c.GrammarTag == tag);
            var pct = st.FilterChecked == 0 ? 0 : 100.0 * st.FilterRejected / st.FilterChecked;
            Console.WriteLine($"  gram-{tag}: {st.Candidates} kandidater, {st.DroppedNoDistractors} föll bort utan distraktorer, {st.FallbackUsed} med reservdistraktor, " +
                              $"trigramkontroll avvisade {st.FilterRejected} av {st.FilterChecked} ({pct:F1} %), {all.Count(c => c.GrammarTag == tag)} möjliga, {n} valda varav {picked.Count(c => c.GrammarTag == tag && fallbacks.Contains((c.SentenceId, c.Collection)))} med reservdistraktor");
        }
    }
}
