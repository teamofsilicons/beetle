using System.Net;
using Beetle.Core;

namespace Beetle.Core.Tests;

public class ChatTests
{
    private static J Message(string id, string role = "user", string text = "Hi", string at = "2026-12-25T10:00:00Z", string? nonce = null, string? code = null) =>
        J.Obj(("id", id), ("role", role), ("text", text), ("at", at), ("nonce", nonce), ("code", code ?? "MC-" + id));

    private static J History(J[] entries, string? older = null, J? live = null) => J.Obj(("entries", J.Arr(entries)), ("older", older), ("live", live ?? J.Null));

    /// <summary>A Beetle with one silicon, Scout, whose chat holds what <paramref name="entries"/> says.</summary>
    private static (Temp T, FakeBeetle B, Hub Hub) Scout(params J[] entries)
    {
        var t = new Temp();
        var b = new FakeBeetle();
        b.On("GET", "/api/silicons/scout/chat", History(entries));
        b.On("GET", "/api/silicons/scout/chat/draft", J.Obj(("draft", J.Null), ("version", "")));
        b.On("PUT", "/api/silicons/scout/chat/draft", a => J.Obj(("draft", a.Body["draft"]), ("version", "v" + a.Body.S("change")[..4])));
        return (t, b, Make.Hub(t, b));
    }

    /// <summary>A turn that Beetle's own restart cut off can be asked again in one press; one that couldn't start tells what happened. Neither once they went on.</summary>
    [Fact]
    public void A_failed_answer_can_be_asked_again()
    {
        J Bad(string cause, string? detail = null) => J.Obj(("id", "b1"), ("role", "silicon"), ("text", ""), ("at", "2026-12-25T10:01:00Z"), ("error", "Scout stopped before it was done."), ("cause", cause), ("detail", detail));
        var (t, b, hub) = Scout(Message("a1", text: "Count the boats"), Bad("stopped"));
        using (t)
        {
            b.On("POST", "/api/silicons/scout/chat", J.Obj(("ok", true)));
            Pump.Run(async () =>
            {
                var c = hub.Chats.Of("s:scout");
                await c.Load();
                Assert.Equal(("a1", null), (c.Failed?.Asked?.Id, c.Failed?.Turn.Detail));
                c.AskAgain();
                Assert.Null(c.Failed);
                await Until.True(() => Posts(b, "/api/silicons/scout/chat").Count == 1);
                Assert.Equal("Count the boats", Posts(b, "/api/silicons/scout/chat")[0].Body.S("text"));
            });
        }
        var (t2, _, other) = Scout(Message("a1"), Bad("start", "model not found"));
        using (t2) Pump.Run(async () =>
        {
            var c = other.Chats.Of("s:scout");
            await c.Load();
            Assert.Equal((null, "model not found"), (c.Failed?.Asked, c.Failed?.Turn.Detail));
            Assert.Equal("model not found", new Entry(c.Entries[^1].Json).Detail);
        });
    }

    private static List<FakeBeetle.Asked> Posts(FakeBeetle b, string path) => b.Heard.Where(a => a.Method == "POST" && a.Path.StartsWith(path, StringComparison.Ordinal)).ToList();

    [Fact]
    public void Files_taken_out_come_back_and_what_was_typed_stays()
    {
        var (t, b, hub) = Scout();
        using var _t = t;
        b.On("POST", "/api/silicons/scout/chat/upload*", a => J.Obj(("attachment", J.Obj(("kind", "file"), ("name", "a.txt"), ("url", "/f/1"), ("ref", "f1")))));
        var file = Path.Combine(t["beetle"], "a.txt");
        Directory.CreateDirectory(t["beetle"]);
        File.WriteAllText(file, "Hi");
        Pump.Run(async () =>
        {
            var c = hub.Chats.Of("s:scout");
            c.Start();
            await Until.True(() => !c.Loading);
            c.Typed("Look", 4);
            c.Attach(file);
            var all = c.DetachAll();
            Assert.Equal((0, 1, "Look"), (c.Attachments.Count, all.Count, c.Input));
            c.PutBack(all);
            c.PutBack(all);
            Assert.Equal("a.txt", Assert.Single(c.Attachments).Name);
            await Until.True(() => c.Attachments[0].Ref == "f1", "it was never sent up again");
            // The chat is closed with it half written: all of it is there when it is opened again.
            c.Stop();
            Assert.Equal(("Look", 1), (c.Input, c.Attachments.Count));
        });
    }

    [Fact]
    public void A_message_shows_at_once_and_arrives_once()
    {
        var (t, b, hub) = Scout();
        using var _t = t;
        var let = new TaskCompletionSource();
        b.On("POST", "/api/silicons/scout/chat", a => Slowly(a));
        async Task<J> Slowly(FakeBeetle.Asked a) { await let.Task; return Message("m1", text: a.Body.S("text"), nonce: a.Body.S("nonce")); }
        Pump.Run(async () =>
        {
            var c = hub.Chats.Of("s:scout");
            c.Start();
            await Until.True(() => !c.Loading);
            c.Typed("  Hello Scout ", 14);
            c.Send();
            Assert.Equal("Hello Scout", Assert.Single(c.Out).Text);
            Assert.Equal("", c.Input);
            let.SetResult();
            await Until.True(() => c.Out.Count == 0 && c.Entries.Count == 1);
            // The feed says it too, and it is still the one message.
            c.OnEvent(J.Obj(("type", "message"), ("entry", Message("m1", text: "Hello Scout"))));
            Assert.Equal("Hello Scout", Assert.Single(c.Entries).Text);
            Assert.Single(Posts(b, "/api/silicons/scout/chat?"));
            Assert.Contains("account=c%3Aana", Posts(b, "/api/silicons/scout/chat?")[0].Path);
            c.Stop();
        });
    }

    /// <summary>Letter by letter, as the box tells of it.</summary>
    private static void Type(Beetle.Core.Chat c, string letters) { foreach (var l in letters) c.Typed(c.Input[..c.Caret] + l + c.Input[c.Caret..], c.Caret + 1); }

    [Fact]
    public void Smile_between_colons_is_an_emoji_and_half_of_it_lists_them()
    {
        var (t, b, hub) = Scout();
        using var _t = t;
        b.On("GET", "/api/emoji/custom", J.Obj(("items", J.Arr(J.Obj(("name", "smirk"), ("image", "https://dm.test/smirk.png")), J.Obj(("name", "old"), ("image", "http://dm.test/old.png"))))));
        Pump.Run(async () =>
        {
            var c = hub.Chats.Of("s:scout");
            Type(c, "Hi :smil");
            Assert.All(c.Suggestions, s => Assert.Equal("emoji", s.Kind));
            Assert.Contains(c.Suggestions, s => s is { Id: "😄", Title: ":smile:" });
            Type(c, "e:");
            Assert.Equal(("Hi 😄", 5), (c.Input, c.Caret));
            Assert.Empty(c.Suggestions);
            // Undone, the name is there again and stays.
            c.Typed("Hi :smile:", 10);
            Assert.Equal("Hi :smile:", c.Input);
            // Pasted, or gone back to, it is not typed.
            c.Typed("", 0);
            c.Typed("See :tada:", 10);
            Assert.Equal("See :tada:", c.Input);
            // The change may be told before the caret has moved.
            c.Typed(":tada", 5);
            c.Typed(":tada:", 5);
            c.Typed(":tada:", 6);
            Assert.Equal("🎉", c.Input);

            // One of their own by its name stays as written: Silicon DM shows it as its picture.
            await Until.True(() => hub.Repo.OwnEmoji.Count == 1);
            c.Typed("", 0);
            Type(c, "Well :smirk");
            Assert.Equal((":smirk:", "https://dm.test/smirk.png"), (c.Suggestions[0].Id, c.Suggestions[0].Image));
            Type(c, ":");
            Assert.Equal("Well :smirk:", c.Input);
            c.Typed("Well :smir there", 10);
            c.Pick(c.Suggestions[0]);
            Assert.Equal(("Well :smirk: there", 13), (c.Input, c.Caret));
            // Another, with a space after it.
            c.Typed("(:tad", 5);
            c.Pick(c.Suggestions.First(s => s.Id == "🎉"));
            Assert.Equal(("(🎉 ", 4), (c.Input, c.Caret));
            Assert.Single(b.Heard, a => a.Path == "/api/emoji/custom");

            // Closed with Esc it stays closed until that word is left.
            c.Typed("", 0);
            Type(c, "a :smi");
            Assert.NotEmpty(c.Suggestions);
            c.CloseSuggestions();
            Type(c, "l");
            Assert.Empty(c.Suggestions);
            Type(c, " :smi");
            Assert.NotEmpty(c.Suggestions);
            // Nor while something is selected, or a word is still being put together.
            c.Typed(c.Input, c.Caret, false);
            Assert.Empty(c.Suggestions);
            foreach (var none in new[] { "at 10:30", "http://smile", "si:ana", "well:smile", "at 10:30:" }) { c.Typed("", 0); Type(c, none); Assert.Equal((none, 0), (c.Input, c.Suggestions.Count)); }
        });
    }

    [Fact]
    public void What_was_on_its_way_when_Beetle_closed_goes_with_the_same_nonce()
    {
        var (t, b, hub) = Scout();
        using var _t = t;
        var o = Outgoing.New("Still there?");
        hub.Drafts.Add("s:scout", o);
        b.On("POST", "/api/silicons/scout/chat", a => Message("m1", text: a.Body.S("text"), nonce: a.Body.S("nonce")));
        Pump.Run(async () =>
        {
            var c = hub.Chats.Of("s:scout");
            c.Start();
            await Until.True(() => c.Out.Count == 0);
            Assert.Equal(o.Nonce, Assert.Single(Posts(b, "/api/silicons/scout/chat?")).Body.S("nonce"));
            Assert.Empty(hub.Drafts.OutboxKeys());
            c.Stop();
        });
    }

    [Fact]
    public void A_refused_message_stays_and_says_so_until_tried_again_or_thrown_away()
    {
        var (t, b, hub) = Scout();
        using var _t = t;
        b.On("POST", "/api/silicons/scout/chat", _ => FakeBeetle.Wrong(409, "not_running", "This silicon is not running."));
        Pump.Run(async () =>
        {
            var c = hub.Chats.Of("s:scout");
            c.Start();
            await Until.True(() => !c.Loading);
            c.Say("Hello");
            await Until.True(() => c.Out is [{ Failed: true }]);
            Assert.True(hub.Drafts.Outbox("s:scout")[0].Failed);
            b.On("POST", "/api/silicons/scout/chat", a => Message("m1", text: a.Body.S("text"), nonce: a.Body.S("nonce")));
            c.Retry(c.Out[0].Nonce);
            await Until.True(() => c.Out.Count == 0 && c.Entries.Count == 1);
            b.On("POST", "/api/silicons/scout/chat", _ => FakeBeetle.Wrong(400, "no", "No."));
            c.Say("Again");
            await Until.True(() => c.Out is [{ Failed: true }]);
            c.Discard(c.Out[0].Nonce);
            Assert.Empty(c.Out);
            Assert.Empty(hub.Drafts.Outbox("s:scout"));
            c.Stop();
        });
    }

    [Fact]
    public void Without_a_connection_a_message_waits_and_goes_by_itself()
    {
        var (t, b, hub) = Scout();
        using var _t = t;
        hub.Drafts.Add("s:scout", Outgoing.New("Later") with { Waiting = true });
        b.On("POST", "/api/silicons/scout/chat", a => Message("m1", text: a.Body.S("text"), nonce: a.Body.S("nonce")));
        Pump.Run(async () =>
        {
            b.Offline = true;
            Assert.True(await hub.Outbox.Flush());
            Assert.True(hub.Outbox.Waiting);
            b.Offline = false;
            hub.Outbox.Online();
            await Until.True(() => !hub.Outbox.Waiting);
            Assert.Single(Posts(b, "/api/silicons/scout/chat?"));
        });
        Assert.Equal(TimeSpan.FromSeconds(15), Outbox.Backoff(1));
        Assert.Equal(TimeSpan.FromSeconds(300), Outbox.Backoff(60));
    }

    [Fact]
    public void A_reply_streams_in_step_by_step()
    {
        var (t, _, hub) = Scout(Message("m1"));
        using var _t = t;
        Pump.Run(async () =>
        {
            var c = hub.Chats.Of("s:scout");
            c.Start();
            await Until.True(() => c.Entries.Count == 1);
            const string who = "c:ana";
            c.OnEvent(J.Obj(("type", "turn.start"), ("carbon", who), ("turn", J.Obj(("id", "t1")))));
            c.OnEvent(J.Obj(("type", "turn.step"), ("carbon", who), ("turnId", "t1"), ("step", J.Obj(("id", "s1"), ("kind", "tool"), ("title", "Reading")))));
            c.OnEvent(J.Obj(("type", "turn.step"), ("carbon", who), ("turnId", "t1"), ("step", J.Obj(("id", "s1"), ("kind", "tool"), ("title", "Read it"), ("status", "done")))));
            c.OnEvent(J.Obj(("type", "turn.text"), ("carbon", who), ("turnId", "t1"), ("delta", "Hel")));
            c.OnEvent(J.Obj(("type", "turn.text"), ("carbon", who), ("turnId", "t1"), ("delta", "lo")));
            Assert.Equal("Hello", c.Live!.Text);
            Assert.Single(c.Live.Steps);
            Assert.True(c.Working);
            // Another session's turn names nobody, and is not part of this chat.
            c.OnEvent(J.Obj(("type", "turn.text"), ("turnId", "t2"), ("delta", "not for you")));
            Assert.Equal("Hello", c.Live!.Text);
            c.OnEvent(J.Obj(("type", "turn.end"), ("carbon", who), ("entry", Message("m2", "silicon", "Hello", "2026-12-25T10:00:09Z"))));
            Assert.Null(c.Live);
            Assert.Equal(["m1", "m2"], c.Entries.Select(e => e.Id));
            c.Stop();
        });
    }

    [Fact]
    public void Older_messages_come_a_page_at_a_time_and_a_deleted_one_leaves()
    {
        var (t, b, hub) = Scout();
        using var _t = t;
        b.On("GET", "/api/silicons/scout/chat", a => a.Path.Contains("before=p1")
            ? History([Message("a", at: "2026-12-24T10:00:00Z")])
            : History([Message("b", at: "2026-12-25T10:00:00Z"), Message("c", "silicon", at: "2026-12-25T10:01:00Z")], "p1"));
        Pump.Run(async () =>
        {
            var c = hub.Chats.Of("s:scout");
            c.Start();
            await Until.True(() => c.Entries.Count == 2);
            Assert.True(c.HasOlder);
            await c.LoadOlder();
            Assert.Equal(["a", "b", "c"], c.Entries.Select(e => e.Id));
            Assert.False(c.HasOlder);
            c.OnEvent(J.Obj(("type", "message.gone"), ("id", "b")));
            Assert.Equal(["a", "c"], c.Entries.Select(e => e.Id));
            c.Stop();
        });
    }

    [Fact]
    public void A_reaction_an_edit_a_pin_and_a_deletion_show_at_once_and_go_back_when_refused()
    {
        var (t, b, hub) = Scout(Message("m1", text: "Helo"));
        using var _t = t;
        b.On("GET", "/api/me", J.Obj(("account", J.Obj(("id", "c:ana"), ("uuid", "u"), ("kind", "carbon"))), ("features", J.Obj(("dm", true), ("pins", true), ("search", true), ("reactions", true)))));
        b.On("PATCH", "/api/silicons/scout/chat/messages/*", _ => FakeBeetle.Wrong(403, "no", "Not this one."));
        b.On("DELETE", "/api/silicons/scout/chat/messages/*", _ => FakeBeetle.Wrong(403, "no", "Not this one."));
        b.On("PUT", "/api/silicons/scout/chat/messages/*", _ => FakeBeetle.Wrong(403, "no", "Not this one."));
        Pump.Run(async () =>
        {
            var c = hub.Chats.Of("s:scout");
            c.Start();
            await Until.True(() => c.Entries.Count == 1);
            var e = c.Entries[0];
            var pin = c.Pin(e, true);
            Assert.NotNull(c.Entries[0].Pinned);
            await pin;
            Assert.Null(c.Entries[0].Pinned);
            var gone = c.Remove(["m1"]);
            Assert.Empty(c.Entries);
            await gone;
            Assert.Single(c.Entries);
            b.On("DELETE", "/api/silicons/scout/chat/messages/*", J.Obj(("ok", true)));
            await c.Remove(["m1"]);
            Assert.Empty(c.Entries);
            c.Stop();
        });
    }

    [Fact]
    public void A_draft_is_kept_here_first_and_then_with_Beetle()
    {
        var (t, b, hub) = Scout();
        using var _t = t;
        Pump.Run(async () =>
        {
            var c = hub.Chats.Of("s:scout");
            c.Start();
            await Until.True(() => !c.Loading);
            c.Typed("Half a thou", 11);
            Assert.Equal("Half a thou", hub.Drafts.State("s:scout").Draft!.Text);
            await Until.True(() => hub.Drafts.State("s:scout").Change is null);
            Assert.Equal("Half a thou", b.Heard.Last(a => a.Method == "PUT").Body["draft"].S("text"));
            c.Stop();
        });
        // Read again, as after a restart.
        Assert.Equal("Half a thou", Make.Hub(t, b).Chats.Of("s:scout").Input);
    }

    [Fact]
    public void A_draft_goes_once_when_they_stop_typing_and_at_once_when_they_leave()
    {
        var (t, b, hub) = Scout();
        using var _t = t;
        Pump.Run(async () =>
        {
            var c = hub.Chats.Of("s:scout");
            c.Start();
            await Until.True(() => !c.Loading);
            int Sent() => b.Heard.Count(a => a.Method == "PUT" && a.Path.Contains("/chat/draft"));
            for (var i = 1; i <= 8; i++) { c.Typed("Half a t"[..i], i); await Task.Delay(60); }
            await Task.Delay(300);
            Assert.Equal(0, Sent());
            Assert.Equal("Half a t", hub.Drafts.State("s:scout").Draft!.Text);
            await Until.True(() => hub.Drafts.State("s:scout").Change is null);
            Assert.Equal(1, Sent());
            c.Typed("Half a th", 9);
            c.Stop();
            await Until.True(() => Sent() == 2);
            Assert.Equal("Half a th", b.Heard.Last(a => a.Method == "PUT").Body["draft"].S("text"));
        });
    }

    [Fact]
    public void Two_drafts_at_once_are_both_kept_until_one_is_picked()
    {
        var (t, b, hub) = Scout();
        using var _t = t;
        b.On("PUT", "/api/silicons/scout/chat/draft", J.Obj(("draft", J.Obj(("text", "From the phone"))), ("version", "v9"), ("conflict", true)));
        Pump.Run(async () =>
        {
            var c = hub.Chats.Of("s:scout");
            c.Start();
            await Until.True(() => !c.Loading);
            c.Typed("From the PC", 11);
            await Until.True(() => c.OtherDraft is not null);
            Assert.Equal("From the PC", c.Input);
            c.Resolve(true);
            Assert.Equal("From the phone", c.Input);
            Assert.Null(c.OtherDraft);
            c.Stop();
        });
    }

    [Fact]
    public void A_file_goes_first_and_the_message_follows_it()
    {
        var (t, b, hub) = Scout();
        using var _t = t;
        File.WriteAllText(t["notes.txt"], "notes");
        b.On("POST", "/api/silicons/scout/chat/upload", a => J.Obj(("attachment", J.Obj(("kind", "file"), ("ref", "f1"), ("name", "notes.txt"), ("size", a.Raw.Length)))));
        b.On("POST", "/api/silicons/scout/chat", a => Message("m1", nonce: a.Body.S("nonce")));
        Pump.Run(async () =>
        {
            var c = hub.Chats.Of("s:scout");
            c.Start();
            await Until.True(() => !c.Loading);
            c.Attach(t["notes.txt"]);
            c.Typed("Read this", 9);
            c.Send();
            await Until.True(() => c.Out.Count == 0 && c.Entries.Count == 1);
            var up = Posts(b, "/api/silicons/scout/chat/upload").Single();
            Assert.Equal("notes"u8.ToArray(), up.Raw);
            Assert.Equal("f1", Posts(b, "/api/silicons/scout/chat?").Single().Body["attachments"][0].S("ref"));
            c.Stop();
        });
    }

    [Fact]
    public void Another_account_does_not_send_or_see_what_the_last_one_left()
    {
        var (t, b, hub) = Scout();
        using var _t = t;
        hub.Drafts.Add("s:scout", Outgoing.New("Ana’s words") with { Waiting = true });
        hub.Session.Save(new SignIn("https://beetle.test", "sid-2", "c:bo"));
        Assert.Empty(hub.Drafts.OutboxKeys());
        Assert.False(hub.Outbox.Waiting);
        Assert.Empty(hub.Chats.Of("s:scout").Out);
        Assert.Empty(b.Heard);
    }

    [Fact]
    public void A_sticker_goes_by_itself_and_leaves_the_words_where_they_are()
    {
        var (t, b, hub) = Scout();
        using var _t = t;
        b.On("POST", "/api/silicons/scout/chat", a => Message("m1", text: "", nonce: a.Body.S("nonce")));
        Pump.Run(async () =>
        {
            var c = hub.Chats.Of("s:scout");
            c.Start();
            await Until.True(() => !c.Loading);
            c.Typed("Not yet", 7);
            c.Send(new Sticker("st1", "https://dm.test/s.webp", "👋"));
            await Until.True(() => c.Out.Count == 0 && c.Entries.Count == 1);
            Assert.Equal("Not yet", c.Input);
            Assert.Equal("""{"sticker":{"id":"st1"}}""", Posts(b, "/api/silicons/scout/chat?").Single().Body["attachments"][0].ToString());
            c.Stop();
        });
    }

    [Fact]
    public void A_sticker_brings_its_pack_where_Beetle_has_packs()
    {
        var e = new Entry(J.Parse("""{"id":"dm-1","code":"001","role":"other","text":"","attachments":[{"kind":"gif","url":"/api/media?u=x","sticker":{"id":"crab","pack":"sea","emoji":"🦀"}}]}""")!);
        var can = Features.None with { Dm = true, StickerPacks = true };
        Assert.Contains(Act.Pack, Acts.For(e, can));
        Assert.Equal("sea", StickerPacks.From(e.Attachments[0], can));
        Assert.DoesNotContain(Act.Pack, Acts.For(e, can with { StickerPacks = false }));
    }

    [Fact]
    public void A_sticker_is_made_in_a_pack_or_makes_one()
    {
        var (t, b, hub) = Scout();
        using var _t = t;
        var pack = J.Parse("""{"pack":{"id":"p1","name":"Cats","by":"c:ana","mine":true,"added":true,"stickers":[{"id":"s1","url":"/api/media?u=x","emoji":"😺"}]}}""")!;
        b.On("POST", "/api/sticker-packs", pack);
        b.On("POST", "/api/sticker-packs/p1/stickers", pack);
        Pump.Run(async () =>
        {
            var made = await StickerPacks.Make(hub.Api, [1, 2, 3], "😺", "try-1", null, " My cats ");
            Assert.Equal(("Cats", true, "😺"), (made.Name, made.Mine, made.Stickers[0].Emoji));
            await StickerPacks.Make(hub.Api, [1, 2, 3], "", "try-2", "p1", "");
        });
        Assert.Equal(["/api/sticker-packs?emoji=%F0%9F%98%BA&once=try-1&name=My%20cats", "/api/sticker-packs/p1/stickers?emoji=&once=try-2"], b.Heard.Where(h => h.Path.StartsWith("/api/sticker-packs", StringComparison.Ordinal)).Select(h => h.Path));
    }

    [Fact]
    public void A_plain_background_is_taken_out_and_another_is_left()
    {
        // A dark square in the middle of a light picture, with a light eye that stays: nothing runs in to it from the edge.
        const int w = 30, h = 20;
        static byte[] Draw(Func<int, int, byte> shade) { var px = new byte[w * h * 4]; for (var i = 0; i < w * h; i++) { var v = shade(i % w, i / w); (px[i * 4], px[i * 4 + 1], px[i * 4 + 2], px[i * 4 + 3]) = (v, v, v, 255); } return px; }
        var cat = Draw((x, y) => x is >= 10 and < 20 && y is >= 5 and < 15 && !(x == 14 && y == 9) ? (byte)20 : (byte)240);
        Assert.True(PlainBackground.Clear(cat, w, h));
        byte At(int x, int y) => cat[(y * w + x) * 4 + 3];
        Assert.Equal((0, 255, 255), (At(0, 0), At(12, 8), At(14, 9)));
        Assert.Equal((10, 5, 10, 10), PlainBackground.Ink(cat, w, h));
        Assert.False(PlainBackground.Clear(cat, w, h), "it is clear already");
        var busy = Draw((x, y) => (byte)((x * 37 + y * 91) % 256));
        var was = busy.ToArray();
        Assert.False(PlainBackground.Clear(busy, w, h));
        Assert.Equal(was, busy);
    }

    [Fact]
    public void A_picture_fills_the_square_of_a_sticker_and_cannot_be_lost()
    {
        var f = new StickerFrame(800, 400, false);
        Assert.Equal((2, (-200, 0, 800, 400)), (f.Zoom, f.Rect));
        f.MoveTo(5000, -5000);
        Assert.Equal((360, 40), (f.Rect.X, f.Rect.Y + f.Rect.H));
        f.ZoomTo(9);
        Assert.Equal(StickerFrame.Most, f.Zoom);
        Assert.Equal((100, 0, 200, 400), new StickerFrame(300, 600, true).Rect);
    }

    [Fact]
    public void A_mention_names_only_those_the_carbon_knows()
    {
        var (t, b, hub) = Scout();
        using var _t = t;
        b.On("GET", "/api/people/mentions", J.Obj(("items", J.Arr([J.Obj(("id", "c:bo"), ("name", "Bo from work"), ("saved", true)), J.Obj(("id", "c:zed"), ("name", "Zed"))]))));
        Pump.Run(async () =>
        {
            await hub.Repo.LoadNames();
            var c = hub.Chats.Of("s:scout");
            Assert.Equal("Bo from work", c.Named("c:bo"));
            Assert.Null(c.Named("c:zed"));
        });
    }

    [Fact]
    public void A_request_is_answered_by_accepting_or_by_writing_back()
    {
        var (t, b, hub) = Scout();
        using var _t = t;
        var asks = J.Obj(("kind", "request"), ("id", "k1"), ("cid", "k1"), ("title", "Zed"), ("unread", 2), ("with", J.Obj(("id", "c:zed"), ("name", "Zed"))));
        b.On("GET", "/api/rail", J.Obj(("dm", true), ("items", J.Arr([])), ("invitations", J.Arr([asks]))));
        b.On("POST", "/api/chat-invitations/request/k1/accept", J.Obj(("chat", J.Obj(("id", "k1"))), ("contact", J.Obj(("id", "c:zed"), ("name", "Zed")))));
        Pump.Run(async () =>
        {
            hub.Repo.OnFeed(J.Obj(("type", "invitations"), ("items", J.Arr([asks]))));
            await hub.Repo.LoadInvitations();
            await hub.Repo.LoadRail();
            var inv = hub.Repo.RequestOf("k1");
            Assert.NotNull(inv);
            Assert.True(hub.Chats.Of("c:k1").Asked);
            Who? offered = null;
            hub.Repo.LetIn += w => offered = w;
            Assert.Equal("c:k1", await hub.Repo.Answer(inv, true));
            Assert.Equal("Zed", offered?.Name);
            Assert.Null(hub.Repo.RequestOf("k1"));
        });
    }

    [Fact]
    public void Someone_who_writes_is_shown_for_ten_seconds()
    {
        var y = new Typers();
        var now = DateTimeOffset.UtcNow;
        y.Heard("c:bo", "Bo", true, now);
        Assert.Equal(["Bo"], y.Names);
        y.Expire(now.AddSeconds(9));
        Assert.Single(y.Names);
        y.Expire(now.AddSeconds(11));
        Assert.Empty(y.Names);
    }
}

public class CallTests
{
    internal sealed class Quiet : ICallAudio
    {
        public event Action? Lost;
        public event Action<bool>? Speaking;
        public List<string> Did { get; } = [];
        public bool Mic = true;
        public ICallSight? Sight => null;
        public Task<bool> Join(MediaGrant grant, bool muted) { Did.Add("join " + grant.Token); return Task.FromResult(Mic); }
        public Task Leave() { Did.Add("leave"); return Task.CompletedTask; }
        public void Mute(bool on) => Did.Add("mute " + on);
        public void Tone(string? name) { if (name is not null) Did.Add("tone " + name); }
        public void Drop() => Lost?.Invoke();
        public void Say(bool on) => Speaking?.Invoke(on);
    }

    private static J Call(string state, string? end = null) => J.Obj(("ringid", "r1"), ("state", state), ("end_reason", end), ("invitations", J.Arr([J.Obj(("invitation_id", "i1"), ("state", state == "ringing" ? "ringing" : "accepted"), ("to", J.Obj(("id", "si:scout"), ("display_name", "Scout"))))])));

    private static (Temp, FakeBeetle, Hub, Quiet, Calls) Ready()
    {
        var t = new Temp();
        var b = new FakeBeetle();
        var hub = Make.Hub(t, b);
        new CallNotice(hub).Agree();
        b.On("GET", "/api/silicons/scout/call", J.Obj(("available", true)));
        b.On("POST", "/api/calls/*", J.Obj(("ok", true)));
        var a = new Quiet();
        return (t, b, hub, a, new Calls(hub, a) { Beat = TimeSpan.FromMilliseconds(40) });
    }

    [Fact]
    public void A_call_rings_is_answered_and_ends()
    {
        var (t, b, _, audio, calls) = Ready();
        using var _t = t;
        var state = Call("ringing");
        b.On("POST", "/api/silicons/scout/call", J.Obj(("call", Call("ringing")), ("media", J.Obj(("url", "wss://ring"), ("token", "k")))));
        b.On("GET", "/api/calls/r1", _ => J.Obj(("call", state)));
        Pump.Run(async () =>
        {
            calls.Place("s:scout", "Scout", new Who("si:scout", "Scout"), false);
            await Until.True(() => calls.Now?.Phase == CallPhase.Ringing);
            state = Call("active");
            await Until.True(() => calls.Now?.Phase == CallPhase.On);
            calls.Mute(true);
            Assert.True(calls.Now!.Muted);
            calls.End();
            Assert.True(calls.Now!.Over);
            await Until.True(() => b.Heard.Any(a => a.Path == "/api/calls/r1/leave"));
            await Until.True(() => calls.Now is null);
        });
        Assert.Equal(["tone ringback", "join k", "tone connected", "mute True", "tone ended", "leave"], audio.Did.Distinct());
    }

    [Fact]
    public void The_first_call_asks_about_recording_and_not_now_calls_nobody()
    {
        var (t, b, hub, _, calls) = Ready();
        using var _t = t;
        calls.Notice.AskAgain();
        Pump.Run(async () =>
        {
            calls.Place("s:scout", "Scout", new Who("si:scout", "Scout"), false);
            Assert.NotNull(calls.Waiting);
            Assert.Null(calls.Now);
            calls.NotNow();
            await Task.Delay(50);
        });
        Assert.Empty(b.Heard);
    }

    [Fact]
    public void Someone_calls_and_it_stops_ringing_everywhere()
    {
        var (t, b, hub, audio, calls) = Ready();
        using var _t = t;
        var ring = J.Obj(("ringid", "r2"), ("invitation", "i2"), ("expires_in_ms", 30_000), ("from", J.Obj(("id", "si:scout"), ("name", "Scout"), ("kind", "silicon"))));
        Pump.Run(async () =>
        {
            hub.Repo.OnFeed(J.Obj(("type", "call.ring"), ("call", ring)));
            Assert.Equal("Silicon calling…", Calls.WordsFor(Assert.Single(calls.Rings)));
            Assert.Contains("tone ring", audio.Did);
            hub.Repo.OnFeed(J.Obj(("type", "call.gone"), ("ringid", "r2")));
            Assert.Empty(calls.Rings);
            hub.Repo.OnFeed(J.Obj(("type", "call.ring"), ("call", ring)));
            calls.Decline("r2");
            Assert.Empty(calls.Rings);
            await Until.True(() => b.Heard.Any(a => a.Path == "/api/calls/r2/decline" && a.Body.S("invitation") == "i2"));
        });
    }

    [Fact]
    public void Lost_audio_is_joined_again_and_no_microphone_is_said()
    {
        var (t, b, _, audio, calls) = Ready();
        using var _t = t;
        audio.Mic = false;
        b.On("POST", "/api/silicons/scout/call", J.Obj(("call", Call("active")), ("media", J.Obj(("url", "wss://ring"), ("token", "k1")))));
        b.On("GET", "/api/calls/r1", J.Obj(("call", Call("active"))));
        b.On("POST", "/api/calls/r1/media", J.Obj(("media", J.Obj(("url", "wss://ring"), ("token", "k2")))));
        Pump.Run(async () =>
        {
            calls.Place("s:scout", "Scout", new Who("si:scout", "Scout"), false);
            await Until.True(() => calls.Now?.Joined == true);
            Assert.True(calls.Now!.MicOff);
            Assert.Contains("Nobody can hear you", calls.Now.Note);
            audio.Drop();
            await Until.True(() => audio.Did.Contains("join k2"));
            await Until.True(() => calls.Now?.Joined == true);
            Assert.Contains("Nobody can hear you", calls.Now!.Note);
            calls.End();
            await Until.True(() => calls.Now is null);
        });
    }

    /// <summary>They hang up, or go on to another call, while Beetle is still asking to be let back into this one.</summary>
    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public void A_call_that_was_hung_up_while_it_joined_again_is_never_joined(bool another)
    {
        var (t, b, hub, audio, calls) = Ready();
        using var _t = t;
        b.On("POST", "/api/silicons/scout/call", J.Obj(("call", Call("active")), ("media", J.Obj(("url", "wss://ring"), ("token", "k1")))));
        b.On("GET", "/api/calls/r1", J.Obj(("call", Call("active"))));
        b.On("GET", "/api/calls/r2", J.Obj(("call", Call("active").With("ringid", "r2"))));
        b.On("POST", "/api/calls/r2/answer", J.Obj(("call", Call("active").With("ringid", "r2")), ("media", J.Obj(("url", "wss://ring"), ("token", "other")))));
        var back = new TaskCompletionSource<J>();
        b.On("POST", "/api/calls/r1/media", _ => back.Task);
        Pump.Run(async () =>
        {
            calls.Place("s:scout", "Scout", new Who("si:scout", "Scout"), false);
            await Until.True(() => calls.Now?.Joined == true);
            audio.Drop();
            await Until.True(() => b.Heard.Any(a => a.Path == "/api/calls/r1/media"));
            Assert.Contains("Joining again", calls.Now!.Note);
            if (another)
            {
                hub.Repo.OnFeed(J.Obj(("type", "call.ring"), ("call", J.Obj(("ringid", "r2"), ("invitation", "i2"), ("expires_in_ms", 30_000), ("from", J.Obj(("id", "si:juno"), ("name", "Juno"), ("kind", "silicon")))))));
                calls.Answer("r2", false);
                await Until.True(() => calls.Now is { RingId: "r2", Joined: true });
            }
            else calls.End();
            back.SetResult(J.Obj(("media", J.Obj(("url", "wss://ring"), ("token", "k2")))));
            await Task.Delay(150);
            Assert.Equal(another ? ["join k1", "join other"] : ["join k1"], audio.Did.Where(d => d.StartsWith("join")));
            if (another) Assert.Equal(("r2", true, true), (calls.Now!.RingId, calls.Now.Joined, audio.Did[^1] != "leave"));
            calls.End();
            await Until.True(() => calls.Now is null);
        });
    }

    [Fact]
    public void A_second_call_is_heard_over_the_first()
    {
        var (t, b, hub, audio, calls) = Ready();
        using var _t = t;
        var state = Call("ringing");
        b.On("POST", "/api/silicons/scout/call", J.Obj(("call", Call("ringing")), ("media", J.Obj(("url", "wss://ring"), ("token", "k")))));
        b.On("GET", "/api/calls/r1", _ => J.Obj(("call", state)));
        Pump.Run(async () =>
        {
            calls.Place("s:scout", "Scout", new Who("si:scout", "Scout"), false);
            await Until.True(() => calls.Now?.Phase == CallPhase.Ringing && audio.Did.Contains("tone ringback"));
            hub.Repo.OnFeed(J.Obj(("type", "call.ring"), ("call", J.Obj(("ringid", "r2"), ("invitation", "i2"), ("expires_in_ms", 30_000), ("from", J.Obj(("id", "si:juno"), ("name", "Juno"), ("kind", "silicon")))))));
            var rung = audio.Did.LastIndexOf("tone ring");
            Assert.True(rung >= 0);
            await Task.Delay(150);
            state = Call("active");
            await Until.True(() => calls.Now?.Phase == CallPhase.On);
            Assert.DoesNotContain(audio.Did.Skip(rung + 1), d => d.StartsWith("tone"));
            calls.Decline("r2");
            calls.End();
            Assert.Equal("tone ended", audio.Did.Last(d => d.StartsWith("tone")));
            await Until.True(() => calls.Now is null);
        });
    }

    [Fact]
    public void A_call_on_the_phone_can_be_moved_here_and_away_again()
    {
        var (t, b, hub, audio, calls) = Ready();
        using var _t = t;
        b.On("POST", "/api/calls/r1/media", J.Obj(("media", J.Obj(("url", "wss://ring"), ("token", "k9")))));
        b.On("GET", "/api/calls/r1", J.Obj(("call", Call("active"))));
        var on = J.Obj(("ringid", "r1"), ("with", J.Obj(("id", "si:scout"), ("name", "Scout"))), ("device", J.Obj(("name", "iPhone 17"), ("platform", "ios"))), ("client", "ios-1"));
        Pump.Run(async () =>
        {
            hub.Repo.OnFeed(J.Obj(("type", "call.on"), ("on", J.Arr([on]))));
            Assert.Equal("iPhone 17", calls.Elsewhere!.Device);
            calls.MoveHere(calls.Elsewhere);
            await Until.True(() => calls.Now?.Phase == CallPhase.On);
            Assert.Contains("join k9", audio.Did);
            var asked = b.Heard.First(a => a.Path == "/api/calls/r1/media").Body;
            Assert.True(asked.B("take"));
            Assert.Equal(calls.Client, asked.S("client"));
            Assert.Null(calls.Elsewhere);
            // Told to everyone, this one included, that it is here now: nothing to do.
            hub.Repo.OnFeed(J.Obj(("type", "call.moved"), ("ringid", "r1"), ("device", "This PC"), ("client", calls.Client)));
            Assert.True(calls.Busy);
            hub.Repo.OnFeed(J.Obj(("type", "call.moved"), ("ringid", "r1"), ("device", "iPhone 17"), ("client", "ios-1")));
            Assert.Equal("Moved to iPhone 17", calls.Now!.Words);
            await Task.Delay(60);
            // Leaving would have ended it there too.
            Assert.DoesNotContain(b.Heard, a => a.Path == "/api/calls/r1/leave");
            Assert.Contains("leave", audio.Did);
        });
    }

    [Fact]
    public void A_dropped_call_that_is_on_another_device_now_is_not_taken_back()
    {
        var (t, b, _, audio, calls) = Ready();
        using var _t = t;
        b.On("POST", "/api/silicons/scout/call", J.Obj(("call", Call("active")), ("media", J.Obj(("url", "wss://ring"), ("token", "k1")))));
        b.On("GET", "/api/calls/r1", J.Obj(("call", Call("active"))));
        b.On("POST", "/api/calls/r1/media", _ => new HttpResponseMessage(HttpStatusCode.Conflict) { Content = new StringContent("""{"error":{"code":"call_moved","message":"The call is on iPhone 17 now.","details":{"device":"iPhone 17"}}}""") });
        Pump.Run(async () =>
        {
            calls.Place("s:scout", "Scout", new Who("si:scout", "Scout"), false);
            await Until.True(() => calls.Now?.Joined == true);
            audio.Drop();
            await Until.True(() => calls.Now?.Over == true);
            Assert.Equal("Moved to iPhone 17", calls.Now!.Words);
            Assert.Single(b.Heard, a => a.Path == "/api/calls/r1/media");
        });
    }

    // Nobody has to turn it on, and nothing else that could ring here is asked about.
    [Theory]
    [InlineData(null, true)]
    [InlineData(true, true)]
    [InlineData(false, false)]
    public void A_call_rings_here_until_it_is_turned_off_here(bool? chosen, bool rings)
    {
        var (t, b, hub, audio, calls) = Ready();
        using var _t = t;
        if (chosen is { } c) hub.Prefs["ring_here"] = c;
        Pump.Run(async () =>
        {
            var rang = 0;
            calls.Rang += _ => rang++;
            J Coming(int ms) => J.Obj(("type", "call.ring"), ("call", J.Obj(("ringid", "r2"), ("expires_in_ms", ms), ("from", J.Obj(("id", "c:bo"), ("name", "Bo"))))));
            hub.Repo.OnFeed(Coming(60_000));
            Assert.Single(calls.Rings);
            Assert.Equal((rings, rings ? 1 : 0), (audio.Did.Contains("tone ring"), rang));
            hub.Repo.OnFeed(J.Obj(("type", "call.gone"), ("ringid", "r2")));
            Assert.Empty(calls.Rings);
            Assert.DoesNotContain(b.Heard, a => a.Path == "/api/calls/rings");
            await Task.CompletedTask;
        });
    }

    [Theory]
    [InlineData("declined", "Declined")]
    [InlineData("missed", "No answer")]
    [InlineData("busy", "Busy")]
    [InlineData("hangup", "Call ended")]
    public void An_ended_call_says_how(string reason, string words) => Assert.Equal(words, Calls.EndOf(new RingCall(Call("ended", reason))));
}
