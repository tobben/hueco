using Cloze.Api.Services;
using Xunit;

namespace Cloze.Tests.Api;

/// <summary>
/// Stale-while-revalidate i <see cref="WordLists"/> (R2): vid utgången TTL väntar ingen på omladdningen, bara EN uppdatering går i bakgrunden,
/// ett fel behåller den gamla listan och Invalidate ger fortfarande en färsk läsning. Alla med en styrd klocka och en styrd källa.
/// </summary>
public class WordListsRefreshTests
{
    private sealed class Harness
    {
        public FakeClock Clock { get; } = new(new DateTimeOffset(2026, 12, 1, 8, 0, 0, TimeSpan.Zero));
        public int Loads;
        public List<string> Forms { get; set; } = ["perro"];
        public TaskCompletionSource? Gate;      // satt = laddningen väntar på den
        public bool Fail;
        public WordLists Lists { get; }

        public Harness()
        {
            Lists = new WordLists(null!, Clock)
            {
                FormSource = async (_, ct) =>
                {
                    Interlocked.Increment(ref Loads);
                    var g = Gate;
                    var snapshot = Forms.ToList();     // läser vid start: en gammal läsning ser gamla data
                    if (g is not null) await g.Task.WaitAsync(ct);
                    if (Fail) throw new InvalidOperationException("databasen nere");
                    return snapshot;
                },
            };
        }

        /// <summary>Väntar tills bakgrundsuppdateringen faktiskt har börjat läsa (den startas på trådpoolen).</summary>
        public async Task WaitLoads(int n)
        {
            var until = DateTime.UtcNow.AddSeconds(10);
            while (Volatile.Read(ref Loads) < n && DateTime.UtcNow < until) await Task.Delay(5);
            Assert.True(Volatile.Read(ref Loads) >= n);
        }

        public async Task<bool> Has(string w) => (await Lists.GetAsync(1, CancellationToken.None)).Contains(w);
    }

    [Fact]
    public async Task Within_the_ttl_the_list_is_loaded_once()
    {
        var h = new Harness();
        Assert.True(await h.Has("perro"));
        h.Clock.Advance(WordLists.Ttl - TimeSpan.FromSeconds(1));
        Assert.True(await h.Has("perro"));
        await h.Lists.WhenIdleAsync();
        Assert.Equal(1, h.Loads);
    }

    [Fact]
    public async Task After_the_ttl_the_old_list_is_served_at_once_while_exactly_one_refresh_runs_and_the_new_list_follows()
    {
        var h = new Harness();
        Assert.True(await h.Has("perro"));
        h.Forms = ["perro", "gato"];
        h.Gate = new(TaskCreationOptions.RunContinuationsAsynchronously);
        h.Clock.Advance(WordLists.Ttl + TimeSpan.FromSeconds(1));

        // Laddningen hänger: anropen ska ändå svara direkt med den gamla listan.
        for (var i = 0; i < 20; i++)
        {
            Assert.True(await h.Has("perro").WaitAsync(TimeSpan.FromSeconds(5)));
            Assert.False(await h.Has("gato"));
        }
        await h.WaitLoads(2);
        Assert.Equal(2, h.Loads);            // den första + EN uppdatering, trots 40 anrop under tiden

        h.Gate.SetResult();
        await h.Lists.WhenIdleAsync();
        Assert.True(await h.Has("gato"));
        Assert.Equal(2, h.Loads);
        // Ny TTL räknas från uppdateringen.
        h.Clock.Advance(WordLists.Ttl - TimeSpan.FromSeconds(1));
        Assert.True(await h.Has("gato"));
        await h.Lists.WhenIdleAsync();
        Assert.Equal(2, h.Loads);
    }

    [Fact]
    public async Task A_failed_refresh_keeps_the_old_list_and_retries_only_after_the_retry_delay()
    {
        var h = new Harness();
        Assert.True(await h.Has("perro"));
        h.Forms = ["gato"];
        h.Fail = true;
        h.Clock.Advance(WordLists.Ttl + TimeSpan.FromSeconds(1));

        Assert.True(await h.Has("perro"));          // startar uppdateringen som misslyckas
        await h.Lists.WhenIdleAsync();
        Assert.Equal(2, h.Loads);
        for (var i = 0; i < 5; i++) Assert.True(await h.Has("perro"));
        await h.Lists.WhenIdleAsync();
        Assert.Equal(2, h.Loads);                   // inget nytt försök inom RetryDelay

        h.Clock.Advance(WordLists.RetryDelay + TimeSpan.FromSeconds(1));
        h.Fail = false;
        Assert.True(await h.Has("perro"));          // gammal lista, men ett nytt försök startar
        await h.Lists.WhenIdleAsync();
        Assert.Equal(3, h.Loads);
        Assert.True(await h.Has("gato"));
        Assert.False(await h.Has("perro"));
    }

    [Fact]
    public async Task Invalidate_gives_a_fresh_read_and_discards_a_refresh_that_started_before_it()
    {
        var h = new Harness();
        Assert.True(await h.Has("perro"));
        h.Gate = new(TaskCreationOptions.RunContinuationsAsynchronously);
        h.Clock.Advance(WordLists.Ttl + TimeSpan.FromSeconds(1));
        Assert.True(await h.Has("perro"));          // uppdatering startad (läser ["perro"])
        await h.WaitLoads(2);

        h.Forms = ["perro", "gato"];                // en import sker och cachen invalideras
        h.Lists.Invalidate();
        h.Gate.SetResult();
        await h.Lists.WhenIdleAsync();              // den gamla uppdateringen får inte skriva tillbaka sin föråldrade läsning
        Assert.True(await h.Has("gato"));
    }

    [Fact]
    public async Task A_cold_start_waits_for_the_load_and_a_failing_cold_load_throws()
    {
        var h = new Harness { Fail = true };
        await Assert.ThrowsAsync<InvalidOperationException>(() => h.Has("perro"));
        h.Fail = false;
        Assert.True(await h.Has("perro"));
    }

    [Fact]
    public async Task Confusables_follow_the_refreshed_list()
    {
        var h = new Harness { Forms = ["perro", "pero"] };
        Assert.Equal(["pero"], await h.Lists.ConfusablesAsync(1, "perro", CancellationToken.None));
        h.Forms = ["perro", "pero", "perra"];
        h.Clock.Advance(WordLists.Ttl + TimeSpan.FromSeconds(1));
        Assert.Equal(["pero"], await h.Lists.ConfusablesAsync(1, "perro", CancellationToken.None));   // gammal lista direkt
        await h.Lists.WhenIdleAsync();
        Assert.Equal(["pero", "perra"], (await h.Lists.ConfusablesAsync(1, "perro", CancellationToken.None)).OrderBy(x => x.Length));
    }
}
