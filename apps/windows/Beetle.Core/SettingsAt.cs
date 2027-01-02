using System.Globalization;
using System.Text;
using Beetle.Core.Org;

namespace Beetle.Core;

/// <summary>A part of Settings: its address, the heading it stands under, its name, and other words people look for it by.</summary>
public sealed record SettingsSection(string Id, string Group, string Label, string Icon, string Words);

/// <summary>Where in Settings one is: "general", "computer/terminals", "silicons/scout/apps". The parts stand in the order and words every Beetle has them (web/hub-sections.js).</summary>
public static class SettingsAt
{
    public static readonly IReadOnlyList<SettingsSection> Sections =
    [
        new("general", "", "General", "sliders-horizontal", "look writing keyboard startup"), new("notifications", "", "Notifications", "bell", "alerts sounds mute quiet"), new("calls", "", "Calls", "phone", "ring video camera recording"), new("storage", "", "Storage", "hard-drives", "space files export save"),
        new("home", "Silicons", "Home", "house-simple", "ai accounts usage limits claude chatgpt models"), new("silicons", "Silicons", "Your silicons", "sparkle", "agents ais"), new("widgets", "Silicons", "Widgets", "squares-four", "desktop"),
        new("computer", "This PC", "Computer use", "desktop", "permissions rules terminals commands screen files control pc"),
        new("account", "Account", "Account", "user-circle", "profile sign out name photo"), new("privacy", "Account", "Privacy", "lock-simple", "what admins see about me activity share usage statistics analytics counted"),
        new("blocked", "Account", "Blocked", "prohibit", "block unblock people silicons stop messages calls"), new("your-data", "Account", "Your data", "database", "copy export download my data gdpr birthday delete my account leave close"), new("rules", "Account", "Rules and reports", "shield-check", "terms report abuse safety privacy policy contact decision object appeal"),
        new("devices", "Account", "Devices", "devices", "phone tablet computer"), new("updates", "Account", "Updates and apps", "arrow-circle-down", "version download install mac windows iphone android"), new("help", "Account", "Help", "question", "guide docs support shortcuts"),
    ];

    /// <summary>The parts of an organization, for the account that is in it. They stand together under its name, after the first ones.</summary>
    public static readonly IReadOnlyList<SettingsSection> OfOrg =
    [
        new("org", Its, "Overview", "buildings", "organization dashboard"),
        new("org-profile", Its, "Profile", "identification-card", "name photo picture logo id"),
        new("org-members", Its, "Members", "users", "people person role admin owner handle remove"),
        new("org-teams", Its, "Teams", "users-three", "group groups department"),
        new("org-invites", Its, "Invitations and links", "envelope-simple", "invite add people join link qr code email"),
        new("org-silicons", Its, "Silicons", "sparkle", "agents ais who can use make ask bring"),
        new("org-home", Its, "Home and usage", "house-simple", "rights who can see limits model accounts make silicons"),
        new("org-guests", Its, "Guests", "user-plus", "outside visitor outsiders"),
        new("org-activity", Its, "Activity", "chart-bar", "usage log history who when messages calls download csv"),
        new("org-security", Its, "Security", "shield-check", "sign out signed in devices sessions"),
        new("org-owners", Its, "Ownership", "crown-simple", "owner vote step down hand over"),
        new("org-leave", Its, "Leave", "sign-out", "quit go exit"),
    ];
    private const string Its = "org";

    /// <summary>Those there are for somebody, in their order, with the name of their organization over its own. Screens go by what they may do (<c>can</c>), never by a role.</summary>
    public static List<SettingsSection> For(Me? me) => me?.Org is not { } org ? [.. Sections.Where(s => Has(s.Id, me))]
        : [.. Sections.Where(s => s.Group == "" && Has(s.Id, me)), .. OfOrg.Where(s => Has(s.Id, me)).Select(s => s with { Group = org.Name }), .. Sections.Where(s => s.Group != "" && Has(s.Id, me))];

    /// <summary>Whether that part is theirs to open.</summary>
    public static bool Has(string id, Me? me) => id switch
    {
        // (Nothing was said of them yet: what most people have.)
        "home" => me?.SeesHome ?? true,
        "silicons" => me?.Org is null,
        "blocked" or "your-data" or "rules" => me?.Terms == true,
        "org-home" or "org-guests" => me is { Org: not null, Can.Settings: true },
        "org-invites" => me is { Org: not null, Can.Invite: true },
        "org-activity" => me is { Org: not null, Can.Activity: "all" or "teams" },
        "org-security" => me is { Org: not null, Can.Security: true },
        "org-owners" => me is { Org: not null } and ({ Can.Owners: true } or { Offered: true }),
        "org" or "org-silicons" or "org-profile" or "org-members" or "org-teams" or "org-leave" => me?.Org is not null,
        _ => true,
    };
    /// <summary>A part that isn't in the list, as another one leads to it: an organization's Home stands under its rights.</summary>
    public static string? Under(string id, Me? me) => id == "home" && Has("org-home", me) ? "org-home" : null;
    /// <summary>Where somebody's silicons are, whose settings open inside of it.</summary>
    public static string Silicons(Me? me) => me?.Org is null ? "silicons" : "org-silicons";

    /// <summary>Whether a place in Settings is theirs to open. A silicon's own settings are, also where they have no list of "Your silicons": Beetle says for each what they may do with it.</summary>
    public static bool Opens(string at, Me? me) => Has(Section(at).Id, me) || Section(at).Id == "silicons" && at.Contains('/', StringComparison.Ordinal)
        // (Ownership may have been offered a moment ago: the page asks.)
        || Section(at).Id == "org-owners" && me?.Org is not null;
    /// <summary>The part whose name is marked in the list while one is at a place.</summary>
    public static string Marked(string at, Me? me) => Section(at).Id is var id && id == "silicons" ? Silicons(me) : Under(id, me) ?? id;
    /// <summary>Where somebody lands who asked for a place. What isn't theirs says so in an organization; a guest has no such parts at all.</summary>
    public static string Lands(string at, Me? me) => Opens(at, me) ? at : Section(at).Id == "silicons" ? Silicons(me) : me?.Org is not null ? at : "general";

    public static SettingsSection Section(string at) { var id = at.Split('/')[0]; return Sections.Concat(OfOrg).FirstOrDefault(s => s.Id == id) ?? Sections[0]; }

    /// <summary>Where a name leads that the window goes by, also one from before all of it was in Settings. Empty: where they were last. Null: that is no part of Settings. A word nobody knows (a newer Beetle's) opens Settings all the same.</summary>
    public static string? Of(string where)
    {
        var p = where.Split('/', 2);
        string To(string section) => p.Length > 1 && p[1].Length > 0 ? section + "/" + p[1] : section;
        return p[0] switch
        {
            "settings" => p.Length < 2 || p[1].Length == 0 ? "" : Sections.Any(s => s.Id == p[1].Split('/')[0]) ? p[1] : "general",
            "home" => To("home"), "pc" => To("computer"), "silicon" when p.Length > 1 && p[1].Length > 0 => To("silicons"),
            // "org/silicons" is its part "org-silicons"; what comes after stays: "org/members/<uuid>".
            "org" => p.Length < 2 || p[1].Length == 0 ? "org" : OfOrg.Any(s => s.Id == "org-" + p[1].Split('/')[0]) ? "org-" + p[1] : "org",
            _ => null,
        };
    }
}

/// <summary>A setting that can be looked for: its name, the line under it, other words for it, and where it is.</summary>
public sealed record SettingThing(string Title, string At, string About = "", string Words = "", string? Row = null)
{
    public SettingsSection Section => SettingsAt.Section(At);
}

/// <summary>Finding a setting by its words, as on the web (web/hub-find.js): every word has to be somewhere in it, and a hit in its name comes before one in its line, its section or its other words.</summary>
public static class SettingsFind
{
    /// <summary>What there is to find of their organization, as far as it is theirs to open. The names of its parts are found besides.</summary>
    public static IEnumerable<SettingThing> OfOrg(Me? me)
    {
        if (me?.Org is not { } org) return [];
        List<SettingThing> all =
        [
            new("New silicons are for", "org-silicons", "", "everyone chosen default who"), new("Start all, pause all", "org-silicons", "", "stop every silicon resume"),
            new("Name and photo", "org-profile", $"Of {org.Name}", "logo rename picture icon id"), new("Roles", "org-members", "", "admin owner member make manage promote"), new("Remove somebody", "org-members", "", "kick delete person take out fire"), new("Change a handle", "org-members", "", "rename id username"),
            new("New team", "org-teams", "", "group department add"), new("Who looks after a team", "org-teams", "", "team admin lead"),
            new("Invite people", "org-invites", "", "add person member email link join"), new("Links that let people in", "org-invites", "", "url qr code join renew switch off"), new("Who asks to come in", "org-invites", "", "waiting requests approve let in"),
            new("Who can let guests in", "org-guests", "", "allow outside share"), new("What changed", "org-activity", $"Who did what in {org.Name}", "audit log history export csv"),
            new("Sign everyone out", "org-security", "", "log out devices stolen lost"), new("Which apps people may use", "org-security", "", "allow block permission access"),
            new("Offer ownership", "org-owners", "", "hand over transfer give"), new("Step down as an owner", "org-owners", "", "resign quit"), new($"Leave {org.Name}", "org-leave", "", "quit go exit"),
            new(OrgWords.SeenOfYou(org.Name), "privacy", "", "privacy track watch see activity"),
            .. HomeRight.All.Select(r => new SettingThing(r.Title, "org-home", r.Id == "make" ? $"In {org.Name}" : $"{org.Name}’s Home", "right who can may allow permission " + r.Id, "right-" + r.Id)),
        ];
        return all.Where(t => SettingsAt.Has(t.At, me) && (t.Title != "Sign everyone out" || me.Can.Owners));
    }

    private static string Plain(string s) => new(s.Normalize(NormalizationForm.FormD).Where(c => CharUnicodeInfo.GetUnicodeCategory(c) != UnicodeCategory.NonSpacingMark).Select(char.ToLowerInvariant).ToArray());
    private static List<string> Split(string s)
    {
        var words = new List<string>();
        var word = new StringBuilder();
        foreach (var c in Plain(s) + " ") { if (char.IsLetterOrDigit(c)) word.Append(c); else if (word.Length > 0) { words.Add(word.ToString()); word.Clear(); } }
        return words;
    }

    /// <summary>The start of a word counts more than the middle of one.</summary>
    private static int Fit(string q, string text)
    {
        var words = Split(text);
        return words.Contains(q) ? 3 : words.Any(w => w.StartsWith(q, StringComparison.Ordinal)) ? 2 : q.Length > 2 && Plain(text).Contains(q, StringComparison.Ordinal) ? 1 : 0;
    }

    public static int Score(string query, SettingThing t)
    {
        var (sum, all) = (0, Split(query));
        foreach (var q in all)
        {
            var best = new[] { Fit(q, t.Title) * 10, Fit(q, t.Words) * 6, Fit(q, t.Section.Label) * 3, Fit(q, t.About) * 2 }.Max();
            if (best == 0) return 0;
            sum += best;
        }
        return sum > 0 && Plain(t.Title).StartsWith(Plain(query).Trim(), StringComparison.Ordinal) ? sum + 15 : sum;
    }

    public static List<SettingThing> Find(string query, IEnumerable<SettingThing> things, int most = 24) =>
        [.. things.Select(t => (T: t, N: Score(query, t))).Where(x => x.N > 0).OrderByDescending(x => x.N).Take(most).Select(x => x.T)];
}

/// <summary>The hours this PC keeps still: messages come without a sound or a banner. Calls, and questions that wait for an answer, still do.</summary>
public readonly record struct Stillness(bool On, int From = 22 * 60, int To = 7 * 60)
{
    public static Stillness Of(J j) => new(j.B("on"), j.Io("from") ?? 22 * 60, j.Io("to") ?? 7 * 60);
    public J Json => J.Obj(("on", On), ("from", From), ("to", To));
    /// <summary>From 22:00 to 7:00 goes over midnight; the same twice is the whole day.</summary>
    public bool Holds(int minute) => On && (From == To || (From < To ? minute >= From && minute < To : minute >= From || minute < To));
    public bool Holds(DateTime at) => Holds(at.Hour * 60 + at.Minute);
}

/// <summary>How big the words in the chats are, by the names every Beetle has for it.</summary>
public static class ChatSize
{
    public static readonly IReadOnlyList<(string Value, string Words)> All = [("small", "Small"), ("usual", "Usual"), ("large", "Large"), ("larger", "Larger")];
    /// <summary>To the size they usually have.</summary>
    public static double By(string? size) => size switch { "small" => 0.9, "large" => 17 / 15.0, "larger" => 19 / 15.0, _ => 1 };
}

/// <summary>What the panel at the foot of the chat list says (the same as the web's, web/foot-say.js).</summary>
public static class FootSay
{
    /// <summary>What stands in the way of their silicons thinking, in a few words.</summary>
    /// <param name="org">It is an organization’s Home: its accounts are nobody’s own.</param>
    public static string? Trouble(HomeView? home, bool member, bool org = false) =>
        !member || home is null || home is { Ready: true, Live: true } ? null : !home.Live ? "Home is offline" : home.Providers.Any(p => p.Accounts.Count > 0) ? org ? "An AI account needs a new sign-in" : "Sign in to your AI account" : "Set up your Home";

    /// <summary>The Home of an organization in two lines: what stands in its way or what it thinks with, and the limit that is nearest its end.</summary>
    public static (string Title, string About) InShort(HomeView? home)
    {
        var made = home?.Providers.SelectMany(p => p.Accounts).Where(a => a.Connected).ToList() ?? [];
        var low = home?.Usage != false ? made.Select(a => (A: a, M: a.Meters.Where(m => m.LeftPercent is not null).MinBy(m => m.LeftPercent))).Where(x => x.M is not null).OrderBy(x => x.M!.LeftPercent).FirstOrDefault() : default;
        return (Trouble(home, true, true) ?? (home is null ? "Looking at the Home…" : made.Count == 0 ? "No model account yet" : $"{Words.Count(made.Count, "model account")} connected"),
            low.M is { } m ? $"{low.A.Name}: {m.LeftPercent}% left of its {(m.Label.OrNull() ?? "limit").ToLowerInvariant()}" : "The model accounts its silicons think with.");
    }

    /// <summary>Up to three: with more, the three nearest a limit, in the order they stand.</summary>
    public static List<T> Nearest<T>(IReadOnlyList<T> all, Func<T, int?> left, int most = 3)
    {
        if (all.Count <= most) return [.. all];
        var some = Enumerable.Range(0, all.Count).OrderBy(i => left(all[i]) ?? 101).Take(most).ToHashSet();
        return [.. all.Where((_, i) => some.Contains(i))];
    }

    /// <summary>At most two rings: the limit with the shortest window inside, the one with the longest outside. Of several over the same window the one nearest its end.</summary>
    public static List<(string Label, int Left)> Rings(HomeAccount a)
    {
        var all = a.Meters.Where(m => m.LeftPercent is not null).GroupBy(m => m.Window is > 0 and { } w ? w : double.PositiveInfinity).OrderBy(g => g.Key)
            .Select(g => g.MinBy(m => m.LeftPercent)!).Select(m => (m.Label.OrNull() ?? "Limit", m.LeftPercent!.Value)).ToList();
        return all.Count > 2 ? [all[0], all[^1]] : all;
    }
}
