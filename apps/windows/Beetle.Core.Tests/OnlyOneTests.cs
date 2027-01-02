using System.Diagnostics;
using System.IO.Pipes;
using Beetle.Core;

namespace Beetle.Core.Tests;

/// <summary>A click on Beetle's button, whatever Beetle is doing at that moment.</summary>
public class OnlyOneTests
{
    /// <summary>A Beetle as a process of its own would be: its place belongs to its one thread, which ends with it.</summary>
    private sealed class One
    {
        public Became? Came;
        public readonly List<string[]> Took = [];
        public long After;
        public bool Sign;
        private readonly Thread _thread;
        private readonly TaskCompletionSource _up = new(TaskCreationOptions.RunContinuationsAsynchronously), _decided = new(TaskCreationOptions.RunContinuationsAsynchronously), _closes = new(TaskCreationOptions.RunContinuationsAsynchronously), _gone = new(TaskCreationOptions.RunContinuationsAsynchronously);

        /// <param name="starts">How long its window takes to come up.</param>
        /// <param name="ends">How long it is still there after its window was closed.</param>
        public One(string name, string[] words, int starts = 0, int ends = 0, int most = 10_000)
        {
            _thread = new Thread(() =>
            {
                var w = Stopwatch.StartNew();
                using var o = new OnlyOne(name);
                Came = o.Open(words, slow: () => Sign = true, soon: TimeSpan.FromMilliseconds(Soon), most: TimeSpan.FromMilliseconds(most));
                After = w.ElapsedMilliseconds;
                _decided.SetResult();
                if (Came != Became.Here) return;
                o.Listen(async got => { await _up.Task; lock (Took) Took.Add(got); return !_gone.Task.IsCompleted; });
                Thread.Sleep(starts);
                _up.SetResult();
                _closes.Task.Wait();
                o.Ends();
                Thread.Sleep(ends);
            }) { IsBackground = true };
            _thread.Start();
        }
        public One Up() { Assert.True(_up.Task.Wait(10_000), "Its window never came."); return this; }
        public One Decided() { Assert.True(_decided.Task.Wait(20_000), "It never came to anything."); return this; }
        public void Closes() => _closes.TrySetResult();
        public void Gone() { Closes(); Assert.True(_thread.Join(10_000)); }
    }

    /// <summary>After this many milliseconds a click says that Beetle is coming.</summary>
    private const int Soon = 200;
    private static string Name() => "beetle-test-" + Guid.NewGuid().ToString("N")[..12];

    [Fact]
    public void The_first_is_Beetle_and_the_next_click_reaches_its_window()
    {
        var name = Name();
        var a = new One(name, []).Up();
        Assert.Equal(Became.Here, a.Came);
        var b = new One(name, ["--chat", "c:ann"]).Decided();
        Assert.Equal(Became.There, b.Came);
        Assert.Equal(["--chat", "c:ann"], Assert.Single(a.Took));
        // How fast this machine is now is not what is tested: one of the clicks is quick, and a quick one shows no sign that it is coming.
        var all = new List<One> { b };
        for (var w = Stopwatch.StartNew(); all[^1].After >= Soon && w.ElapsedMilliseconds < 20_000;) all.Add(new One(name, ["--raise"]).Decided());
        Assert.True(all[^1].After < Soon, $"None of {all.Count} clicks was quick.");
        Assert.False(all[^1].Sign, "It was quick, so nothing had to say that it is coming.");
        Assert.All(all, x => Assert.Equal(Became.There, x.Came));
        a.Gone();
    }

    [Fact]
    public void It_can_be_reached_as_soon_as_it_listens()
    {
        for (var i = 0; i < 50; i++)
        {
            var name = Name();
            using var o = new OnlyOne(name);
            Assert.True(o.Take(TimeSpan.Zero));
            o.Listen(_ => Task.FromResult(true));
            using var p = new NamedPipeClientStream(".", name, PipeDirection.InOut, PipeOptions.CurrentUserOnly);
            // Once, without waiting for it: it throws when nobody is there.
            p.Connect(0);
        }
    }

    [Fact]
    public void A_click_while_Beetle_is_ending_opens_it_anew()
    {
        var name = Name();
        var a = new One(name, [], ends: 1500).Up();
        a.Closes();
        Thread.Sleep(50);
        var b = new One(name, []).Decided();
        Assert.Equal(Became.Here, b.Came);
        Assert.True(b.Sign, "More than a moment passed: they have to see that it is coming.");
        Assert.Empty(a.Took);
        Assert.InRange(b.After, 500, 4000);
        b.Up().Gone();
    }

    [Fact]
    public void And_so_does_one_of_several_while_the_others_reach_it()
    {
        var name = Name();
        var a = new One(name, [], ends: 1200).Up();
        a.Closes();
        Thread.Sleep(50);
        var more = Enumerable.Range(0, 4).Select(_ => new One(name, ["--raise"])).ToList();
        foreach (var m in more) m.Decided();
        var now = Assert.Single(more, m => m.Came == Became.Here);
        Assert.Equal(3, more.Count(m => m.Came == Became.There));
        Assert.Equal(3, now.Took.Count);
        now.Gone();
    }

    [Fact]
    public void Clicks_while_it_starts_wait_for_its_window_and_see_that_it_is_coming()
    {
        var name = Name();
        var a = new One(name, [], starts: 1000);
        a.Decided();
        var b = new One(name, ["--raise"]);
        var c = new One(name, ["--raise"]);
        b.Decided(); c.Decided();
        Assert.Equal([Became.There, Became.There], new[] { b.Came, c.Came });
        Assert.True(b.Sign && c.Sign);
        Assert.True(b.After > 500, "It left before there was a window.");
        Assert.Equal(2, a.Took.Count);
        a.Gone();
    }

    [Fact]
    public void One_that_never_answers_is_said_so_and_the_click_after_it_is_not_lost()
    {
        var name = Name();
        var a = new One(name, [], starts: 2500);
        a.Decided();
        var b = new One(name, ["--raise"], most: 700).Decided();
        Assert.Equal(Became.Nowhere, b.Came);
        var c = new One(name, ["--raise"]).Decided();
        Assert.Equal(Became.There, c.Came);
        a.Gone();
    }

    [Fact]
    public void A_failed_click_keeps_nobody_out()
    {
        var name = Name();
        // Someone still has the name open, as a click that was lost did for four seconds. Nobody is Beetle.
        using var stays = new OnlyOne(name);
        var b = new One(name, []).Decided();
        Assert.Equal(Became.Here, b.Came);
        b.Gone();
    }

    [Fact]
    public async Task One_from_before_that_only_says_its_words_is_heard()
    {
        var name = Name();
        var a = new One(name, []).Up();
        await using (var p = new NamedPipeClientStream(".", name, PipeDirection.Out, PipeOptions.CurrentUserOnly)) { p.Connect(2000); p.Write(J.Texts(["--raise"]).Utf8()); }
        for (var i = 0; i < 50 && a.Took.Count == 0; i++) await Task.Delay(50);
        Assert.Equal(["--raise"], Assert.Single(a.Took));
        a.Gone();
    }
}
