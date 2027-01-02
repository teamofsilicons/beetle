namespace Beetle.App.Views;

/// <summary>"Updates and apps" in Settings: this Beetle's version and whether a newer one waits (also one that was put away
/// above the chats), what is new in it, and Beetle for other devices. A page that is drawn again keeps the one it has.</summary>
public sealed class UpdatesPart : Border
{
    private IReadOnlyList<AppOut> _apps = [];
    private bool _looked;

    public UpdatesPart()
    {
        Draw();
        Loaded += (_, _) => { Here.Updates.Changed -= Draw; Here.Updates.Changed += Draw; Draw(); if (!_looked) { _looked = true; Here.Do(Look_); } };
        Unloaded += (_, _) => Here.Updates.Changed -= Draw;
    }

    private async Task Look_()
    {
        await Here.Updates.Look();
        // A Beetle from before this has no such answer: the link is there all the same.
        try { _apps = AppOut.From(await Here.Api.Get("/api/apps")); Draw(); } catch (ApiError) { }
    }

    private void Draw()
    {
        var u = Here.Updates;
        var mine = _apps.FirstOrDefault(a => a.Id == "windows");
        var held = _apps.SelectMany(a => a.Devices.Select(d => (App: a, Device: d))).ToList();
        Child = Col(0,
            Section("Beetle for Windows"),
            Card(ListRow(u.Newest is { } r ? $"Beetle {r.Name} is ready" : $"Version {Here.Version}", u.Problem ?? (u.Newest is not null ? $"You have {Here.Version}" : u.Answered ? "Up to date" : "Looking…"), "bug-beetle", null,
                u.Part is { } part ? Small($"{part * 100:0}%") : u.Newest is not null ? Btn("Update", Kind.Accent).Does(UpdateStrip.Now).Id("update-here") : Btn("Look for updates", Kind.Quiet).Does(Ask).Id("update-look"))),
            mine is { Version: { } v, News.Count: > 0 } ? Section($"What is new in {v}") : null,
            mine is { Version: not null, News.Count: > 0 } ? Card(Col(7, [.. mine.News.Select(n => (UIElement)Row(8, Text("•", 14.5, Skin.Faint).Top(), Text(n, 14.5).Grow()))]).Pad(14, 11)) : null,
            held.Count > 0 ? Section("On your devices") : null,
            held.Count > 0 ? Card([.. held.Select(h => (UIElement)ListRow(h.Device.Name, Said(h.App, h.Device), Of(h.App.Id), null, h.Device.Waits && h.App.Id != "windows" ? Badge("Update there", Skin.AccentStrong, Skin.AccentSoft) : null))]) : null,
            Section("Beetle for every device"),
            Card([.. _apps.Where(a => a.Url is not null).Select(a => (UIElement)ListRow($"Beetle for {a.Name}", a.About, Of(a.Id))),
                ListRow("One link for all of them", "Send it to yourself. It gives each device its own app.", "link-simple", null, Row(6, Btn("Copy", Kind.Second, null, () => { Clipboard.SetText(Link); Say.Line("Copied."); }), Btn("Open", Kind.Quiet, null, () => Web.Open(Link))))]));
    }

    private static string Link => Here.Api.Base.TrimEnd('/') + "/get";
    private static string Of(string id) => id switch { "macos" => "laptop", "windows" => "desktop", _ => "device-mobile" };
    private static string Said(AppOut a, AppOut.Holder d)
    {
        var has = d.Version is { } v ? $"Beetle {v}" : "Beetle";
        return d.Waits ? $"{has} · {a.Version ?? "a newer one"} is ready" : d.Version is not null && a.Version is not null ? $"{has} · up to date" : has;
    }

    private static async Task Ask()
    {
        var u = Here.Updates;
        await u.Look(true);
        if (u.Newest is null) Say.Line(u.Problem ?? "This is the newest one.");
    }
}
