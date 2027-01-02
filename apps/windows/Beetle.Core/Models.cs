namespace Beetle.Core;

// Beetle's shapes, as its server answers them (server/*.js) and as the phone apps read them. Each is
// read from loose JSON with a default for every field.

public sealed record Account(string? Uuid, string Id, string? Kind, string? DisplayName, string? PfpUrl)
{
    public Account(J j) : this(j.So("uuid"), j.S("id"), j.So("kind"), j.So("display_name"), j.So("pfp_url")) { }
    public string Name => DisplayName.OrNull() ?? Id;
    public Who Who => new(Id, Name, PfpUrl, "carbon", Uuid);
}

public sealed record Me(Account? Account, string? Mode, bool Member, bool Dev, bool ViaInterface, string? RingUrl, string? DmUrl)
{
    /// <summary>"choose": they have to say how they will use Beetle. "later": they came by a link to one silicon, and are asked once they want a Home or a silicon.</summary>
    public string? Start { get; init; }
    public Space Space { get; init; } = Space.Own;
    /// <summary>The organization of this account. Null: it is an individual's.</summary>
    public MyOrg? Org { get; init; }
    public Can Can { get; init; } = Can.None;
    /// <summary>An owner of their organization wants them to own it too, and waits for an answer.</summary>
    public bool Offered { get; init; }
    /// <summary>A guest has no Home, and in an organization it is a right to see it.</summary>
    public bool SeesHome => Member && Can.Home;
    /// <summary>False: there is no Home yet, and the first silicon begins with it.</summary>
    public bool HomeMade { get; init; } = true;
    /// <summary>Something has to be settled before Beetle opens, or it can't be used now (<see cref="Trust"/>). Nothing else is answered until then.</summary>
    public bool Must { get; init; }
    /// <summary>This Beetle has terms. One from before has nothing to say about them.</summary>
    public bool Terms { get; init; }

    public Me(J j) : this(j.Opt("account", x => new Account(x)), j.So("mode"), j.B("member"),
        j["host"].B("dev"), j["host"].B("interface"), j["host"].So("ringUrl"), j["host"].So("dmUrl"))
    {
        Start = j.Said("start");
        Space = j["space"].IsObject ? new(j["space"]) : Space.Own;
        Org = j.Opt("org", x => new MyOrg(x));
        // A Beetle from before organizations says only whether they have a Home.
        Can = j["can"].IsObject ? new(j["can"]) : Member ? Can.Alone : Can.None;
        HomeMade = j["home_made"].Flag ?? true;
        (Terms, Must) = (j["trust"].IsObject, j["trust"].B("must"));
    }
}

/// <summary>What somebody may do in Beetle (<c>can</c> of <c>GET /api/me</c>). Screens go by this and never by a role.</summary>
public sealed record Can(bool Home, bool Usage, bool Configure, bool Make, bool Ask, bool Invite, string? Members, bool Teams, List<string> TeamAdmin, bool Settings, string? Activity, bool Security, bool Owners, bool Bring)
{
    public static readonly Can None = new(false, false, false, false, false, false, null, false, [], false, null, false, false, false);
    public static readonly Can Alone = None with { Home = true, Usage = true, Configure = true, Make = true };
    public Can(J j) : this(j.B("home"), j.B("usage"), j.B("configure"), j.B("make"), j.B("ask"), j.B("invite"), j.Said("members"), j.B("teams"), j.Strings("team_admin"), j.B("settings"), j.Said("activity"), j.B("security"), j.B("owners"), j.B("bring")) { }
    public bool Equals(Can? o) => o is not null && ToString() == o.ToString() && TeamAdmin.SequenceEqual(o.TeamAdmin);
    public override int GetHashCode() => HashCode.Combine(Home, Usage, Configure, Make, Members, Activity);
}

/// <summary>A team of theirs, and whether they look after it.</summary>
public sealed record MyTeam(string Id, string Name, bool Admin) { public MyTeam(J j) : this(j.S("id"), j.S("name"), j.B("admin")) { } }

/// <summary>The organization an account belongs to, and what they are in it.</summary>
public sealed record MyOrg(string Id, string Name, string? Logo, string Role, bool ManageAdmins, List<MyTeam> Teams, string State)
{
    public MyOrg(J j) : this(j.S("org_id"), j.Said("name") ?? j.S("org_id"), j.Said("logo_url"), j.Said("role") ?? "member", j.B("manage_admins"), j.List("teams", x => new MyTeam(x)), j.Said("state") ?? "ok") { }
    /// <summary>Whether somebody, or a silicon, is one of its own: their id ends with its.</summary>
    public bool Has(string? id) => id?.EndsWith("." + Id, StringComparison.OrdinalIgnoreCase) == true;
    public string RoleWord => Word(Role) ?? "Member";
    public static string? Word(string? role) => role switch { "owner" => "Owner", "admin" => "Admin", "member" => "Member", _ => null };
}

/// <summary>Someone as Beetle's pages show them: a person, a silicon, or (for a list) a group.</summary>
public sealed record Who(string Id, string Name, string? Pfp = null, string? Kind = null, string? Uuid = null, string? Seed = null)
{
    public bool Me { get; init; }
    public bool Owner { get; init; }
    public bool Pending { get; init; }
    public bool Deleted { get; init; }
    public bool Legacy { get; init; }
    /// <summary>In the carbon's contacts, or a silicon of theirs: called by name in a mention. Anyone else by id.</summary>
    public bool Saved { get; init; }

    public Who(J j) : this(j.S("id"), j.S("name"), j.So("pfp"), j.So("kind"), j.So("uuid"), j.So("seed"))
    {
        Me = j.B("me"); Owner = j.B("owner"); Pending = j.B("pending"); Deleted = j.B("deleted"); Legacy = j.B("legacy"); Saved = j.B("saved") || j.B("mine");
    }

    public J Json => J.Obj(("id", Id), ("name", Name), ("pfp", Pfp), ("kind", Kind),
        ("uuid", Uuid), ("seed", Seed), ("me", Me ? true : null));

    public bool IsSilicon => Kind == "silicon" || Id.StartsWith("si:", StringComparison.Ordinal);
    public bool IsGroup => Kind == "group";
    public string Label => Name.IsBlank() ? Id : Name;
    /// <summary>Their photo, when they have one. Iris's default for a silicon is no photo: its creature is drawn instead.</summary>
    public string? Photo => Pfp.IsBlank() || (IsSilicon && Pfp!.StartsWith("https://iris.teamofsilicons.com/pfp/silicon", StringComparison.Ordinal)) ? null : Pfp;
    /// <summary>What a silicon's creature is made from: its seed when Beetle picked one, else its uuid.</summary>
    public string Creature => Seed.OrNull() ?? Uuid.OrNull() ?? Id;
    public string FirstName => Label.Split(' ', 2)[0];

    /// <summary>The same as the web's initials.</summary>
    public string Initials
    {
        get
        {
            var s = Label;
            foreach (var p in new[] { "si:", "c:", "g:" }) if (s.StartsWith(p, StringComparison.Ordinal)) { s = s[p.Length..]; break; }
            var parts = s.Split([' ', '_', '-', '\t'], StringSplitOptions.RemoveEmptyEntries).Take(2).Select(w => char.ToUpperInvariant(w[0]));
            var made = string.Concat(parts);
            return made.Length == 0 ? "?" : made;
        }
    }
}

public sealed record Last(string Text, string? At, Who? From, bool Mine, string? Status = null)
{
    /// <summary>It is no message but a call they missed (server/calllog.js).</summary>
    public bool Call { get; init; }
    public Last(J j) : this(j.S("text"), j.So("at"), j.Opt("from", x => new Who(x)), j.B("mine"), j.So("status")) => Call = j["call"].IsObject;
}

/// <summary>One chat in the list: <c>s:handle</c> for a silicon on this Beetle, <c>c:conversation</c> for any other.</summary>
public sealed record RailItem
{
    public string Key { get; init; } = "";
    public string Kind { get; init; } = "carbon";
    public string? Cid { get; init; }
    public string Title { get; init; } = "";
    public string? AccountId { get; init; }
    public string? Uuid { get; init; }
    public string? Seed { get; init; }
    public string? Pfp { get; init; }
    public string? Handle { get; init; }
    public string? Role { get; init; }
    public string? Stage { get; init; }
    public string? State { get; init; }
    public Last? Last { get; init; }
    public string? DraftPreview { get; init; }
    public string DraftVersion { get; init; } = "";
    public int Unread { get; init; }
    public string? At { get; init; }
    /// <summary>A one-to-one chat that listed itself (someone on this Beetle wrote first), not yet kept or removed.</summary>
    public bool Request { get; init; }
    public int? Pin { get; init; }
    public bool Muted { get; init; }
    /// <summary>They blocked whom it is with: it shows no count, and nothing in it rings or is announced.</summary>
    public bool Blocked { get; init; }

    public RailItem() { }

    public RailItem(J j)
    {
        Key = j.S("key"); Kind = j.So("kind") ?? "carbon"; Cid = j.So("cid"); Title = j.S("title"); AccountId = j.So("id");
        Uuid = j.So("uuid"); Seed = j.So("seed"); Pfp = j.So("pfp"); Handle = j.So("handle"); Role = j.So("role");
        Stage = j.So("stage"); State = j.So("state"); Last = j.Opt("last", x => new Last(x)); Unread = j.I("unread"); At = j.So("at");
        DraftPreview = j.Said("draftPreview"); DraftVersion = j.S("draftVersion"); Request = j.B("request"); Pin = j.Io("pin"); Muted = j.B("muted"); Blocked = j.B("blocked");
    }

    public bool IsSilicon => Kind == "silicon";
    public bool IsGroup => Kind == "group";
    public string Name => Title.OrNull() ?? AccountId ?? "Chat";
    public Who Who => new(AccountId ?? Key, Title, Pfp, Kind, Uuid, Seed);
    /// <summary>A silicon its custodian made and never deployed: it opens on the page that finishes it.</summary>
    public bool Unfinished => IsSilicon && Stage == "setup" && Role == "custodian" && Handle is not null;
    /// <summary>Only ever a chat with one person: the bar that asks whether to keep it.</summary>
    public bool Asks => Request && Kind == "carbon";

    /// <summary>An offline snapshot keeps the preview that was there.</summary>
    public RailItem KeepingPreview(RailItem? old)
    {
        if (old is null || old.Key != Key || old.Uuid != Uuid) return this;
        var copy = this with { DraftPreview = old.DraftPreview, DraftVersion = old.DraftVersion };
        if (old.Last is null || (Last is not null && string.CompareOrdinal(old.Last.At ?? "", Last.At ?? "") < 0)) return copy;
        return copy with { Last = old.Last, At = old.At, Unread = old.Unread };
    }

    /// <summary>Pinned first, in their order; then the newest.</summary>
    public static int Compare(RailItem a, RailItem b)
    {
        if (a.Pin != b.Pin) return (a.Pin ?? int.MaxValue).CompareTo(b.Pin ?? int.MaxValue);
        var c = string.CompareOrdinal(b.Last?.At ?? "", a.Last?.At ?? "");
        return c != 0 ? c : string.CompareOrdinal(b.At ?? "", a.At ?? "");
    }
}

public sealed record Rail(bool Dm, List<RailItem> Items, List<RailItem> Hidden, bool Stale)
{
    public Rail(J j) : this(j.B("dm"), j.List("items", x => new RailItem(x)), j.List("hidden", x => new RailItem(x)), j.B("stale")) { }
}

/// <summary>What waits for the carbon's answer on Silicon DM: a chat, a group or a request to talk.</summary>
public sealed record Invitation(string Kind, string Id, string Title, string About, Who? By, Who? With, string? At, string? Preview, string? PreviewAt, string? PreviewSource, string? Cid = null, int Unread = 0)
{
    public Invitation(J j) : this(j.So("kind") ?? "chat", j.S("id"), j.S("title"), j.S("about"), j.Opt("by", x => new Who(x)), j.Opt("with", x => new Who(x)),
        j.So("at"), j.So("kind") == "request" ? j.Said("preview") : null, j.So("previewAt"), j.So("previewSource"), j.So("cid"), j.I("unread")) { }

    public string Key => $"{Kind}:{Id}";
    public Who Sender => With ?? By ?? new Who("", Title);
    public string Words => Preview ?? (Kind == "request" ? "No message was delivered with this request" : About.OrNull() ?? "Invited you to this group");
}

public sealed record Gif(string ProviderId, string Url, string? PreviewUrl, string Title, int? Width, int? Height)
{
    public Gif(J j) : this(j.S("provider_id"), j.S("url"), j.So("preview_url"), j.S("title"), j.Io("width"), j.Io("height")) { }
    public J Json => J.Obj(("provider_id", ProviderId), ("url", Url), ("preview_url", PreviewUrl), ("title", Title),
        ("width", Width), ("height", Height));
}

public sealed record Sticker(string Id, string Url, string Emoji)
{
    /// <summary>The pack it came from, when somebody sent it.</summary>
    public string? Pack { get; init; }
    public Sticker(J j) : this(j.S("id"), j.S("url"), j.S("emoji")) => Pack = j.So("pack").OrNull();
    public J Json => J.Obj(("id", Id), ("url", Url), ("emoji", Emoji), ("pack", Pack));
}

public sealed record StickerPack(string Id, string Name, List<Sticker> Stickers)
{
    /// <summary>Who made it ("": Silicon DM) and what they say of it; whether that is this carbon, and whether it is among their stickers.</summary>
    public string By { get; init; } = "";
    public string About { get; init; } = "";
    public bool Mine { get; init; }
    public bool Added { get; init; }
    public StickerPack(J j) : this(j.S("id"), j.S("name"), j.List("stickers", x => new Sticker(x))) => (By, About, Mine, Added) = (j.S("by"), j.S("about"), j.B("mine"), j.B("added"));
}

public sealed record Attachment
{
    public string Kind { get; init; } = "file";
    public string Url { get; init; } = "";
    public string? Link { get; init; }
    public string Name { get; init; } = "";
    public string? Mime { get; init; }
    public long? Size { get; init; }
    public bool Voice { get; init; }
    public int Duration { get; init; }
    public string Transcript { get; init; } = "";
    public string? Preview { get; init; }
    public int? Width { get; init; }
    public int? Height { get; init; }
    /// <summary>What a send carries back: Beetle's sealed reference to an uploaded file.</summary>
    public string? Ref { get; init; }
    public Gif? Gif { get; init; }
    /// <summary>One of the carbon's stickers (Silicon DM's): it goes by itself.</summary>
    public Sticker? Sticker { get; init; }
    /// <summary>Only on this PC: the path of a file still uploading, or a picture shown before it is sent.</summary>
    public string? Local { get; init; }

    public Attachment() { }

    public Attachment(J j)
    {
        Kind = j.So("kind") ?? "file"; Url = j.S("url"); Link = j.So("link"); Name = j.S("name"); Mime = j.So("mime"); Size = j.Lo("size");
        Voice = j.B("voice"); Duration = j.I("duration"); Transcript = j.S("transcript"); Preview = j.So("preview"); Width = j.Io("width");
        Height = j.Io("height"); Ref = j.So("ref"); Gif = j.Opt("gif", x => new Gif(x)); Sticker = j.Opt("sticker", x => new Sticker(x)); Local = j.So("local");
    }

    public J Json => J.Obj(("kind", Kind), ("url", Url), ("link", Link), ("name", Name), ("mime", Mime),
        ("size", Size), ("voice", Voice), ("duration", Duration), ("transcript", Transcript), ("preview", Preview),
        ("width", Width), ("height", Height), ("ref", Ref), ("gif", Gif?.Json), ("sticker", Sticker?.Json), ("local", Local));

    /// <summary>With Beetle already, so a message that carries it can go.</summary>
    public bool Ready => Ref is not null || Gif is not null || Sticker is not null;

    public string Label => Voice ? "Voice note" : Sticker is not null ? "Sticker" : Kind switch
    {
        "image" => "Photo", "gif" => "GIF", "video" => "Video", "link" => "Link", "audio" => "Audio", _ => "File",
    };
}

public sealed record Reply(string Id, string? Code, Who From, string Text, bool Gone = false)
{
    public Reply(J j) : this(j.S("id"), j.So("code"), j.Opt("from", x => new Who(x)) ?? new Who("", ""), j.S("text"), j.B("gone")) { }
    public J Json => J.Obj(("id", Id), ("code", Code), ("from", From.Json), ("text", Text), ("gone", Gone));
}

/// <summary>One thing a silicon did in a turn: a command it ran, a page it read.</summary>
public sealed record Step(string Id, string Kind, string Label, string Detail, string Status)
{
    public Step(J j) : this(j.S("id"), j.S("kind"), j.S("label"), j.S("detail"), j.S("status")) { }
    public J Json => J.Obj(("id", Id), ("kind", Kind), ("label", Label), ("detail", Detail), ("status", Status));
}

public sealed record Reaction(string Emoji, int Count, bool Mine, List<string> Names, string? Image, List<Who> Who)
{
    public Reaction(J j) : this(j.S("emoji"), Math.Max(1, j.Io("count") ?? 1), j.B("mine"), j.Strings("names"),
        j.So("image") is { } i && i.StartsWith("https://", StringComparison.Ordinal) ? i : null, j.List("who", x => new Who(x))) { }

    public J Json => J.Obj(("emoji", Emoji), ("count", Count), ("mine", Mine), ("names", J.Texts(Names)), ("image", Image),
        ("who", Who.Count == 0 ? null : J.Arr(Who.Select(w => w.Json))));

    public bool Equals(Reaction? o) => o is not null && Emoji == o.Emoji && Count == o.Count && Mine == o.Mine && Image == o.Image && Names.SequenceEqual(o.Names);
    public override int GetHashCode() => HashCode.Combine(Emoji, Count, Mine);
}

public sealed record Pinned(string? By, string? At);

/// <summary>A message of a chat, or what a silicon's turn did (steps, no words) when the reply went over DM.</summary>
public sealed record Entry
{
    public string Id { get; init; } = "";
    public string? Code { get; init; }
    public string Role { get; init; } = "other";
    public string Text { get; init; } = "";
    public string? At { get; init; }
    public List<Step> Steps { get; init; } = [];
    public Who? From { get; init; }
    public List<Attachment> Attachments { get; init; } = [];
    public bool Edited { get; init; }
    public string? EditedAt { get; init; }
    public Reply? Reply { get; init; }
    public string? Status { get; init; }
    public string? DeliveredAt { get; init; }
    public string? ReadAt { get; init; }
    public string? Nonce { get; init; }
    public int? Ms { get; init; }
    public J Error { get; init; } = J.Null;
    /// <summary>Why a turn failed, where Beetle knows: "stopped" (Beetle or its silicon was restarted under it) or "start" (it couldn't begin). With <see cref="Detail"/>, what was said about it there.</summary>
    public string? Cause { get; init; }
    public string? Detail { get; init; }
    /// <summary>The turn was stopped before it was done.</summary>
    public bool Stopped { get; init; }
    public bool Changed { get; init; }
    public bool Deletable { get; init; }
    public bool Forwarded { get; init; }
    public bool ForwardedSilicon { get; init; }
    public List<Reaction> Reactions { get; init; } = [];
    public Pinned? Pinned { get; init; }
    /// <summary>The sender's custom emoji that its words name as ":name:": name to picture.</summary>
    public Dictionary<string, string> Emojis { get; init; } = [];

    public Entry() { }

    public Entry(J j)
    {
        Id = j.S("id"); Code = j.So("code"); Role = j.So("role") ?? "other"; Text = j.S("text"); At = j.So("at");
        Steps = j.List("steps", x => new Step(x)); From = j.Opt("from", x => new Who(x)); Attachments = j.List("attachments", x => new Attachment(x));
        Edited = j.B("edited"); EditedAt = j.So("edited_at"); Reply = j.Opt("reply", x => new Reply(x)); Status = j.So("status");
        DeliveredAt = j.So("delivered_at"); ReadAt = j.So("read_at"); Nonce = j.So("nonce"); Ms = j.Io("ms"); Error = j["error"]; Cause = j.Said("cause"); Detail = j.Said("detail"); Stopped = j.S("stopReason") == "cancelled";
        Changed = j.B("changed"); Deletable = j.B("deletable"); Forwarded = j["forwarded"].IsObject; ForwardedSilicon = j["forwarded"].B("silicon");
        Reactions = j.List("reactions", x => new Reaction(x)).Where(r => r.Emoji.Length > 0).ToList();
        Pinned = j["pinned"].IsObject ? new Pinned(j["pinned"].So("by") ?? j["pinned"]["by"].So("id"), j["pinned"].So("at")) : null;
        foreach (var e in j["emojis"].Items)
            if (e.S("name").Length > 0 && e.S("image").StartsWith("https://", StringComparison.Ordinal)) Emojis[e.S("name")] = e.S("image");
    }

    public J Json => J.Obj(
        ("id", Id), ("code", Code), ("role", Role), ("text", Text), ("at", At),
        ("steps", Steps.Count == 0 ? null : J.Arr(Steps.Select(s => s.Json))), ("from", From?.Json),
        ("attachments", Attachments.Count == 0 ? null : J.Arr(Attachments.Select(a => a.Json))),
        ("edited", Edited ? true : null), ("edited_at", EditedAt), ("reply", Reply?.Json), ("status", Status),
        ("delivered_at", DeliveredAt), ("read_at", ReadAt), ("nonce", Nonce),
        ("ms", Ms), ("error", Error.IsNull ? null : Error), ("cause", Cause), ("detail", Detail), ("stopReason", Stopped ? "cancelled" : null), ("deletable", Deletable ? true : null),
        ("forwarded", Forwarded ? J.Obj(("silicon", ForwardedSilicon)) : null),
        ("reactions", Reactions.Count == 0 ? null : J.Arr(Reactions.Select(r => r.Json))),
        ("pinned", Pinned is { } p ? J.Obj(("by", p.By), ("at", p.At)) : null),
        ("emojis", Emojis.Count == 0 ? null : J.Arr(Emojis.Select(e => J.Obj(("name", e.Key), ("image", e.Value))))));

    public bool Mine => Role == "user";
    public bool Bubbly => Role is "user" or "other" or "silicon" && (!Text.IsBlank() || Attachments.Count > 0);
    public bool Failed => Error.IsNull ? false : Error.Flag ?? Error.Text != "";
    public string? ErrorText => Error.IsText && !Error.Text.IsBlank() && Error.Text != "true" ? Error.Text : null;
    /// <summary>What a list says of a message without words.</summary>
    public string Label => Attachments.Count == 0 ? "" : Attachments[0].Label;
    /// <summary>Whose words are Markdown: a silicon's, and a silicon's passed on by someone.</summary>
    public bool Marked => Role == "silicon" || From?.IsSilicon == true || ForwardedSilicon;
}

/// <summary>The silicon's turn under way: what it is doing, and the words it has written so far.</summary>
public sealed record Live(string Id, string? StartedAt, List<Step> Steps, string Text)
{
    public Live(J j) : this(j.S("id"), j.So("startedAt"), j.List("steps", x => new Step(x)), j.S("text")) { }
}

/// <summary>A silicon that can't think now: signed out, or at its limit (server/blocked.js).</summary>
public sealed record Blocked(string Reason, List<string> Providers, string? Resets, bool CanFix, string? Custodian)
{
    public Blocked(J j) : this(j.So("reason") ?? "signed_out", j.Strings("providers").Where(p => !p.IsBlank()).ToList(), j.Said("resets"), j.B("canFix"), j.Said("custodian")) { }

    /// <param name="silicon">Its name.</param>
    /// <param name="shared">It thinks with an organization's accounts, which are nobody's own.</param>
    public string Words(string silicon, bool shared = false, DateTimeOffset? now = null)
    {
        var who = Providers.Count == 0 ? "its AI account" : Core.Words.Listed(Providers);
        var many = Providers.Count > 1;
        // Providers sign people out after a while: it is normal, and nobody's mistake.
        var accounts = Providers.Count == 0 ? "AI account" : $"{who} {(many ? "accounts" : "account")}";
        if (Reason != "limit")
            return $"{silicon} can’t answer right now: " + (CanFix ? $"{who} {(many ? "want" : "wants")} you to sign in again. Once you have, write to {silicon} again."
                : $"its {accounts} {(many ? "need" : "needs")} a new sign-in.{(Custodian is null ? "" : $" {Custodian} can do that.")}");
        var (back, it) = ("", many ? "They’re" : "It’s");
        if (When.Parse(Resets) is { } t)
            back = t.ToLocalTime().Date == (now ?? DateTimeOffset.Now).ToLocalTime().Date ? $" {it} back at {When.Clock(Resets)}." : $" {it} back on {t.ToLocalTime():ddd d MMM} at {When.Clock(Resets)}.";
        return $"{silicon} can’t answer right now: {(CanFix && !shared ? "your" : "its")} {accounts} {(many ? "have reached their limits" : "has reached its limit")}.{back}";
    }

    public string? Button => !CanFix ? null : Reason == "limit" ? "Use another account" : "Sign in";
}

public sealed record History(List<Entry> Entries, Live? Live, Blocked? Blocked, string? Older)
{
    public History(J j) : this(j.List("entries", x => new Entry(x)), j.Opt("live", x => new Live(x)), j.Opt("blocked", x => new Blocked(x)), j.Said("older")) { }
}

/// <summary>What a silicon is at now, whoever it is for, in a few words that are ready to show: "Reading a file". Never which file, or for whom.</summary>
public sealed record Doing(string Say, string? Since)
{
    public static Doing? Of(J j) => j.Said("say") is { } say ? new(Words.Clip(say.ReplaceLineEndings(" ").Trim(), 60), j.So("since")) : null;
}

public sealed record SiliconSpec(J Raw)
{
    public string Handle => Raw.S("handle");
    public string Id => Raw.S("id");
    public string Name => Raw.Said("displayName") ?? Id;
    public string Description => Raw.S("description");
    public string? Owner => Raw.So("owner");
    public string? Stage => Raw.So("stage");
    public string? Role => Raw.So("role");
    public string? State => Raw["status"].So("state");
    public bool Pending => Raw.B("pending");
    public List<(string Name, string? Address)> Models => Raw["omni"].List("models", x => (x.S("name"), x.So("address")));
    public string? DefaultModel => Raw["omni"].So("default");
    public Who Who => new(Id, Name, Raw.So("pfp"), "silicon", Raw.So("uuid"), Raw.So("seed"));

    /// <summary>The organization it belongs to. Null: it is somebody's own.</summary>
    public string? OrgId => Raw["org"].Said("org_id");
    public string? OrgName => Raw["org"].Said("name");
    /// <summary>Who made it, in an organization.</summary>
    public string? Maker => Raw["maker"].Said("name");
    public string? MakerId => Raw["maker"].Said("id");
    /// <summary>It was made and is running, or could be.</summary>
    public bool Deployed => Stage is null or "deployed";
    public bool Runs => State is "running" or "starting";
    public SiliconCan Can => new(this);
}

/// <summary>What somebody may do with a silicon. A Beetle from before organizations says only whether they look after it: then all of it is theirs.</summary>
public sealed record SiliconCan(bool Manage, bool Log, bool Files, bool Who, bool Guests, bool Remove)
{
    public SiliconCan(SiliconSpec s) : this(Of(s, "manage"), Of(s, "log"), Of(s, "files"), s.OrgId is not null && Of(s, "who"), Of(s, "guests"), Of(s, "remove")) { }
    private static bool Of(SiliconSpec s, string what) => s.Raw["can"][what].Flag ?? s.Role is null or "custodian";
}

public sealed record ChatInfo(string Id, string Kind, string Title, bool Named, string Description, string? Pfp, List<Who> Members, bool CanManage)
{
    public ChatInfo(J j) : this(j.S("id"), j.So("kind") ?? "direct", j.S("title"), j.B("named"), j.S("description"), j.So("pfp"), j.List("members", x => new Who(x)), j.B("canManage")) => More = GroupMore.Read(j);
    /// <summary>What a newer Beetle says of a group (GroupRules.cs).</summary>
    public GroupMore More { get; init; } = GroupMore.None;
}

/// <summary>What this sign-in can do in a chat, so only what works is offered.</summary>
public sealed record Features(bool Dm, bool Gifs, bool Transcripts, bool People, bool Pins, bool Shared, bool Search, long MaxBytes, bool Contacts = false, bool Stickers = false, bool Briefcase = false)
{
    public static readonly Features None = new(false, false, false, false, false, false, false, 25 * 1024 * 1024);
    /// <summary>What can be done on a call: ring more people into it, take somebody off it, join one that goes on in a group, show a screen. A Beetle or a Ring from before these says nothing of them.</summary>
    public bool AddToCall { get; init; }
    public bool RemoveFromCall { get; init; }
    public bool JoinCall { get; init; }
    public bool ShareScreen { get; init; }
    /// <summary>Sticker packs of one's own can be made.</summary>
    public bool StickerPacks { get; init; }
    /// <summary>The calls of a chat among its messages (CallLog.cs).</summary>
    public bool CallLog { get; init; }
    public Features(J j) : this(j.B("dm"), j.B("gifs"), j.B("transcripts"), j.B("people"), j.B("pins"), j.B("shared"), j.B("search"), j.Lo("maxBytes") ?? 25 * 1024 * 1024, j.B("contacts"), j.B("stickers"), j["briefcase"].Flag != false)
        => (AddToCall, RemoveFromCall, JoinCall, ShareScreen, StickerPacks, CallLog) = (j.B("addToCall"), j.B("removeFromCall"), j.B("joinCall"), j.B("shareScreen"), j.B("stickerPacks"), j.B("callLog"));
}

// ---------- the Home ----------

public sealed record Meter(string? Label, double? Used, string? ResetAt, double? Window = null)
{
    public Meter(J j) : this(j.So("label"), j.D("used"), j.So("resetAt"), j.D("windowSecs")) { }
    public int? LeftPercent => Used is { } u ? (int)Math.Round((1 - u) * 100) : null;
}

public sealed record HomeAccount(string Id, string Name, bool Connected, string? Plan, List<Meter> Meters, string? Problem)
{
    public HomeAccount(J j) : this(j.S("id"), j.S("name"), j.B("connected"), j.So("plan"), j.List("meters", x => new Meter(x)), j["error"].Text.OrNull() ?? j["error"].Said("message")) { }
}

/// <summary>One way to connect a provider that runs many others' models: with a key of one of them, a subscription, or a server of one's own.</summary>
public sealed record ConnectWay(string Slot, string Method, string Name)
{
    public ConnectWay(J j) : this(j.S("slot"), j.S("method"), j.S("name")) { }

    /// <summary>In plain words: a key is a key, a device code is a sign-in.</summary>
    public string Words => Method switch
    {
        "local" => "Your own Ollama server",
        "api_key" => Ending(Name, "API Key") is { } of ? of + "key" : Name,
        "device_code" => "ChatGPT subscription",
        _ => Ending(Name, "(OAuth)")?.TrimEnd() ?? Name,
    };
    private static string? Ending(string name, string with) => name.EndsWith(with, StringComparison.OrdinalIgnoreCase) ? name[..^with.Length] : null;
}

/// <param name="Known">One everyone knows, which has one sign-in of its own. A Beetle from before there were others says nothing, and has only those.</param>
public sealed record Provider(string Id, string? Plugin, string Name, bool Ready, string About, string Message, List<HomeAccount> Accounts, bool Known = true, List<ConnectWay>? Ways = null)
{
    public Provider(J j) : this(j.S("id"), j.So("plugin"), j.S("name"), j.B("ready"), j.S("about"), j.S("message"), j.List("accounts", x => new HomeAccount(x)), j["known"].IsNull || j.B("known"), j.List("ways", x => new ConnectWay(x))) { }

    /// <summary>
    /// What to choose from before connecting it; none where there is nothing to choose. The same subscription
    /// by a code or by an address to paste back is one way: the code, which is the easier one.
    /// </summary>
    public IReadOnlyList<ConnectWay> Choices => Known || Ways is not { Count: > 1 } all ? [] : all.Where(w => w.Method != "oauth" || !all.Any(x => x.Slot == w.Slot && x.Method == "device_code")).ToList();
}

public sealed record HomeView(bool Ready, bool StandIn, List<Provider> Providers, bool Live = true)
{
    /// <summary>Whether limits and use are theirs to see, and whether they may connect, remove and choose.</summary>
    public bool Usage { get; init; } = true;
    public bool Configure { get; init; } = true;
    public HomeView(J j) : this(j.B("ready"), j.B("standIn"), j.List("providers", x => new Provider(x)), j["live"].Flag ?? true) =>
        (Usage, Configure) = (j["usage"].Flag ?? j["can"]["usage"].Flag ?? true, j["can"]["configure"].Flag ?? true);
}

// ---------- calls ----------

/// <summary>A way into a call's room. <paramref name="Sees"/>: silicons on the call can see this person on this device. Each grant says it anew, and a Ring that says nothing of it means no.</summary>
public sealed record MediaGrant(string Url, string Token, string Identity = "", bool Sees = false)
{
    public MediaGrant(J j) : this(j.S("url"), j.S("token"), j.S("identity"), j.B("silicon_video")) { }
}

public sealed record RingAccount(string? Uuid, string Id, string? Kind, string? DisplayName, string? PfpUrl)
{
    public RingAccount(J j) : this(j.So("uuid"), j.S("id"), j.So("kind"), j.So("display_name"), j.So("pfp_url")) { }
    public string Name => DisplayName.OrNull() ?? Id;
    public string Key => Uuid ?? Id;
    public Who Who => new(Id, Name, PfpUrl, Kind, Uuid);
}

public sealed record RingInvitation(string Id, RingAccount? From, RingAccount? To, string State)
{
    public RingInvitation(J j) : this(j.S("invitation_id"), j.Opt("from", x => new RingAccount(x)), j.Opt("to", x => new RingAccount(x)), j.S("state")) { }
}

/// <summary>Somebody on a call. <paramref name="Identity"/>: what they are called in its room, where their camera is.</summary>
public sealed record RingPerson(RingAccount Account, string State, string Identity)
{
    /// <summary>Somebody took them off the call: they did not hang up.</summary>
    public bool Removed { get; init; }
    public RingPerson(J j) : this(new RingAccount(j["account"]), j.S("state"), j.S("media_identity")) => Removed = j.B("removed");
}

public sealed record RingCall(string RingId, string State, string? AnsweredAt, string? EndReason, RingAccount? CreatedBy, List<RingPerson> Participants, List<RingInvitation> Invitations)
{
    /// <summary>It began with video, or somebody turned a camera on. Null: this Ring has no video.</summary>
    public bool? Video { get; init; }

    /// <summary>Who else is on it now. <paramref name="me"/>: this Beetle in the room, "carbon:uuid:device", which tells the person's own entry on another device too.</summary>
    public List<Other> Others(string me)
    {
        var uuid = UuidIn(me);
        var o = new List<Other>();
        foreach (var p in Participants)
        {
            if (p.State != "joined" || p.Account.Key.Length == 0 || (uuid.Length > 0 && p.Account.Uuid == uuid) || (me.Length > 0 && p.Identity == me) || o.Any(x => x.Key == p.Account.Key)) continue;
            o.Add(new Other(p.Account.Key, p.Identity, p.Account.Who));
        }
        return o;
    }
    private static string UuidIn(string me) => me.Split(':') is { Length: > 1 } parts ? parts[1] : "";

    /// <summary>Everybody else it is with: on it, still rung, or picked up a moment ago. Ring's word that one of them is on it comes later than they do.</summary>
    public List<Who> Company(string me)
    {
        var o = Others(me).Select(x => (x.Key, x.Who)).ToList();
        foreach (var i in Invitations)
        {
            if (i.To is not { Key.Length: > 0 } a || a.Uuid == UuidIn(me) || o.Any(x => x.Key == a.Key)) continue;
            if (i.State == "ringing" || (i.State == "accepted" && Participants.All(p => p.Account.Key != a.Key))) o.Add((a.Key, a.Who));
        }
        return o.Select(x => x.Who).ToList();
    }

    public RingCall(J j) : this(j.S("ringid"), j.S("state"), j.So("answered_at"), j.So("end_reason"), j.Opt("created_by", x => new RingAccount(x)),
        j.List("participants", x => new RingPerson(x)), j.List("invitations", x => new RingInvitation(x))) => Video = j["video"].Flag;
}

public sealed record Other(string Key, string Identity, Who Who);

/// <summary>One of the person's devices that a call can be on: a Beetle, or Silicon Ring's own app.</summary>
public sealed record RingDevice(string Id, string? Name, string? Platform, string App, bool Reachable)
{
    public RingDevice(J j) : this(j.S("id"), j.Said("name"), j.Said("platform"), j.Said("app") ?? "Ring", j.B("reachable")) { }
    public string Called => Name ?? App;
    public string Label => App == "Ring" ? $"{Name ?? "Ring"} · Ring" : Called;
    public string Icon => Platform switch { "ios" or "android" => "device-mobile", "ipados" => "device-tablet", "macos" => "laptop", "windows" or "linux" => "desktop", "web" => "browser", _ => "devices" };
}

/// <summary>A call sent from one of the person's devices to another, which has a minute to take it (server/oncall.js).</summary>
public sealed record CallOffer(string RingId, Who With, bool Group, List<Who> Others, bool Video, RingDevice From, RingDevice To, int? ExpiresInMs)
{
    /// <summary>The account whose call it is.</summary>
    public Hub? By { get; init; }
    public CallOffer(J j) : this(j.S("ringid"), j.Opt("with", x => new Who(x)) ?? new Who("", "Your call"), j.B("group"), j.List("others", x => new Who(x)), j.B("video"), new RingDevice(j["from"]), new RingDevice(j["to"]), j.Io("expires_in_ms")) { }
}

/// <summary>A call that goes on in a group without the carbon, as the feed says it (server/ringing.js): they can join it. <paramref name="Cid"/>: the group's chat here.</summary>
public sealed record GroupCall(string RingId, string Cid, int Count, List<Who> On, bool Video)
{
    /// <summary>The account whose group it is.</summary>
    public Hub? By { get; init; }
    public GroupCall(J j) : this(j.S("ringid"), j.S("cid"), j.I("count"), j.List("on", x => new Who(x)), j.B("video")) { }
    public string Key => "c:" + Cid;
}

/// <summary>Somebody who was asked onto a call and not rung, and why.</summary>
public sealed record NotRung(string Id, string Name, string? Code, string? Message)
{
    public NotRung(J j) : this(j.S("id"), j.S("name"), j.Said("code"), j.Said("message")) { }
    public string Label => Name.IsBlank() ? Id : Name;
}

/// <summary>A call the carbon is on somewhere (server/oncall.js), and which Beetle has it.</summary>
public sealed record OnCall(string RingId, Who With, bool Group, List<Who> Others, string? Device, string? Client)
{
    /// <summary>It is on this very PC: Beetle was started again while it was on.</summary>
    public bool Here { get; init; }
    /// <summary>The account whose call it is.</summary>
    public Hub? By { get; init; }
    public OnCall(J j) : this(j.S("ringid"), j.Opt("with", x => new Who(x)) ?? new Who("", ""), j.B("group"), j.List("others", x => new Who(x)), j["device"].Said("name") ?? j["device"].Said("app") ?? j.Said("device"), j.Said("client")) => Here = j.B("here");
}

/// <summary>A call ringing this carbon, as Beetle's feed says it (server/ringing.js).</summary>
public sealed record Ringing(string RingId, string? Invitation, int? ExpiresInMs, Who From, bool Group, List<Who> Others)
{
    public bool Video { get; init; }
    /// <summary>The account it rings for. Null: the one in use.</summary>
    public Hub? By { get; init; }
    public Ringing(J j) : this(j.S("ringid"), j.So("invitation"), j.Io("expires_in_ms"), j.Opt("from", x => new Who(x)) ?? new Who("", ""), j.B("group"), j.List("others", x => new Who(x))) => Video = j.B("video");
}
