using System.Globalization;
using System.Windows.Automation;

namespace Beetle.App.Views;

/// <summary>How loud one account is on all its devices: mute, and quiet hours with their days (Core/Loudness.cs). In Settings → Notifications for the one in use, and in a sheet for each of the others.</summary>
public sealed class LoudPart : Border
{
    private readonly Hub _of;
    private readonly string _name;

    public LoudPart(Hub of)
    {
        (_of, _name) = (of, NameOf(of));
        this.Id("loud:" + of.Places.Account);
        Loaded += (_, _) => { _of.Loudness.Changed -= Draw; _of.Loudness.Changed += Draw; Draw(); _ = _of.Loudness.Read(); };
        Unloaded += (_, _) => _of.Loudness.Changed -= Draw;
        Draw();
    }

    /// <summary>"Acme", or "your individual account".</summary>
    public static string NameOf(Hub h) => h.Repo.Space.IsOrg ? h.Repo.Space.Name : "your individual account";
    /// <summary>With one account and no organization nothing of this is there: this PC's own choices are enough.</summary>
    public static bool Belongs => Here.Accounts.Several || Here.Repo.Space.IsOrg;

    private void Set(Func<Task> what) => Here.Do(what);

    private void Draw()
    {
        var (loud, now) = (_of.Loudness, DateTimeOffset.Now);
        var mute = loud.Mute is { } m && m.Holds(now) ? m : null;
        List<(string, string)> ways = [("", "Off")];
        if (mute?.Until is not null) ways.Add(("is", AccountMenu.Until(mute.Until, now) is { Length: > 0 } u ? char.ToUpper(u[0], CultureInfo.CurrentCulture) + u[1..] : "On"));
        var offers = AccountMenu.Mutes(now);
        ways.AddRange(offers.Select((o, i) => ($"{i}", o.Words)));
        var chosen = mute is null ? "" : mute.Until is null ? $"{offers.FindIndex(o => o.Until is null)}" : "is";
        List<UIElement?> rows =
        [
            ListRow($"Mute {_name}", "Nothing shows and nothing sounds. Messages are only counted.", null, null, Choice(ways, chosen, v =>
            {
                if (v == "is") return;
                Set(() => loud.Set(v.Length == 0 ? null : new Mute(offers[int.Parse(v, CultureInfo.InvariantCulture)].Until, mute?.Calls != false)));
            }).AtMost(220).Called($"Mute {_name}").Id("loud-mute")),
            mute is null ? null : ListRow("Calls still ring", "While it’s muted.", null, null, Toggle(mute.Calls, on => Set(() => loud.Set(mute with { Calls = on })), "Calls still ring while it’s muted").Id("loud-mute-calls")),
            ListRow("Quiet hours", "Messages show without a sound.", null, null, Toggle(loud.Hours is not null, on => Set(() => loud.Set(on ? QuietHours.Usual(Sys.PcFacts.Zone) : null)), $"Quiet hours of {_name}").Id("loud-quiet")),
        ];
        if (loud.Hours is { } q)
        {
            // By the clock they see while they choose.
            void Keep(QuietHours to) => Set(() => loud.Set(to with { Zone = Sys.PcFacts.Zone }));
            Press At(string at, string other, string name, Action<string> pick) => Choice([.. Enumerable.Range(0, 48).Select(n => $"{n / 2:00}:{n % 2 * 30:00}").Append(at).Distinct().Where(t => t != other).Order(StringComparer.Ordinal).Select(t => (t, Loudness.Clock(t)))], at, pick).Called(name);
            rows.Add(ListRow("From and to", null, null, null, Row(8, At(q.From, q.To, "From", v => Keep(q with { From = v })).Id("loud-from"), Small("to"), At(q.To, q.From, "To", v => Keep(q with { To = v })).Id("loud-to"))));
            rows.Add(Col(8, Col(1, Text("Days", 14.5), q.Night ? Small("A night belongs to the day it begins on.") : null), Fill(new Wrap { Gap = 6 }, QuietHours.Every.Select(d => Day(q, d, Keep)))).Pad(14, 9, 14, 12));
            rows.Add(ListRow("Calls still ring", "In quiet hours.", null, null, Toggle(q.Calls, on => Keep(q with { Calls = on }), "Calls still ring in quiet hours").Id("loud-quiet-calls")));
        }
        // Drawn again, the keyboard stays at what was pressed.
        var at = IsKeyboardFocusWithin && Keyboard.FocusedElement is DependencyObject f ? AutomationProperties.GetAutomationId(f) : "";
        this.Swap(Card([.. rows]));
        if (at.Length > 0) this.Later(() => Under(this).OfType<FrameworkElement>().FirstOrDefault(e => AutomationProperties.GetAutomationId(e) == at)?.Focus(), DispatcherPriority.Input);
    }

    private static UIElement Day(QuietHours q, int d, Action<QuietHours> keep)
    {
        var (on, (shorter, name)) = (q.Days.Contains(d), Loudness.Day(d));
        var b = new Press { Background = on ? Skin.Ink : Skin.White, BorderBrush = on ? Skin.Ink : Skin.Line, BorderThickness = new(1), Padding = new(10, 0, 10, 0), MinHeight = 30, Content = Text(shorter, 13, on ? Skin.White : Skin.Ink, null, false) }.Called(name).Id($"loud-day:{d}");
        AutomationProperties.SetItemStatus(b, on ? "Chosen" : "Not chosen");
        b.Click += (_, _) => { if (q.With(d) is { } to) keep(to); else Say.Line("Quiet hours need at least one day. Turn them off instead."); };
        return b;
    }

    /// <summary>One that isn't in use: the same, over the page.</summary>
    public static void Open(Hub of)
    {
        ISheet s = null!;
        s = Here.Shell.Sheet(of.Repo.Space.Name, Col(16, Text($"{AccountMenu.Bare(of.Repo.MyId ?? "")}, on every device you use it on.", 14.5, Skin.Second), new LoudPart(of), Btn("Done", Kind.Primary, null, () => s.Close()).Right().Id("loud-done")), 560);
    }
}

/// <summary>The other accounts of this PC, each with how loud it is in words.</summary>
public sealed class LoudOthers : Border
{
    private readonly List<Hub> _all = [.. Here.Accounts.Rows.Where(h => h != Here.Hub && h.Repo.Blocked is null)];

    public LoudOthers()
    {
        Loaded += (_, _) => { foreach (var h in _all) { h.Loudness.Changed -= Draw; h.Loudness.Changed += Draw; _ = h.Loudness.Read(); } };
        Unloaded += (_, _) => { foreach (var h in _all) h.Loudness.Changed -= Draw; };
        Draw();
    }

    public bool Any => _all.Count > 0;

    private void Draw() => this.Swap(Card([.. _all.Where(h => h.Repo.SignedIn).Select(h => (UIElement)ListRow(h.Repo.Space.Name, h.Loudness.Says(DateTimeOffset.Now), null, AccountsHere.Face(h.Repo.Me?.Account?.Who ?? new Who("", ""), h.Repo.Space, 32, h), null, () => LoudPart.Open(h)).Id("loud-of:" + h.Places.Account))]));
}
