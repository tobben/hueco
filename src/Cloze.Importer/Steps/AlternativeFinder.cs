namespace Cloze.Importer.Steps;

/// <summary>
/// Hittar andra ord som också passar i en lucka (tengo/necesito), med belägg ur korpusen.
/// <para>
/// <b>Beläggen.</b> Ett ord <i>c</i> är ett kandidatalternativ för luckan i mening <i>S</i> om korpusen har en <b>annan mening <i>S′</i> som är
/// identisk med <i>S</i> utom i just luckans position, där <i>S′</i> har <i>c</i>, <b>och som har samma engelska översättning</b> (jämförd utan
/// skiftläge och skiljetecken). Då har två spanska skribenter översatt samma engelska mening med bara det ordet olika: det är synonymer
/// och regionala varianter (<i>jugo/zumo</i>, <i>sos/eres</i>, <i>cerrara/cerrase</i>), alltså ord som bevarar betydelsen i just den meningen.
/// </para>
/// <para>
/// <b>Varför inte bara trigramkontrollen.</b> Trigramkontrollen i <see cref="DistractorFilter"/> (föregående och nästa ord) visar att ett ord
/// <i>passar grammatiskt</i>, men inte att det betyder samma sak: "en la ___" släpper igenom <i>escuela, ciudad, cama, noche</i> för <i>terraza</i>.
/// Mätt på 10 000 luckor (se docs/adr/0009-forlatande-rattning.md) var nästan inga av de trigrambaserade alternativen betydelsebevarande,
/// vilket vore ett fel svar som godkänns. Meningsbeläggen är en delmängd av trigrambeläggen (samma sammanhang, och mer), så ett alternativ
/// är aldrig en distraktor som trigramkontrollen släpper igenom: de avvisas där redan.
/// </para>
/// Priset är täckning: bara de luckor vars mening har en nästan identisk syskonmening med samma översättning får alternativ.
/// Ordklass och böjning kontrolleras av <see cref="ClozeStep"/> (som har token-uppgifterna).
/// </summary>
public sealed class AlternativeFinder
{
    private readonly Dictionary<long, string> _texts = [];
    private readonly Dictionary<long, string> _translationKey = [];
    private readonly Dictionary<string, List<long>> _byTranslation = new(StringComparer.Ordinal);

    public AlternativeFinder(IEnumerable<PairRecord> corpus)
    {
        var groups = new Dictionary<string, List<long>>(StringComparer.Ordinal);
        var all = new List<PairRecord>();
        foreach (var p in corpus)
        {
            var key = TranslationKey(p.Translation);
            if (key.Length == 0) continue;
            (groups.TryGetValue(key, out var l) ? l : groups[key] = []).Add(p.Id);
            all.Add(p);
        }
        // Bara översättningar som delas av minst två meningar kan ge belägg.
        var shared = groups.Where(g => g.Value.Count >= 2).ToDictionary(g => g.Key, g => g.Value, StringComparer.Ordinal);
        foreach (var p in all)
        {
            var key = TranslationKey(p.Translation);
            if (!shared.ContainsKey(key)) continue;
            _texts[p.Id] = p.Text;
            _translationKey[p.Id] = key;
        }
        foreach (var (key, ids) in shared) _byTranslation[key] = ids;
    }

    /// <summary>Engelska meningen utan skiftläge och skiljetecken.</summary>
    public static string TranslationKey(string translation) =>
        string.Join(' ', DistractorFilter.Pieces(translation).Where(p => p.Word is not null).Select(p => p.Word));

    /// <summary>
    /// Orden (gemener) som står i luckans position i meningar som är identiska med <paramref name="sentenceId"/> i övrigt och har samma
    /// översättning, utom svaret självt. Tomt om luckan inte hamnar på ett ord eller inga syskonmeningar finns.
    /// </summary>
    public IReadOnlyList<string> Find(long sentenceId, int charStart)
    {
        if (!_texts.TryGetValue(sentenceId, out var text)) return [];
        var pieces = DistractorFilter.Pieces(text);
        var k = pieces.FindIndex(p => p.Start == charStart && p.Word is not null);
        if (k < 0) return [];
        var answer = pieces[k].Word!;

        var found = new List<string>();
        foreach (var other in _byTranslation[_translationKey[sentenceId]])
        {
            if (other == sentenceId) continue;
            var op = DistractorFilter.Pieces(_texts[other]);
            if (op.Count != pieces.Count || op[k].Word is not { } w || w == answer) continue;
            var same = true;
            for (var i = 0; i < pieces.Count && same; i++)
                if (i != k) same = (pieces[i].Word ?? pieces[i].Raw) == (op[i].Word ?? op[i].Raw);
            if (same && !found.Contains(w)) found.Add(w);
        }
        return found;
    }
}
