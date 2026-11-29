using Cloze.Core.Fsrs;
using Cloze.Core.Grading;
using Xunit;

namespace Cloze.Tests.Core;

public class MasteryTests
{
    [Theory]
    [InlineData(CardState.New, 0, 0)]
    [InlineData(CardState.Learning, 0.4, 0)]          // första svaret var fel: ännu inte "rätt en gång"
    [InlineData(CardState.Review, 3.17, 25)]
    [InlineData(CardState.Review, 6.99, 25)]
    [InlineData(CardState.Review, 7, 50)]
    [InlineData(CardState.Review, 20.9, 50)]
    [InlineData(CardState.Review, 21, 75)]
    [InlineData(CardState.Review, 59.9, 75)]
    [InlineData(CardState.Review, 60, 100)]
    [InlineData(CardState.Review, 400, 100)]
    [InlineData(CardState.Relearning, 2, 25)]          // glömd men tidigare känd: lägre nivå, inte noll
    public void Percent_follows_stability_thresholds(CardState state, double stability, int expected) =>
        Assert.Equal(expected, Mastery.Percent(state, stability));

    [Fact]
    public void Marking_a_card_as_known_gives_one_hundred_percent()
    {
        var known = new FsrsScheduler().MarkKnown(CardMemory.New, new DateTime(2026, 1, 1, 0, 0, 0, DateTimeKind.Utc));
        Assert.Equal(100, Mastery.Percent(known.Memory));
        Assert.True(Mastery.IsLearned(known.Memory.State, known.Memory.Stability));
    }

    [Fact]
    public void A_card_climbs_through_the_levels_with_repeated_correct_answers()
    {
        var s = new FsrsScheduler();
        var t = new DateTime(2026, 1, 1, 0, 0, 0, DateTimeKind.Utc);
        var r = s.Review(CardMemory.New, Rating.Good, t);
        var seen = new List<int> { Mastery.Percent(r.Memory) };
        for (var i = 0; i < 8; i++)
        {
            r = s.Review(r.Memory, Rating.Good, r.Due);
            seen.Add(Mastery.Percent(r.Memory));
        }
        Assert.Equal(25, seen[0]);
        Assert.Equal(100, seen[^1]);
        Assert.Equal(seen.OrderBy(x => x), seen);   // aldrig ner så länge man svarar rätt i tid
    }
}

public class ScoringTests
{
    [Theory]
    [InlineData(PlayMode.Choice, 25, 4)]
    [InlineData(PlayMode.Choice, 50, 8)]
    [InlineData(PlayMode.Choice, 75, 12)]
    [InlineData(PlayMode.Choice, 100, 16)]
    [InlineData(PlayMode.Type, 25, 8)]
    [InlineData(PlayMode.Type, 50, 16)]
    [InlineData(PlayMode.Type, 100, 32)]
    [InlineData(PlayMode.Listen, 25, 8)]
    public void Correct_answer_is_base_times_mastery_over_25(PlayMode mode, int mastery, int expected) =>
        Assert.Equal(expected, Scoring.Points(Verdict.Correct, mode, mastery, false, false));

    [Fact]
    public void Hint_and_early_review_each_halve_the_points_and_stack()
    {
        Assert.Equal(16, Scoring.Points(Verdict.Correct, PlayMode.Type, 50, false, false));
        Assert.Equal(8, Scoring.Points(Verdict.Correct, PlayMode.Type, 50, true, false));
        Assert.Equal(8, Scoring.Points(Verdict.Correct, PlayMode.Type, 50, false, true));
        Assert.Equal(4, Scoring.Points(Verdict.Correct, PlayMode.Type, 50, true, true));
    }

    [Theory]
    [InlineData(Verdict.Wrong)]
    [InlineData(Verdict.Shown)]
    [InlineData(Verdict.Almost)]
    public void Wrong_misspelled_or_shown_answers_score_zero(Verdict v) =>
        Assert.Equal(0, Scoring.Points(v, PlayMode.Type, 100, false, false));

    [Fact]
    public void Missing_accent_still_scores_because_it_counts_as_correct() =>
        Assert.Equal(8, Scoring.Points(Verdict.Accent, PlayMode.Type, 25, false, false));

    [Fact]
    public void A_correct_answer_never_scores_less_than_one_point() =>
        Assert.Equal(1, Scoring.Points(Verdict.Correct, PlayMode.Choice, 0, true, true));
}

public class PasswordPolicyTests
{
    [Theory]
    [InlineData("kort")]
    [InlineData("123456789")]                  // 9 tecken
    public void Too_short_is_rejected(string pw) => Assert.NotNull(Cloze.Api.Auth.Passwords.Validate(pw, 10));

    [Theory]
    [InlineData("1234567890")]
    [InlineData("0987654321")]
    [InlineData("abcdefghij")]
    [InlineData("aaaaaaaaaaaa")]
    [InlineData("ababababab")]
    [InlineData("Password123")]                // skiftläge spelar ingen roll
    [InlineData("QWERTYUIOP")]
    [InlineData("lösenord123")]
    [InlineData("Iloveyou123")]
    public void Common_repeated_and_sequential_passwords_are_rejected(string pw)
    {
        var error = Cloze.Api.Auth.Passwords.Validate(pw, 10);
        Assert.NotNull(error);
        Assert.Contains("vanligt", error);
    }

    [Theory]
    [InlineData("correct-horse-battery")]
    [InlineData("en-helt-ny-hemlighet-123")]
    [InlineData("Tvärs-över-skogen-7")]
    [InlineData("abcdefghij1")]                // inte en ren följd
    public void Reasonable_passwords_are_accepted(string pw) => Assert.Null(Cloze.Api.Auth.Passwords.Validate(pw, 10));

    [Fact]
    public void The_password_may_not_be_the_email_address_or_its_local_part()
    {
        Assert.NotNull(Cloze.Api.Auth.Passwords.Validate("tobias.andersson@example.se", 10, "tobias.andersson@example.se"));
        Assert.NotNull(Cloze.Api.Auth.Passwords.Validate("TOBIAS.ANDERSSON", 10, "tobias.andersson@example.se"));
        Assert.Null(Cloze.Api.Auth.Passwords.Validate("tobias.andersson-2026!", 10, "tobias.andersson@example.se"));   // bara en del: ok
    }

    [Fact]
    public void Absurdly_long_passwords_are_rejected() => Assert.NotNull(Cloze.Api.Auth.Passwords.Validate(new string('x', 201) + "1y", 10));
}
