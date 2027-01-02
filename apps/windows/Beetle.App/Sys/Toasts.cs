using Beetle.App.Views;
using Beetle.Core.Computer;
using Microsoft.Toolkit.Uwp.Notifications;
using Windows.UI.Notifications;

namespace Beetle.App.Sys;

/// <summary>Windows' notifications: messages with what they really say and a place to answer, calls, and what silicons send.</summary>
public static class Toasts
{
    private static bool _dead;

    /// <summary>Windows' own settings have Beetle's notifications off.</summary>
    public static bool Off { get { if (_dead) return false; try { return ToastNotificationManagerCompat.CreateToastNotifier().Setting is not NotificationSetting.Enabled; } catch (Exception e) when (Fails(e)) { return false; } } }

    // Windows Server and pared-down Windows have none.
    private static bool Fails(Exception e) => e is System.Runtime.InteropServices.COMException or InvalidOperationException or UnauthorizedAccessException or TypeLoadException or ArgumentException;

    public static void Start()
    {
        try { ToastNotificationManagerCompat.OnActivated += e => Application.Current?.Dispatcher.BeginInvoke(() => Pressed(ToastArguments.Parse(e.Argument), e.UserInput.TryGetValue("reply", out var t) ? t as string : null)); }
        catch (Exception e) when (Fails(e)) { _dead = true; }
    }

    /// <summary>Beetle is being removed: Windows forgets that it ever showed one.</summary>
    public static void Leave() { try { ToastNotificationManagerCompat.Uninstall(); } catch (Exception e) when (Fails(e)) { } }

    private static string Tag(string key) => Places.Hash(key)[..32];

    /// <summary>This Windows has no notifications at all.</summary>
    public static bool None => _dead;

    /// <param name="how">Quiet, it goes to Windows' list of notifications only: nothing comes up, and nothing sounds.</param>
    private static void Show(ToastContentBuilder b, string tag, string group, DateTimeOffset? until = null, Loud? how = null)
    {
        if (_dead) return;
        if (how is { Sound: false }) b.AddAudio(null, silent: true);
        try { b.Show(t => { t.Tag = Tag(tag); t.Group = group; t.SuppressPopup = how is { Popup: false }; if (until is { } u) t.ExpirationTime = u; }); } catch (Exception e) when (Fails(e)) { }
    }

    private static void Gone(string tag, string group) { if (_dead) return; try { ToastNotificationManagerCompat.History.Remove(Tag(tag), group); } catch (Exception e) when (Fails(e)) { } }

    // Windows keeps them by a group and a name: the group says whose they are, as two accounts can have the same chat.
    private static string Group(string what, Hub of) => what + "-" + (of.Places.Account ?? "nobody")[..6];
    /// <summary>Those of an account. What a Beetle from before there were several left there is the first one's.</summary>
    private static bool Of(Hub h, string group) => group.EndsWith(Group("", h), StringComparison.Ordinal) || group is "chat" or "unsent" && h == Here.Accounts.All.FirstOrDefault();

    /// <summary>The chat is on screen now: what was said of it goes.</summary>
    public static void Clear(Hub of, string key)
    {
        _said.Remove((of, key));
        Gone(key, Group("chat", of));
        Gone(key, Group("unsent", of));
        if (Of(of, "chat")) Gone(key, "chat");
    }
    /// <summary>It was read, here or on another of their devices.</summary>
    public static void Read(Hub of, string key) { if (_said.ContainsKey((of, key))) Clear(of, key); }

    /// <summary>What Windows still shows of an account's chats that have nothing unread goes, also what an earlier Beetle left there.</summary>
    public static void Sweep(Hub of, IReadOnlyCollection<string> unread)
    {
        foreach (var k in _said.Keys.Where(k => k.Of == of && !unread.Contains(k.Key)).ToList()) _said.Remove(k);
        if (_dead) return;
        var stay = unread.Select(Tag).ToHashSet();
        try { foreach (var t in ToastNotificationManagerCompat.History.GetHistory()) if (t.Group.StartsWith("chat", StringComparison.Ordinal) && Of(of, t.Group) && !stay.Contains(t.Tag)) ToastNotificationManagerCompat.History.Remove(t.Tag, t.Group); } catch (Exception e) when (Fails(e)) { }
    }

    /// <summary>An account is signed out: nothing of it stays there.</summary>
    public static void ClearAll(Hub of)
    {
        foreach (var k in _said.Keys.Where(k => k.Of == of).ToList()) _said.Remove(k);
        foreach (var k in _items.Where(i => i.Value.Of == of).Select(i => i.Key).ToList()) ItemGone(k);
        if (_dead) return;
        try { foreach (var t in ToastNotificationManagerCompat.History.GetHistory()) if (Here.Accounts.All.Count == 0 || Of(of, t.Group)) ToastNotificationManagerCompat.History.Remove(t.Tag, t.Group); } catch (Exception e) when (Fails(e)) { }
    }

    // ---------- messages ----------

    private static readonly Dictionary<(Hub Of, string Key), List<string>> _said = [];
    /// <summary>Which account it is for, with several. It stands under the words, and a press opens it there.</summary>
    private static ToastContentBuilder For(this ToastContentBuilder b, Hub of, string? more = null)
    {
        b.AddArgument("as", of.Places.Account ?? "");
        return string.Join(" · ", new[] { more, Here.Accounts.Tag(of) }.OfType<string>()) is { Length: > 0 } words ? b.AddAttributionText(words) : b;
    }
    private static ToastButton For(this ToastButton b, Hub of) => b.AddArgument("as", of.Places.Account ?? "");

    /// <summary>Their quiet hours: a message waits in Windows' list of notifications, without a banner or a sound.</summary>
    private static bool Still => Stillness.Of(Here.Accounts.Prefs["still"]).Holds(DateTime.Now);

    /// <summary>One message, of a chat that isn't in front of them (Core/Attention.cs decides).</summary>
    public static async void Message(Hub of, string key, Entry e, Loud how)
    {
        var item = of.Repo.Item(key);
        var chat = item?.Title ?? e.From?.Label ?? "Beetle";
        var who = item?.Who ?? e.From ?? new Who("", chat);
        var words = Here.Accounts.Prefs.On("notify_words", true) ? Words.Clip((e.Text.IsBlank() ? e.Label : ChatWords.Unmark(ChatWords.WithNames(e.Text, _ => null), true)).ReplaceLineEndings(" "), 400) : "New message";
        if (who.IsGroup && e.From is { } f) words = $"{f.FirstName}: {words}";
        // Those said before and not seen stay in it, up to four.
        var all = _said.TryGetValue((of, key), out var had) ? had : _said[(of, key)] = [];
        all.Add(words);
        if (all.Count > 4) all.RemoveAt(0);
        var face = await Face(who, of);
        if (!of.Attention.Still(key)) { Read(of, key); return; }
        var b = new ToastContentBuilder().AddArgument("chat", key).AddText(chat, hintMaxLines: 1).For(of);
        // Two lines of words are all Windows has: the newest, and those before it.
        if (all.Count > 1) b.AddText(string.Join("\n", all.SkipLast(1)));
        b.AddText(all[^1]);
        if (face is not null) b.AddAppLogoOverride(new Uri(face), ToastGenericAppLogoCrop.Default);
        b.AddInputTextBox("reply", $"Message {who.FirstName}");
        b.AddButton(new ToastButton().SetContent("Send").SetTextBoxId("reply").AddArgument("do", "reply").AddArgument("chat", key).AddArgument("to", e.Id).For(of).SetBackgroundActivation());
        if (!Here.Accounts.Prefs.On("notify_sound", true)) how = how with { Sound = false };
        if (Still) how = new(false, false);
        Show(b, key, Group("chat", of), DateTimeOffset.Now.AddDays(2), how);
        of.Measure.Notification("message", false);
    }

    /// <summary>Someone's face as a file, which is the only way Windows takes one.</summary>
    internal static async Task<string?> Face(Who who, Hub of)
    {
        try
        {
            var file = Path.Combine(of.Places.Cache, $"face-{Places.Hash($"{who.Id}|{who.Photo}|{who.Creature}")[..24]}.png");
            if (File.Exists(file)) return file;
            if (who.Photo is { } url) await Task.WhenAny(Pictures.Get(url, 240, of), Task.Delay(1500));
            var a = new Avatar(who, 96, of);
            a.Measure(new(96, 96));
            a.Arrange(new(0, 0, 96, 96));
            var r = new System.Windows.Media.Imaging.RenderTargetBitmap(192, 192, 192, 192, PixelFormats.Pbgra32);
            r.Render(a);
            var png = new System.Windows.Media.Imaging.PngBitmapEncoder { Frames = { System.Windows.Media.Imaging.BitmapFrame.Create(r) } };
            using var f = File.Create(file);
            png.Save(f);
            return file;
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or NotSupportedException) { return null; }
    }

    // ---------- calls ----------

    public static async void Ringing(Ringing r)
    {
        var by = r.By ?? Here.Hub;
        var face = await Face(r.From, by);
        if (Here.Calls.Rings.All(x => x.RingId != r.RingId)) return;
        var b = new ToastContentBuilder().SetToastScenario(ToastScenario.IncomingCall).AddArgument("ring", r.RingId).AddText(Here.Accounts.With(Ai.Spoken(r.From, by), by), hintMaxLines: 1).AddText(r.Group ? r.Video ? "Group video call" : "Group call" : r.Video ? "Beetle video call" : "Beetle call").AddArgument("as", by.Places.Account ?? "").AddAudio(null, silent: true);
        if (face is not null) b.AddAppLogoOverride(new Uri(face), ToastGenericAppLogoCrop.Default);
        b.AddButton(new ToastButton().SetContent("Decline").AddArgument("do", "decline").AddArgument("ring", r.RingId).SetBackgroundActivation());
        // Two ways to take a video call. The one with sound only never opens the camera.
        if (r.Video) b.AddButton(new ToastButton().SetContent("Video").AddArgument("do", "answer").AddArgument("video", "1").AddArgument("ring", r.RingId));
        b.AddButton(new ToastButton().SetContent(r.Video ? "Sound only" : "Answer").AddArgument("do", "answer").AddArgument("ring", r.RingId));
        Show(b, r.RingId, "call", DateTimeOffset.Now.AddMinutes(2));
        by.Measure.Notification("call", false);
    }
    public static void RingGone(string id) => Gone(id, "call");

    /// <summary>A call they sent here from another of their devices. Silent: they asked for it themselves.</summary>
    public static async void Offered(CallOffer o)
    {
        var by = o.By ?? Here.Hub;
        var face = await Face(o.With, by);
        if (Here.Calls.Offers.All(x => x.RingId != o.RingId)) return;
        var b = new ToastContentBuilder().SetToastScenario(ToastScenario.Reminder).AddArgument("offer", o.RingId).AddText("Take your call here?", hintMaxLines: 1).AddText(o.With.Label).For(by).AddAudio(null, silent: true);
        if (face is not null) b.AddAppLogoOverride(new Uri(face), ToastGenericAppLogoCrop.Default);
        b.AddButton(new ToastButton().SetContent("Not here").AddArgument("do", "not-here").AddArgument("offer", o.RingId).SetBackgroundActivation());
        b.AddButton(new ToastButton().SetContent("Take it").AddArgument("do", "take").AddArgument("offer", o.RingId));
        Show(b, o.RingId, "offer", DateTimeOffset.Now.AddMinutes(1));
    }
    public static void OfferGone(string id) => Gone(id, "offer");

    // ---------- what silicons send to this PC ----------

    public static async void Arrived(PcLink pc, J i)
    {
        var (id, of) = (i.S("id"), pc.Hub);
        var who = i["silicon"].IsObject ? new Who(i["silicon"]) : new Who("", "Beetle");
        var face = await Face(who, of);
        ToastContentBuilder New(string title, string? text) { var b = new ToastContentBuilder().AddArgument("item", id).AddText(title); if (!text.IsBlank()) b.AddText(Words.Clip(text!, 500)); if (face is not null) b.AddAppLogoOverride(new Uri(face), ToastGenericAppLogoCrop.Default); return b.For(of, who.Label); }
        ToastButton Say_(string words, string what, bool quiet = true) { var b = new ToastButton().SetContent(words).AddArgument("do", what).AddArgument("item", id).For(of); return quiet ? b.SetBackgroundActivation() : b; }
        ToastContentBuilder? t = null;
        switch (i.S("kind"))
        {
            case "notify":
                t = New(i.Said("title") ?? who.Label, i.S("text"));
                if (i.Said("link") is { } link) t.AddArgument("link", link);
                else if (i.Said("chat") is { } chat) t.AddArgument("chat", chat);
                break;
            case "ask":
                t = New(i.S("title"), i.S("text")).SetToastScenario(ToastScenario.Reminder);
                var options = i.Strings("options");
                if (options.Count <= 2) { t.AddInputTextBox("reply", "Or type an answer"); t.AddButton(new ToastButton().SetContent("Send").SetTextBoxId("reply").AddArgument("do", "typed").AddArgument("item", id).For(of).SetBackgroundActivation()); }
                foreach (var o in options) t.AddButton(new ToastButton().SetContent(o).AddArgument("do", "answer-ask").AddArgument("item", id).AddArgument("choice", o).For(of).SetBackgroundActivation());
                break;
            case "photo": t = New($"{who.Label} asks for a photo", i.S("title")).AddButton(Say_("Take photo", "photo", false).AddArgument("chat", i.S("chat"))).AddButton(Say_("Not now", "dismiss")); break;
            case "alarm": t = New(i.Said("title") ?? "Alarm", Clocks.InWords(i["alarm"])).AddButton(Say_("Set it", "alarm").AddArgument("it", J.Obj(("alarm", i["alarm"]), ("title", i.Said("title"))).ToString())).AddButton(Say_("Not now", "dismiss")); break;
            case "access" or "setup": t = New(i.Said("title") ?? $"{who.Label} would like to use this PC", i.S("text")).AddArgument("go", "pc").AddButton(new ToastButton().SetContent("Look").AddArgument("go", "pc").For(of)); break;
        }
        if (t is null) return;
        _items[id] = (of, i);
        // Only on this PC can they allow what is asked of it: said aloud wherever they are.
        var how = of.Attention.Now(i.S("kind") == "access" && i.Said("target") is { } at && at == pc.Target);
        if (!Here.Accounts.Prefs.On("notify_sound", true)) how = how with { Sound = false };
        if (i.S("kind") == "notify" && (Still || of.Repo.Quiet.Muted)) how = new(false, false);
        Show(t, id, "item", null, how);
        of.Measure.Notification(KindOf(i.S("kind")), false);
    }
    private static string KindOf(string kind) => kind is "access" or "setup" or "permit" ? "permission" : "silicon";
    /// <summary>Answered on another device, or gone.</summary>
    public static void ItemGone(string id) { _items.Remove(id); Gone(id, "item"); }

    private static readonly Dictionary<string, (Hub Of, J Item)> _items = [];
    private static J ItemOf(string id) => _items.TryGetValue(id, out var i) ? i.Item : J.Null;

    // ---------- a press ----------

    private static async void Pressed(ToastArguments a, string? typed)
    {
        string? Of(string k) => a.TryGetValue(k, out var v) ? v : null;
        // The one it is for, whichever is in use. One from a Beetle before there were several is the first one's. Signed out since: there is nothing to do for it.
        if ((Of("as") is { } whose ? Here.Accounts.Named(whose) : Here.Accounts.All.FirstOrDefault()) is not { } of) { Here.Shell.Raise(); return; }
        var pc = Here.Pcs.Of(of);
        void Up() { Here.Shell.Raise(); Here.Accounts.Use(of); }
        var id = Of("item") ?? "";
        of.Measure.Notification(id.Length > 0 ? KindOf(ItemOf(id).S("kind")) : Of("ring") is not null ? "call" : Of("chat") is not null ? "message" : "other", true);
        switch (Of("do"))
        {
            case "reply" when Of("chat") is { } key:
                if (typed.IsBlank()) return;
                if (await of.Outbox.Send(key, typed!)) { of.Repo.ReadHere(key); _said.Remove((of, key)); }
                else Show(new ToastContentBuilder().AddArgument("chat", key).AddText("Not sent yet").AddText(Words.Clip(typed!, 200)).For(of), key, Group("unsent", of));
                return;
            case "answer" when Of("ring") is { } ring: Up(); Here.Calls.Answer(ring, Of("video") is not null); return;
            case "take" when Of("offer") is { } offer: Up(); Here.Calls.Take(offer); return;
            case "not-here" when Of("offer") is { } offer: Here.Calls.NotHere(offer); return;
            case "decline" when Of("ring") is { } ring: Here.Calls.Decline(ring); return;
            case "answer-ask": await pc.AnswerAsk(id, Of("choice")); return;
            case "typed": if (!typed.IsBlank()) await pc.AnswerAsk(id, typed, true); return;
            case "dismiss": await pc.AnswerAsk(id, null); return;
            // The notification brings along what it was about: Beetle may have been closed since it came.
            case "alarm": if (Clocks.Set(of, id, J.Parse(Of("it")) ?? ItemOf(id))) await pc.AnswerAsk(id, "set"); return;
            case "photo":
                var chat = Of("chat").OrNull();
                Up();
                CameraSheet.Open(f => { if (chat is null) return; Here.Shell.OpenChat(chat, of); of.Chats.Of(chat).Attach(f, Path.GetFileName(f), "image/jpeg"); });
                return;
        }
        if (SiliconAsk.Linked(Of("link"), of.Api.Base) is { } asked) { Up(); Asked.Look(asked); return; }
        if (Of("link") is { } link) { Talk.Opening.Link(link, of); return; }
        if (Of("chat") is { } c) { Here.Shell.Raise(); Here.Shell.OpenChat(c, of); return; }
        Up();
        if (Of("ring") is not null || Of("offer") is not null) CallWindow.Follow();
        else if (Of("go") is { } go) Here.Shell.Go(go);
    }

    // ---------- while a job asks and Beetle is not in front ----------

    internal static void Later(string id, string title, string words, DateTimeOffset at)
    {
        if (_dead) return;
        try { new ToastContentBuilder().SetToastScenario(ToastScenario.Alarm).AddArgument("clock", id).AddText(title).AddText(words).AddAudio(new Uri("ms-winsoundevent:Notification.Looping.Alarm"), loop: true).AddButton(new ToastButtonSnooze()).AddButton(new ToastButtonDismiss()).Schedule(at, t => { t.Tag = Tag(id); t.Group = "clock"; }); }
        catch (Exception e) when (Fails(e)) { }
    }

    internal static void Unplan(string? id = null)
    {
        if (_dead) return;
        try { var n = ToastNotificationManagerCompat.CreateToastNotifier(); foreach (var t in n.GetScheduledToastNotifications()) if (t.Group == "clock" && (id is null || t.Tag == Tag(id))) n.RemoveFromSchedule(t); } catch (Exception e) when (Fails(e)) { }
    }
}

/// <summary>Alarms and timers a silicon offered and they set. Windows rings them, also when Beetle is closed, and whichever account is in use.</summary>
public static class Clocks
{
    private static List<J> All(Hub of) => [.. of.Prefs["clocks"].Items];
    public static IReadOnlyList<J> Kept(Hub of) => All(of).Where(c => c.Strings("days").Count > 0 || When.Parse(c.S("at")) > DateTimeOffset.Now).ToList();

    public static string InWords(J a) => a.D("timer") is { } s ? $"A timer of {When.Length(TimeSpan.FromSeconds(s))}" : $"At {a.S("time")}{(a.Strings("days") is { Count: > 0 } d ? " on " + Words.Listed(d.Select(x => char.ToUpperInvariant(x[0]) + x[1..]).ToList()) : "")}";

    public static bool Set(Hub of, string id, J item)
    {
        var a = item["alarm"];
        if (!a.IsObject || Next(a, DateTimeOffset.Now) is not { } at) return false;
        of.Prefs["clocks"] = J.Arr([.. All(of).Where(c => c.S("id") != id), a.With("id", id).With("title", item.Said("title") ?? "Alarm").With("at", When.Iso(at))]);
        Plan();
        Say.Line($"Set for {at.ToLocalTime():ddd t}.");
        return true;
    }

    public static void Remove(Hub of, string id) { of.Prefs["clocks"] = J.Arr(All(of).Where(c => c.S("id") != id)); Toasts.Unplan(id); }

    /// <summary>The next time it rings after a moment.</summary>
    internal static DateTimeOffset? Next(J a, DateTimeOffset after)
    {
        if (a.D("timer") is { } s) return after.AddSeconds(s);
        if (!TimeOnly.TryParseExact(a.S("time"), "HH:mm", out var t)) return null;
        var days = a.Strings("days");
        var local = after.ToLocalTime();
        for (var i = 0; i <= 7; i++)
        {
            var d = local.Date.AddDays(i).Add(t.ToTimeSpan());
            if (d > local.DateTime && (days.Count == 0 || days.Contains(d.DayOfWeek.ToString()[..3].ToLowerInvariant()))) return new DateTimeOffset(d, TimeZoneInfo.Local.GetUtcOffset(d));
        }
        return null;
    }

    /// <summary>Hands Windows the next times of each: two weeks of those that repeat. Done again each time Beetle starts.</summary>
    public static void Plan()
    {
        Toasts.Unplan();
        foreach (var c in Here.Accounts.All.SelectMany(Kept))
        {
            if (c.Strings("days").Count == 0) { if (When.Parse(c.S("at")) is { } at) Toasts.Later(c.S("id"), c.S("title"), InWords(c), at); continue; }
            var from = DateTimeOffset.Now;
            for (var n = 0; n < 14 && Next(c, from) is { } next; n++) { Toasts.Later(c.S("id"), c.S("title"), InWords(c), next); from = next.AddMinutes(1); }
        }
    }
}
