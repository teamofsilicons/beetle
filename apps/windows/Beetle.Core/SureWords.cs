using Beetle.Core.Computer;

namespace Beetle.Core;

/// <summary>A question before something happens that somebody may regret: what it does, and both choices by their names.</summary>
/// <param name="Loses">Something is lost by the yes, so its button warns.</param>
public sealed record Sure(string Title, string Text, string Yes, string No = "Cancel", bool Loses = true);

/// <summary>
/// What Beetle says where it asks for something personal, or where something would be lost. The lines are from
/// docs/sensitive-words.md, and each has to be true of the code: change both together.
/// </summary>
public static class SureWords
{
    // ---------- losing something (8) ----------

    /// <summary>What signing out would take with it. Nothing of it: then it is said that all is there when they come back.</summary>
    /// <param name="Unsent">Messages that haven't gone out.</param>
    /// <param name="Drafts">Something was typed that isn't at Beetle yet.</param>
    /// <param name="Works">Silicons work on this PC, or something was chosen of what they may do here.</param>
    public readonly record struct Left(int Unsent, bool Drafts, bool Works)
    {
        public bool Any => Unsent > 0 || Drafts || Works;
        public static Left operator +(Left a, Left b) => new(a.Unsent + b.Unsent, a.Drafts || b.Drafts, a.Works || b.Works);
    }

    public static Left Leaves(Hub hub, PcLink? pc) =>
        new(hub.Drafts.OutboxKeys().Sum(k => hub.Drafts.Outbox(k).Count), hub.Drafts.Pending().Count > 0, pc is not null && (pc.May.Any || pc.Runner.Running.Count > 0));

    /// <param name="of">The organization, or null for the account that is theirs alone.</param>
    /// <param name="several">More accounts than this one are signed in here.</param>
    public static Sure SignOut(Left left, string? of = null, bool several = false) =>
        new(several ? $"Sign out of {of ?? "your individual account"}?" : "Sign out of Beetle?", Lost(left) + (several ? " Your other accounts stay." : ""), "Sign out", "Stay", left.Any);
    public static Sure SignOutAll(Left left) => new("Sign out of all accounts?", Lost(left), "Sign out of all", "Stay", left.Any);

    private static string Lost(Left l)
    {
        if (!l.Any) return "Everything is there when you come back.";
        var all = new List<string>();
        if (l.Unsent > 0) all.Add(l.Unsent == 1 ? "1 message hasn’t gone out yet, and would be lost." : $"{l.Unsent} messages haven’t gone out yet, and would be lost.");
        if (l.Works) all.Add("Silicons stop working on this PC, and choosing what they may do here starts over.");
        if (l.Drafts) all.Add("Drafts that aren’t in your account yet are deleted.");
        return string.Join(" ", all) + " Everything else is there when you come back.";
    }

    /// <param name="silicon">Whose chat it is, when it is a silicon's.</param>
    /// <param name="read">It took what is deleted. One that is signed out may not have.</param>
    public static Sure Delete(int n, string? silicon = null, bool read = true) => new(n == 1 ? "Delete this message?" : $"Delete {n} messages?",
        (silicon, n) switch
        {
            (null, 1) => "It’s gone for everyone in this chat. Somebody may have read it already.",
            (null, _) => "They’re gone for everyone in this chat. Somebody may have read them already.",
            (_, 1) => $"It’s gone from the chat. {silicon} {(read ? "has read it, and may" : "may")} still remember it.",
            _ => $"They’re gone from the chat. {silicon} {(read ? "has read them, and may" : "may")} still remember them.",
        }, n == 1 ? "Delete it" : "Delete them", n == 1 ? "Keep it" : "Keep them");
    public static readonly Sure DeleteUnsent = new("Delete this message?", "It hasn’t gone out, so nobody gets it.", "Delete it", "Keep it");

    public static Sure LeaveGroup(string group) => new($"Leave {group}?", "You won’t see it any more, and what you wrote stays. Somebody in the group can invite you back.", "Leave", "Stay");
    public const string OnlyOwner = "You’re its only owner. Who should look after it next?";
    public static Sure TakeOut(string name) => new($"Take {name} out?", $"{name} won’t see this group any more. What {name} wrote stays.", $"Take {name} out");
    public static Sure TakeBack(string name) => new($"Take back {name}’s invitation?", $"{name} may have seen it already, but can’t come in with it any more.", "Take it back", "Keep it");
    public static readonly Sure NewLink = new("Make a new link?", "The old one stops working. Who is in already stays in.", "Make a new link", Loses: false);
    public static Sure DeleteGroup(string group) => new($"Delete {group} for everyone?", "Nobody can read it any more, you included, and it can’t be brought back.", "Delete it", "Keep it");

    /// <param name="shared">It is an organization's: everybody's chats with it go.</param>
    public static Sure RemoveSilicon(string name, bool shared) => new($"Remove {name}?",
        $"It stops, and its memory, its files and {(shared ? "every chat with it go too, for everyone who uses it" : "your chat with it go too")}. You can’t get them back.", $"Remove {name}", "Keep it");

    /// <param name="only">There is no other account in that Home.</param>
    /// <param name="org">The organization whose Home it is, or null for their own.</param>
    public static Sure RemoveAccount(string name, bool only, string? org)
    {
        var (home, stays) = (org is null ? "your Home" : $"{org}’s Home", org is null ? "The account itself stays yours" : "The account itself stays as it is");
        return new($"Remove {name} from {home}?",
            only ? $"It’s the only one in {home}, so {(org is null ? "your" : "its")} silicons can’t think until you connect another. {stays}."
                : $"{(org is null ? "Your" : $"{org}’s")} silicons stop using it. {stays}, and you can connect it again any time.", "Remove it", "Keep it");
    }

    // ---------- signing in AI accounts (4) ----------

    /// <summary>Said before they sign in at a provider.</summary>
    public static string BeforeSignIn(string site, string? org) =>
        $"You sign in on {site}’s own page. Beetle never sees your password. {(org is null ? "Your" : $"{org}’s")} silicons then think with this account, and use up its limits. You can take it out any time.";
    public static string WithKey(string site, string? org) => org is null
        ? $"Kept in your Home, used only by your silicons. {site} may bill you for what they use."
        : $"Kept in {org}’s Home, used only by its silicons. {site} may bill {org} for what they use.";
    public static string Connected(string name, string? org) => $"{name} is connected. {(org is null ? "Your" : $"{org}’s")} silicons can use it now.";

    // ---------- this PC (5) ----------

    /// <summary>A part as it is said in a sentence: "can use your files".</summary>
    private static string Use(string part) => part switch
    {
        Parts.Terminal => "run commands", Parts.Files => "use your files", Parts.Control => "use your apps", Parts.Screen => "see your screen", Parts.Clipboard => "use your clipboard",
        Parts.Automation => "run scripts", Parts.Apps => "see which apps you have", "notify" => "notify you", "triggers" => "set triggers", "wifi" => "see your Wi-Fi", "location" => "see where you are",
        "widgets" => "make widgets", _ => $"use {Parts.Name(part)}",
    };
    private static string Uses(IReadOnlyCollection<string> parts) => Words.Listed([.. parts.Select(Use)]);

    public static string FirstTime => "This is the first time. Ask each time and Always allow both let it do this now. You can change your choice under This PC.";
    public static string Freely(string name) => $"Once it’s open, {name} types in it without asking again. You can watch, and close it any time.";
    public static string OnlyFor(string name) => $"Your yes is for {name} only. You can change it any time under This PC.";
    /// <param name="mine">It is one of their own silicons, in their own Home.</param>
    public static string WhatHappens(string name, bool mine) =>
        $"{name} looks at it when it needs it, and thinks about it with its AI company, just as with your messages. It may write down what matters in its files, and {(mine ? "your other silicons" : "the other silicons of its Home")} can read those. Your yes itself counts for {name} alone.";

    /// <summary>What an answer means from now on.</summary>
    public static string Answered(string name, IReadOnlyCollection<string> parts, string answer) => answer switch
    {
        Choices.Always => $"{name} can {Uses(parts)} now.", Choices.Ask => $"{name} asks you each time.",
        Choices.Deny => $"OK. {name} can’t {(parts.Count == 1 ? Uses(parts) : "do that")}. You can change that under This PC.", _ => "It waits for you under This PC.",
    };
    /// <summary>Something that was allowed is taken back. It closes the door; it doesn't make a silicon forget.</summary>
    public static string TakenBack(string name, string part) => $"Done. {name} can’t {Use(part)} any more. What it has seen already, it may still know.";

    /// <summary>What a silicon may do from then on without anybody being asked. It stays hard: a friendly line would hide how much it is.</summary>
    public static Sure Always(string name, string part) => part switch
    {
        Parts.Control => new($"Let {name} use your apps without asking?", "It can then see what’s in your windows, and click and type for you. Terminals, password fields and Beetle itself stay closed to it. But some apps can run programs, and through those it can do more. You see a sign while it’s at it.", "Always allow", "Go back", false),
        Parts.Terminal => new($"Let {name} run commands without asking?", "It can then do on this PC what you can: open, change and delete files, and send them anywhere. Allowing it in some folders only is safer.", "Always allow", "Go back", false),
        Parts.Files => new($"Let {name} use all your files without asking?", "It can then read and change any of them, except keys and saved passwords. Allowing some folders only is safer.", "Always allow", "Go back", false),
        _ => new($"Let {name} run scripts without asking?", "They can do in other apps what you can. If Terminal is on Always allow too, you don’t see them first.", "Always allow", "Go back", false),
    };

    /// <summary>The three answers in their order. What can do the most on a PC has Ask each time first.</summary>
    public static IReadOnlyList<string> Order(IEnumerable<string> parts) =>
        parts.Any(p => p is Parts.Terminal or Parts.Files or Parts.Control or Parts.Automation) ? [Choices.Ask, Choices.Deny, Choices.Always] : [Choices.Deny, Choices.Ask, Choices.Always];

    // ---------- when it's our fault (9) ----------

    public const string OurSide = "That didn’t work, and it’s on our side. Please try again.";
    /// <summary>An answer without words of its own.</summary>
    public static string Status(int status) => status switch
    {
        502 or 503 or 504 => "Beetle isn’t answering right now. That’s on our side. Please try again in a moment.",
        >= 500 => $"{OurSide} ({status})", _ => $"That didn’t work. Please try again. ({status})",
    };
    public const string NotSent = "Not sent yet";
    public const string NotSentLong = "This hasn’t gone out yet. It’s safe here.";
}
