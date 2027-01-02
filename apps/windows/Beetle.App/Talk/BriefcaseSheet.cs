namespace Beetle.App.Talk;

/// <summary>Choosing a file in their Silicon Briefcase: their drives, what was shared with them, and a search. Answers its link.</summary>
public static class BriefcaseSheet
{
    public static void Open(Action<string> pick)
    {
        var path = new Stack<(string Name, Action Show)>();
        var (head, list) = (new Border(), new Border { MinHeight = 260 });
        var find = new Box { Hint = "Search Briefcase" };
        var turn = 0;
        ISheet sheet = null!;
        FrameworkElement Line(J e, string? extra) => e.S("type") == "folder"
            ? ListRow(e.S("name"), extra, "folder", click: () => Into(e.S("name"), e.S("web")))
            : ListRow(e.S("name"), string.Join(" · ", new[] { extra, e.Lo("size") is { } n ? Words.Bytes(n) : null }.OfType<string>().Where(x => x.Length > 0)), Icon_(e), click: () => { if (e.Said("web") is not { } link) return; sheet.Close(); pick(link); });
        static string Icon_(J e) => e.S("mime") is var m && m.StartsWith("image/", StringComparison.Ordinal) ? "image" : m.StartsWith("video/", StringComparison.Ordinal) ? "film-strip" : m.StartsWith("audio/", StringComparison.Ordinal) ? "speaker-high" : "file-text";
        void Head() => head.Child = path.Count < 2 ? null : Row(6, IconBtn("caret-left", "Back", () => { path.Pop(); path.Peek().Show(); Head(); }, 30), Text(path.Peek().Name, 14.5, null, FontWeights.Medium, false).Grow());
        async void Read(Func<Task<FrameworkElement>> how)
        {
            var mine = ++turn;
            list.Child = new Dots { Margin = new(14), HorizontalAlignment = HorizontalAlignment.Center };
            FrameworkElement got;
            try { got = await how(); } catch (ApiError e) { got = Refused(e, () => Read(how)); }
            if (mine == turn) list.Child = got;
        }
        FrameworkElement Refused(ApiError e, Action again) => e.Body["error"]["details"].S("state") == "not_asked" ? NotYet() : Col(10, Small(e.Saying), Btn("Try again", Kind.Second, null, again).Left()).Pad(6);
        FrameworkElement NotYet() => Empty("briefcase", "Sign in again to use Briefcase here", "It was added after you signed in. Your drafts stay.", Btn("Sign in again", Kind.Primary, null, () => { sheet.Close(); SigningIn.Again(Here.Hub); }));
        FrameworkElement Rows(IEnumerable<FrameworkElement> all, string none) => all.ToList() is { Count: > 0 } rows ? Card([.. rows]) : Small(none).Pad(6);

        void Into(string name, string web)
        {
            void Show() => Read(async () =>
            {
                var body = Col(8);
                async Task More_(string cursor)
                {
                    var r = await Here.Api.Get($"/api/open/briefcase?u={web.Enc()}{(cursor.Length > 0 ? "&cursor=" + cursor.Enc() : "")}");
                    var items = r["items"].Items.OrderBy(e => e.S("type") == "folder" ? 0 : 1).Select(e => Line(e, null));
                    body.Children.Add(Rows(items, "Nothing in here."));
                    if (r.Said("next") is { } next) { Press more = null!; more = Btn("Show more", Kind.Quiet).Does(async () => { await More_(next); body.Children.Remove(more); }); body.Children.Add(more); }
                }
                await More_("");
                return body;
            });
            path.Push((name, Show));
            Head();
            Show();
        }
        void Home() => Read(async () =>
        {
            var r = await Here.Api.Get("/api/open/briefcase/home");
            if (!r.B("signedIn"))
            {
                var state = (await Here.Api.Get("/api/access"))["apps"]["briefcase"].S("state");
                return state switch
                {
                    "not_asked" => NotYet(), "denied" => Empty("briefcase", "Briefcase isn’t connected", "You said no when you signed in. To use it here, sign in again and allow it.", Btn("Sign in again", Kind.Second, null, () => { sheet.Close(); SigningIn.Again(Here.Hub); })),
                    _ => Col(10, Small("Briefcase doesn’t answer now."), Btn("Try again", Kind.Second, null, Home).Left()).Pad(6),
                };
            }
            var shared = r["shared"].Items;
            return Col(0, Rows(r["drives"].Items.Select(d => { var own = d.S("relation") == "own"; var name = own ? "My Briefcase" : $"{d["owner"].S("name")}’s Briefcase"; return ListRow(name, null, own ? "briefcase" : "robot", click: () => Into(name, d.S("web"))); }), "No drives."),
                shared.Count == 0 ? null : Section("Shared with you"), shared.Count == 0 ? null : Card([.. shared.Select(e => (UIElement)Line(e, e.Said("from")))]));
        });

        find.Changes(async q =>
        {
            var mine = ++turn;
            await Task.Delay(250);
            if (mine != turn) return;
            if (q.IsBlank()) { path.Peek().Show(); return; }
            Read(async () => Rows((await Here.Api.Get($"/api/open/briefcase/search?q={q.Trim().Enc()}"))["items"].Items.Select(e => Line(e, e.S("path").Split('/') is { Length: > 1 } p ? string.Join('/', p[..^1]) : null)), "Nothing found."));
        });
        path.Push(("Briefcase", Home));
        sheet = Here.Shell.Sheet("Choose from Briefcase", Col(10, find, head, list), 480);
        Home();
    }
}
