using System.Text.RegularExpressions;
using Beetle.Core;
using Beetle.Core.Computer;

namespace Beetle.Core.Tests;

public class InterfaceTests
{
    // The three examples of docs/standard-interface.md, which the server's own tests run too.
    internal static List<J> Examples() => Regex.Matches(File.ReadAllText("fixtures/standard-interface.md"), "```json\n(.*?)\n```", RegexOptions.Singleline).Select(m => J.Parse(m.Groups[1].Value)!).Where(j => j.Has("panels")).ToList();

    [Fact]
    public void The_pages_own_examples_are_understood_whole()
    {
        var all = Examples();
        Assert.Equal(3, all.Count);
        foreach (var x in all)
        {
            var s = Standard.Read(x);
            Assert.Equal(x["actions"].Items.Count, s.Actions.Count);
            Assert.Equal(x["panels"].Items.Count, s.Panels.Count);
            var parts = s.Panels.SelectMany(p => p.Layout.Walk()).ToList();
            Assert.All(parts, n => Assert.True(n.IsKnown, n.Type));
            Assert.Equal(Regex.Matches(x.ToString(), "\"type\":").Count, parts.Count);
            Assert.Equal(x["theme"].Fields.Keys.Order(), s.Theme.Keys.Order());
            foreach (var (a, raw) in s.Actions.Zip(x["actions"].Items)) Assert.Equal((raw.S("id"), raw.S("label"), raw.S("icon"), raw.S("place"), raw.So("opens"), raw.B("tells")), (a.Id, a.Label, a.Icon, a.Place, a.Opens, a.Tells));
            foreach (var (p, raw) in s.Panels.Zip(x["panels"].Items)) Assert.Equal((raw.S("id"), raw.S("title"), raw.So("icon"), raw.S("place")), (p.Id, p.Title, p.Icon, p.Place));
        }
        var trip = Standard.Read(all[0]);
        Assert.Equal(("violet", true, "trip"), (trip.Theme["accent"], trip.Hides("model"), trip.At("header").Single().Opens));
    }

    [Fact]
    public void Every_part_the_page_names_is_one_this_app_draws()
    {
        var page = File.ReadAllText("fixtures/standard-interface.md");
        var tables = page[page.IndexOf("### `layout`", StringComparison.Ordinal)..page.IndexOf("**Values.**", StringComparison.Ordinal)];
        var named = Regex.Matches(tables, @"^\| ((?:`\w+` ?)+)\|", RegexOptions.Multiline).SelectMany(m => Regex.Matches(m.Groups[1].Value, @"\w+")).Select(m => m.Value).Where(w => w != "type").ToList();
        Assert.Equal(named.Order(), Node.Known.Order());
    }

    [Fact]
    public void What_is_only_for_phones_or_unknown_is_left_out()
    {
        var s = Standard.Read(J.Parse("""
            {"theme":{"accent":"nonsense","bg":"#112233"},"actions":[{"id":"a","label":"A","tells":true,"on":"mobile"},{"id":"b","label":"B","opens":"nowhere"},{"id":"c","label":"C","place":"ceiling","tells":true},{"id":"d","label":"D","sends":"hi"}],
             "panels":[{"id":"p","title":"P","place":"wall","layout":{"type":"col"}},{"id":"q","title":"Q","place":"banner","layout":{"type":"hologram","children":[{"type":"text","text":"x"}]}}]}
            """)!);
        Assert.Equal(["bg"], s.Theme.Keys);
        Assert.Equal(["d"], s.Actions.Select(a => a.Id));
        Assert.Equal("q", s.Panels.Single().Id);
        Assert.Single(s.Panels[0].Layout.Children);
        Assert.True(Standard.Read(J.Null).IsEmpty);
    }

    private static void With(Func<Interface, FakeBeetle, Panel, Task> what)
    {
        using var t = new Temp();
        var b = new FakeBeetle();
        var hub = Make.Hub(t, b);
        b.On("GET", "/api/chats/x/custom", J.Obj(("version", 3), ("scope", "group"), ("readAt", 10), ("standard", Examples()[1]), ("storage", J.Obj(("todos", J.Arr(J.Obj(("id", "r1"), ("text", "Hall"), ("checked", false))))))));
        Pump.Run(async () =>
        {
            var i = new Interface(hub.Api, "/api/chats/x") { NameOf = id => id == "si:scout" ? "Scout" : null };
            await i.Load();
            await what(i, b, i.Now.Panel("todos")!);
        });
    }

    [Fact]
    public void A_silicon_that_does_not_hear_a_tap_yet_or_at_all_is_said() => With(async (i, b, p) =>
    {
        var said = new List<string>();
        i.Said += said.Add;
        b.On("POST", "/api/chats/x/custom/tap", _ => J.Obj(("ok", true), ("told", true), ("later", true), ("by", "si:scout")));
        await i.Tap(p, "any");
        b.On("POST", "/api/chats/x/custom/tap", _ => J.Obj(("ok", true), ("told", false), ("why", "Scout is off.")));
        await i.Tap(p, "any");
        b.On("POST", "/api/chats/x/custom/tap", _ => J.Obj(("ok", true), ("told", true), ("by", "si:scout")));
        await i.Tap(p, "any");
        Assert.Equal(["Scout is starting. It will hear this.", "Scout is off."], said);
    });

    [Fact]
    public void A_list_changes_at_once_and_then_as_Beetle_says() => With(async (i, b, p) =>
    {
        var list = p.Layout.Walk().First(n => n.Id == "week");
        Assert.Equal("Hall", i.Rows(list).Single().Text);
        J? sent = null;
        b.On("POST", "/api/chats/x/custom/tap", a => { sent = a.Body; return J.Obj(("ok", true), ("told", true), ("storage", J.Obj(("todos", J.Arr(J.Obj(("id", "r1"), ("text", "Hall")), J.Obj(("id", "z"), ("text", "Cake"), ("by", "c:ana")))))), ("marks", J.Obj(("todos", 12)))); });
        var doing = i.Add(p, list, " Cake ");
        Assert.Equal(["Hall", "Cake"], i.Rows(list).Select(r => r.Text));
        await doing;
        Assert.Equal(("todos", "week", "add", "Cake", 3), (sent!.S("panel"), sent.S("part"), sent.S("do"), sent.S("text"), sent.I("version")));
        Assert.Equal("c:ana", i.Rows(list)[1].By);
        // Older news than what is known is not taken.
        i.OnEvent(J.Obj(("type", "storage"), ("key", "todos"), ("value", J.Arr()), ("mark", 11)));
        Assert.Equal(2, i.Rows(list).Count);
        i.OnEvent(J.Obj(("type", "storage"), ("key", "todos"), ("value", J.Null), ("mark", 13)));
        Assert.Empty(i.Rows(list));
    });

    [Fact]
    public void A_new_version_is_read_at_once_and_one_that_is_the_same_is_the_same() => With(async (i, b, p) =>
    {
        // The rows were changed while the line was away, and the banner's words with them: all of it is said by itself.
        var next = Examples()[1];
        next = next.With("panels", J.Arr(next["panels"].Items.Select(x => x.S("id") == "launch" ? x.With("title", "Launch day") : x)));
        b.On("GET", "/api/chats/x/custom", J.Obj(("version", 4), ("scope", "group"), ("readAt", 20), ("standard", next), ("storage", J.Obj(("launch", "Launch is today")))));
        var (kept, changed) = (new List<string>(), 0);
        i.Kept += kept.Add;
        i.Changed += () => changed++;
        var launch = i.Now.Panel("launch");
        i.OnEvent(J.Obj(("type", "custom"), ("version", 4)));
        await Until.True(() => i.Version == 4);
        Assert.Equal((1, "Launch day"), (changed, i.Now.Panel("launch")!.Title));
        Assert.Equal(["launch", "todos"], kept.Order());
        Assert.NotEqual(launch, i.Now.Panel("launch"));
        Assert.Equal(p, i.Now.Panel("todos"));
        Assert.Equal("Launch is today", i.Text(i.Now.Panel("launch")!.Layout.Walk().First(n => n.Key == "launch")));
        // The same version again is no news.
        i.OnEvent(J.Obj(("type", "custom"), ("version", 4)));
        await Task.Delay(50);
        Assert.Equal(2, b.Heard.Count(a => a.Method == "GET"));
    });

    [Fact]
    public void A_tap_in_a_messages_menu_names_the_message_as_the_thread_does() => With(async (i, b, p) =>
    {
        b.On("POST", "/api/chats/x/custom/tap", J.Obj(("ok", true), ("told", true)));
        await i.Tap(new ChatAction(J.Obj(("id", "save"), ("label", "Save"), ("place", "message"), ("tells", true))), new Entry(J.Obj(("id", "dm-m1"), ("code", "m1"), ("role", "user"), ("text", "Hi"))));
        var sent = b.Heard.Last().Body;
        Assert.Equal(("save", "dm-m1", 3), (sent.S("action"), sent.S("message"), sent.I("version")));
        Assert.True(sent.S("id").Length >= 6);
    });

    [Fact]
    public void Going_back_while_the_other_version_is_still_on_its_way_ends_where_it_should() => With(async (i, b, p) =>
    {
        var slow = new TaskCompletionSource<J>();
        var n = 0;
        J At(int v) => J.Obj(("version", v), ("scope", "group"), ("readAt", 20), ("standard", Examples()[v == 3 ? 1 : 0]), ("storage", J.Obj()));
        b.On("GET", "/api/chats/x/custom", _ => ++n == 1 ? slow.Task : At(3));
        i.OnEvent(J.Obj(("type", "custom"), ("version", 4)));
        i.OnEvent(J.Obj(("type", "custom"), ("version", 3)));       // back to the one that is here
        await Until.True(() => n == 2);
        slow.SetResult(At(4));
        await Task.Delay(50);
        Assert.Equal((3, true), (i.Version, i.Now.Panel("todos") is not null));
    });

    [Fact]
    public void Values_and_rows_of_the_wrong_kind_count_as_missing() => With((i, b, p) =>
    {
        J N(string json) => J.Parse(json)!;
        void Has(string key, string json) => i.OnEvent(J.Obj(("type", "storage"), ("key", key), ("value", N(json)), ("mark", 50)));
        Has("t", "true"); Has("c", "[1,\"two\"]"); Has("g", "\"99\""); Has("p", "\"0.9\""); Has("k", "\"yes\"");
        Has("r", """["Milk",{"text":" "},{"id":"no spaces","text":"Eggs"},{"id":"ok-1","text":"Tea"},{"id":"x"}]""");
        Assert.Equal("Said", i.Text(new(N("""{"type":"text","key":"t","text":"Said"}"""))));
        Assert.Equal([3, 5], i.Values(new(N("""{"type":"chart","key":"c","values":[3,5]}"""))));
        Assert.Equal("15", i.Chosen(new(N("""{"type":"select","key":"g","value":"15","options":[{"value":"15"},{"value":"10"}]}"""))));
        Assert.Equal(0.4, i.Progress(new(N("""{"type":"progress","key":"p","value":0.4}"""))));
        Assert.True(i.On(new(N("""{"type":"toggle","key":"k","checked":true}"""))));
        // The ids Beetle itself gives those without one, so that a tick lands on the row that was meant.
        Assert.Equal([("r1", "Milk"), ("r2", "Eggs"), ("ok-1", "Tea")], i.Rows(new(N("""{"type":"list","key":"r"}"""))).Select(r => (r.Id, r.Text)));
        return Task.CompletedTask;
    });

    [Fact]
    public void What_did_not_work_is_put_back() => With(async (i, b, p) =>
    {
        var list = p.Layout.Walk().First(n => n.Id == "week");
        string? said = null;
        i.Said += s => said = s;
        b.On("POST", "/api/chats/x/custom/tap", _ => FakeBeetle.Wrong(400, "bad", "That list is full."));
        await i.Remove(p, list, i.Rows(list)[0]);
        Assert.Equal(("That list is full.", 1), (said, i.Rows(list).Count));
    });

    [Fact]
    public void Words_on_a_colour_can_be_read()
    {
        Assert.Equal(0xffffff, Tones.On(0x0562ef));
        Assert.Equal(0x1b1b1b, Tones.On(0xffee00));
        Assert.Null(Tones.Fill("#12"));
    }

    [Fact]
    public void A_widget_becomes_a_card_of_only_known_parts()
    {
        var w = J.Parse("""{"title":"Bus *42*","note":"Park Rd","icon":"bus","tone":"green","value":"7 min","label":"next bus","progress":0.5,"rows":[{"id":"a","text":"Milk","check":true},{"id":"b","text":"Eggs","detail":"12"}],"buttons":[{"id":"go","label":"Leaving"}],"link":"https://x.test"}""")!;
        foreach (var size in new[] { "small", "medium", "large" })
        {
            var card = WidgetLook.Card(w, size);
            Assert.Equal("AdaptiveCard", card.Type);
            Assert.Contains("7 min", card.ToString());
            Assert.Contains(@"Bus \\*42\\*", card.ToString());
            var types = Regex.Matches(card.ToString(), "\"type\":\"([^\"]+)\"").Select(m => m.Groups[1].Value).Distinct();
            Assert.Subset(new HashSet<string> { "AdaptiveCard", "Container", "ColumnSet", "Column", "TextBlock", "Image", "ActionSet", "Action.Execute", "Action.OpenUrl" }, types.ToHashSet());
        }
        Assert.Contains("\"verb\":\"tick\"", WidgetLook.Card(w, "large").ToString());
    }
}

public class RuleTests
{
    private static readonly DateTimeOffset Friday = new(2026, 12, 25, 9, 30, 10, TimeSpan.Zero);
    private static J W(string json) => J.Parse(json)!;
    private static readonly J Sig = W("""{"battery":0.18,"charging":false,"wifi":"Home","apps":["Spotify"],"dark":true,"idle_s":400}""");

    [Theory]
    [InlineData("""{"kind":"time","time":"09:30","days":["fri"],"tz":"UTC"}""", true)]
    [InlineData("""{"kind":"time","time":"15:00","tz":"Asia/Kolkata"}""", true)]
    [InlineData("""{"kind":"time","time":"09:30","days":["mon"],"tz":"UTC"}""", false)]
    [InlineData("""{"kind":"between","from":"22:00","to":"10:00","days":["thu"],"tz":"UTC"}""", true)]
    [InlineData("""{"kind":"between","from":"22:00","to":"10:00","days":["fri"],"tz":"UTC"}""", false)]
    [InlineData("""{"kind":"battery","below":20}""", true)]
    [InlineData("""{"kind":"battery","above":20}""", false)]
    [InlineData("""{"kind":"battery","below":10}""", false)]
    [InlineData("""{"kind":"battery","below":0.2}""", true)]
    [InlineData("""{"kind":"battery","above":10,"below":20}""", true)]
    [InlineData("""{"kind":"charging","on":true}""", false)]
    [InlineData("""{"kind":"app","name":"spotify","installed":true}""", true)]
    [InlineData("""{"kind":"app","name":"Steam","installed":false}""", true)]
    [InlineData("""{"kind":"signal","name":"idle_s","above":300}""", true)]
    [InlineData("""{"kind":"signal","name":"dark","is":true}""", true)]
    [InlineData("""{"kind":"wifi","network":"home","event":"connect"}""", true)]
    [InlineData("""{"kind":"place","place":"home","event":"enter"}""", null)]
    [InlineData("""{"all":[{"kind":"battery","below":20},{"not":{"kind":"charging","on":true}}]}""", true)]
    [InlineData("""{"any":[{"kind":"battery","above":90},{"kind":"wifi","network":"Work"}]}""", false)]
    [InlineData("""{"all":[{"kind":"battery","above":90},{"kind":"place","place":"x"}]}""", false)]
    [InlineData("""{"any":[{"kind":"battery","below":20},{"kind":"place","place":"x"}]}""", true)]
    public void A_condition_is_so_or_not(string when, bool? so) => Assert.Equal(so, Rules.Is(W(when), Sig, Friday));

    [Fact]
    public void A_rule_fires_when_it_starts_to_be_so_and_once()
    {
        var r = new Rules();
        J[] rules = [W("""{"id":"b","when":{"kind":"battery","below":20}}"""), W("""{"id":"t","when":{"kind":"time","time":"09:30","tz":"UTC"}}"""), W("""{"id":"p","paused":true,"when":{"kind":"time","time":"09:30","tz":"UTC"}}""")];
        var first = r.Look(rules, Sig, Friday);
        Assert.Equal($"ru-t-{Friday.ToUnixTimeSeconds() / 60}", Assert.Single(first).Event.S("id"));      // low already when Beetle opened: no news
        Assert.Empty(r.Look(rules, Sig, Friday.AddSeconds(15)));
        Assert.Empty(r.Look(rules, Sig.With("battery", 0.5), Friday.AddMinutes(2)));
        Assert.Equal("b", Assert.Single(r.Look(rules, Sig, Friday.AddMinutes(3))).Rule.S("id"));
        Assert.Empty(r.Look(rules, Sig, Friday.AddMinutes(4)));
        Assert.Equal("t", Assert.Single(r.Look(rules, Sig, Friday.AddDays(1))).Rule.S("id"));
    }

    [Fact]
    public void Rules_are_told_in_plain_words() =>
        Assert.Equal("battery below 20%, and not charging, and between 09:00 and 18:00 on weekdays", Rules.InWords(W("""{"all":[{"kind":"battery","below":20},{"kind":"charging","on":false},{"kind":"between","from":"09:00","to":"18:00","days":["mon","tue","wed","thu","fri"]}]}""")));
}
