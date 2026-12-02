using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;
using Cloze.Core.Grading;

namespace Cloze.Importer.Steps;

/// <summary>Hur olämplig en mening är enligt <see cref="ContentRules.Offense"/>.</summary>
public enum Offense
{
    None,
    /// <summary>Kan vara olämpligt i en undervisningsapp (sex, nakenhet, självmord); tas bort om inte <see cref="ContentOptions.AllowSensitive"/>.</summary>
    Sensitive,
    /// <summary>Svordomar, könsord, slurs, våldtäkt och pornografi: tas alltid bort.</summary>
    Blocked,
}

/// <param name="AllowSensitive">Släpp igenom <see cref="Offense.Sensitive"/> (sex, nakenhet, självmord). Av som standard: ett beslut för produktägaren, se docs/CONTENT-QUALITY.md.</param>
public sealed record ContentOptions(bool AllowSensitive = false);

/// <summary>
/// Deterministiska innehållsregler för importen (E16, docs/CONTENT-QUALITY.md). Allt här är rena funktioner över text och ordlistor, utan
/// slump och utan nätverk, så att samma korpus alltid ger samma urval. Reglerna är medvetet konservativa: ett ord läggs bara i en lista
/// när det i praktiken är fel (eller bra) i nästan alla meningar där det står, eftersom varje regel också slänger riktiga övningar.
/// </summary>
public static partial class ContentRules
{
    public static string Plain(string s) => AnswerChecker.StripAccents(s.Normalize(NormalizationForm.FormC).ToLowerInvariant());

    private static HashSet<string> Set(string words) =>
        new(words.Split([' ', '\n', '\r'], StringSplitOptions.RemoveEmptyEntries), StringComparer.Ordinal);

    [GeneratedRegex(@"[\p{L}\p{M}\p{N}]+")]
    private static partial Regex WordRegex();

    /// <summary>Orden i en text (utan accent, gemener).</summary>
    public static List<string> PlainWords(string text) => WordRegex().Matches(Plain(text)).Select(m => m.Value).ToList();

    // ------------------------------------------------------------------------------------------------------------------ olämpligt

    // Ord utan accent. Hela ord, inte delsträngar (annars träffar "pene" i "penetrar" och "culo" i "ridículo").
    private static readonly HashSet<string> BlockedEs = Set("""
        puta putas puto putos putada putadas hijoputa hijoputas joder jode jodes jodan jodete jodido jodida jodidos jodidas
        coño coños polla pollas verga vergas cojones cojon cabron cabrona cabrones cabronas gilipollas gilipollez gilipolleces
        culo culos teta tetas follar follando folla follan follen follo follamos mierda mierdas maricon maricones marica maricas
        puñeta puñetas puñetero zorra zorras negrata negratas sudaca sudacas mongolo mongola subnormal subnormales
        violacion violaciones violador violadores porno pornografia pornografico pornografica
        pene penes vagina vaginas orgasmo orgasmos masturbacion masturbarse masturbo
        cagar caga cago cagas cagó cagaron caca pedo pedos mear meo meó
        """);

    private static readonly HashSet<string> SensitiveEs = Set("""
        sexo sexos sexual sexuales sexualidad sexualmente desnudo desnuda desnudos desnudas desnudez
        suicidio suicidios suicidarse suicida suicido suicidaron suicidas
        prostituta prostitutas prostitucion esperma erotico erotica erotismo
        """);

    private static readonly HashSet<string> BlockedEn = Set("""
        fuck fucks fucked fucker fuckers fucking motherfucker shit shits shitty bullshit bitch bitches bastard bastards cunt cunts
        dick dicks cock cocks pussy pussies whore whores slut sluts nigger niggers nigga faggot faggots retard retarded
        rape raped rapes raping rapist rapists porn porno pornography penis penises vagina vaginas blowjob masturbate masturbating
        masturbation fart farted farts farting piss pissed pissing boobs tits asshole assholes
        """);

    private static readonly HashSet<string> SensitiveEn = Set("""
        sex sexual sexually sexy naked nude nudity suicide suicidal prostitute prostitutes prostitution erotic orgasm
        """);

    /// <summary>
    /// Svordomar, könsord, slurs, sexuellt och annat som inte hör hemma i en app som lär ut språk (spanska meningen och den engelska
    /// översättningen kontrolleras var för sig, på hela ord). Listorna är korta med flit; vad som ska tillåtas är produktägarens beslut.
    /// </summary>
    public static Offense Assess(string spanish, string english)
    {
        var worst = Offense.None;
        foreach (var w in PlainWords(spanish))
        {
            if (BlockedEs.Contains(w)) return Offense.Blocked;
            if (SensitiveEs.Contains(w)) worst = Offense.Sensitive;
        }
        foreach (var w in PlainWords(english))
        {
            if (BlockedEn.Contains(w)) return Offense.Blocked;
            if (SensitiveEn.Contains(w)) worst = Offense.Sensitive;
        }
        return worst;
    }

    /// <summary>Ett enskilt ord (till exempel en distraktor) som aldrig får visas i appen.</summary>
    public static bool IsBlockedWord(string word) => BlockedEs.Contains(Plain(word)) || SensitiveEs.Contains(Plain(word));

    // ------------------------------------------------------------------------------------------------------------------ avvikande tecken

    /// <summary>
    /// Tecken som inte hör hemma i en mening: styrtecken, nollbreddstecken, ersättningstecknet, hårt blanksteg, andra skriftsystem än det
    /// latinska, emoji, dubbla eller kantställda blanksteg, och tecken som tyder på trasig kodning ("Ã©", "â€").
    /// </summary>
    public static bool HasOddCharacters(string text)
    {
        if (text.Length != text.Trim().Length || text.Contains("  ", StringComparison.Ordinal)) return true;
        if (text.Contains("\u00C3", StringComparison.Ordinal) || text.Contains("\u00E2\u20AC", StringComparison.Ordinal)) return true;
        foreach (var c in text)
        {
            if (char.IsControl(c) || char.IsSurrogate(c)) return true;
            switch (c)
            {
                case '\u00A0' or '\u200B' or '\u200C' or '\u200D' or '\u200E' or '\u200F' or '\u2028' or '\u2029' or '\uFEFF' or '\uFFFD' or '\u00AD': return true;
            }
            if (char.IsLetter(c) && c > '\u024F' && c is not ('\u1E00' or '\u1EFF')) return true;
            var cat = char.GetUnicodeCategory(c);
            if (cat is UnicodeCategory.OtherSymbol or UnicodeCategory.PrivateUse or UnicodeCategory.ModifierSymbol) return true;
        }
        return false;
    }

    // ------------------------------------------------------------------------------------------------------------------ olämpliga luckord

    private static readonly HashSet<string> Interjections = Set("""
        hola ay ah eh oh uf bah hey ok okay caramba carajo bravo ojala socorro auxilio vaya oye oiga ea uy hala venga anda andale
        perdon perdone perdona disculpa disculpe disculpen guau puaj ufa felicitaciones felicidades enhorabuena
        """);

    /// <summary>Verb som i början av en mening, följt av komma, är en samtalsmarkör ("Perdone, …", "Mira, …") och inget ord att öva.</summary>
    private static readonly HashSet<string> DiscourseVerbs = Set("perdonar disculpar oir escuchar mirar ver fijarse imaginar imaginarse figurarse");

    /// <summary>Vanliga stavfel i Tatoebas spanska ("fué", "vió", "dió" saknar inte accent av en slump: ensstaviga former har ingen).</summary>
    private static readonly HashSet<string> Misspellings = Set("fué fuí vió dió ví dí fié pié");

    public static bool IsKnownMisspelling(string form) => Misspellings.Contains(form.ToLowerInvariant());

    public static bool IsInterjection(string form) => Interjections.Contains(Plain(form));

    private static readonly HashSet<string> DiscourseForms = Set("disculpa disculpe disculpame disculpeme perdona perdone perdoname perdoneme oye oiga oyeme mira mire escucha escuche fijate");

    public static bool IsDiscourseMarker(IReadOnlyList<TokenRecord> toks, int i)
    {
        var t = toks[i];
        // spaCy taggar ibland "Discúlpame" som adverb: formen avgör, inte ordklassen.
        if (!(DiscourseForms.Contains(Plain(t.Text)) || (t.Pos == "VERB" && DiscourseVerbs.Contains(Plain(t.Lemma))))) return false;
        var before = i == 0 || toks.Take(i).All(x => !x.IsAlpha);
        return before && i + 1 < toks.Count && toks[i + 1].Text is "," or "." or "!" or "?";
    }

    /// <summary>
    /// Adverb som (nästan) aldrig är ett ord att öva för sig: platsadverb, tids- och gradadverb som byter plats med varandra utan att meningen
    /// blir fel (allí/ahí/aquí, ahora/entonces, más/menos). Distraktorerna blir då lika bra som svaret.
    /// </summary>
    private static readonly HashSet<string> FunctionAdverbs = Set("""
        aun ya asi tambien tampoco ahora entonces luego pues ahi alli aqui alla aca muy mas menos tan tanto mucho poco bastante demasiado
        casi apenas solo hoy antes despues arriba abajo adelante atras dentro fuera cerca lejos encima debajo alrededor delante detras
        adentro afuera enfrente mismo recien nomas
        """);

    public static bool IsFunctionAdverb(string form) => FunctionAdverbs.Contains(Plain(form));

    /// <summary>Stelnade uttryck där ett enskilt ord, ensamt i en lucka, inte går att gissa utan resten ("a toda ___", "de ___ casualidad").</summary>
    private static readonly string[] FixedPhrases =
    [
        "ahora mismo", "a toda costa", "por turnos", "de veras", "de casualidad", "por casualidad", "sin rumbo", "al fin", "del reves",
        "sexto sentido", "en adopcion", "un cero a la izquierda", "alabado sea", "caña pensante", "prestar declaracion", "lo contrario",
        "del cielo", "de repente", "de pronto", "por supuesto", "por favor", "de nada", "a veces", "a menudo", "de vez en cuando",
        "en seguida", "sin embargo", "por lo tanto", "al menos", "por lo menos", "a pesar de", "a causa de", "en cuanto a", "de acuerdo",
        "de todos modos", "de todas formas", "de hecho", "de nuevo", "otra vez", "una vez", "cada vez", "por fin", "por si acaso",
        "en vano", "de memoria", "de pie", "a mano", "a pie", "a tiempo", "a la vez", "al principio", "al final", "a menos que", "sin querer",
        "a proposito", "por ejemplo", "por cierto", "en cambio", "en absoluto", "al azar", "a oscuras", "a ciegas", "de golpe", "en serio",
        "a lo mejor", "tal vez", "en realidad", "en general", "en llamas", "en riesgo", "sin rodeos", "a la defensiva", "un rollo", "precio del pecado", "en particular", "en efecto", "por desgracia", "por suerte", "de verdad", "quizas", "por eso", "por lo general", "en voz alta", "en voz baja", "cara a cara", "poco a poco",
        "dar a luz", "echar de menos", "tomar el pelo", "hacer falta", "darse cuenta", "dar las gracias", "tener lugar", "dar lugar",
    ];

    private static readonly Dictionary<string, List<string[]>> PhrasesByWord = BuildPhraseIndex();

    private static Dictionary<string, List<string[]>> BuildPhraseIndex()
    {
        var d = new Dictionary<string, List<string[]>>(StringComparer.Ordinal);
        foreach (var p in FixedPhrases)
        {
            var words = p.Split(' ');
            foreach (var w in words.Distinct())
                (d.TryGetValue(w, out var l) ? l : d[w] = []).Add(words);
        }
        return d;
    }

    /// <summary>Står ordet på plats <paramref name="index"/> (i <paramref name="words"/>, utan accent) i ett av de stelnade uttrycken?</summary>
    public static bool InFixedPhrase(IReadOnlyList<string> words, int index)
    {
        if (!PhrasesByWord.TryGetValue(words[index], out var phrases)) return false;
        foreach (var p in phrases)
            for (var k = 0; k < p.Length; k++)
            {
                if (p[k] != words[index]) continue;
                var start = index - k;
                if (start < 0 || start + p.Length > words.Count) continue;
                var ok = true;
                for (var j = 0; j < p.Length && ok; j++) ok = words[start + j] == p[j];
                if (ok) return true;
            }
        return false;
    }

    // ------------------------------------------------------------------------------------------------------------------ slutna mängder

    private static readonly string[][] ClosedSets =
    [
        // ordningstal och "sista/första" (por última vez / por primera vez)
        Words("primero segundo tercero cuarto quinto sexto septimo octavo noveno decimo ultimo penultimo anterior siguiente proximo"),
        Words("cero uno dos tres cuatro cinco seis siete ocho nueve diez once doce trece catorce quince veinte treinta cuarenta cincuenta sesenta setenta ochenta noventa cien ciento mil millon"),
        Words("rojo azul verde amarillo negro blanco gris marron naranja rosa morado violeta"),
        Words("lunes martes miercoles jueves viernes sabado domingo"),
        Words("enero febrero marzo abril mayo junio julio agosto septiembre setiembre octubre noviembre diciembre"),
        Words("primavera verano otoño invierno"),
        Words("norte sur este oeste"),
        Words("español ingles frances aleman italiano portugues ruso chino japones arabe holandes sueco polaco griego turco coreano"),
        Words("madre padre hermano hermana abuelo abuela tio tia primo prima hijo hija esposo esposa marido mujer"),
        Words("mañana tarde noche"),
    ];

    private static string[] Words(string s) => s.Split(' ', StringSplitOptions.RemoveEmptyEntries);

    private static readonly Dictionary<string, int> ClosedSetOfLemma = BuildClosedIndex();

    private static Dictionary<string, int> BuildClosedIndex()
    {
        var d = new Dictionary<string, int>(StringComparer.Ordinal);
        for (var i = 0; i < ClosedSets.Length; i++)
            foreach (var w in ClosedSets[i]) d.TryAdd(w, i);
        return d;
    }

    /// <summary>Samma slutna mängd (ordningstal, räkneord, färger, veckodagar, månader, språk, släkt)? Då passar distraktorn lika bra som svaret.</summary>
    public static bool SameClosedSet(string lemmaA, string lemmaB) =>
        ClosedSetOfLemma.TryGetValue(Plain(lemmaA), out var a) && ClosedSetOfLemma.TryGetValue(Plain(lemmaB), out var b) && a == b;

    // ------------------------------------------------------------------------------------------------------------------ synonymer och varianter

    /// <summary>
    /// Ord som i nästan alla meningar är utbytbara (samma kön för substantiv): regionala varianter (coche/auto/carro, zumo/jugo) och riktiga
    /// synonymer (empezar/comenzar). Bara lemman som ger samma böjning med samma regel; allt annat får en människa avgöra.
    /// </summary>
    private static readonly string[][] SynonymGroups =
    [
        // substantiv, samma genus
        ["coche", "auto", "carro", "automovil"], ["ordenador", "computador"], ["movil", "celular"], ["zumo", "jugo"], ["patata", "papa"],
        ["carcel", "prision"], ["preso", "prisionero"], ["chofer", "conductor"], ["papel", "rol"], ["informe", "reporte"], ["paro", "desempleo"],
        ["fosforo", "cerilla"], ["acera", "vereda"], ["frigorifico", "nevera", "refrigerador"], ["gafas", "anteojos"], ["maletero", "baul"],
        // verb i infinitiv
        ["empezar", "comenzar"], ["elegir", "escoger"], ["comprender", "entender"], ["ocultar", "esconder"], ["conducir", "manejar"],
        ["conseguir", "obtener"], ["rogar", "suplicar"], ["lanzar", "arrojar"],
        // adverb
        ["nunca", "jamas"], ["totalmente", "completamente"], ["todavia", "aun"],
        // adjektiv
        ["obvio", "evidente"], ["bonito", "lindo"], ["raro", "extraño"], ["enojado", "enfadado"], ["pequeño", "chico"],
    ];

    private static readonly Dictionary<string, List<string[]>> GroupsByLemma = BuildGroupIndex();

    private static Dictionary<string, List<string[]>> BuildGroupIndex()
    {
        var d = new Dictionary<string, List<string[]>>(StringComparer.Ordinal);
        foreach (var g in SynonymGroups)
            foreach (var w in g) (d.TryGetValue(w, out var l) ? l : d[w] = []).Add(g);
        return d;
    }

    /// <summary>Synonymerna (lemman) till <paramref name="lemma"/>, utan ordet självt.</summary>
    public static IReadOnlyList<string> SynonymLemmas(string lemma) =>
        GroupsByLemma.TryGetValue(Plain(lemma), out var groups) ? groups.SelectMany(g => g).Where(w => w != Plain(lemma)).Distinct().ToList() : [];

    public static bool AreSynonyms(string lemmaA, string lemmaB) => SynonymLemmas(lemmaA).Contains(Plain(lemmaB));

    private static string Pluralize(string noun) =>
        noun.EndsWith('z') ? noun[..^1] + "ces"
        : noun.EndsWith('s') ? noun
        : "aeiouáéíóú".IndexOf(noun[^1]) >= 0 ? noun + "s"
        : noun + "es";

    /// <summary>
    /// Synonymer med samma form som <paramref name="answer"/> har: grundformen (singular, infinitiv, adverb) eller regelbunden plural, och
    /// -o/-a-adjektiv i samma genus och tal. Inget annat (inga böjda verb, inga klitiska former): det som inte går att böja säkert får
    /// ingen synonym.
    /// </summary>
    public static List<string> SynonymForms(TokenRecord answer)
    {
        var result = new List<string>();
        var lemma = answer.Lemma.ToLowerInvariant();
        var text = answer.Text.ToLowerInvariant();
        var m = GrammarTagger.ParseMorph(answer.Morph);
        foreach (var other in OriginalSpellings(lemma))
        {
            string? form = null;
            switch (answer.Pos)
            {
                case "NOUN" when text == lemma: form = other; break;
                case "NOUN" when text == Pluralize(lemma): form = Pluralize(other); break;
                case "ADV" when text == lemma: form = other; break;
                case "VERB" when m.GetValueOrDefault("VerbForm") == "Inf" && text == lemma: form = other; break;
                case "ADJ":
                    form = InflectAdjective(lemma, text, other, m.GetValueOrDefault("Gender") ?? "");
                    break;
            }
            if (form is not null && form != text) result.Add(form);
        }
        return result;
    }

    // Synonymlistorna skrivs utan accent; böj tillbaka till den stavning som finns i de kända grupperna genom att prova accenterade former.
    private static IEnumerable<string> OriginalSpellings(string lemma) =>
        SynonymLemmas(lemma).Select(Respell);

    private static string Respell(string plain) => plain switch
    {
        "automovil" => "automóvil", "movil" => "móvil", "carcel" => "cárcel", "prision" => "prisión", "fosforo" => "fósforo",
        "frigorifico" => "frigorífico", "baul" => "baúl", "jamas" => "jamás", "todavia" => "todavía", "aun" => "aún", "extraño" => "extraño",
        "pequeño" => "pequeño", "conseguir" => "conseguir", _ => plain,
    };

    private static string? InflectAdjective(string lemma, string text, string other, string gender)
    {
        // -o-adjektiv böjs som stam + o/a/os/as; -e-adjektiv är lika i båda genus och böjs med s. Blandade par (obvio/evidente) följer genus och tal.
        string[] suffixes = ["os", "as", "o", "a"];
        if (lemma.EndsWith('o') && other.EndsWith('o'))
        {
            var stem = lemma[..^1];
            foreach (var s in suffixes)
                if (text == stem + s) return other[..^1] + s;
        }
        else if (lemma.EndsWith('e') && other.EndsWith('e'))
        {
            if (text == lemma) return other;
            if (text == lemma + "s") return other + "s";
        }
        else if (lemma.EndsWith('o') && other.EndsWith('e'))
        {
            var stem = lemma[..^1];
            if (text == stem + "o" || text == stem + "a") return other;
            if (text == stem + "os" || text == stem + "as") return other + "s";
        }
        else if (lemma.EndsWith('e') && other.EndsWith('o') && gender is "Masc" or "Fem")
        {
            var stem = other[..^1];
            var g = gender == "Masc" ? "o" : "a";
            if (text == lemma) return stem + g;
            if (text == lemma + "s") return stem + g + "s";
        }
        return null;
    }

    // ------------------------------------------------------------------------------------------------------------------ -ra / -se

    /// <summary>Imperfekt konjunktiv i -ra- och -se-form (cantara/cantase) är utbytbara; verb som används artigt med -ra (quisiera, pudiera, debiera) undantas.</summary>
    public static string? RaSeVariant(TokenRecord answer)
    {
        var m = GrammarTagger.ParseMorph(answer.Morph);
        if (answer.Pos is not ("VERB" or "AUX") || m.GetValueOrDefault("Mood") != "Sub" || m.GetValueOrDefault("Tense") != "Imp") return null;
        var lemma = Plain(answer.Lemma);
        if (lemma is "querer" or "poder" or "deber" or "haber") return null;
        var form = answer.Text.ToLowerInvariant();
        string[][] pairs = [["ramos", "semos"], ["rais", "seis"], ["ras", "ses"], ["ran", "sen"], ["ra", "se"]];
        foreach (var p in pairs)
        {
            if (form.EndsWith(p[0], StringComparison.Ordinal) && form.Length > p[0].Length + 2) return form[..^p[0].Length] + p[1];
            if (form.EndsWith(p[1], StringComparison.Ordinal) && form.Length > p[1].Length + 2) return form[..^p[1].Length] + p[0];
        }
        return null;
    }

    // ------------------------------------------------------------------------------------------------------------------ imperativ: tú / usted / ustedes

    private static readonly HashSet<string> IrregularImperativeLemmas = Set("""
        ser ir hacer poner decir tener venir salir dar estar ver saber haber oir traer caer valer
        """);

    private static readonly string[] IrregularImperativeCompounds = ["poner", "hacer", "decir", "tener", "venir", "salir", "traer", "caer", "valer"];

    private static readonly string[] SpellingChangeEndings = ["car", "gar", "zar", "ger", "gir", "cer", "cir", "iar", "uar", "uir", "ñir", "ñer", "guar", "eer"];

    private static string Skeleton(string s) => new(s.Where(c => "aeiou".IndexOf(c) < 0).ToArray());

    /// <summary>
    /// De andra tilltalsformerna (tú, usted, ustedes) av en regelbunden imperativ, när meningen inte avgör vem som tilltalas (se
    /// <see cref="HasAddresseeCue"/>). En engelsk översättning skiljer inte "Mira"/"Mire"/"Miren" ("Look!"), så alla tre är rätta.
    /// Bara -ar-, -er- och -ir-verb vars stam är oförändrad (konsonantskelettet jämförs, så vokalväxling som cerrar/cierre går bra);
    /// oregelbundna imperativ (pon, di, ten, haz, ve), klitiska former och 1:a person plural ger ingenting.
    /// </summary>
    public static List<string> ImperativeAlternatives(string answerForm, string lemma, bool negative)
    {
        var form = Plain(answerForm);
        var l = Plain(lemma);
        if (l.Length < 4 || !(l.EndsWith("ar") || l.EndsWith("er") || l.EndsWith("ir"))) return [];
        // Ortografiska växlingar (lanzar/lance, buscar/busque, coger/coja, confiar/confíe) ger andra stammar: där görs inga alternativ.
        if (SpellingChangeEndings.Any(e => l.EndsWith(e, StringComparison.Ordinal))) return [];
        if (IrregularImperativeLemmas.Contains(l) || IrregularImperativeCompounds.Any(x => l.EndsWith(x, StringComparison.Ordinal) && l.Length > x.Length)) return [];
        var ar = l.EndsWith("ar");
        // tú, usted, ustedes
        string[] endings = negative
            ? (ar ? ["es", "e", "en"] : ["as", "a", "an"])
            : (ar ? ["a", "e", "en"] : ["e", "a", "an"]);
        var lemmaStem = Skeleton(l[..^2]);
        for (var k = 0; k < endings.Length; k++)
        {
            if (!form.EndsWith(endings[k], StringComparison.Ordinal) || form.Length <= endings[k].Length) continue;
            // Den längsta ändelsen först: "en" ska inte tolkas som "e" + n.
            var better = endings.Where(e => e.Length > endings[k].Length && form.EndsWith(e, StringComparison.Ordinal)).Any();
            if (better) continue;
            var stem = form[..^endings[k].Length];
            if (Skeleton(stem) != lemmaStem) continue;
            return endings.Where((_, i) => i != k).Select(e => stem + e).Where(e => e != form).ToList();
        }
        return [];
    }

    // ------------------------------------------------------------------------------------------------------------------ ledtrådar för tempus och tilltal

    [GeneratedRegex(@"\b(ayer|anoche|anteayer|antier|de repente|de pronto|una vez|el año pasado|la semana pasada|el mes pasado|el verano pasado|hace (\w+ ){1,2}(años|año|dias|dia|meses|mes|semanas|semana|horas|hora|minutos|minuto)|en (19|20)\d\d|por fin|finalmente|al final|inmediatamente|esta mañana|esta tarde|de golpe)\b")]
    private static partial Regex PreteriteCue();

    [GeneratedRegex(@"\b(siempre|todos los (dias|años|veranos|meses|domingos|sabados|lunes)|todas las (mañanas|tardes|noches|semanas)|cada (dia|año|mes|semana|mañana|tarde|noche|verano|domingo)|a menudo|con frecuencia|frecuentemente|mientras|solia|solian|de niño|de niña|de joven|de pequeño|de pequeña|cuando (era|eran|eramos|tenia|tenian|tenias|vivia|viviamos|estaba|estaban)|en aquel entonces|en aquella epoca|en esa epoca|por aquel entonces|a veces|generalmente|normalmente|todo el (dia|tiempo)|toda la (noche|vida|semana)|todavia|ya no)\b")]
    private static partial Regex ImperfectCue();

    [GeneratedRegex(@"\b(mañana|pronto|dentro de|que viene|proximo|proxima|proximos|proximas|esta noche|luego|despues|algun dia|hasta que|en cuanto|cuando|el año que viene|este (verano|invierno|fin de semana))\b")]
    private static partial Regex FutureMarker();

    [GeneratedRegex(@"\b(tu|tus|ti|te|contigo|usted|ustedes|vosotros|vosotras|vuestro|vuestra|vuestros|vuestras|os|vos)\b")]
    private static partial Regex AddresseeCue();

    [GeneratedRegex(@"\bsi\b")]
    private static partial Regex IfWord();

    /// <summary>Finns en tidsangivelse som avgör pretéritum mot imperfekt (ayer, de repente; siempre, mientras)? Utan den passar båda tempus.</summary>
    public static bool HasAspectCue(string text) => PreteriteCue().IsMatch(Plain(text)) || ImperfectCue().IsMatch(Plain(text));

    /// <summary>Finns en framtida tidsangivelse (mañana, pronto, dentro de)? Då är presens ("Mañana te llamo") ett lika naturligt svar som futurum.</summary>
    public static bool HasFutureMarker(string text) => FutureMarker().IsMatch(Plain(text));

    /// <summary>Står det en tilltalsform (tú/usted/ustedes/te/tu/os) i meningen? Annars kan en imperativ lika gärna vara tú-, usted- eller ustedes-form.</summary>
    public static bool HasAddresseeCue(string text) => AddresseeCue().IsMatch(Plain(text));

    /// <summary>Villkorssats med "si": där är villkorsformen det enda rimliga svaret (annars passar presens, futurum och imperfekt i indirekt tal).</summary>
    public static bool HasIfClause(string text) => IfWord().IsMatch(Plain(text));

    // ------------------------------------------------------------------------------------------------------------------ dubbletter och kvalitetspoäng

    /// <summary>Orden som räknas när meningar jämförs: längre än två bokstäver, utan accent, utan egennamn mitt i meningen.</summary>
    public static HashSet<string> ContentWords(string text)
    {
        var set = new HashSet<string>(StringComparer.Ordinal);
        var matches = WordRegex().Matches(text);
        for (var i = 0; i < matches.Count; i++)
        {
            var raw = matches[i].Value;
            if (raw.Length < 3) continue;
            if (i > 0 && char.IsUpper(raw[0])) continue;
            set.Add(Plain(raw));
        }
        return set;
    }

    /// <summary>
    /// Är <paramref name="a"/> och <paramref name="b"/> nästan samma mening? Minst 80 % av den kortares innehållsord finns i den andra
    /// (så att "Tom bor i Boston." och "Tom bor i Boston nu." räknas som dubbletter men inte "Tom bor i Boston." och "Mary bor i Madrid.").
    /// </summary>
    public static bool NearDuplicate(HashSet<string> a, HashSet<string> b, double threshold = 0.8)
    {
        if (a.Count == 0 || b.Count == 0) return false;
        var shared = a.Count <= b.Count ? a.Count(b.Contains) : b.Count(a.Contains);
        return shared >= 2 && (double)shared / Math.Min(a.Count, b.Count) >= threshold;
    }

    /// <summary>Inverterat index över innehållsord så att nästan-dubbletter hittas utan att jämföra alla par.</summary>
    public sealed class DuplicateIndex
    {
        private readonly Dictionary<string, List<int>> _byWord = new(StringComparer.Ordinal);
        private readonly List<HashSet<string>> _sets = [];

        /// <summary>Lägger till meningen och svarar om den liknar en tidigare. En dubblett läggs inte till.</summary>
        public bool TryAdd(string text)
        {
            var words = ContentWords(text);
            var candidates = new HashSet<int>();
            foreach (var w in words)
                if (_byWord.TryGetValue(w, out var ids) && ids.Count <= 400) candidates.UnionWith(ids);
            if (candidates.Any(id => NearDuplicate(words, _sets[id]))) return false;
            var n = _sets.Count;
            _sets.Add(words);
            foreach (var w in words) (_byWord.TryGetValue(w, out var l) ? l : _byWord[w] = []).Add(n);
            return true;
        }
    }

    /// <summary>
    /// Straffpoäng för urvalet (lägre är bättre): avstånd från idealängden, egennamn, siffror, översättning som inte följer meningen och
    /// "bara versaler"/utropstecken i mängd. Ersätter ren närhet till åtta ord när flera meningar har samma ord, så att den renaste väljs.
    /// </summary>
    /// <summary>Idealängd i ord (samma värde som <c>ClozeStep.IdealWords</c>).</summary>
    public const int DefaultIdealWords = 8;

    public static int QualityPenalty(PairRecord pair, int idealWords = DefaultIdealWords)
    {
        var words = pair.Text.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries).Length;
        var penalty = Math.Abs(words - idealWords);
        var matches = WordRegex().Matches(pair.Text);
        var names = 0;
        for (var i = 1; i < matches.Count; i++)
            if (char.IsUpper(matches[i].Value[0]) && matches[i].Value.Any(char.IsLower) && !AfterSentenceStart(pair.Text, matches[i].Index)) names++;
        penalty += 2 * Math.Min(names, 3);
        if (pair.Text.Any(char.IsDigit)) penalty += 3;
        var en = Math.Max(1, pair.Translation.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries).Length);
        var ratio = (double)words / en;
        if (ratio < 0.6 || ratio > 1.7) penalty += 3;
        if (pair.Text.Count(c => c is '!' or '?') > 3) penalty += 2;
        return penalty;
    }

    private static bool AfterSentenceStart(string text, int index)
    {
        for (var i = index - 1; i >= 0; i--)
        {
            if (char.IsWhiteSpace(text[i])) continue;
            return text[i] is '.' or '!' or '?' or '¡' or '¿' or '"' or '«' or '“' or '—' or '-' or ':';
        }
        return true;
    }
}
