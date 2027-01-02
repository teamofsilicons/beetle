namespace Beetle.App.Views;

/// <summary>A new silicon: who it is, then Create. The rest is one press away, and has good answers already.</summary>
public sealed class CreatePage : Page_
{
    private readonly Creating _m;
    private readonly Border _photo = new(), _hint = new(), _foot = new();
    private bool _advanced, _typedId;
    private string _is = "";
    private UseField? _use;

    private readonly bool _second;

    /// <param name="resume">One that was begun before.</param>
    /// <param name="second">It is their first one, and its Home was just made.</param>
    public CreatePage(string? resume, bool second = false) : base(resume is null ? "New silicon" : "Finish your silicon", 520)
    {
        _second = second;
        _m = new Creating(Here.Hub, resume);
        if (resume is null && Here.Hub.Asks.Take() is { } asked) { _m.Fill(asked); _advanced = asked.Form["advanced"].IsObject; }
        While(() => _m.Changed += Draw, () => _m.Changed -= Draw);
        Draw();
        _ = _m.Load();
    }
    public override void Dispose() { base.Dispose(); _use?.Close(); }

    private void Draw()
    {
        // It couldn't be made in the name it is made in: the organization's owners and admins were asked for it.
        if (_m.Wished && _m.Org is { } asked)
        {
            if (_is == "asked") return;
            _is = "asked";
            Head.Show(false);
            Body.Child = AskPage.Asked_(asked, _m.Name.Trim());
            return;
        }
        if (_m.Made is { } made)
        {
            if (_is == "made") return;
            _is = "made";
            if (_m.Missed is { } missed) Say.Line(missed);
            Here.Shell.OpenChat("s:" + made.Handle);
            return;
        }
        if (_m.Asks is { } a) Approve(a); else { _asking?.Close(); _asking = null; }
        if (_m.Deploying || _m.Failed || _m.Steps.Count > 0 && _m.Spec is not null) { _is = "steps"; Steps(); return; }
        if (_is != "form") { _is = "form"; Form(); }
        Bits();
    }

    // ---------- who it is ----------

    private void Bits()
    {
        _photo.Child = _m.Photo is { } p && Pictures.Decode(p.Data, 260) is { } img ? new Border { Width = 104, Height = 104, CornerRadius = new(26), Background = new ImageBrush(img) { Stretch = Stretch.UniformToFill } } : new Avatar(new Who("si:new", _m.Name, null, "silicon", null, _m.Seed), 104);
        _hint.Child = Small(_m.Hint, _m.HintGood switch { true => Skin.Good, false => Skin.Bad, _ => Skin.Soft });
        _foot.Child = Col(10, _m.Problem is { } bad ? Note(bad, true) : null, _m.NeedsHome ? Btn("Connect an AI account", Kind.Second, "plugs-connected", () => Here.Shell.Go("home")) : null,
            (_m.Asked is null ? Btn("Create", Kind.Primary) : Asked.Yes("Create")).Does(_m.Deploy).With(b => { b.MinHeight = 42; b.IsEnabled = _m.Ready; }).Id("create"));
    }

    private void Form()
    {
        var name = new Box { Text = _m.Name, Hint = "Scout", FontSize = 17 }.Id("silicon-name");
        var id = new Box { Text = _m.Handle, Hint = "scout" }.Id("silicon-id");
        var about = new Box { Text = _m.About, Hint = "What is it for? (you can leave this)", AcceptsReturn = true, TextWrapping = TextWrapping.Wrap, MinHeight = 76, VerticalContentAlignment = VerticalAlignment.Top };
        var setting = false;
        name.Changes(v => { _m.Named(v); if (!_typedId) { setting = true; id.Text = _m.Handle; setting = false; } });
        id.Changes(v => { if (setting) return; _typedId = v.Length > 0; var c = SiliconId.Clean(v); if (c != v) { setting = true; id.Text = c; id.CaretIndex = c.Length; setting = false; } _m.Handled(c); });
        about.Changes(v => _m.About = v);
        Body.Child = Col(18, _second ? FirstHome.Steps(Here.Repo.Me?.Org, 2).Pad(0, 0, 0, 0) : null, _m.Asked is { } by ? Row(8, Small($"{by.By} asked for this one. Change what you like, then create it.").Grow(), Btn("Start an empty one", Kind.Quiet, null, () => Here.Shell.Go("new")).Id("start-empty")) : null,
            Col(9, _photo.Middle(), Row(6, Btn("Another face", Kind.Quiet, "shuffle", _m.Shuffle), Btn("Use a photo", Kind.Quiet, "camera", () => { if (Photos.Choose() is { } p) _m.Pick(p.Data, p.Mime); })).Middle()),
            Col(5, Small("Name"), name), Col(5, Small("Id"), Row(6, Text("si:", 15, Skin.Soft), id.Grow(), _m.After.Length == 0 ? null : Text(_m.After, 15, Skin.Soft, null, false).AtMost(200).Id("silicon-after")), _hint), Col(5, Small("About"), about),
            _m.Org is { } org ? Small($"It belongs to {org.Name}.", Skin.Second).Id("belongs") : null, _m.Org is { } its && _m.Spec is null ? _use ??= new UseField(_m, its) : null,
            More("Advanced", Advanced, _advanced, on => _advanced = on), _foot);
        name.Loaded += (_, _) => name.Focus();
        Bits();
    }

    private FrameworkElement Advanced()
    {
        var zone = new Box { Text = _m.TimeZone, Hint = "Europe/Berlin" }.Changes(v => _m.TimeZone = v.Trim());
        var (minds, apps, told) = (new Border { Child = new Dots() }, new Border { Child = new Dots() }, new Border());
        var chosen = new Border { Child = Col(16, Col(6, Small("What it thinks with"), minds), Col(6, Small("Prompts and DNA"), told), Col(6, Small("Apps it can use"), apps)) };
        var bad = new Border();
        var set = _m.Setup;
        var models = J.Null;
        void Thinks() => minds.Child = Col(10, [.. set.Minds.Select(x => (UIElement)ModelPick.Card(x.S("name"), models, set.ModelOf(x.S("name")), x.S("model"), set.OptionsOf(x.S("name")), null,
            set.ModelOf(x.S("name")).Length == 0 ? null : () => { set.SetModel(x.S("name"), ""); Thinks(); }, v => { set.SetModel(x.S("name"), v == x.S("model") ? "" : v); Thinks(); Sure(); }, o => { set.SetOptions(x.S("name"), o); Thinks(); Sure(); }))]);
        var turn = 0;
        async void Sure() { var mine = ++turn; await Task.Delay(400); if (mine != turn) return; var words = await set.Check(); if (mine == turn) bad.Child = words is null ? null : Note(words, true); }
        Here.Do(async () =>
        {
            await set.Load();
            if (set.Here != true) { chosen.Child = Small("What it thinks with, is told and may use can be changed in its settings once it is made."); return; }
            models = await Here.Api.Get("/api/home/models");
            Thinks();
            var editor = new MindsEditor(set, _m.Name.OrNull() ?? "it");
            editor.Changed += Sure;
            editor.Draw();
            told.Child = editor;
            var all = (await Here.Api.Get("/api/catalog/apps"))["items"].Items.Where(a => !a.B("core") && !set.CoreApps.Contains(a.S("id"))).OrderByDescending(a => set.Apps.Contains(a.S("id"))).ToList();
            apps.Child = Card([.. all.Select(a => (UIElement)ListRow(Creating.AppName(a.S("id")) is var n && n != a.S("id") ? n : a.Said("name") ?? n, a.Said("tagline"), null, null, Toggle(set.Apps.Contains(a.S("id")), on => set.SetApp(a.S("id"), on), a.S("id"))))]);
        });
        return Col(16, bad, chosen, Col(5, Small("Its time zone"), zone, Small("Its own clock, for reminders and mornings.")));
    }

    // ---------- being made ----------

    private void Steps()
    {
        FrameworkElement Mark(DeployStep s) => s.State switch { StepState.Done => Icon("check-circle", 20, Skin.Good), StepState.Bad => Icon("x-circle", 20, Skin.Bad), StepState.Run => new Dots(), _ => Icon("circle", 20, Skin.LineStrong) };
        Body.Child = Col(16,
            Row(14, new Avatar(_m.Spec?.Who ?? new Who("si:" + _m.Handle, _m.Name, null, "silicon", null, _m.Seed), 60), Col(1, Title(_m.Spec?.Name ?? _m.Name), Small(_m.Failed ? "Not made yet" : "This takes a minute or two. You can go on with something else."))),
            Card([.. _m.Steps.Select(s => (UIElement)ListRow(s.Label, s.Detail.OrNull(), null, Mark(s).Wide(22)))]),
            _m.Problem is { } bad ? Note(bad, true) : null,
            _m.Issues.Count > 0 ? Rich.Code(string.Join('\n', _m.Issues)) : null,
            _m.NeedsHome ? Btn("Connect an AI account", Kind.Primary, null, () => Here.Shell.Go("home")).Left() : null,
            _m.Failed ? Row(8, Btn("Try again", Kind.Primary).Does(_m.Deploy), _m.IdTaken || _m.Spec is null ? Btn("Change who it is", Kind.Second, null, () => { _m.Edit(); _is = ""; Draw(); }) : null) : null);
    }

    private ISheet? _asking;
    private Approval? _asked;
    private void Approve(Approval a)
    {
        if (a == _asked && _asking is not null) return;
        _asked = a;
        _asking?.Close();
        _asking = Here.Shell.Sheet("Let Beetle make silicons", Approving(_m, a), 440, () => { if (_asked == a && _m.Asks == a) { _asked = null; _asking = null; _m.CloseApproval(); } });
    }
    internal static FrameworkElement Approving(Creating m, Approval a) => Col(16, Text("Silicon Accounts asks you once whether Beetle may look after your silicons’ accounts.", 14.5, Skin.Second), a.Problem is { } bad ? Text(bad, 14, Skin.Bad) : null,
            a.Code is { } code ? Row(10, Small("Your code"), new Selectable { Text = code, FontFamily = Skin.Mono, FontSize = 20, Foreground = Skin.Ink }) : null,
            a.Link is { } link ? Row(12, Btn("Approve in the browser", Kind.Primary, "arrow-square-out", () => Web.Open(link)), new Dots()) : Btn("Go on", Kind.Primary, null, m.BeginApproval).Left());
}
