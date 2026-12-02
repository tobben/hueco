namespace Cloze.Core.Lexicon;

/// <summary>
/// Omvänd konjugation: från en böjd verbform till tänkbara infinitiv (ADR 0023). Ordboken har pekare för de vanligaste formerna men inte för alla
/// (<c>crees</c>, <c>estabas</c>, <c>terminaremos</c>, <c>dijiste</c>), så en form utan post prövas som böjning av ett verb. Reglerna är regelbundna ändelser
/// för -ar, -er och -ir i alla tempus (inklusive vos-former), vanliga stamväxlingar (ie, ue, i, u), stavningsväxlingar (qu, gu, c, z, zc, g, j, y) och
/// de oregelbundna stammarna (tendr-, dij-, tuv- …). Kandidaterna är bara förslag: <see cref="LookupResolver"/> godtar en infinitiv bara om ordboken
/// har den som verb, så felgissningar ger ingenting i stället för ett fel.
/// </summary>
public static class VerbForms
{
    private static readonly string[] Ar = ["ar"];
    private static readonly string[] ErIr = ["er", "ir"];
    private static readonly string[] All = ["ar", "er", "ir"];

    /// <summary>Ändelse -> vilka infinitivändelser stammen kan ha. (Futurum och konditionalis är infinitiv + <see cref="FutureEndings"/> och hanteras för sig.)</summary>
    private static readonly (string Suffix, string[] Infinitives)[] Endings =
    [
        // presens, imperativ och konjunktiv (ar och er/ir byter plats i konjunktiven, så de flesta ändelser kan vara vilken som helst)
        ("o", All), ("as", All), ("a", All), ("amos", All), ("áis", All), ("an", All), ("e", All), ("es", All), ("emos", All), ("éis", All), ("en", All),
        ("imos", ErIr), ("ís", ["ir"]), ("ás", Ar), ("és", ErIr), ("á", Ar), ("é", All), ("í", ErIr), ("ad", Ar), ("ed", ["er"]), ("id", ["ir"]),
        // preteritum
        ("aste", Ar), ("ó", Ar), ("aron", Ar), ("asteis", Ar), ("iste", ErIr), ("ió", ErIr), ("ieron", ErIr), ("isteis", ErIr),
        ("yó", ErIr), ("yeron", ErIr),
        // imperfekt
        ("aba", Ar), ("abas", Ar), ("ábamos", Ar), ("abais", Ar), ("aban", Ar), ("ía", ErIr), ("ías", ErIr), ("íamos", ErIr), ("íais", ErIr), ("ían", ErIr),
        // imperfekt konjunktiv och futurum konjunktiv
        ("ara", Ar), ("aras", Ar), ("áramos", Ar), ("arais", Ar), ("aran", Ar), ("ase", Ar), ("ases", Ar), ("ásemos", Ar), ("aseis", Ar), ("asen", Ar),
        ("iera", ErIr), ("ieras", ErIr), ("iéramos", ErIr), ("ierais", ErIr), ("ieran", ErIr),
        ("iese", ErIr), ("ieses", ErIr), ("iésemos", ErIr), ("ieseis", ErIr), ("iesen", ErIr),
        ("yera", ErIr), ("yeras", ErIr), ("yéramos", ErIr), ("yerais", ErIr), ("yeran", ErIr),
        ("are", Ar), ("ares", Ar), ("áremos", Ar), ("areis", Ar), ("aren", Ar),
        ("iere", ErIr), ("ieres", ErIr), ("iéremos", ErIr), ("iereis", ErIr), ("ieren", ErIr),
        // gerundium
        ("ando", Ar), ("iendo", ErIr), ("yendo", ErIr)
    ];

    /// <summary>Oregelbundna stammar i preteritum (och konjunktivens imperfekt) som tar ändelserna <see cref="IrregularPreteriteEndings"/>.</summary>
    private static readonly Dictionary<string, string> PreteriteStems = new()
    {
        ["tuv"] = "tener", ["estuv"] = "estar", ["anduv"] = "andar", ["hub"] = "haber", ["pud"] = "poder", ["pus"] = "poner", ["sup"] = "saber",
        ["quis"] = "querer", ["vin"] = "venir", ["hic"] = "hacer", ["hiz"] = "hacer", ["dij"] = "decir", ["traj"] = "traer", ["cup"] = "caber",
        ["cupo"] = "caber", ["detuv"] = "detener", ["mantuv"] = "mantener", ["obtuv"] = "obtener", ["contuv"] = "contener", ["sostuv"] = "sostener",
        ["supus"] = "suponer", ["compus"] = "componer", ["propus"] = "proponer", ["dispus"] = "disponer", ["impus"] = "imponer", ["repus"] = "reponer",
        ["convin"] = "convenir", ["previn"] = "prevenir", ["satisfic"] = "satisfacer", ["deshic"] = "deshacer",
        ["contradij"] = "contradecir", ["predij"] = "predecir", ["atraj"] = "atraer", ["distraj"] = "distraer", ["contraj"] = "contraer", ["extraj"] = "extraer"
    };

    private static readonly string[] IrregularPreteriteEndings =
    [
        "e", "iste", "o", "imos", "isteis", "ieron", "eron", "iera", "ieras", "iéramos", "ierais", "ieran", "iese", "ieses", "iésemos", "ieseis", "iesen",
        "era", "eras", "éramos", "erais", "eran", "ese", "eses", "ésemos", "eseis", "esen", "iere", "ieres", "ieren", "ere", "eres", "eren"
    ];

    /// <summary>Oregelbundna stammar i futurum och konditionalis (tendr- -> tener).</summary>
    private static readonly Dictionary<string, string> FutureStems = new()
    {
        ["tendr"] = "tener", ["vendr"] = "venir", ["pondr"] = "poner", ["saldr"] = "salir", ["valdr"] = "valer", ["podr"] = "poder", ["sabr"] = "saber",
        ["cabr"] = "caber", ["habr"] = "haber", ["querr"] = "querer", ["dir"] = "decir", ["har"] = "hacer", ["mantendr"] = "mantener", ["obtendr"] = "obtener",
        ["contendr"] = "contener", ["detendr"] = "detener", ["compondr"] = "componer", ["propondr"] = "proponer", ["supondr"] = "suponer", ["dispondr"] = "disponer",
        ["convendr"] = "convenir", ["prevendr"] = "prevenir", ["satisfar"] = "satisfacer", ["deshar"] = "deshacer", ["predir"] = "predecir", ["contradir"] = "contradecir"
    };

    private static readonly string[] FutureEndings = ["é", "ás", "á", "emos", "éis", "án", "ía", "ías", "íamos", "íais", "ían"];

    /// <summary>Oregelbundna former som inte följer något mönster (imperativ och korta former). Bara dem som inte redan är vanliga ordboksposter behövs, men det skadar inte.</summary>
    private static readonly Dictionary<string, string[]> Irregular = new()
    {
        ["ten"] = ["tener"], ["ven"] = ["venir"], ["pon"] = ["poner"], ["sal"] = ["salir"], ["haz"] = ["hacer"], ["di"] = ["decir", "dar"], ["ve"] = ["ir", "ver"],
        ["sé"] = ["ser", "saber"], ["val"] = ["valer"], ["oye"] = ["oír"], ["vé"] = ["ir"], ["fui"] = ["ir", "ser"], ["fue"] = ["ir", "ser"],
        ["fuiste"] = ["ir", "ser"], ["fuimos"] = ["ir", "ser"], ["fueron"] = ["ir", "ser"], ["voy"] = ["ir"], ["vas"] = ["ir"], ["va"] = ["ir"], ["van"] = ["ir"],
        ["iba"] = ["ir"], ["ibas"] = ["ir"], ["íbamos"] = ["ir"], ["ibais"] = ["ir"], ["iban"] = ["ir"], ["soy"] = ["ser"], ["eres"] = ["ser"], ["somos"] = ["ser"], ["son"] = ["ser"], ["era"] = ["ser"], ["eras"] = ["ser"], ["éramos"] = ["ser"], ["eran"] = ["ser"],
        ["estoy"] = ["estar"], ["doy"] = ["dar"], ["dio"] = ["dar"], ["dieron"] = ["dar"], ["vi"] = ["ver"], ["vio"] = ["ver"], ["vieron"] = ["ver"], ["veo"] = ["ver"],
        ["he"] = ["haber"], ["has"] = ["haber"], ["ha"] = ["haber"], ["hemos"] = ["haber"], ["han"] = ["haber"], ["hay"] = ["haber"], ["haya"] = ["haber"],
        ["sepa"] = ["saber"], ["quepo"] = ["caber"], ["caigo"] = ["caer"], ["traigo"] = ["traer"], ["oigo"] = ["oír"], ["huyo"] = ["huir"]
    };

    /// <summary>Tänkbara infinitiv för en böjd verbform, mest sannolika först, utan dubbletter. Tom för former som inte liknar något verb.</summary>
    public static IEnumerable<string> Infinitives(string form)
    {
        var seen = new HashSet<string>(StringComparer.Ordinal) { form };
        foreach (var inf in Raw(form))
        {
            var fixedInf = inf;
            if (seen.Add(fixedInf)) yield return fixedInf;
            if (fixedInf.EndsWith("ir", StringComparison.Ordinal))
            {
                var accented = fixedInf[..^2] + "ír";
                if (seen.Add(accented)) yield return accented;
            }
        }
    }

    private static IEnumerable<string> Raw(string form)
    {
        if (form.Length < 2) yield break;

        if (Irregular.TryGetValue(form, out var direct))
            foreach (var d in direct) yield return d;

        // Futurum och konditionalis med oregelbunden stam: tendrás -> tener.
        foreach (var e in FutureEndings)
            if (form.EndsWith(e, StringComparison.Ordinal) && FutureStems.TryGetValue(form[..^e.Length], out var fut)) yield return fut;

        // Preteritum med oregelbunden stam: dijiste -> decir, tuviera -> tener, condujo -> conducir.
        foreach (var e in IrregularPreteriteEndings)
        {
            if (!form.EndsWith(e, StringComparison.Ordinal) || form.Length - e.Length < 2) continue;
            var stem = form[..^e.Length];
            if (PreteriteStems.TryGetValue(stem, out var pre)) yield return pre;
            if (stem.EndsWith("duj", StringComparison.Ordinal)) yield return stem[..^3] + "ducir";
        }

        // Futurum och konditionalis är infinitiven + ändelse: terminaremos -> terminar, deberíamos -> deber.
        foreach (var e in FutureEndings)
        {
            if (!form.EndsWith(e, StringComparison.Ordinal) || form.Length - e.Length < 3) continue;
            var inf = form[..^e.Length];
            if (inf.EndsWith("ar", StringComparison.Ordinal) || inf.EndsWith("er", StringComparison.Ordinal) || inf.EndsWith("ir", StringComparison.Ordinal) || inf.EndsWith("ír", StringComparison.Ordinal)) yield return inf;
        }

        foreach (var (suffix, infinitives) in Endings)
        {
            if (!form.EndsWith(suffix, StringComparison.Ordinal) || form.Length - suffix.Length < 1) continue;
            var stem = form[..^suffix.Length];

            foreach (var s in StemVariants(SpanishText.StripAccents(stem), suffix))
                foreach (var ending in infinitives)
                    if (s.Length >= 1) yield return s + ending;
        }
    }

    /// <summary>Stamvarianter: stammen själv, stamväxlingar (ie -> e, ue -> o/u, i -> e, u -> o) och stavningsväxlingar (qu, gu, c, zc, j, g, y, ü).</summary>
    private static IEnumerable<string> StemVariants(string stem, string suffix)
    {
        var raw = new List<string> { stem };

        // Stavningsväxlingar före ändelser som börjar på e (och é) eller på a/o.
        if (stem.EndsWith("qu", StringComparison.Ordinal)) raw.Add(stem[..^2] + "c");
        if (stem.EndsWith("gu", StringComparison.Ordinal)) raw.Add(stem[..^1]);
        if (stem.EndsWith("gü", StringComparison.Ordinal) || stem.EndsWith("gu", StringComparison.Ordinal)) raw.Add(stem[..^2] + "gu");
        if (stem.EndsWith('c')) raw.Add(stem[..^1] + "z");
        if (stem.EndsWith("zc", StringComparison.Ordinal)) raw.Add(stem[..^2] + "c");
        if (stem.EndsWith('j')) { raw.Add(stem[..^1] + "g"); raw.Add(stem[..^1] + "c"); }
        if (stem.EndsWith("aig", StringComparison.Ordinal) || stem.EndsWith("oig", StringComparison.Ordinal) || stem.EndsWith("uig", StringComparison.Ordinal)) raw.Add(stem[..^2]);
        if (stem.EndsWith('g') && suffix.Length > 0 && suffix[0] is 'o' or 'a') { raw.Add(stem[..^1]); raw.Add(stem[..^1] + "c"); }
        if (stem.EndsWith('y') && stem.Length > 1) raw.Add(stem[..^1]);

        foreach (var r in raw)
        {
            yield return r;
            foreach (var changed in StemChanges(r)) yield return changed;
        }
    }

    private static readonly (string Suffix, string Infinitive)[] IrregularParticipleSuffixes =
    [
        ("uelto", "olver"), ("puesto", "poner"), ("hecho", "hacer"), ("dicho", "decir"), ("visto", "ver"), ("scrito", "scribir"), ("abierto", "abrir"),
        ("cubierto", "cubrir"), ("roto", "romper"), ("muerto", "morir"), ("impreso", "imprimir"), ("frito", "freír"), ("satisfecho", "satisfacer"), ("vuelto", "volver")
    ];

    /// <summary>Infinitiv av ett oregelbundet particip: devuelto -> devolver, puesto -> poner, escrita -> escribir.</summary>
    public static IEnumerable<string> IrregularParticiples(string form)
    {
        var w = form.EndsWith("os", StringComparison.Ordinal) || form.EndsWith("as", StringComparison.Ordinal) ? form[..^2] + "o"
            : form.EndsWith('a') ? form[..^1] + "o" : form;
        foreach (var (suffix, inf) in IrregularParticipleSuffixes)
            if (w.EndsWith(suffix, StringComparison.Ordinal)) yield return w[..^suffix.Length] + inf;
    }

    private static IEnumerable<string> StemChanges(string stem)
    {
        static string ReplaceLast(string s, string from, string to)
        {
            var i = s.LastIndexOf(from, StringComparison.Ordinal);
            return i < 0 ? s : string.Concat(s.AsSpan(0, i), to, s.AsSpan(i + from.Length));
        }
        if (stem.Contains("ie", StringComparison.Ordinal)) yield return ReplaceLast(stem, "ie", "e");
        if (stem.Contains("ue", StringComparison.Ordinal)) { yield return ReplaceLast(stem, "ue", "o"); yield return ReplaceLast(stem, "ue", "u"); }
        if (stem.Contains("hue", StringComparison.Ordinal)) yield return ReplaceLast(stem, "hue", "o");
        // pedir/sentir/dormir: pido -> pedir, sintió -> sentir, durmió -> dormir
        if (stem.Contains('i')) yield return ReplaceLast(stem, "i", "e");
        if (stem.Contains('u')) yield return ReplaceLast(stem, "u", "o");
    }
}
