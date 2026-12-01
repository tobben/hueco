using Cloze.Core.Conjugation;
using Xunit;

namespace Cloze.Tests.Core;

/// <summary>"Böj verbet" (E15-06, ADR 0017): verbtabellen ur Morph och rundans urval. Ingen databas.</summary>
public class ConjugationTests
{
    private const string Past3 = "Mood=Ind|Tense=Past|Person=3|Number=Sing";
    private const string Past1 = "Mood=Ind|Tense=Past|Person=1|Number=Sing";
    private const string Imp13 = "Mood=Ind|Tense=Imp|Person=1/3|Number=Sing";
    private const string Pres3 = "Mood=Ind|Tense=Pres|Person=3|Number=Sing";

    private static ObservedForm O(string lemma, string morph, string form, long sentence = 1, int rank = 10) => new(lemma, morph, form, sentence, rank);

    [Theory]
    [InlineData("Mood=Ind|Tense=Past|Person=3|Number=Sing", "preteritum", "3s")]
    [InlineData("Mood=Ind|Tense=Past|Person=2|Number=Plur", "preteritum", "2p")]
    [InlineData("Mood=Ind|Tense=Pres|Person=1|Number=Sing", "presens", "1s")]
    [InlineData("Mood=Ind|Tense=Fut|Person=1|Number=Sing", "futurum", "1s")]
    [InlineData("Mood=Cnd|Person=3|Number=Plur", "konditionalis", "3p")]
    [InlineData("Mood=Sub|Tense=Pres|Person=2|Number=Sing", "presens-konjunktiv", "2s")]
    public void Morph_gives_the_tense_and_person(string morph, string tense, string person)
    {
        var (t, p) = Tenses.FromMorph(morph)!.Value;
        Assert.Equal(tense, t);
        Assert.Equal([person], p);
    }

    [Fact]
    public void The_same_form_for_first_and_third_person_gives_both_persons()
    {
        var (t, p) = Tenses.FromMorph(Imp13)!.Value;
        Assert.Equal("imperfekt", t);
        Assert.Equal(["1s", "3s"], p);
    }

    [Fact]
    public void Participio_and_gerundio_have_no_person()
    {
        var part = Tenses.FromMorph("VerbForm=Part|Tense=Past")!.Value;
        Assert.Equal("participio", part.Tense);
        Assert.Equal(new string?[] { null }, part.Persons.ToArray());
        var ger = Tenses.FromMorph("VerbForm=Ger")!.Value;
        Assert.Equal("gerundio", ger.Tense);
        Assert.Equal(new string?[] { null }, ger.Persons.ToArray());
    }

    [Theory]
    [InlineData("Mood=Imp")]                                  // imperativ ingår inte
    [InlineData("VerbForm=Inf")]
    [InlineData("Mood=Ind|Tense=Past")]                       // person och tal saknas
    [InlineData("Mood=Ind|Tense=Past|Person=1/3|Number=Plur")]  // 1/3 finns bara i singular
    [InlineData("Mood=Ind|Tense=Past|Person=4|Number=Sing")]
    [InlineData("")]
    [InlineData(null)]
    public void Morph_that_is_not_a_trained_form_gives_nothing(string? morph) => Assert.Null(Tenses.FromMorph(morph));

    [Fact]
    public void A_form_seen_in_a_sentence_is_confirmed_and_two_sentences_with_the_same_form_count_once_each()
    {
        var bank = FormBank.Build([O("entrar", Past3, "entró", 1), O("entrar", Past3, "Entró", 2)]);   // versaler (meningsbörjan) normaliseras
        var f = Assert.Single(bank);
        Assert.Equal(("entrar", "preteritum", "3s", "entró", 2), (f.Lemma, f.Tense, f.Person, f.Form, f.Sentences));
        Assert.Equal("entrar|preteritum|3s", f.Id);
    }

    [Fact]
    public void A_form_for_first_and_third_person_confirms_both()
    {
        var bank = FormBank.Build([O("hablar", Imp13, "hablaba")]);
        Assert.Equal(["hablar|imperfekt|1s", "hablar|imperfekt|3s"], bank.Select(f => f.Id).ToArray());
        Assert.All(bank, f => Assert.Equal("hablaba", f.Form));
    }

    [Fact]
    public void Disagreeing_forms_for_one_combination_are_dropped_rather_than_guessed()
    {
        var bank = FormBank.Build([O("hablar", "Mood=Ind|Tense=Pres|Person=2|Number=Sing", "hablas", 1), O("hablar", "Mood=Ind|Tense=Pres|Person=2|Number=Sing", "hablás", 2),
            O("hablar", "Mood=Ind|Tense=Pres|Person=2|Number=Sing", "hablas", 3), O("hablar", Past1, "hablé", 4)]);
        Assert.Equal(["hablar|preteritum|1s"], bank.Select(f => f.Id).ToArray());
    }

    [Fact]
    public void Presens_needs_two_sentences_because_its_ending_check_is_weaker()
    {
        Assert.Empty(FormBank.Build([O("hablar", Pres3, "habla", 1)]));
        Assert.Single(FormBank.Build([O("hablar", Pres3, "habla", 1), O("hablar", Pres3, "habla", 2)]));
        Assert.Single(FormBank.Build([O("hablar", Pres3, "habla", 1), O("hablar", Pres3, "habla", 1), O("hablar", Pres3, "habla", 2)]));   // samma mening två gånger räknas en gång
        Assert.Single(FormBank.Build([O("hablar", Past3, "habló", 1)]));                          // övriga tempus räcker med en mening
    }

    [Theory]
    [InlineData("dame")]           // inte en infinitiv
    [InlineData("levantarse")]
    [InlineData("aa")]
    [InlineData("")]
    [InlineData("casa")]
    public void The_lemma_must_be_an_infinitive(string lemma) => Assert.Empty(FormBank.Build([O(lemma, Past3, "entró")]));

    [Fact]
    public void Verbs_with_an_accented_or_very_short_infinitive_are_accepted()
    {
        Assert.Single(FormBank.Build([O("ser", Past3, "fue")]));
        Assert.Single(FormBank.Build([O("ir", Past3, "fue")]));
        Assert.Single(FormBank.Build([O("dar", Past3, "dio")]));
        Assert.Single(FormBank.Build([O("oír", Past3, "oyó")]));
        Assert.Single(FormBank.Build([O("sonreír", Past3, "sonrió")]));
    }

    [Theory]
    [InlineData("dos palabras")]
    [InlineData("hab1é")]
    [InlineData("")]
    public void A_form_that_is_not_one_word_of_letters_is_left_out(string form) => Assert.Empty(FormBank.Build([O("hablar", Past1, form)]));

    [Fact]
    public void The_bank_is_ordered_by_frequency_then_tense_then_person()
    {
        var bank = FormBank.Build([
            O("viajar", Past1, "viajé", 1, rank: 900),
            O("ser", "Mood=Ind|Tense=Imp|Person=1/3|Number=Sing", "era", 2, rank: 3),
            O("ser", Past3, "fue", 3, rank: 3),
            O("ser", "Mood=Ind|Tense=Past|Person=2|Number=Sing", "fuiste", 4, rank: 3),
        ]);
        Assert.Equal(["ser|preteritum|2s", "ser|preteritum|3s", "ser|imperfekt|1s", "ser|imperfekt|3s", "viajar|preteritum|1s"], bank.Select(f => f.Id).ToArray());
    }

    // ---------------------------------------------------------------------------------------------------------------- rundan

    private static IReadOnlyList<ConfirmedForm> Verbs(int n, params string[] tenses) =>
        [.. Enumerable.Range(0, n).SelectMany(i => tenses.Select(t => new ConfirmedForm($"verbo{i:00}ar", t, Tenses.HasPerson(t) ? "3s" : null, $"f{i}{t}", 1, i + 1)))];

    private static List<string> Compose(IReadOnlyList<ConfirmedForm> bank, int size = 10, string? tense = null, string[]? weak = null, string[]? skip = null, string[]? retry = null) =>
        ConjugationRound.Compose(bank, size, tense, weak ?? [], (skip ?? []).ToHashSet(), retry ?? []).Select(f => f.Id).ToList();

    [Fact]
    public void A_round_takes_the_most_frequent_verbs_first_one_form_per_verb()
    {
        var round = Compose(Verbs(20, "preteritum"), 5);
        Assert.Equal(["verbo00ar|preteritum|3s", "verbo01ar|preteritum|3s", "verbo02ar|preteritum|3s", "verbo03ar|preteritum|3s", "verbo04ar|preteritum|3s"], round);
    }

    [Fact]
    public void Without_a_chosen_tense_the_round_rotates_through_the_tenses_in_the_default_order()
    {
        var round = ConjugationRound.Compose(Verbs(10, "futurum", "presens", "preteritum"), 6, null, [], new HashSet<string>(), []);
        Assert.Equal(["presens", "preteritum", "futurum", "presens", "preteritum", "futurum"], round.Select(f => f.Tense).ToArray());
        Assert.Equal(6, round.Select(f => f.Lemma).Distinct().Count());
    }

    [Fact]
    public void A_weak_tense_comes_first_and_counts_double()
    {
        var round = ConjugationRound.Compose(Verbs(10, "presens", "preteritum", "futurum"), 8, null, ["futurum"], new HashSet<string>(), []);
        Assert.Equal(4, round.Count(f => f.Tense == "futurum"));
        Assert.Equal("futurum", round[0].Tense);
        Assert.Equal(2, round.Count(f => f.Tense == "presens"));
        Assert.Equal(2, round.Count(f => f.Tense == "preteritum"));
    }

    [Fact]
    public void A_weak_tense_the_data_does_not_have_is_ignored()
    {
        var round = ConjugationRound.Compose(Verbs(10, "presens"), 5, null, ["futurum"], new HashSet<string>(), []);
        Assert.Equal(5, round.Count);
        Assert.All(round, f => Assert.Equal("presens", f.Tense));
    }

    [Fact]
    public void A_chosen_tense_gives_only_that_tense_even_when_another_is_weak()
    {
        var round = ConjugationRound.Compose(Verbs(10, "presens", "preteritum"), 5, "preteritum", ["presens"], new HashSet<string>(), []);
        Assert.All(round, f => Assert.Equal("preteritum", f.Tense));
    }

    [Fact]
    public void Recently_correct_items_come_last_and_a_round_is_filled_from_them_when_nothing_else_is_left()
    {
        var bank = Verbs(6, "preteritum");
        Assert.Equal(["verbo02ar|preteritum|3s", "verbo03ar|preteritum|3s", "verbo04ar|preteritum|3s", "verbo05ar|preteritum|3s", "verbo00ar|preteritum|3s"],
            Compose(bank, 5, skip: ["verbo00ar|preteritum|3s", "verbo01ar|preteritum|3s"]));
        // Allt nyligen rätt: rundan blir inte tom.
        Assert.Equal(6, Compose(bank, 10, skip: [.. bank.Select(f => f.Id)]).Count);
    }

    [Fact]
    public void Retries_come_first_at_most_half_the_round_and_unknown_ids_are_ignored()
    {
        var bank = Verbs(20, "preteritum");
        var retry = new[] { "verbo15ar|preteritum|3s", "finns|inte|3s", "verbo16ar|preteritum|3s", "verbo17ar|preteritum|3s", "verbo18ar|preteritum|3s", "verbo19ar|preteritum|3s", "verbo14ar|preteritum|3s" };
        var round = Compose(bank, 6, retry: retry);
        Assert.Equal(["verbo15ar|preteritum|3s", "verbo16ar|preteritum|3s", "verbo17ar|preteritum|3s"], round.Take(3).ToArray());
        Assert.Equal(6, round.Count);
        Assert.Equal(6, round.Distinct().Count());
    }

    [Fact]
    public void The_same_verb_is_repeated_only_when_nothing_else_is_left()
    {
        var bank = Verbs(2, "presens", "preteritum", "futurum");   // 2 verb, 6 kombinationer
        var round = ConjugationRound.Compose(bank, 5, null, [], new HashSet<string>(), []);
        Assert.Equal(5, round.Count);
        Assert.Equal(5, round.Select(f => f.Id).Distinct().Count());
        Assert.Equal(["verbo00ar", "verbo01ar"], round.Take(2).Select(f => f.Lemma).ToArray());   // först ett av varje
    }

    [Fact]
    public void A_round_is_never_larger_than_the_data_or_the_size_limits()
    {
        Assert.Equal(3, Compose(Verbs(3, "presens"), 10).Count);
        Assert.Empty(Compose([], 10));
        Assert.Equal(5, Compose(Verbs(30, "presens"), 1).Count);     // minst 5
        Assert.Equal(20, Compose(Verbs(30, "presens"), 500).Count);  // högst 20
    }

    [Fact]
    public void The_choice_is_deterministic_and_persons_vary_between_verbs()
    {
        var bank = FormBank.Build(Enumerable.Range(0, 30).SelectMany(i => Tenses.Persons.Select(p =>
            O($"v{(char)('a' + i / 26)}{(char)('a' + i % 26)}ar", $"Mood=Ind|Tense=Past|Person={p[0]}|Number={(p[1] == 's' ? "Sing" : "Plur")}", $"f{(char)('a' + i)}{(char)('a' + Tenses.PersonOrder(p))}é", i * 10 + Tenses.PersonOrder(p), rank: i + 1))));
        var a = Compose(bank, 20);
        Assert.Equal(a, Compose(bank, 20));
        Assert.True(a.Select(id => id.Split('|')[2]).Distinct().Count() >= 3, string.Join(" ", a));
    }

    [Theory]
    [InlineData(null, 0)]
    [InlineData("", 0)]
    [InlineData("a|b|1s,c|d|2s,,a|b|1s", 2)]
    public void Id_lists_are_parsed_without_empty_parts_or_duplicates(string? raw, int count) => Assert.Equal(count, ConjugationRound.ParseIds(raw, 10)!.Count);

    [Fact]
    public void Id_lists_that_are_too_long_are_refused()
    {
        Assert.Null(ConjugationRound.ParseIds(string.Join(',', Enumerable.Range(0, 11).Select(i => "a|b|" + i)), 10));
        Assert.Null(ConjugationRound.ParseIds(new string('x', ConjugationRound.MaxIdLength + 1), 10));
    }
}
