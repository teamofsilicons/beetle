using System.Net;
using Beetle.Core;

namespace Beetle.Core.Tests;

/// <summary>The calls of a chat: where they go among its messages, how they are asked for, and one of them opened.</summary>
public class CallLogTests
{
    private static string Time(string at) => $"2026-12-31T{at}:00.000Z";
    private static J Raw(string id, string at, string how = "answered", string state = "ended") => J.Obj(("ringid", id), ("at", Time(at)), ("how", how), ("state", state), ("text", "Ana called you"), ("note", "4 min"), ("back", "Call back"));
    private static CallCard Call(string id, string at, string how = "answered", string state = "ended") => new(Raw(id, at, how, state));
    private static string Ids(IEnumerable<CallCard>? calls) => string.Join(' ', (calls ?? []).Select(c => c.RingId));

    [Fact]
    public void They_go_where_they_happened()
    {
        List<CallCard> calls = [Call("a", "09:00"), Call("b", "10:30"), Call("c", "10:31"), Call("d", "12:00")];
        var among = CallLog.Among(calls, [Time("10:00"), null, Time("11:00"), Time("11:30")]);
        Assert.Equal("a", Ids(among[0]));
        Assert.Equal("b c", Ids(among[2]));
        Assert.Equal("d", Ids(among[4]));                // after the last message
        Assert.Equal(3, among.Count);
        Assert.Equal(4, CallLog.Among(calls, [])[0].Count);   // a chat with calls only
        Assert.Empty(CallLog.Among([], [Time("10:00")]));
    }

    [Fact]
    public void What_Beetle_says_of_a_stretch_of_time_is_all_there_is_of_it()
    {
        List<CallCard> had = [Call("a", "09:00"), Call("b", "10:00"), Call("c", "11:00")];
        Assert.Equal("a x c", Ids(CallLog.With([Call("x", "10:30")], Time("09:30"), Time("11:00"), had)));
        Assert.Empty(CallLog.With([], "", null, had));
        var now = CallLog.With([Call("b", "10:00", "missed")], had);
        Assert.Equal("a b c", Ids(now));
        Assert.Equal("missed", now[1].How);
    }

    [Fact]
    public void The_card_offers_to_call_when_nobody_talked()
    {
        Assert.Equal("Call back", Call("a", "09:00", "missed").Offers);
        Assert.Equal("phone-x", Call("a", "09:00", "missed").Icon);
        Assert.Null(Call("a", "09:00").Offers);
        Assert.Null(Call("a", "09:00", "going").Offers);
        Assert.Equal("Ana called you, 4 min", Call("a", "09:00").Words);
        Assert.Equal(Call("a", "09:00", "missed"), new CallCard(Call("a", "09:00", "missed").Json));
    }

    private static readonly CallPast Past = new(J.Parse("""
        {"call":{"ringid":"r","at":"2026-12-31T10:00:00.000Z","text":"Ana called you","note":"25 min"},
         "people":[{"id":"c:ana","name":"Ana Ruiz","placed":true,"stays":[{"from":"2026-12-31T10:00:00.000Z","to":"2026-12-31T10:25:00.000Z"}]},{"id":"c:me","name":"Me Too","me":true,"stays":[],"note":"No answer"}],
         "recording":{"state":"archived","ms":1500000},"voicemail":null,
         "lines":[{"id":1,"ms":4000,"from":{"id":"c:ana","name":"Ana Ruiz"},"text":"Did you book the train?"},{"id":2,"ms":3845000,"from":{"id":"c:me","name":"Me Too","me":true},"text":"Yes, the early TRAIN, train 7."}]}
        """)!);

    [Fact]
    public void A_call_opened()
    {
        Assert.Equal(["Ana Ruiz", "You"], Past.People.Select(p => p.Name));
        Assert.StartsWith("Called · ", Past.People[0].Words);
        Assert.Contains(" – ", Past.People[0].Words);
        Assert.Equal("No answer", Past.People[1].Words);
        Assert.Equal("The recording is in Silicon Ring’s archive. Getting it back takes up to 12 hours.", Past.Recording!.Words);
        Assert.Null(new CallRecording("ready").Words);
        Assert.Null(Past.Voicemail);
        Assert.StartsWith("Ana called you\n", Past.Copied);
        Assert.EndsWith(" · 25 min\n\n[0:04] Ana Ruiz: Did you book the train?\n[1:04:05] Me Too: Yes, the early TRAIN, train 7.\n", Past.Copied);
        Assert.Equal("Call with Ana 2026-12-31", Past.File("Ana"));
    }

    [Fact]
    public void What_was_said_is_searched()
    {
        Assert.Equal(2, Past.Found("").Count);
        Assert.Equal(2, Past.Found("train").Count);
        Assert.Equal("You", Assert.Single(Past.Found("you early")).Name);
        Assert.Empty(Past.Found("plane"));
        Assert.Equal([("Yes, the early ", false), ("TRAIN", true), (", ", false), ("train", true), (" 7.", false)], CallPast.Marked(Past.Lines[1].Text, "train"));
        Assert.Equal([("Yes", false)], CallPast.Marked("Yes", ""));
    }

    [Fact]
    public void A_missed_call_is_the_last_line_of_its_chat()
    {
        Assert.True(new RailItem(J.Parse("""{"key":"c:1","unread":1,"last":{"text":"Missed call from Ana","at":"3","call":{"ringid":"r"}}}""")!).Last!.Call);
        Assert.False(new RailItem(J.Parse("""{"key":"c:1","last":{"text":"Hi","at":"3"}}""")!).Last!.Call);
    }

    private static J Message(string id, string at) => J.Obj(("id", id), ("role", "user"), ("text", "Hi"), ("at", Time(at)));

    [Fact]
    public void They_come_with_the_pages_of_the_messages_and_live()
    {
        using var t = new Temp();
        var b = new FakeBeetle();
        b.On("GET", "/api/chat/features", J.Obj(("dm", true), ("callLog", true)));
        b.On("GET", "/api/chats/1/chat", a => a.Path.Contains("before=") ? J.Obj(("entries", J.Arr(Message("m1", "08:00"))), ("older", J.Null)) : J.Obj(("entries", J.Arr(Message("m2", "10:00"))), ("older", "m2")));
        b.On("GET", "/api/chats/1/chat/draft", J.Obj(("draft", J.Null), ("version", "")));
        var tries = 0;
        b.On("GET", "/api/chats/1/calls", a => tries++ == 0 ? (object)FakeBeetle.Wrong(502, "ring_error", "Silicon Ring is away.")
            : J.Obj(("calls", a.Path.Contains("until=") ? J.Arr(Raw("old", "07:00"), Raw("mid", "09:00", "missed")) : J.Arr(Raw("new", "11:00")))));
        var hub = Make.Hub(t, b);
        ChatCalls.Patience = TimeSpan.FromMilliseconds(20);
        Pump.Run(async () =>
        {
            hub.Prefs["features"] = J.Obj(("callLog", true));
            hub.Repo.Restore();
            var c = hub.Chats.Of("c:1");
            c.Start();
            // The messages show without them, and a Ring that is away only means they come later.
            await Until.True(() => c.Entries.Count == 1);
            await Until.True(() => Ids(c.Calls.Shown) == "new");
            Assert.Contains("since=" + Time("10:00").Enc(), b.Heard.Last(a => a.Path.Contains("/calls")).Path);
            await c.LoadOlder();
            await Until.True(() => Ids(c.Calls.Shown) == "old mid new");
            Assert.Contains("since=&until=" + Time("10:00").Enc(), b.Heard.Last(a => a.Path.Contains("/calls")).Path);
            c.Calls.Told(Raw("live", "12:00", "going", "active"));
            Assert.Equal("old mid new live", Ids(c.Calls.Shown));
            c.Calls.Told(Raw("live", "12:00"));
            Assert.True(c.Calls.Shown[^1].Over);
            c.Stop();
            Assert.Equal("old mid new live", Ids(hub.Drafts.Calls("c:1")));
        });
    }
}
