using System.Globalization;
using System.Text.RegularExpressions;

namespace Beetle.Core;

// A group as Beetle tells of it (GET /api/chats/<id>): how many are in it, who may do what, who is invited, its link
// and who asks to come in. A Beetle from before this says none of it, and then the page shows what it always did.

/// <summary>How many are in a group: people and silicons. Whoever is only invited, or has no account any more, is not in it.</summary>
public sealed record GroupCount(int People, int Silicons)
{
    public GroupCount(J j) : this(j.I("people"), j.I("silicons")) { }
    public int All => People + Silicons;

    /// <summary>Counted here, as Beetle does, when it did not say.</summary>
    public static GroupCount Of(IEnumerable<Who> members)
    {
        var all = members.Where(m => m is { Pending: false, Deleted: false, Legacy: false }).ToList();
        var silicons = all.Count(m => m.IsSilicon);
        return new(all.Count - silicons, silicons);
    }

    /// <summary>"1 person", "5 people", "3 people, 2 silicons".</summary>
    public string Words => string.Join(", ", new[]
    {
        People switch { 0 => "", 1 => "1 person", _ => $"{People} people" },
        Silicons switch { 0 => "", 1 => "1 silicon", _ => $"{Silicons} silicons" },
    }.Where(s => s.Length > 0)) is { Length: > 0 } s ? s : "Nobody";
}

/// <summary>What the one who looks may do in a group, as Beetle says.</summary>
public sealed record GroupMay(bool Name, bool Description, bool Picture, bool Invite, bool Manage, bool Leave, bool Heir, bool End)
{
    public GroupMay(J j) : this(j.B("name"), j.B("description"), j.B("picture"), j.B("invite"), j.B("manage"), j.B("leave"), j.B("heir"), j.B("end")) { }
}

/// <summary>Someone asked into a group who has not answered yet, and who asked them when Silicon DM says.</summary>
public sealed record GroupGuest(Who Who, string? By);

/// <summary>What a newer Beetle says of a group.</summary>
public sealed record GroupMore(GroupCount? Count, List<GroupGuest>? Invited, GroupMay? May, IReadOnlyDictionary<string, string>? Rules)
{
    public static readonly GroupMore None = new(null, null, null, null);
    public static GroupMore Read(J j) => new(j.Opt("count", x => new GroupCount(x)),
        j["invited"].IsArray ? j.List("invited", x => new GroupGuest(new Who(x), x["by"].Said("name"))) : null,
        j.Opt("may", x => new GroupMay(x)),
        j["permissions"].IsObject ? j["permissions"].Fields.Where(f => f.Value.Text is not null).ToDictionary(f => f.Key, f => f.Value.Text!) : null);

    /// <summary>What can be left to everyone in a group or kept to its owners, in the order it is shown.</summary>
    public static readonly (string Id, string Words)[] Leaves = [("name", "Change the name"), ("description", "Change the description"), ("picture", "Change the picture"), ("invite", "Add people")];
}

public static class Groups
{
    /// <summary>How many are in it: one number, wherever it is shown.</summary>
    public static GroupCount Number(this ChatInfo i) => i.More.Count ?? GroupCount.Of(i.Members);
    /// <summary>Who is in it. (To the apps Beetle still lists the invited among them.)</summary>
    public static List<Who> Inside(this ChatInfo i) => i.Members.Where(m => !m.Pending).ToList();
    public static List<GroupGuest> Guests(this ChatInfo i) => (i.More.Invited ?? i.Members.Where(m => m.Pending).Select(m => new GroupGuest(m, null))).Where(g => !g.Who.Deleted).ToList();
    public static int Owners(this ChatInfo i) => i.Members.Count(m => m is { Owner: true, Pending: false, Deleted: false });
    /// <summary>Who could own it next.</summary>
    public static List<Who> Heirs(this ChatInfo i) => i.Members.Where(m => m is { Me: false, Pending: false, Deleted: false, Legacy: false }).ToList();

    // A Beetle from before `may` says only whether this is one of its owners.
    public static bool MayName(this ChatInfo i) => i.More.May?.Name ?? i.CanManage;
    public static bool MayDescribe(this ChatInfo i) => i.More.May?.Description ?? i.CanManage;
    public static bool MayPicture(this ChatInfo i) => i.More.May?.Picture ?? i.CanManage;
    public static bool MayInvite(this ChatInfo i) => i.More.May?.Invite ?? i.CanManage;
    public static bool MayManage(this ChatInfo i) => i.More.May?.Manage ?? false;
    public static bool MayTakeOut(this ChatInfo i) => i.More.May?.Manage ?? i.CanManage;
    public static bool MayLeave(this ChatInfo i) => i.More.May?.Leave ?? true;

    /// <summary>You first, then its owners, then who is there, then the rest by name.</summary>
    public static List<Who> Sorted(this ChatInfo i, ICollection<string> here) =>
        [.. i.Inside().OrderBy(w => (w.Me ? 0 : 4) + (w.Owner ? 0 : 2) + (here.Contains(w.Id) ? 0 : 1)).ThenBy(w => w.Label, StringComparer.CurrentCultureIgnoreCase)];
}

/// <summary>The link a group is joined by, and who used it and waits to be let in.</summary>
/// <param name="Link">Null while it has none.</param>
/// <param name="Ask">Whoever opens it asks first, and is let in by someone there.</param>
public sealed record GroupLink(string? Link, bool Ask, List<(string Id, Who Who)> Requests)
{
    public GroupLink(J j) : this(j.Said("link"), j.B("ask"), j.List("requests", x => (x.S("id"), new Who(x["who"])))) { }
}

/// <summary>What a group's link opens: the group as it is shown to who is not in it yet.</summary>
/// <param name="State">in, asked, invited, or out.</param>
/// <param name="Chat">The chat, once they are in it.</param>
public sealed partial record GroupJoin(Who Group, string About, GroupCount? Count, string By, bool Ask, string State, string? Chat)
{
    public GroupJoin(J j) : this(new Who(j["group"].S("seed"), j["group"].S("title"), j["group"].So("pfp"), "group"), j["group"].S("description"), j["group"].Opt("count", x => new GroupCount(x)),
        j["by"].S("name"), j.B("ask"), j["me"].So("state") ?? "out", j["chat"].So("id")) { }

    [GeneratedRegex(@"^/?#/join/([0-9a-f]{40})\z", RegexOptions.CultureInvariant)] private static partial Regex Ending();

    /// <summary>The token in a link of this Beetle's ("…/#/join/&lt;40 letters and digits&gt;"), or null.</summary>
    public static string? Token(string url, string beetle) =>
        beetle.TrimEnd('/') is var at && url.StartsWith(at, StringComparison.OrdinalIgnoreCase) && Ending().Match(url[at.Length..]) is { Success: true } m ? m.Groups[1].Value : null;
}

/// <summary>What a group's picture can be made of here: the same colours and emoji in every Beetle app (web/group.js).</summary>
public static class GroupArt
{
    public static readonly (string Name, int Rgb)[] Colours = [("blue", 0xD5E4FD), ("violet", 0xE3DAFF), ("green", 0xCFF3E5), ("amber", 0xFBE8C2), ("orange", 0xFDE0C8), ("coral", 0xFCD8D5), ("rose", 0xFCD7E8), ("grey", 0xE8E8E8)];
    public static readonly string[] Emoji = ["🏕️", "⛵", "🏠", "🎉", "🍕", "☕", "⚽", "🎸", "🎮", "📚", "💼", "🚀", "💡", "🛠️", "🌱", "🌊", "🔥", "⭐", "❤️", "🐝", "🐞", "🦊", "🐼", "🌈"];
    private static readonly string[] Tones = ["blue", "violet", "green", "orange", "rose", "amber", "coral"];

    /// <summary>The colour a group begins with: its own, the same everywhere (web/ui.js toneOf).</summary>
    public static int ColourOf(string cid)
    {
        uint n = 0;
        foreach (var r in cid.EnumerateRunes()) n = unchecked(n * 31 + (uint)r.Value);
        return Array.FindIndex(Colours, c => c.Name == Tones[n % (uint)Tones.Length]);
    }
}

/// <summary>
/// Why a file in a chat can't be opened, in Beetle's own words (server/latecomers.js). Anything else that goes wrong
/// with a file (no network, a Beetle that is restarting) is not one of these, and is tried again as ever.
/// </summary>
public sealed record FileRefusal(string Code, string Words)
{
    private static readonly string[] Codes = ["file_gone", "file_closed", "sender_away", "share_pending", "not_in_chat", "file_busy"];
    /// <summary>Nothing will bring it back.</summary>
    public bool Over => Code == "file_gone";
    public static FileRefusal? Of(ApiError e) => Codes.Contains(e.Code) ? new(e.Code, e.Saying) : null;
}

/// <summary>The files Beetle would not give, and why, by the address they were asked for at: a bubble then says so in place of a picture that never comes.</summary>
public static class FileShut
{
    private static readonly System.Collections.Concurrent.ConcurrentDictionary<string, FileRefusal> Said = [];
    /// <summary>What is known of a file changed. It may come from any thread.</summary>
    public static event Action<string>? Changed;

    public static FileRefusal? Why(string address) => Said.GetValueOrDefault(address);

    /// <summary>What came of asking for it: an error, or none.</summary>
    public static void Heard(string address, ApiError? e)
    {
        if (e is null) { if (Said.TryRemove(address, out _)) Changed?.Invoke(address); return; }
        if (FileRefusal.Of(e) is not { } why || Why(address) == why) return;
        Said[address] = why;
        Changed?.Invoke(address);
    }
}
