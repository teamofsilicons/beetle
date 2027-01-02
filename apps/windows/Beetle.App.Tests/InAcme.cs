using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using Beetle.App.Org;
using Beetle.App.Ui;
using Beetle.App.Views;
using Beetle.Core.Org;
using FakeBeetle = Beetle.Core.Tests.FakeBeetle;
using Town = Beetle.Core.Tests.Town;

namespace Beetle.App.Tests;

/// <summary>Beetle's own window with one account, and an organization that answers about itself.</summary>
public abstract class InAcme : InTown
{
    private protected static J O(params (string, J?)[] f) => J.Obj(f);

    /// <summary>An organization with people, teams, silicons and a Home, as Beetle answers about it to one of its own.</summary>
    private protected sealed class Acme
    {
        public const string AsOwner = "home usage configure make invite settings security owners teams bring", AsMember = "ask";
        public string Role { get; set; } = "owner";
        public string May { get; set; } = AsOwner;
        public string State { get; set; } = "ok";
        public J Use { get; set; } = Core.Org.Use.Rest.Json;
        public J Settings { get; set; } = O(("use", "everyone"), ("guests", "managers"), ("rights", O(("home", Chosen("t1")), ("usage", Chosen()), ("configure", Chosen()), ("make", Chosen("t1", "u-mila")))));
        private static J Chosen(string? team = null, string? person = null) => O(("teams", J.Texts(team is null ? [] : [team])), ("people", J.Texts(person is null ? [] : [person])));
        private bool Runs => Role != "member";

        public J Me => O(("space", O(("kind", "organization"), ("name", "Acme"), ("org_id", "acme"))), ("org", O(("org_id", "acme"), ("name", "Acme"), ("role", Role), ("state", State), ("teams", J.Arr()))), ("home_made", true),
            ("can", May.Split(' ').Aggregate(O(("members", Runs ? "all" : "some"), ("activity", Runs ? "all" : "own"), ("team_admin", J.Arr())), (can, w) => can.With(w, true))));
        private static J Person(string id, string name, string role, string? team = null, bool here = false) => O(("uuid", "u-" + id), ("id", $"c:{id}.acme"), ("handle", id), ("name", name), ("role", role), ("teams", J.Arr(team is null ? [] : [O(("id", team), ("name", team == "t1" ? "Design" : "Support"))])), ("here", here), ("last_seen", "2026-12-30T10:00:00Z"));
        public static readonly J People = O(("all", true), ("members", J.Arr(Person("work", "Ana Ruiz", "owner", null, true), Person("dev", "Dev Marlow", "owner"), Person("cy", "Cy Park", "admin"), Person("mila", "Mila Novak", "member", "t2", true), Person("bo", "Bo Chen", "member", "t1"), Person("theo", "Theo Park", "member"), Person("ines", "Inès Moreau", "member", "t2"), Person("kim", "Kim Vale", "member", "t1"))));
        public static readonly J Teams = O(("teams", J.Arr(O(("id", "t1"), ("name", "Design"), ("members", J.Texts(["u-bo", "u-kim"]))), O(("id", "t2"), ("name", "Support"), ("members", J.Texts(["u-mila", "u-ines"]))))));
        private J Silicon(string name, string about, string maker, J use, string? words = null, int guests = 0, string state = "running") => O(("handle", name.ToLowerInvariant() + ".acme"), ("id", $"si:{name.ToLowerInvariant()}.acme"), ("displayName", name), ("description", about), ("stage", "deployed"), ("owner", "org:acme"), ("role", Runs ? "custodian" : "guest"),
            ("org", O(("org_id", "acme"), ("name", "Acme"))), ("maker", O(("id", maker == "Ana Ruiz" ? "c:ana.acme" : "c:somebody.acme"), ("name", maker))), ("use", use), ("for", words), ("guests_count", guests), ("status", O(("state", state))), ("isis", J.Arr()), ("apps", J.Arr()),
            ("can", O(("use", true), ("manage", Runs), ("log", Runs), ("files", Runs), ("who", Runs), ("guests", Runs), ("remove", Runs))));
        public string PebbleBy { get; set; } = "Dev Marlow";
        public J[] Silicons => [Silicon("Pebble", "Answers what customers ask.", PebbleBy, Use, null, 1), Silicon("Atlas", "Designs pages and pictures.", "Mila Novak", Core.Org.Use.Only(new(["t1"], ["u-mila"])).Json, "Design and Mila Novak"), Silicon("Ledger", "Keeps the books.", "Cy Park", Core.Org.Use.Only(Core.Org.Chosen.Nobody).Json, null, 0, "paused")];
        public J Who(params string[] lost) => O(("use", Use), ("org_use", "everyone"), ("open", false), ("all", true), ("lost", J.Texts(lost)), ("people", J.Arr(People["members"].Items.Select(p => p.With("why", p.S("role") == "member" ? "everyone" : p.S("role"))))),
            ("guests", J.Arr(O(("id", "c:sam"), ("name", "Sam Okoye"), ("by", O(("name", "Dev Marlow")))))));

        public void Answers(Town t)
        {
            t.Uuids["c:ana.acme"] = "u-work";
            t.More = _ => Me;
            t.Lists["c:ana.acme"] = [Town.Chat("s:pebble.acme", "Pebble", 1), Town.Chat("s:atlas.acme", "Atlas"), Town.Chat("s:ledger.acme", "Ledger").With("state", "paused"), Town.Chat("c:bo", "Bo Chen")];
            t.B.On("GET", "/api/silicons", _ => O(("items", J.Arr(Silicons)))).On("GET", "/api/silicons/pebble.acme", _ => Silicons[0]).On("GET", "/api/silicons/atlas.acme", _ => Silicons[1])
                .On("GET", "/api/org", _ => O(("org", O(("org_id", "acme"), ("name", "Acme"))), ("me", O(("role", Role))), ("counts", O(("members", 8), ("silicons", 3))), ("settings", Runs ? Settings : null), ("state", State)))
                .On("GET", "/api/org/members", _ => People).On("GET", "/api/org/teams", Teams)
                .On("GET", "/api/org/silicons", _ => O(("silicons", J.Arr(Silicons)), ("elsewhere", Runs ? J.Arr(O(("uuid", "u-heron"), ("id", "si:heron.acme"), ("name", "Heron"))) : J.Arr())))
                .On("GET", "/api/org/invites", O(("sent", J.Arr()), ("links", J.Arr()), ("asked", J.Arr(O(("id", "a1"), ("who", O(("id", "c:noor"), ("name", "Noor Aziz"))), ("handle", "noor"), ("note", "I work with Dev"))))))
                .On("GET", "/api/org/owners", O(("offers", J.Arr())))
                .On("GET", "/api/org/activity", O(("people", J.Arr(O(), O(), O())), ("by_day", J.Arr(O(("sent", 1204), ("calls", 9)), O(("sent", 86), ("calls", 2))))))
                .On("PATCH", "/api/org/settings", a => { Settings = a.Body.Has("rights") ? Settings.With("rights", Settings["rights"].Merge(a.Body["rights"])) : Settings.Merge(a.Body); return O(("settings", Settings)); })
                .On("GET", "/api/silicons/pebble.acme/who", _ => Who()).On("PUT", "/api/silicons/pebble.acme/who", a => { Use = a.Body["use"]; return Who("Theo Park", "Inès Moreau", "Mila Novak"); })
                .On("GET", "/api/silicons/pebble.acme/share", O(("link", J.Null), ("guests", J.Arr()), ("invites", J.Arr())))
                .On("GET", "/api/silicons/pebble.acme/logs*", O(("items", J.Arr())))
                .On("GET", "/api/silicon-requests", O(("items", J.Arr()), ("blocked", J.Arr())))
                .On("GET", "/api/people/search?q=*", O(("items", J.Arr())))
                .On("GET", "/api/home", _ => O(("ready", true), ("live", true), ("usage", May.Contains("usage", StringComparison.Ordinal)), ("can", O(("usage", May.Contains("usage", StringComparison.Ordinal)), ("configure", May.Contains("configure", StringComparison.Ordinal)))),
                    ("providers", J.Arr(O(("id", "claude"), ("name", "Claude"), ("plugin", "claude-code"), ("accounts", J.Arr(O(("id", "a"), ("name", "Team Max"), ("connected", true), ("meters", J.Arr(O(("label", "5 hour limit"), ("used", 0.3), ("windowSecs", 18000)), O(("label", "Weekly limit"), ("used", 0.82), ("windowSecs", 604800))))))))))));
        }
    }
    private protected static readonly SignIn Me = new(Town.At, "sid-work", "c:ana.acme") { Uuid = "u-work" };
    private protected static void Inside(Func<Around, Acme, Task> what, Action<Acme>? how = null, Action<Town>? also = null)
    {
        var acme = new Acme();
        how?.Invoke(acme);
        With([Me], async a => { await Until(() => Here.Repo.Loaded && Here.Repo.Silicons.Count > 0, "the account"); await what(a, acme); }, t => { acme.Answers(t); also?.Invoke(t); });
    }
    private protected static List<string> Sections(Around a) => [.. Make.Under(a.Shell).OfType<Press>().Select(AutomationProperties.GetAutomationId).Where(i => i.StartsWith("section-", StringComparison.Ordinal)).Select(i => i[8..])];
    private protected static bool Says(Around a, string words) => Words(a.Shell).Any(w => w.Contains(words, StringComparison.Ordinal));
}
