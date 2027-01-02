using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;

namespace Beetle.Core.Org;

/// <summary>An organization's id, and somebody's handle in one: Silicon Organizations has one rule for both.</summary>
public static partial class OrgId
{
    public const string Rule = "Use 3 to 30 of a-z, 0-9, - and _.";
    public const int Most = 30;

    [GeneratedRegex(@"^[a-z0-9_-]{3,30}\z", RegexOptions.CultureInvariant)] private static partial Regex Whole();
    [GeneratedRegex("[^a-z0-9_-]+", RegexOptions.CultureInvariant)] private static partial Regex Others();
    [GeneratedRegex(@"^[^@\s]+@[^@\s]+\.[^@\s]+\z", RegexOptions.CultureInvariant)] private static partial Regex Mail();
    [GeneratedRegex(@"^(c:)?[a-z0-9][\w.-]{1,78}\z", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)] private static partial Regex Account();

    public static bool Valid(string? id) => id is not null && Whole().IsMatch(id);

    /// <summary>The id a name suggests.</summary>
    public static string Slug(string? name)
    {
        var plain = string.Concat((name ?? "").Normalize(NormalizationForm.FormKD).Where(c => CharUnicodeInfo.GetUnicodeCategory(c) != UnicodeCategory.NonSpacingMark)).ToLowerInvariant();
        var s = Others().Replace(plain, "-").TrimStart('-');
        return (s.Length > Most ? s[..Most] : s).TrimEnd('-');
    }

    /// <summary>What is typed or pasted into its field, as it is kept.</summary>
    public static string Clean(string? typed)
    {
        var s = (typed ?? "").ToLowerInvariant();
        foreach (var kind in new[] { "c:", "si:" }) if (s.StartsWith(kind, StringComparison.Ordinal)) s = s[kind.Length..];
        s = Others().Replace(s.Replace(' ', '-'), "");
        return s.Length > Most ? s[..Most] : s;
    }

    /// <summary>Somebody who can be invited: an email address, or an id.</summary>
    public static bool IsWho(string? to) => to is not null && (Mail().IsMatch(to) || Account().IsMatch(to));
    /// <summary>The handle they get unless another is typed: what stands before the @, or their own id.</summary>
    public static string HandleFrom(string? to) { var s = (to ?? "").Trim(); if (s.StartsWith("c:", StringComparison.OrdinalIgnoreCase)) s = s[2..]; return Slug(s.Split('@')[0].Split('.')[0]); }
    /// <summary>Each of those that were pasted as one.</summary>
    public static List<string> Everybody(string? pasted) => [.. Regex.Split(pasted ?? "", @"[\s,;<>]+").Where(IsWho)];
}

/// <summary>What is said about organizations in more than one place (docs/organizations.md and docs/sensitive-words.md, 7).</summary>
public static partial class OrgWords
{
    public const string AskOnce = "To show your organizations, Silicon Accounts asks once more.";
    public const string Away = "Silicon Organizations isn’t answering, so some of your organizations may be missing here.";

    /// <summary>What an organization sees, what it might see, and what it never sees. Always open, never behind a button.</summary>
    public static IReadOnlyList<(string Title, string Text)> TheySee(string name) =>
    [
        ("When and how much, not what.", "Owners and admins see when you use Beetle here, on what kind of device, which silicons you talk to and how much, and when you’re on calls. They don’t see your messages."),
        ("With one exception.", "A silicon keeps a log of its work, and what you wrote to it can be in there. Whoever looks after that silicon can open the log, and opening it is noted."),
        ("Your individual account stays yours.", $"{name} sees nothing in it."),
    ];
    public static string SeenOfGuest(string name, string silicon) => $"{name} sees when you talk to {silicon} and how much, not what. But {silicon} keeps a log of its work, and what you write to it can be in there. Whoever looks after {silicon} can open that log.";

    /// <summary>They asked to come in by a link, and it was a no.</summary>
    public static string NotLetIn(string name) => $"{name} didn’t let you in";
    /// <summary>Who asked to talk to one silicon: while they wait, and when it was a no.</summary>
    public const string GuestWaits = "You’ll hear here when there’s an answer.";
    public static string NoGuest(string silicon) => $"You can’t talk to {silicon}";
    public const string NoGuestText = "We asked, and the answer was no. If you think that’s a mistake, talk to whoever sent you the link.";
    public const string NotLetInText = "If you think that’s a mistake, talk to whoever sent you the link.";

    /// <summary>The silicons of one Home share their files: said wherever somebody decides something by it.</summary>
    public static string OneHome(string name) => $"{name}’s silicons share one Home and can read each other’s files.";
    public const string TellOnly = "So tell a silicon only what people who use the others may know too.";

    /// <summary>"Dev Marlow invited you to Design"</summary>
    public static string From(string? by, IReadOnlyList<string> teams) =>
        string.Join(' ', new[] { by is null ? null : $"{by} invited you", teams.Count == 0 ? null : $"{(by is null ? "To" : "to")} {Words.Listed(teams)}" }.OfType<string>());

    /// <summary>Above the numbers and lists of an organization while Silicon Organizations doesn't answer.</summary>
    public static string NotNow(string name) => $"You can chat as always. Changes to {name} have to wait: Silicon Organizations isn’t answering right now.";

    [GeneratedRegex(@"#/(org/join|org/invite|invite)/([\w.~%-]{6,200})", RegexOptions.CultureInvariant)] private static partial Regex Link();
    /// <summary>The page an invitation's address opens ("org/join/…", "org/invite/…", "invite/…"), whichever Beetle it was copied from. Null for anything else.</summary>
    public static string? PageIn(string? text) => Link().Match((text ?? "").Trim()) is { Success: true } m ? $"{m.Groups[1].Value}/{m.Groups[2].Value}" : null;

    /// <summary>When something ends, from now: "in 4 days".</summary>
    public static string In(DateTimeOffset at, DateTimeOffset now)
    {
        var left = at - now;
        return left.TotalHours < 1 ? "within the hour" : left.TotalDays < 1 ? $"in {Words.Count((int)Math.Round(left.TotalHours), "hour")}" : $"in {Words.Count((int)Math.Round(left.TotalDays), "day")}";
    }
}

/// <summary>An organization that waits for an answer.</summary>
public sealed record OrgInvite(string Id, string OrgId, string OrgName, string? Logo, string Handle, List<string> Teams, string? By, DateTimeOffset? Ends, string Url)
{
    public string? To { get; init; }
    /// <summary>pending, expired, declined or cancelled, for those who invite.</summary>
    public string Status { get; init; } = "pending";
    public bool Admin { get; init; }
    public DateTimeOffset? Sent { get; init; }
    public OrgInvite(J j) : this(j.S("id"), j.S("org_id"), j.Said("org_name") ?? j.S("org_id"), j.Said("logo_url"), j.S("handle"), Names(j["teams"]), j["by"].Said("name"), When.Parse(j.Said("ends_at")), j.S("url")) =>
        (To, Status, Admin, Sent) = (j.Said("to"), j.Said("status") ?? "pending", j.B("admin"), When.Parse(j.Said("sent_at")));
    public Space Space => new(OrgName, OrgId, Logo);
    public string Account => $"{Handle}.{OrgId}";
    /// <summary>Under "Acme invited you".</summary>
    public string About => string.Join(". ", new[] { By is null ? null : $"From {By}", Teams.Count == 0 ? null : $"To {Words.Listed(Teams)}" }.OfType<string>()).OrNull() ?? Account;

    // A team is its name, or what it is with its name.
    internal static List<string> Names(J teams) => [.. teams.Items.Select(t => t.Text ?? t.Said("name") ?? t.S("id")).Where(n => n.Length > 0)];
}
