using Beetle.Core;

namespace Beetle.Core.Tests;

/// <summary>A Beetle with several accounts: it answers as the one whose sign-in is asked with, and hands out sign-ins.</summary>
internal sealed class Town : IDisposable
{
    public const string At = "https://beetle.test";
    public readonly Temp T = new();
    public readonly FakeBeetle B = new();
    /// <summary>Who each sign-in is of: the account's id by its sid.</summary>
    public readonly Dictionary<string, string> Whose = [];
    public readonly Dictionary<string, List<J>> Lists = [];
    public readonly Dictionary<string, FakeBeetle.Pipe> Feeds = [];
    public J Device = J.Null;

    public Town()
    {
        B.On("GET", "/api/me", a => By(a) is { } id ? Me(id) : FakeBeetle.Wrong(401, "unauthenticated", "Sign in first."))
            .On("GET", "/api/chat/features", J.Obj(("dm", true)))
            .On("GET", "/api/rail", a => J.Obj(("dm", true), ("items", J.Arr(List(By(a)!)))))
            .On("GET", "/api/silicons", J.Obj(("items", J.Arr())))
            .On("GET", "/api/people/mentions?q=", J.Obj(("items", J.Arr())))
            .On("GET", "/api/home", J.Obj(("name", "Home")))
            .On("GET", "/api/inbox", J.Obj(("invitations", J.Arr())))
            .On("GET", "/api/device/accounts", _ => Device.IsNull ? FakeBeetle.Wrong(404, "not_found", "No such endpoint.") : Device)
            .On("GET", "/api/feed", a => Feeds[By(a)!] = new FakeBeetle.Pipe())
            .On("POST", "/api/feed/*", J.Obj(("ok", true), ("how", "aloud")))
            .On("DELETE", "/api/phone/devices/*", J.Obj(("ok", true)))
            .On("POST", "/api/auth/logout", a => { Whose.Remove(Sid(a)!); return J.Obj(("ok", true)); })
            .On("POST", "/api/auth/app/redeem", a =>
            {
                var id = a.Body.S("code");
                var sid = $"sid-{id[2..]}-{Whose.Count + 1}";
                Whose[sid] = id;
                return J.Obj(("sid", sid), ("account", Me(id)["account"]));
            });
    }

    public readonly Dictionary<string, string> Uuids = [];
    /// <summary>What else Beetle says of an account: how it stands in its organization, and what it may do.</summary>
    public Func<string, J>? More;
    private J Me(string id) => (More?.Invoke(id) ?? J.Null).Fields.Aggregate(Plain(id), (me, f) => me.With(f.Key, f.Value));
    private J Plain(string id) => J.Obj(("account", J.Obj(("id", id), ("uuid", Uuids.GetValueOrDefault(id) ?? "u-" + id[2..]), ("display_name", id[2..]))), ("member", true),
        ("space", id.Contains('.') ? J.Obj(("kind", "organization"), ("name", "Acme"), ("org_id", id[(id.IndexOf('.') + 1)..])) : J.Obj(("kind", "individual"), ("name", "Individual"))));
    public List<J> List(string id) => Lists.TryGetValue(id, out var l) ? l : Lists[id] = [Chat("s:scout", id)];
    public static J Chat(string key, string title, int unread = 0) => J.Obj(("key", key), ("kind", key[0] == 's' ? "silicon" : "carbon"), ("handle", key[0] == 's' ? key[2..] : null), ("cid", "d-" + key[2..]), ("title", title), ("state", "running"), ("unread", unread), ("at", "2026-12-25T10:00:00Z"), ("last", J.Obj(("text", "Hi"), ("at", "2026-12-25T10:00:00Z"))));

    public static string Cookie(FakeBeetle.Asked a) => a.Request.Headers.TryGetValues("Cookie", out var c) ? c.Single() : "";
    public static string? Sid(FakeBeetle.Asked a) => Cookie(a) is { Length: > 0 } c ? c.Split(';')[0]["beetle_sid=".Length..] : null;
    public string? By(FakeBeetle.Asked a) => Sid(a) is { } s ? Whose.GetValueOrDefault(s) : null;
    public IEnumerable<FakeBeetle.Asked> Of(string path) => B.Heard.Where(a => a.Path.Split('?')[0] == path);

    public Accounts Open() => new(new Places(T["beetle"]), new PlainSeal(), At, "test", B);
    public static Task<Arrival> In(Accounts a, string id, string? meant = null) => a.Redeem(At, id, "verifier", meant);

    public static void With(Func<Town, Task> what) { using var t = new Town(); Pump.Run(() => what(t)); }
    public void Dispose() => T.Dispose();
}
