using System.Text.RegularExpressions;

namespace Beetle.Core;

// A silicon asks for a new silicon (server/silicon-requests.js): what waits for this carbon's yes or no, and what
// came of it. Nothing is made without the yes. A Beetle from before this has none.

/// <summary>One that was asked for, as the list and the chat show it. Beetle words its title and what it says.</summary>
/// <param name="Rev">Which version of it this is: the yes says which one they saw.</param>
/// <param name="Stopped">Said yes to, and it did not start.</param>
/// <param name="Card">It is shown in the chat with the silicon that asked.</param>
/// <param name="Blocked">That silicon can't ask this carbon any more.</param>
/// <param name="Handle">The handle here of what came of it.</param>
public sealed record SiliconAsk(string Id, string? At, int Rev, string State, bool Stopped, string Title, string Says, bool Card, bool Blocked, Who By, Who Wish, string About, string Why, Who? Made, string? Handle)
{
    public SiliconAsk(J j) : this(j.S("id"), j.So("at"), j.I("rev"), j.S("state"), j.B("stopped"), j.S("title"), j.S("says"), j.B("card"), j.B("blocked"), Silicon(j["silicon"]), Silicon(j["wish"]), j["wish"].S("about"), j["wish"].S("why"),
        j.Opt("made", Silicon), j["made"].Said("handle"))
    {
        (Org, Mine, MayAnswer, Answered, Reason) = (j.Said("org"), j.B("mine"), j["may_answer"].Flag ?? true, j["answeredBy"].Said("name"), j.Said("reason"));
    }
    // In an organization people ask for silicons too.
    private static Who Silicon(J j) => new Who(j) is var w && (w.Kind == "carbon" || w.Id.StartsWith("c:", StringComparison.Ordinal)) ? w with { Kind = "carbon" } : w with { Kind = "silicon" };

    /// <summary>The organization it was asked of. Null: it was asked of this person.</summary>
    public string? Org { get; init; }
    /// <summary>They asked for it themself.</summary>
    public bool Mine { get; init; }
    /// <summary>False: it waits for one of its organization's owners and admins.</summary>
    public bool MayAnswer { get; init; } = true;
    /// <summary>Who said yes or no, in an organization.</summary>
    public string? Answered { get; init; }
    /// <summary>What they said with a no.</summary>
    public string? Reason { get; init; }

    /// <summary>It waits for this person.</summary>
    public bool ForMe => Waits && MayAnswer;
    /// <summary>What is said for the one who asks, when they said nothing themself.</summary>
    public string WhyWords(string? org) => Why.OrNull() ?? (By.IsSilicon ? $"{By.Label} would like to make this silicon for you." : $"{By.Label} would like {org ?? "you"} to have this silicon.");
    /// <summary>To who asked for it: how it stands.</summary>
    public string MineWords => State switch
    {
        "waiting" => "Owners and admins were asked.", "making" => Stopped ? Says : "It’s being made.", "made" => $"{Answered ?? "An owner or admin"} said yes.",
        "declined" => $"{Answered ?? "An owner or admin"} said no.{(Reason is null ? "" : $" “{Reason}”")}", _ => Says,
    };

    public bool Waits => State == "waiting";
    public bool Making => State == "making" && !Stopped;
    /// <summary>Said yes to, and there is nothing more to wait for.</summary>
    public bool Over => State == "made" || Stopped;
    public Who Who => Made ?? Wish;

    /// <summary>The request a link of this Beetle's leads to (https://…/#/requests/…): a notification has one.</summary>
    public static string? Linked(string? url, string beetle) => OpenLinks.SameOrigin(url, beetle) && Regex.Match(url!, @"#/requests/([\w-]+)$") is { Success: true } m ? m.Groups[1].Value : null;
}

/// <summary>Everything the new one would be, in parts to read; and the create form, filled in with it, until it is answered.</summary>
public sealed record SiliconAskWhole(SiliconAsk Ask, List<SiliconAskWhole.Part> Parts, string Note, J? Form)
{
    public sealed record Part(string Id, string Title, string Note, List<Item> Items);
    public sealed record Item(string Title, string Note, string Text);
    public SiliconAskWhole(J j) : this(new SiliconAsk(j), j.List("parts", p => new Part(p.S("id"), p.S("title"), p.S("note"), p.List("items", i => new Item(i.S("title"), i.S("note"), i.S("text"))))), j.S("note"), j["form"].IsObject ? j["form"] : null) { }
}

/// <summary>A request on the create form, to be changed before it is made.</summary>
public sealed record AskedFor(string Id, int Rev, string By, J Form, byte[]? Photo)
{
    /// <summary>What kind of picture it is, by how it begins. Null when it is none that Beetle takes.</summary>
    public string? Mime => Photo switch
    {
        [0x89, 0x50, 0x4E, 0x47, ..] => "image/png",
        [0xFF, 0xD8, 0xFF, ..] => "image/jpeg",
        [0x47, 0x49, 0x46, ..] => "image/gif",
        [0x52, 0x49, 0x46, 0x46, _, _, _, _, 0x57, 0x45, 0x42, 0x50, ..] => "image/webp",
        _ => null,
    };
}

/// <summary>What silicons asked this carbon for, and the answers.</summary>
public sealed class SiliconAsks(Hub hub)
{
    private Api Api => hub.Api;
    private readonly Dictionary<string, string> _said = [];
    private AskedFor? _next;
    private int _reads;

    public IReadOnlyList<SiliconAsk> Items { get; private set; } = [];
    /// <summary>Those that can't ask any more.</summary>
    public IReadOnlyList<Who> Blocked { get; private set; } = [];
    public IEnumerable<SiliconAsk> Waiting => Items.Where(i => i.ForMe);
    /// <summary>Those at the top of the chat with who asked.</summary>
    public List<SiliconAsk> In(string? id) => Items.Where(i => i.Card && i.MayAnswer && i.By.Id == id).Take(3).ToList();
    /// <summary>What an organization was asked for and its page of silicons shows: what waits, and what this person asked for.</summary>
    public List<SiliconAsk> OfOrg => [.. Items.Where(i => i.Org is not null && (i.Waits || i.Mine))];

    public event Action? Changed;
    /// <summary>One said yes to here is there, or did not start; with where they were then.</summary>
    public event Action<SiliconAsk, string>? Done;
    /// <summary>What they asked their organization for was answered by one of its owners or admins.</summary>
    public event Action<SiliconAsk>? Told;

    public void Heard(J ev) { if (ev.Type is "hello" or "silicon-requests") _ = Load(); }

    public async Task Load()
    {
        var (mine, owner) = (++_reads, hub.Session.Current);
        if (owner is null) return;
        try { var j = await Api.Get("/api/silicon-requests"); if (mine == _reads && owner?.Is(hub.Session.Current) == true) Took(j); } catch (ApiError) { }
    }

    private void Took(J j)
    {
        if (!j["items"].IsArray) return;
        var was = Items.ToDictionary(i => i.Id, i => i.State);
        Items = j.List("items", x => new SiliconAsk(x));
        Blocked = j.List("blocked", x => new Who(x));
        Changed?.Invoke();
        foreach (var a in Items)
            if (a.Over && _said.Remove(a.Id, out var from)) Done?.Invoke(a, from);
            else if (a is { Mine: true, MayAnswer: false, State: "made" or "declined" } && was.TryGetValue(a.Id, out var state) && state != a.State) Told?.Invoke(a);
    }

    public void Forget() { _reads++; Items = []; Blocked = []; _said.Clear(); _next = null; Changed?.Invoke(); }

    // ---------- the answers ----------

    private static string At(SiliconAsk a) => $"/api/silicon-requests/{a.Id.Enc()}";
    public async Task<SiliconAskWhole> Whole(string id) => new(await Api.Get($"/api/silicon-requests/{id.Enc()}"));

    /// <summary>Yes: it is made as it was asked for. <paramref name="by"/> asks for the one approval Silicon Accounts may want first.</summary>
    public Task Create(SiliconAsk a, Creating by) => by.Approved(() => Api.Post($"{At(a)}/create", J.Obj(("rev", a.Rev), ("timezone", by.TimeZone))));
    /// <summary>Its chat opens when it is ready, unless they went on from <paramref name="place"/> to something else.</summary>
    public void Await(SiliconAsk a, string place) { _said[a.Id] = place; _ = Load(); }
    public async Task Decline(SiliconAsk a, string reason, bool block) { var j = await Api.Post($"{At(a)}/decline", J.Obj(("reason", reason.Trim()), ("block", block))); _reads++; Took(j); }
    public async Task Allow(Who who) { var j = await Api.Delete($"/api/silicon-requests/blocked/{who.Id.Enc()}"); _reads++; Took(j); }
    /// <summary>One that is answered is put away.</summary>
    public async Task Close(SiliconAsk a) { await Api.Post($"{At(a)}/close"); await Load(); }

    /// <summary>The next create form that opens has it on it. False when it was answered meanwhile.</summary>
    public async Task<bool> Change(SiliconAsk a, SiliconAskWhole? whole = null)
    {
        whole ??= await Whole(a.Id);
        if (whole.Form is not { } form) { await Load(); return false; }
        _next = new AskedFor(a.Id, whole.Ask.Rev, a.By.Label, form, form.Said("pfp") is { } at ? await Api.Bytes(at) : null);
        return true;
    }
    public AskedFor? Take() { var x = _next; _next = null; return x; }
}
