namespace Beetle.Core;

// Who comes to a call that is on and who leaves it: adding somebody (`POST /api/calls/:ringid/invite`), taking somebody
// off it (`…/remove`), one that goes on in a group and can still be joined (`…/join`), and how a call that grew or shrank
// is shown. The same rules are in apps/apple/Shared/Core/CallAdding.swift and Android's Adding.kt.
// Ring's own rules: whoever is on a call may add others. Whoever placed it may take anybody off it, the others those they
// added; for one who is still being rung, that stops the ring.

/// <summary>Someone else on a call of several: on it, or still being rung. <paramref name="May"/>: the carbon can take them off it, or stop their ring.</summary>
public sealed record Face(Who Who, bool On, bool May = false);

/// <summary>What a call goes by: who it is with, or everybody's names.</summary>
public sealed record CallTitle(Who Who, string Title, bool Group = false);

/// <summary>Whose ring is over, of those added from here, and how it ended.</summary>
public sealed record Settled(string Invitation, Who Who, string State);

public static class Adding
{
    /// <summary>As many as Beetle takes at once.</summary>
    public const int Most = 20;

    private static string KeyOf(Who w) => w.Uuid.OrNull() ?? w.Id;

    /// <summary>The ids of everybody on it or still rung, the carbon's own too: nobody of them can be added.</summary>
    public static List<string> There(this RingCall c) =>
        [.. c.Participants.Where(p => p.State == "joined").Select(p => p.Account.Id).Concat(c.Invitations.Where(i => i is { State: "ringing", To: not null }).Select(i => i.To!.Id)).Distinct()];

    /// <summary>
    /// Who else is on a call of several: joined, or still rung, in the order they were rung. <paramref name="me"/>: the
    /// carbon's key. <paramref name="asking"/>: those Beetle was asked to ring and has not answered about.
    /// </summary>
    public static List<Face> Seats(this RingCall c, string me, IReadOnlyList<Who> asking)
    {
        if (c.Invitations.Count < 2 && asking.Count == 0) return [];
        var seen = new HashSet<string>();
        var o = new List<Face>();
        foreach (var a in new[] { c.CreatedBy }.Concat(c.Invitations.Select(i => i.To)))
        {
            if (a is null || a.Key.Length == 0 || a.Key == me || seen.Contains(a.Key)) continue;
            var on = c.Participants.Any(p => p.State == "joined" && p.Account.Key == a.Key);
            if (on || c.Invitations.Any(i => i.State == "ringing" && i.To?.Key == a.Key)) { seen.Add(a.Key); o.Add(new Face(a.Who, on, c.MayRemove(a, me))); }
        }
        return [.. o, .. asking.Where(w => o.All(f => f.Who.Id != w.Id)).Select(w => new Face(w, false))];
    }

    /// <summary>
    /// The same, with what the call goes by as people come and go. <paramref name="began"/>: what it went by at first; null
    /// for a group's own call, which keeps the group's name. No name in the answer: it stays as it is.
    /// </summary>
    public static (List<Face> People, CallTitle? Name) Seated(this RingCall c, string me, IReadOnlyList<Who> asking, CallTitle? began)
    {
        var people = c.Seats(me, asking);
        if (began is null) return (people, null);
        if (c.Invitations.Count < 2 && asking.Count == 0) return ([], began);
        if (people.Count == 0) return ([], null);
        if (people.Count == 1)
        {
            var one = people[0];
            var same = KeyOf(one.Who) == KeyOf(began.Who) || one.Who.Id == began.Who.Id;
            // Alone on it while somebody is still rung: that they are not there yet has to show.
            return (one.On || c.State == "ringing" ? [] : people, new CallTitle(same ? began.Who : one.Who, same && !began.Title.IsBlank() ? began.Title : one.Who.Label));
        }
        var title = Calls.NamesOf([.. people.Select(p => p.Who.Label)]);
        return (people, new CallTitle(new Who(c.RingId, title), title, true));
    }

    /// <summary>Whether the carbon (<paramref name="me"/>: their key) may take this one off the call, or stop their ring. Ring has the last word.</summary>
    public static bool MayRemove(this RingCall c, RingAccount them, string me) =>
        me.Length > 0 && them.Key.Length > 0 && them.Key != me && (c.CreatedBy?.Key == me || c.Invitations.Any(i => i.To?.Key == them.Key && i.From?.Key == me));

    /// <summary>Somebody took the carbon off it: no hanging up of their own.</summary>
    public static bool WasRemoved(this RingCall c, string me) => me.Length > 0 && c.Participants.Any(p => p.Removed && p.State != "joined" && p.Account.Key == me);

    /// <summary>The carbon themself on it: by their account, else as whoever placed it, or was rung here (<paramref name="invitation"/>).</summary>
    public static RingAccount? MeAmong(this RingCall c, string? account, bool incoming, string? invitation) =>
        new[] { c.CreatedBy }.Concat(c.Invitations.Select(i => i.To)).Concat(c.Participants.Select(p => p.Account)).FirstOrDefault(a => a is { Id.Length: > 0 } && a.Id == account)
        ?? (incoming ? c.Invitations.FirstOrDefault(i => i.Id == invitation)?.To : c.CreatedBy);

    /// <summary>Those of <paramref name="added"/> (by invitation) whose ring is over.</summary>
    public static List<Settled> Over(this RingCall c, IReadOnlyDictionary<string, Who> added) =>
        [.. c.Invitations.Where(i => i.State != "ringing" && added.ContainsKey(i.Id)).Select(i => new Settled(i.Id, added[i.Id], i.State))];

    /// <summary>Who was not rung. One who is on it or rung all the same (asked again after a break, or added by somebody else meanwhile) is not missing.</summary>
    public static List<NotRung> Missed(this RingCall c, IEnumerable<NotRung> no) { var there = c.There(); return [.. no.Where(n => !there.Contains(n.Id))]; }

    /// <summary>Those of <paramref name="who"/> that were rung, with their invitation.</summary>
    public static IEnumerable<(string Invitation, Who Who)> Rung(this RingCall c, IEnumerable<Who> who, IEnumerable<NotRung> missed)
    {
        var no = missed.Select(m => m.Id).ToHashSet();
        foreach (var w in who) if (!no.Contains(w.Id) && c.Invitations.LastOrDefault(i => i.To?.Id == w.Id) is { } i) yield return (i.Id, w);
    }

    /// <summary>It is there to be added to, or taken from. (Joining again: for Ring they are on it all along.)</summary>
    public static bool Stands(this CallNow n) => n.RingId is not null && (n.Phase is CallPhase.Ringing or CallPhase.On || n is { Phase: CallPhase.Joining, AnsweredAt: not null });

    // ---------- what is said of it ----------

    private static string OnAnother(IReadOnlyList<string> who) => $"{Calls.NamesOf(who)} {(who.Count == 1 ? "is" : "are")} on another call.";
    private static string? Joined(params string?[] lines) => string.Join(' ', lines.Where(l => l is not null)).OrNull();

    /// <summary>Who was not rung, and why in a few words.</summary>
    public static string? NotRungWords(IReadOnlyList<NotRung> missed)
    {
        var busy = missed.Where(m => m.Code == "busy" && m.Label.Length > 0).Select(m => m.Label).ToList();
        var rest = missed.Where(m => m.Code != "busy" && m.Label.Length > 0).ToList();
        return Joined(busy.Count > 0 ? OnAnother(busy) : null,
            rest.Count > 0 ? $"Couldn’t ring {Calls.NamesOf([.. rest.Select(r => r.Label)])}." + (rest is [{ Message: { } why }] ? " " + why : "") : null);
    }

    /// <summary>Who was rung and did not come. Nothing of those who did, or whose ring was only put away.</summary>
    public static string? DidNotCome(IReadOnlyList<Settled> over)
    {
        List<string>? Those(string state) => over.Where(s => s.State == state).Select(s => s.Who.Label).ToList() is { Count: > 0 } l ? l : null;
        return Joined(Those("declined") is { } no ? $"{Calls.NamesOf(no)} declined." : null, Those("missed") is { } late ? $"{Calls.NamesOf(late)} didn’t pick up." : null, Those("busy") is { } busy ? OnAnother(busy) : null);
    }

    /// <summary>What the menu at somebody's face offers.</summary>
    public static string Taking(this Face f) => f.On ? $"Remove {f.Who.Label} from the call" : $"Stop ringing {f.Who.Label}";

    /// <summary>Those still being rung while the call is on, in a line.</summary>
    public static string? StillRung(this CallNow n) =>
        n.Phase is CallPhase.Over or CallPhase.Ringing or CallPhase.Starting || n.People.Where(p => !p.On).Select(p => p.Who.Label).ToList() is not { Count: > 0 } rung ? null : $"Ringing {Calls.NamesOf(rung)}…";

    /// <summary>"Ana and Nova are on a call".</summary>
    public static string Words(this GroupCall c)
    {
        var names = c.On.Select(w => w.IsSilicon ? w.Label : w.FirstName).ToList();
        if (names.Count == 0) return "A call is going on";
        var all = Math.Max(c.Count, names.Count);
        // (Of many, Beetle may name only the first.)
        var first = Math.Min(2, names.Count);
        var said = all > names.Count ? $"{string.Join(", ", names.Take(first))} and {all - first} other{(all - first == 1 ? "" : "s")}" : Calls.NamesOf(names);
        return $"{said} {(all == 1 ? "is" : "are")} on a call";
    }
}
