namespace Beetle.Core;

/// <summary>One account as a menu or a page names it. Exactly one of <paramref name="Hub"/> and <paramref name="Gone"/> is there.</summary>
/// <param name="Title">Its organization, or "Individual": what tells two accounts of one person apart.</param>
/// <param name="About">Its id, or what is the matter with it.</param>
/// <param name="Place">1 to 9: Ctrl, Alt and this number open it. 0: no key.</param>
public sealed record AccountRow(string Id, string Title, string About, Who Face, Space Space, int Unread, bool Muted, int Place, Hub? Hub, Gone? Gone)
{
    public string Count => Unread > 99 ? "99+" : Unread > 0 ? $"{Unread}" : "";
    /// <summary>Read out as one line.</summary>
    public string Says => string.Join(", ", new[] { Title, About, Unread > 0 ? $"{Unread} unread" : null, Muted ? "muted" : null }.OfType<string>());
}

/// <summary>
/// What the accounts of this PC are called, and what the menu at the foot of the chats says of them
/// (docs/organizations.md, "The account menu"). Alone and without an organization there is nothing to tell apart, and
/// nothing is said: <see cref="Said"/>.
/// </summary>
public static class AccountMenu
{
    public static string Bare(string id) => id.StartsWith("c:", StringComparison.Ordinal) ? id[2..] : id;

    /// <summary>"Acme · Owner", or "Individual".</summary>
    public static string Line(Hub h) => h.Repo.Me?.Org is { } o ? $"{o.Name} · {o.RoleWord}" : h.Repo.Space.Name;

    /// <summary>What is said beside something that can be of any account here. Null with one: it is clear whose it is.</summary>
    public static string? Tag(this Accounts all, Hub? h) => h is null || !all.Several ? null : h.Repo.Space.Name;
    /// <summary>"Pebble · Acme", with several accounts.</summary>
    public static string With(this Accounts all, string name, Hub? h) => all.Tag(h) is { } t ? $"{name} · {t}" : name;

    /// <summary>Whether the menu says more of the account in use than its name.</summary>
    public static bool Said(Accounts all) => all.Rows.Count() > 1 || all.Ended.Count > 0 || all.Now.Repo.Space.IsOrg;

    private static Who Face(Hub h) => h.Repo.Me?.Account?.Who ?? new Who(h.Session.Current?.AccountId ?? "", Bare(h.Session.Current?.AccountId ?? ""));

    /// <summary>Those that can be switched to, in the order they were added, and then those that ended.</summary>
    public static List<AccountRow> Others(Accounts all)
    {
        var rows = all.Rows.ToList();
        return [.. rows.Select((h, i) => (h, i)).Where(x => x.h != all.Now).Select(x => new AccountRow(x.h.Session.Current!.AccountId, x.h.Repo.Space.Name,
                x.h.Repo.Blocked is null ? x.h.Session.Current.AccountId : "Not allowed by its organization", Face(x.h), x.h.Repo.Space, all.UnreadOf(x.h), x.h.Repo.Quiet.Muted, x.i < 9 ? x.i + 1 : 0, x.h, null)),
            .. all.Ended.Select(g => new AccountRow(g.Id, g.Space.Name, "Sign in again", new Who(g.Id, g.Name), g.Space, 0, false, 0, null, g))];
    }

    /// <summary>The account with this place in the list, from 1.</summary>
    public static Hub? At(Accounts all, int place) => all.Rows.ElementAtOrDefault(place - 1);

    // ---------- mute ----------

    /// <summary>For how long an account can be muted. Null: until they turn it on.</summary>
    public static List<(string Words, string Icon, DateTimeOffset? Until)> Mutes(DateTimeOffset now)
    {
        var morning = Morning(now);
        return [("For 1 hour", "clock", now.AddHours(1)), ($"Until tomorrow, {morning:t}", "sun-horizon", morning), ("Until I turn it on", "bell-slash", null)];
    }
    private static DateTimeOffset Morning(DateTimeOffset now) { var d = now.ToLocalTime().Date.AddDays(1).AddHours(8); return new(d, TimeZoneInfo.Local.GetUtcOffset(d)); }

    /// <summary>"until 15:40", "until tomorrow, 08:00", "until Friday, 08:00". Empty: until they turn it on.</summary>
    public static string Until(DateTimeOffset? until, DateTimeOffset now)
    {
        if (until?.ToLocalTime() is not { } t) return "";
        var days = (t.Date - now.ToLocalTime().Date).Days;
        return days <= 0 ? $"until {t:t}" : days == 1 ? $"until tomorrow, {t:t}" : $"until {t:dddd}, {t:t}";
    }
    public static string Muted(DateTimeOffset? until, DateTimeOffset now) => $"{string.Join(' ', new[] { "Muted", Until(until, now) }.Where(w => w.Length > 0))}. Messages are only counted, and calls still ring.";

    // ---------- an account that ended, or can't be opened ----------

    /// <summary>What is said of one that is over: its title, and the words under it.</summary>
    public static (string Title, string Words) Over(Gone g) => g.Why switch
    {
        "removed" => ($"You’re no longer in {g.Space.Name}", $"Its chats and silicons are closed to you now. Your individual account is as it was. If you have questions, ask an owner or admin of {g.Space.Name}."),
        "left" => ($"You left {g.Space.Name}", "Its chats and silicons are closed to you now. Your individual account is as it was."),
        "by_admin" => ($"You’ve been signed out of {g.Space.Name}", "One of its admins did that. You’re still a member, and can sign in again any time."),
        _ => (Bare(g.Id), "You’ve been signed out. Sign in again and you’re back where you were."),
    };
    public static (string Title, string Words) Blocked(Hub h) => ($"Beetle can’t open {h.Repo.Space.Name} yet", $"{h.Repo.Space.Name} hasn’t allowed {h.Repo.Blocked.OrNull() ?? "an app"}, and Beetle needs it. An owner or admin can turn it on.");
}
