namespace Beetle.Core.Tests;

public class MakingTests
{
    /// <summary>A Beetle whose work goes on whoever waits for it, on a clock of its own. Its line can be cut, and it can take as long as a sleeping Home does.</summary>
    private sealed class SlowBeetle
    {
        public double Clock, Makes = 60, Deploys = 90;
        /// <summary>A Beetle from before asking twice joined what runs: it says "busy", or that the name is taken.</summary>
        public bool Older;
        /// <summary>From when to when nothing gets through, and how long a proxy on the way waits for an answer.</summary>
        public (double From, double To)? Gone;
        public double Proxy = double.PositiveInfinity;
        public int Made, Deployed;
        public List<string> Heard { get; } = [];
        private double? _making, _deploying;                     // when each is done

        private void Answer(double done, int seconds)
        {
            var limit = Clock + Math.Min(seconds, Proxy);
            if (Gone is { } g && g.From <= done && Clock <= g.To) { Clock = Math.Max(Clock, g.From); throw ApiError.Unreachable(); }
            if (done > limit) { Clock = limit; throw Proxy < seconds ? new ApiError(504, "http_504", "Beetle answered 504.") : ApiError.Unreachable(); }
            Clock = Math.Max(Clock, done);
        }

        public async Task<J> Ask(string method, string path, J? body, int seconds)
        {
            await Task.Yield();
            Heard.Add($"{method} {path}");
            var busy = new ApiError(409, "busy", "It is already being deployed.");
            if (method == "GET")
            {
                Answer(Clock, seconds);
                return _making is { } done && Clock >= done ? Silicon : throw new ApiError(404, "not_found", "No silicon.");
            }
            if (Gone is { } g && Clock >= g.From && Clock <= g.To) throw ApiError.Unreachable();
            if (path == "/api/silicons")
            {
                if (Older && _making is { } there) { Answer(Clock, seconds); throw Clock < there ? busy : new ApiError(409, "exists", "si:scout already exists here."); }
                if (_making is null) { _making = Clock + Makes; Made++; }
                Answer(_making.Value, seconds);
                return Silicon;
            }
            if (Older && Clock < _deploying) { Answer(Clock, seconds); throw busy; }
            if (_deploying is null || Clock >= _deploying) { _deploying = Clock + Deploys; Deployed++; }
            Answer(_deploying.Value, seconds);
            return J.Obj(("ok", true), ("silicon", Silicon));
        }

        public J Silicon => J.Obj(("handle", "scout"), ("role", "custodian"), ("stage", Clock >= _deploying ? "deployed" : "setup"), ("deployedAt", Clock >= _deploying ? "then" : null));
        public Making App(Action<string>? said = null) => new(Ask, said, s => { Clock += s; return Task.CompletedTask; }, () => Clock);
    }

    private static readonly J Form = J.Obj(("handle", "scout"));

    /// <summary>What people met: a Home that had been asleep took longer than the app waited for an ordinary answer.</summary>
    [Fact]
    public async Task An_account_that_takes_longer_than_an_ordinary_answer_is_waited_for()
    {
        var b = new SlowBeetle { Makes = 70 };
        var m = b.App();
        Assert.Equal("setup", (await m.Account("scout", Form)).S("stage"));
        Assert.True((await m.Deploy("scout", null)).B("ok"));
        Assert.Equal(["POST /api/silicons", "POST /api/silicons/scout/deploy"], b.Heard);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task A_line_that_drops_is_picked_up_again(bool older)
    {
        var words = new List<string>();
        var b = new SlowBeetle { Older = older, Gone = (10, 22) };
        var m = b.App(words.Add);
        await m.Account("scout", Form);
        Assert.Equal(Making.Trying, words[0]);
        Assert.Equal("", words[^1]);
        b.Gone = (b.Clock + 6, b.Clock + 25);
        var r = await m.Deploy("scout", null);
        Assert.Equal("deployed", r["silicon"].S("stage"));
        Assert.Equal((1, 1), (b.Made, b.Deployed));
    }

    [Fact]
    public async Task A_proxy_that_stops_waiting_is_no_failure()
    {
        var b = new SlowBeetle { Proxy = 30, Older = true };
        var m = b.App();
        await m.Account("scout", Form);
        await m.Deploy("scout", null);
        Assert.Equal((1, 1), (b.Made, b.Deployed));
    }

    [Fact]
    public async Task Giving_up_says_so_and_trying_again_goes_on_from_there()
    {
        var b = new SlowBeetle { Older = true, Gone = (10, 200) };
        var words = new List<string>();
        var m = b.App(words.Add);
        var e = await Assert.ThrowsAsync<ApiError>(() => m.Account("scout", Form));
        Assert.True(Making.Unfinished(e));
        Assert.Equal("Can’t reach Beetle right now. Check your connection, then try again. It goes on from where it stopped.", e.Saying);
        Assert.InRange(b.Clock, 60, 90);
        Assert.Equal("", words[^1]);
        b.Clock = 300;
        Assert.Equal("scout", (await m.Account("scout", Form)).S("handle"));
        Assert.Equal(1, b.Made);
    }

    /// <summary>What Beetle refuses is said at once, and asked again only by who reads it.</summary>
    [Fact]
    public async Task A_refusal_is_not_asked_again()
    {
        var asked = 0;
        var m = new Making((_, _, _, _) => { asked++; throw new ApiError(502, "accounts_unreachable", "Silicon Accounts can’t be reached."); }, wait: _ => Task.CompletedTask);
        Assert.False(Making.Unfinished(await Assert.ThrowsAsync<ApiError>(() => m.Account("scout", Form))));
        Assert.Equal(1, asked);
    }

    /// <summary>One deployed before is done only once it was deployed again.</summary>
    [Fact]
    public async Task An_earlier_deploy_is_not_taken_for_this_one()
    {
        var (clock, asked) = (0.0, 0);
        var m = new Making((method, _, _, _) =>
        {
            if (method == "GET") return Task.FromResult(J.Obj(("stage", "deployed"), ("deployedAt", clock < 20 ? "before" : "now")));
            throw ++asked == 1 ? ApiError.Unreachable() : new ApiError(409, "busy", "It is already being deployed.");
        }, wait: s => { clock += s; return Task.CompletedTask; }, now: () => clock);
        Assert.Equal("now", (await m.Deploy("scout", "before"))["silicon"].S("deployedAt"));
        Assert.True(clock >= 20);
    }
}
