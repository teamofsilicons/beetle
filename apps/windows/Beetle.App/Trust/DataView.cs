using System.Windows.Automation;

namespace Beetle.App.Views;

/// <summary>A copy of what is somebody's: as it stands now, and then as it goes on.</summary>
public sealed class CopyView : Border
{
    private readonly MyData _m;
    private string _is = "";

    public CopyView(MyData m)
    {
        _m = m;
        this.Id("data-copy").Read();
        Loaded += (_, _) => { _m.Changed -= Draw; _m.Changed += Draw; Draw(); };
        Unloaded += (_, _) => _m.Changed -= Draw;
        Draw();
    }

    private void Draw()
    {
        if (_m.Copy is not { IsObject: true } c || _is == c.ToString()) return;
        _is = c.ToString();
        var w = c["words"];
        Press Go(string words, Kind kind, Func<Task> go) => Btn(words, kind).Does(go).Id("copy-go");
        var (about, end) = c.S("state") switch
        {
            "making" => (w.S("making"), (UIElement)new Dots().At(v: VerticalAlignment.Center)),
            "ready" => ($"{TrustWords.Filled(w.S("ready"), ("day", TrustWords.LongDay(c.Said("until"))))}{(c.D("size") is > 0 and { } n ? $" ({TrustWords.Size(n)})" : "")}", Go(w.S("get"), Kind.Primary, Get)),
            "failed" => (w.S("again"), Go(w.S("retry"), Kind.Second, _m.Make)),
            _ => (w.S("text"), Go(w.S("button"), Kind.Second, _m.Make)),
        };
        var notes = c.S("state") != "ready" ? [] : c["parts"].Items.Where(p => p.Said("note") is not null).Select(p => $"{p.S("file")}: {p.S("note")}").ToList();
        this.Called($"{w.S("title")}. {about}");
        this.Swap(Card(Col(0, Row(14, Col(2, Text(w.S("title"), 14.5), Small(about)).Grow().At(v: VerticalAlignment.Center), end).Pad(14, 11), notes.Count == 0 ? null : TrustParts.Lines(notes).Pad(14, 0, 14, 12))));
    }

    private async Task Get()
    {
        var d = new Microsoft.Win32.SaveFileDialog { FileName = "my-beetle-data.zip", DefaultExt = "zip", Filter = "ZIP|*.zip", OverwritePrompt = true };
        if (d.ShowDialog(Here.Shell) != true) return;
        // What came half isn't left where they would take it for the whole.
        var part = d.FileName + ".part";
        try
        {
            await using (var f = File.Create(part)) await _m.Download(f);
            File.Move(part, d.FileName, true);
        }
        finally { File.Delete(part); }
        Ui.Say.Line("Saved.", "Show it", () => Talk.ChatFiles.Reveal(d.FileName));
    }
}

/// <summary>
/// "Your data": their birthday, a copy, and deleting the account. What goes and what stays is there before anything can be
/// pressed. It stands in Settings, and opens from the terms for somebody who would rather not agree to them.
/// </summary>
public sealed class DataView : Border, IDisposable
{
    private readonly MyData _m = new(Here.Hub);
    private bool _drawn;

    /// <summary>What the page is called, once it is known.</summary>
    public event Action<string>? Titled;

    public DataView()
    {
        Child = new Dots().Left().Pad(6, 20, 0, 0);
        _m.Changed += Draw;
        _ = _m.Read();
    }
    public void Dispose() { _m.Changed -= Draw; _m.Dispose(); }

    private void Draw()
    {
        // Once it is there the copy goes on by itself, and what is being typed stays.
        if (_drawn) return;
        if (_m.All is not { } d) { if (_m.Problem is { } e) Child = OrgParts.Failed(e, () => { Child = new Dots().Left(); _ = _m.Read(); }).Pad(0, 14, 0, 0); return; }
        _drawn = true;
        Titled?.Invoke(d.S("title"));
        var b = d["birthday"];
        Child = Col(0, !b.IsObject ? null : Card(ListRow(TrustWords.Filled(b.S("title"), ("date", TrustWords.LongDay(b.Said("day")))), b.S("text")).Id("data-birthday")).Pad(0, 14, 0, 0),
            new CopyView(_m).Pad(0, 14, 0, 0), Leaves().Pad(0, 14, 0, 0));
    }

    private FrameworkElement Leaves()
    {
        var (l, w) = (_m.Leave, _m.Leave["words"]);
        var more = new Border().Id("leave-more");
        Press open = null!;
        void Open(bool on)
        {
            more.Child = on ? What(l, w, () => { Open(false); open.Focus(); }) : null;
            AutomationProperties.SetItemStatus(open, on ? "Open" : "");
            if (on) this.Later(() => more.BringIntoView());
        }
        open = Btn(w.S("button"), Kind.Second, null, () => Open(more.Child is null)).Id("leave-open");
        return Round(Col(0, Row(14, Col(2, Text(w.S("title"), 14.5), Small(w.S("text"))).Grow().At(v: VerticalAlignment.Center), open).Pad(14, 11), more), Skin.White, 14, null, Skin.Line).Id("data-leave");
    }

    private FrameworkElement What(J l, J w, Action keep)
    {
        var end = new Border();
        var sure = false;
        void End()
        {
            if (_m.Wall is { } wall)
            {
                end.Child = OrgParts.Noted($"{wall.S("message")} {wall.S("hint")}".Trim(), Btn("Try again", Kind.Second).Does(async () => { await _m.Read(); if (_m.Problem is { } e) throw e; End(); }).Id("leave-again")).Id("leave-wall");
                return;
            }
            var ids = l["silicons"].Items;
            var delete = false;
            var typed = new Box().Called(w.S("confirm")).Id("leave-confirm");
            var go = Btn(w.S("button"), Kind.Danger).Id("leave-go");
            go.IsEnabled = false;
            go.Does(async () => { if (sure) await _m.Go(ids.Count == 0 ? null : delete); });
            typed.Changes(v => go.IsEnabled = sure = _m.Sure(v));
            end.Child = Col(14, ids.Count == 0 ? null : Col(3, TrustParts.Head(w["silicons"].S("title")), Small(string.Join(", ", ids.Select(s => s.S("name")))),
                    TrustParts.Ways(w["silicons"].S("title"), [("keep", w["silicons"].S("keep")), ("delete", w["silicons"].S("delete"))], "keep", v => delete = v == "delete").Pad(-8, 2, 0, 0)),
                Col(5, Small(w.S("confirm"), Skin.Second), typed.AtMost(340).Left().With(b => b.MinWidth = 260)), Fill(new Wrap { Gap = 8 }, [go, Btn(w.S("keep"), Kind.Second, null, keep).Id("leave-keep")]));
        }
        End();
        return new Border
        {
            BorderBrush = Skin.Line, BorderThickness = new(0, 1, 0, 0), Padding = new(14, 14, 14, 16),
            Child = Col(10, [TrustParts.Head(w.S("goes_title")), TrustParts.Lines(w["goes"].Items.Select(x => x.Text ?? "")), TrustParts.Head(w.S("stays_title")).Pad(0, 6, 0, 0), TrustParts.Lines(w["stays"].Items.Select(x => x.Text ?? ""), true),
                .. l["orgs"].Items.Select(o => (UIElement)Text(o.S("text"), 14, Skin.Second)), end.Pad(0, 6, 0, 0)]),
        };
    }
}
