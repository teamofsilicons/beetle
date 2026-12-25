using Beetle.Core;
using Beetle.Core.Computer;

namespace Beetle.Core.Tests;

public class ComposedRulesTests
{
    private static readonly DateTimeOffset Noon = new(2026, 12, 25, 12, 0, 0, TimeSpan.Zero);
    private static J W(string json) => J.Parse(json)!;
    private static J Rule(string when) => J.Obj(("id", "ru1"), ("when", W(when)));

    [Theory]
    [InlineData("""{"kind":"between","from":"22:00","to":"24:00","tz":"UTC"}""", 23, true)]
    [InlineData("""{"kind":"between","from":"22:00","to":"06:00","tz":"UTC"}""", 5, true)]
    [InlineData("""{"kind":"between","from":"22:00","to":"06:00","tz":"UTC"}""", 6, false)]
    [InlineData("""{"kind":"battery","above":0.2,"below":0.5}""", 1, true)]
    [InlineData("""{"kind":"battery","above":0.5}""", 1, false)]
    [InlineData("""{"kind":"signal","name":"dark","is":true}""", 1, true)]
    [InlineData("""{"kind":"signal","name":"idle_s","above":60,"below":600}""", 1, false)]
    [InlineData("""{"kind":"app","name":"Blender","installed":false}""", 1, true)]
    [InlineData("""{"not":{"any":[{"kind":"charging","on":true},{"kind":"app","name":"Blender","installed":true}]}}""", 1, true)]
    public void One_condition_or_several(string when, int hour, bool so)
    {
        var signals = W("""{"battery":0.3,"charging":false,"dark":true,"idle_s":900,"apps":["Word"]}""");
        Assert.Equal(so, Rules.Is(W(when), signals, new DateTimeOffset(2026, 12, 25, hour, 0, 0, TimeSpan.Zero)));
        Assert.Null(Rules.CannotTell(W(when)));
    }

    [Fact]
    public void What_a_PC_cannot_tell_is_never_guessed()
    {
        var w = W("""{"all":[{"kind":"near","what":"cafe"},{"kind":"charging","on":true}]}""");
        Assert.Equal("where they are", Rules.CannotTell(w));
        Assert.Null(Rules.Is(w, W("""{"charging":true}"""), Noon));
        // Unless the rest already says no.
        Assert.False(Rules.Is(w, W("""{"charging":false}"""), Noon));
    }

    [Fact]
    public void It_fires_as_it_begins_and_then_keeps_quiet_as_long_as_asked()
    {
        var rules = new Rules();
        var r = Rule("""{"all":[{"kind":"charging","on":true},{"kind":"battery","below":0.5}],"again":30}""");
        J S(bool on) => J.Obj(("charging", on), ("battery", 0.3));
        Assert.Empty(rules.Look([r], S(false), Noon));
        Assert.Equal("began", Assert.Single(rules.Look([r], S(true), Noon.AddMinutes(1))).Event.S("event"));
        Assert.Empty(rules.Look([r], S(true), Noon.AddMinutes(2)));
        Assert.Empty(rules.Look([r], S(false), Noon.AddMinutes(3)));
        Assert.Empty(rules.Look([r], S(true), Noon.AddMinutes(4)));
        Assert.Empty(rules.Look([r], S(false), Noon.AddMinutes(40)));
        Assert.Single(rules.Look([r], S(true), Noon.AddMinutes(41)));
    }
}
