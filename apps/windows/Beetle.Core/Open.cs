using System.Text.RegularExpressions;

namespace Beetle.Core;

// What Beetle opens itself (docs/open-natively.md, "For the phone apps" and "Round 7"): which links it
// may, what the viewer page's address is, what that page tells the window around it, what that window
// may load, and what a sign-in may use. Nothing here draws anything.

/// <summary>Links as Beetle tells them apart, from the link alone.</summary>
public static partial class OpenLinks
{
    private static readonly HashSet<string> Services = ["briefcase", "api.briefcase", "backend.briefcase", "write", "backend.write", "calc", "backend.calc", "dm", "backend.dm", "ring", "backend.ring"];
    private static readonly HashSet<string> Pages = ["html", "htm", "php", "asp", "aspx", "jsp", "cgi"];
    private const string Site = ".teamofsilicons.com";

    [GeneratedRegex(@"\.([a-z0-9]{1,8})\z", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)] private static partial Regex Ending();

    internal static Uri? Web(string? url) => Uri.TryCreate(url, UriKind.Absolute, out var u) && u.Scheme is "https" or "http" && u.Host.Length > 0 ? u : null;

    /// <summary>Scheme, host and port as one. Null for anything that is no web address.</summary>
    public static string? Origin(string? url) => Web(url) is { } u ? $"{u.Scheme}://{u.IdnHost.ToLowerInvariant()}:{u.Port}" : null;
    public static bool SameOrigin(string? url, string beetle) => Origin(url) is { } a && a == Origin(beetle);

    private static string? Service(Uri u) => u.Host.ToLowerInvariant() is var h && h.EndsWith(Site, StringComparison.Ordinal) && Services.Contains(h[..^Site.Length]) ? h[..^Site.Length] : null;

    /// <summary>Which of the carbon's apps a link leads into; null for any other link.</summary>
    public static string? App(string? url) => Web(url) is { } u ? Service(u) switch { "api.briefcase" or "backend.briefcase" => "briefcase", "backend.write" => "write", "backend.calc" => "calc", "backend.dm" => "dm", "backend.ring" => "ring", ("briefcase" or "write" or "calc" or "dm" or "ring") and var a => a, _ => null } : null;

    /// <summary>Worth asking Beetle about: one of the services, a chat of this Beetle, or a file on the web.</summary>
    public static bool Wants(string? url, string beetle)
    {
        if (Web(url) is not { } u) return false;
        if (Service(u) is not null) return u.Scheme == "https" && u.AbsolutePath.Length > 1;
        if (SameOrigin(url, beetle)) return u.Fragment is var f && (f.StartsWith("#/c/", StringComparison.Ordinal) || f.StartsWith("#/s/", StringComparison.Ordinal) || f.StartsWith("#/invite/", StringComparison.Ordinal));
        return Ending().Match(u.AbsolutePath) is { Success: true } m && !Pages.Contains(m.Groups[1].Value.ToLowerInvariant());
    }

    /// <summary>The Briefcase link of a file sent in a chat, when it has one: it is opened by that, as this carbon.</summary>
    public static string? Briefcase(Attachment a)
    {
        if (Web((a.Link.OrNull() ?? a.Url).Trim()) is not { Scheme: "https", IsDefaultPort: true, UserInfo: "" } u || u.AbsolutePath.Length < 2) return null;
        return Service(u) switch
        {
            "briefcase" => u.AbsoluteUri,
            ("api.briefcase" or "backend.briefcase") when u.AbsolutePath.StartsWith("/api/v1/paths/", StringComparison.Ordinal) || u.AbsolutePath.StartsWith("/api/v1/public/", StringComparison.Ordinal) => u.AbsoluteUri,
            _ => null,
        };
    }
}

/// <summary>One thing the viewer page can show: the part of its address after "#". The page draws no bar of its own, and is light as the app is.</summary>
public sealed partial record OpenWhat(string Hash, string Title, string? Web = null)
{
    private const string How = "&bare=1&theme=light";

    [GeneratedRegex(@"^/api/media\?u=([A-Za-z0-9_.%~-]+)\z", RegexOptions.CultureInvariant)] private static partial Regex MediaRef();

    /// <summary>Any link its card called "viewer" or "window".</summary>
    public static OpenWhat Link(string url) => new($"u={url.Enc()}{How}", "", url);

    /// <summary>Briefcase from the top.</summary>
    public static OpenWhat Browse() => new($"browse=1{How}", "Briefcase");

    /// <summary>A file sent in a chat, when it came through Beetle. Null for one that did not, or is only on this PC yet.</summary>
    public static OpenWhat? Media(Attachment a, string beetle)
    {
        if (OpenLinks.Briefcase(a) is { } link) return Link(link) with { Title = a.Name };
        var at = a.Url.StartsWith(beetle + "/", StringComparison.Ordinal) ? a.Url[beetle.Length..] : a.Url;
        if (MediaRef().Match(at) is not { Success: true } m) return null;
        var name = a.Name.OrNull() ?? "File";
        return new($"m={m.Groups[1].Value}&n={Cut(name, 200).Enc()}&t={Cut(a.Mime ?? "", 100).Enc()}&s={a.Size}{How}", name);
    }

    internal static string Cut(string s, int most) => s.Length <= most ? s : s[..(char.IsHighSurrogate(s[most - 1]) ? most - 1 : most)];
}

/// <summary>One thing the page's own bar would offer beyond download, share, "open in", back and close.</summary>
public sealed record OpenAct(string Id, string Label, string Icon, bool Primary = false, bool Disabled = false)
{
    /// <summary>What the page takes to press it.</summary>
    public string Press => "do:" + Id;
    /// <summary>An answer to what the page is in the middle of (editing): shown as a word, in place of the bar's other buttons.</summary>
    public bool Word => Id is "cancel" or "save" or "done";
}

/// <summary>What the page says of itself, for the bar around it.</summary>
public sealed record OpenBar
{
    public string Title { get; init; } = "";
    public string Sub { get; init; } = "";
    public string Icon { get; init; } = "file";
    /// <summary>Its address on its own site, and what that site is called.</summary>
    public string Web { get; init; } = "";
    public string Site { get; init; } = "";
    /// <summary>Where its bytes are, when it can be downloaded.</summary>
    public string Download { get; init; } = "";
    /// <summary>How many things are open one inside another: more than one, and there is a way back.</summary>
    public int Depth { get; init; } = 1;
    public IReadOnlyList<OpenAct> Actions { get; init; } = [];

    public IReadOnlyList<OpenAct> Words => Actions.Where(a => a.Word).ToList();
    public OpenAct? Edit => Words.Count > 0 ? null : Actions.FirstOrDefault(a => a.Id == "edit");
    public IReadOnlyList<OpenAct> More => Words.Count > 0 ? [] : Actions.Where(a => a.Id != "edit").ToList();
    /// <summary>Something was typed that is not saved yet.</summary>
    public bool Unsaved => Actions.Any(a => a is { Id: "save", Disabled: false });

    public bool Equals(OpenBar? o) => o is not null && (Title, Sub, Icon, Web, Site, Download, Depth) == (o.Title, o.Sub, o.Icon, o.Web, o.Site, o.Download, o.Depth) && Actions.SequenceEqual(o.Actions);
    public override int GetHashCode() => HashCode.Combine(Title, Sub, Web, Depth, Actions.Count);
}

/// <summary>What the viewer page tells the window around it: <c>{ beetleOpen: 1, type, … }</c>.</summary>
public abstract partial record OpenMessage
{
    /// <summary>What is shown, or what it is called, changed (<c>ready</c>, <c>title</c>).</summary>
    public sealed record Shows(OpenBar Bar) : OpenMessage;
    public sealed record Save(string Url, string Name) : OpenMessage;
    public sealed record External(string Url) : OpenMessage;
    public sealed record Share(string Link, string Title) : OpenMessage;
    public sealed record Picked(string Link, string Name) : OpenMessage;
    public sealed record Copy(string Text) : OpenMessage;
    public sealed record Follow(string Href) : OpenMessage;
    /// <summary>"Sign in again" was pressed: this sign-in never asked for <paramref name="App"/>.</summary>
    public sealed record SignIn(string App) : OpenMessage;
    public sealed record Close : OpenMessage;

    [GeneratedRegex(@"^[A-Za-z0-9_-]{1,40}\z", RegexOptions.CultureInvariant)] private static partial Regex Plain();

    /// <summary>Null for anything that is not the page's own message, or a kind this app doesn't know.</summary>
    public static OpenMessage? Read(string? json)
    {
        if (J.Parse(json) is not { IsObject: true } m || m["beetleOpen"] is not { IsNumber: true, Number: 1 }) return null;
        string S(string key) => m[key].IsText ? m.S(key) : "";
        return S("type") switch
        {
            "ready" or "title" => new Shows(new OpenBar
            {
                Title = OpenWhat.Cut(S("title").Trim(), 300), Sub = OpenWhat.Cut(S("sub").Trim(), 300), Icon = S("icon").OrNull() ?? "file", Web = OpenLinks.Web(S("web")) is null ? "" : S("web"), Site = OpenWhat.Cut(S("site").Trim(), 60),
                Download = S("download"), Depth = Math.Max(1, m.I("depth")), Actions = Acts(m["actions"]),
            }),
            "save" when S("url").Length > 0 => new Save(S("url"), S("name")),
            "external" when S("url").Length > 0 => new External(S("url")),
            "share" when S("link").Length > 0 => new Share(S("link"), S("title")),
            "picked" when S("link").Length > 0 => new Picked(S("link"), S("name")),
            "copy" => new Copy(S("text")),
            "link" when S("href").Length > 0 => new Follow(S("href")),
            "signin" => new SignIn(Plain().IsMatch(S("app")) ? S("app") : ""),
            "close" => new Close(),
            _ => null,
        };
    }

    /// <summary>The page's list in its order, without what is no action: no id the page would take, or no words.</summary>
    private static List<OpenAct> Acts(J list)
    {
        var all = new List<OpenAct>();
        foreach (var a in list.Items.Take(24))
            if (a["id"].IsText && a["label"].IsText && Plain().IsMatch(a.S("id")) && a.Said("label") is { } label && all.All(x => x.Id != a.S("id")))
                all.Add(new(a.S("id"), OpenWhat.Cut(label.Trim(), 60), a["icon"].IsText ? a.S("icon") : "", a["primary"].Flag == true, a["disabled"].Flag == true));
        return all;
    }
}

/// <summary>What the web view may load, and who in it is listened to.</summary>
public static class OpenGate
{
    public enum Way
    {
        Allow,
        /// <summary>Not for the web view: the browser shows it.</summary>
        Outside,
        /// <summary>Not for anything.</summary>
        Refuse,
    }

    private static string Js(string text) => J.Texts([text])[0].ToString();

    private static bool IsViewer(string path) => path is "/open/" or "/open" or "/open/index.html";

    /// <summary>The page itself is only ever the viewer, reached through its ticket. Its frames hold the viewer's own other pages, or what the page made.</summary>
    public static Way Of(string? url, bool main, string beetle)
    {
        if (!Uri.TryCreate(url, UriKind.Absolute, out var u)) return Way.Refuse;
        switch (u.Scheme)
        {
            case "about": return Way.Allow;
            case "blob" or "data": return main ? Way.Refuse : Way.Allow;
            case "mailto" or "tel": return main ? Way.Outside : Way.Refuse;
            case "http" or "https":
                if (OpenLinks.SameOrigin(url, beetle) && u.UserInfo.Length == 0) return IsViewer(u.AbsolutePath) || u.AbsolutePath == "/auth/open" || !main && u.AbsolutePath.StartsWith("/open/", StringComparison.Ordinal) ? Way.Allow : main ? Way.Outside : Way.Refuse;
                return main ? Way.Outside : Way.Refuse;
            default: return Way.Refuse;
        }
    }

    /// <summary>
    /// Only the viewer page speaks to the app. A frame inside it, where a file somebody sent is drawn (<c>/open/stage.html</c>),
    /// is on this Beetle's address too and is nobody: Windows hands its messages elsewhere, and its address is refused here all the same.
    /// </summary>
    public static bool Speaks(string? source, string beetle) => OpenLinks.SameOrigin(source, beetle) && IsViewer(new Uri(source!).AbsolutePath);

    /// <summary>The viewer says that its ticket was spent or too old: <c>/open/#expired=1</c>.</summary>
    public static bool Expired(string? url) => Uri.TryCreate(url, UriKind.Absolute, out var u) && u.Fragment.TrimStart('#').Split('&').Contains("expired=1");

    /// <summary>
    /// The way for the page to speak, as it speaks to a phone's web view (web/open/open.js tell): put there before anything
    /// of the page runs, and only into the page itself. A frame gets nothing.
    /// </summary>
    public static string Bridge(string beetle) =>
        "(() => { if (window !== window.top || location.origin !== " + Js(new Uri(beetle).GetLeftPart(UriPartial.Authority)) + ") return;" +
        " const to = window.chrome.webview; Object.defineProperty(window, 'BeetleOpen', { value: Object.freeze({ postMessage: (said) => to.postMessage(String(said)) }) }); })();";

    /// <summary>
    /// Whether closing it would lose something: asked of the page and of each frame in it as a browser asks before it leaves. An app's own
    /// editor in a frame says it nowhere else. One of them keeps still while it is offline, counting on a store that a window here does not have.
    /// </summary>
    public const string Unsaved = """
        (() => {
          const all = [window];
          for (let i = 0; i < all.length; i++) for (const f of all[i].document.querySelectorAll('iframe')) { try { if (f.contentWindow.document) all.push(f.contentWindow); } catch { /* nobody's */ } }
          return all.map((w) => {
            const e = new w.Event('beforeunload', { cancelable: true });
            Object.defineProperty(w.navigator, 'onLine', { value: true, configurable: true });
            try { w.dispatchEvent(e); } finally { delete w.navigator.onLine; }
            return e.defaultPrevented;
          }).includes(true);
        })()
        """;

    /// <summary>Asks the page for something: back, download, external, share, or one of its own actions.</summary>
    public static string Ask(string what) => $"window.beetleOpen && window.beetleOpen.act({Js(what)}); null";
}

/// <summary>
/// One document on its way into its window. The web view holds no sign-in of Beetle's: each time it is signed in by a
/// ticket that works once, within a minute, and leads only to the viewer.
/// </summary>
public sealed class OpenVisit(Api api, OpenWhat what)
{
    public const int Most = 3;
    public string Beetle { get; } = api.Base;
    public int Tickets { get; private set; }

    /// <summary>Where the web view goes, with a ticket of its own. Used once.</summary>
    public async Task<string> Address(CancellationToken ct = default) => $"{Beetle}{await Ticket(ct).ConfigureAwait(false)}#{what.Hash}";

    /// <summary>A ticket for a page that is open already, after signing in again: what is being written in it stays.</summary>
    public async Task<string> Ticket(CancellationToken ct = default)
    {
        Tickets++;
        var path = (await api.Post("/api/open/ticket", null, ct).ConfigureAwait(false)).S("path");
        return path.StartsWith("/auth/open?t=", StringComparison.Ordinal) ? path : throw new ApiError(500, "no_ticket", "Beetle can’t open this right now.", "Try again.");
    }

    /// <summary>Whether to go again with another ticket, now that the page has landed there: the one it had was spent or too old.</summary>
    public bool Again(string? landed) => OpenGate.Expired(landed) && Tickets < Most;
}

/// <summary>A file on its way out of the window, onto this PC.</summary>
public static class OpenFile
{
    /// <summary>What to call it: the page's name for it, else the one Beetle's answer gives, else what the document is called; with the answer's ending where there is none.</summary>
    /// <param name="suggested">From the answer: "Plan.docx", or only ".pdf" when it says no more than its kind.</param>
    public static string Name(string? name, string? suggested, string? title = null)
    {
        var (n, s) = (name?.Trim() ?? "", suggested?.Trim() ?? "");
        var end = Path.GetExtension(s);
        if (n.Length == 0 && Path.GetFileNameWithoutExtension(s).Length > 0) return s;
        if (n.Length == 0) n = title.OrNull()?.Trim() ?? "file";
        // "Budget v1.2" has no ending, whatever its last dot looks like.
        return end.Length < 2 || Mimes.Knows(n) || n.EndsWith(end, StringComparison.OrdinalIgnoreCase) ? n : n + end;
    }

    /// <summary>Fetched with the app's own sign-in into <paramref name="folder"/>. Only ever from this Beetle.</summary>
    public static async Task<string> Fetch(Api api, string url, string name, string? title, string folder, Func<string, string> safe, CancellationToken ct = default)
    {
        if (!OpenLinks.SameOrigin(url, api.Base)) throw new ApiError(400, "not_here", "That file is not on this Beetle.");
        Directory.CreateDirectory(folder);
        var temp = Path.Combine(folder, Guid.NewGuid().ToString("N")[..8] + ".part");
        string? suggested = null;
        try
        {
            await using (var f = File.Create(temp)) await api.Download(url, f, ct, null, n => suggested = n);
            var file = Path.Combine(folder, safe(Name(name, suggested, title)));
            File.Move(temp, file, true);
            return file;
        }
        catch { try { File.Delete(temp); } catch (IOException) { } throw; }
    }
}

/// <summary>What this sign-in may use of the carbon's other apps (<c>GET /api/access</c>), kept from one start to the next.</summary>
public sealed class Access
{
    internal const string Kept = "access";
    private readonly Hub _hub;
    private DateTime _read;
    private bool _reading;

    public Access(Hub hub) { _hub = hub; hub.Repo.SignedOut += () => _read = default; }

    public event Action? Changed;

    /// <summary>"allowed", "not_asked", "denied" or "unavailable"; "" while nothing is known, and then Beetle is asked link by link.</summary>
    public string State(string? app) => app is null ? "allowed" : _hub.Prefs[Kept][app].S("state");
    /// <summary>They were asked for it and said no: it opens on its own website, and Beetle fetches nothing of it.</summary>
    public bool Denied(string? url) => State(OpenLinks.App(url)) == "denied";

    /// <summary>Read at each start and return, a minute apart at most.</summary>
    public async Task Load(bool now = false)
    {
        if (!_hub.Repo.SignedIn || _reading || !now && DateTime.UtcNow - _read < TimeSpan.FromMinutes(1)) return;
        _reading = true;
        try { Take(await _hub.Api.Get("/api/access")); }
        // A Beetle without it: nothing is known, and each link is asked about.
        catch (ApiError e) { if (e.Status == 404) Take(J.Null); }
        finally { _reading = false; }
    }

    public void Take(J answer)
    {
        _read = DateTime.UtcNow;
        var apps = J.Obj(answer["apps"].Fields.Where(a => a.Value.Said("state") is not null).Select(a => new KeyValuePair<string, J>(a.Key, J.Obj(("state", a.Value.S("state"))))));
        if (apps.Equals(_hub.Prefs[Kept]) || apps.Fields.Count == 0 && _hub.Prefs[Kept].IsNull) return;
        _hub.Prefs[Kept] = apps.Fields.Count == 0 ? J.Null : apps;
        Changed?.Invoke();
    }
}

/// <summary>Where a link leads when it is followed.</summary>
public abstract record Leads
{
    /// <summary>Into a window of Beetle's own.</summary>
    public sealed record Window(OpenWhat What) : Leads;
    /// <summary>To a chat in the list.</summary>
    public sealed record Chat(string Key) : Leads;
    /// <summary>To the browser.</summary>
    public sealed record Browser(string Url) : Leads;
}

/// <summary>Decides it: from what the sign-in may use, then from the link's card, each asked for once.</summary>
public sealed class Openings
{
    private readonly Hub _hub;
    private readonly Dictionary<string, J> _cards = [];

    public Openings(Hub hub) { _hub = hub; hub.Access.Changed += Forget; hub.Repo.SignedOut += Forget; }
    private void Forget() { lock (_cards) _cards.Clear(); }

    public async Task<Leads> Of(string url)
    {
        // Refused, so nothing of it is fetched first: not even its name.
        if (_hub.Access.Denied(url) || !OpenLinks.Wants(url, _hub.Api.Base)) return new Leads.Browser(url);
        J? card;
        lock (_cards) card = _cards.GetValueOrDefault(url);
        if (card is null)
        {
            // From the link alone: what it is called comes with the page. Nobody waits long for a link they tapped.
            try { card = await _hub.Api.Request("GET", $"/api/open/card?quick=1&u={url.Enc()}", seconds: 5); } catch (ApiError) { return new Leads.Browser(url); }
            if (!card.IsObject) return new Leads.Browser(url);
            lock (_cards) { if (_cards.Count > 400) _cards.Clear(); _cards[url] = card; }
        }
        return Of(card, url, _hub.Repo.Items);
    }

    /// <summary>A file sent in a chat needs no card. Null for one that Beetle itself can't show: it did not come through it, or is only on this PC yet.</summary>
    public Leads? Of(Attachment a) => OpenLinks.Briefcase(a) is { } link && _hub.Access.Denied(link) ? new Leads.Browser(link) : OpenWhat.Media(a, _hub.Api.Base) is { } what ? new Leads.Window(what) : null;

    /// <summary>What a card says to do. The viewer page itself says what is in the way of an app that was never asked for, or doesn't answer, and offers what helps.</summary>
    public static Leads Of(J card, string url, IReadOnlyList<RailItem> items)
    {
        var web = OpenLinks.Web(card.S("web")) is null ? url : card.S("web");
        return card.S("how") switch
        {
            "viewer" or "window" => new Leads.Window(OpenWhat.Link(web)),
            "web" when card.S("access") is "not_asked" or "unavailable" => new Leads.Window(OpenWhat.Link(web)),
            "chat" when Chat(card, items) is { } key => new Leads.Chat(key),
            _ => new Leads.Browser(url),
        };
    }

    private static string? Chat(J card, IReadOnlyList<RailItem> items)
    {
        var hash = card.S("hash");
        if (card.S("kind") == "beetle") return hash.StartsWith("#/s/", StringComparison.Ordinal) ? items.FirstOrDefault(i => i.Key == "s:" + Uri.UnescapeDataString(hash[4..]))?.Key : hash.StartsWith("#/c/", StringComparison.Ordinal) ? items.FirstOrDefault(i => i.Cid == Uri.UnescapeDataString(hash[4..]))?.Key : null;
        if (card.S("kind") != "dm" || card.Said("id") is not { } id) return null;
        return card.S("what") switch { "chat" => items.FirstOrDefault(i => i.Cid == id)?.Key, "person" => items.FirstOrDefault(i => !i.IsGroup && (i.AccountId == id || i.Uuid == id))?.Key, _ => null };
    }
}
