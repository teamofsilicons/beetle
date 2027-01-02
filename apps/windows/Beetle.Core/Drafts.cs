namespace Beetle.Core;

/// <summary>What the carbon typed and has not sent: kept per chat, the moment it changes.</summary>
public sealed record Draft
{
    public string Text { get; init; } = "";
    public string? ReplyTo { get; init; }
    public string? ReplyFrom { get; init; }
    public string? ReplyText { get; init; }
    public List<Attachment> Attachments { get; init; } = [];

    public Draft() { }
    public Draft(J j)
    {
        Text = j.S("text"); ReplyTo = j.So("replyTo"); ReplyFrom = j.So("replyFrom"); ReplyText = j.So("replyText");
        Attachments = j.List("attachments", x => new Attachment(x));
    }

    public J Json => J.Obj(("text", Text), ("replyTo", ReplyTo), ("replyFrom", ReplyFrom), ("replyText", ReplyText), ("attachments", J.Arr(Attachments.Select(a => a.Json))));
    public bool IsEmpty => Text.Length == 0 && ReplyTo is null && Attachments.Count == 0;
    public bool Same(Draft? o) => o is not null && Json.Equals(o.Json);

    /// <summary>As the chat list's own preview says it, while the change is still on this PC.</summary>
    public string? Preview
    {
        get
        {
            var line = string.Join(' ', Text.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries));
            if (line.Length > 0) return Words.Clip(line, 160);
            if (Attachments.Any(a => a.Voice)) return "Voice note";
            if (Attachments.Any(a => a.Gif is not null)) return "GIF";
            if (Attachments.Count > 0) return Attachments[0].Name.OrNull() ?? "Attachment";
            return ReplyTo is null ? null : "Reply";
        }
    }
}

/// <summary>A message on its way: kept until Beetle has it, sent again with the same nonce so it arrives once.</summary>
public sealed record Outgoing(string Nonce, string Text, List<Attachment> Attachments, string? ReplyTo, string? Model, string At, bool Failed = false, bool Waiting = false)
{
    public Outgoing(J j) : this(j.S("nonce"), j.S("text"), j.List("attachments", x => new Attachment(x)), j.So("replyTo"), j.So("model"), j.S("at"), j.B("failed"), j.B("waiting")) { }

    public static string NewNonce() => "win-" + Guid.NewGuid().ToString("N")[..20];
    public static Outgoing New(string text, List<Attachment>? attachments = null, string? replyTo = null, string? model = null) =>
        new(NewNonce(), text, attachments ?? [], replyTo, model, When.Iso());

    public J Json => J.Obj(("nonce", Nonce), ("text", Text), ("attachments", J.Arr(Attachments.Select(a => a.Json))), ("replyTo", ReplyTo), ("model", Model), ("at", At), ("failed", Failed), ("waiting", Waiting));
    public bool Ready => Attachments.All(a => a.Ready);

    /// <summary>What Beetle's chat route takes for it (server/routes-chat.js).</summary>
    public J Body => J.Obj(("text", Text), ("attachments", J.Arr(Attachments.Select(a => a.Sticker is { } s ? J.Obj(("sticker", J.Obj(("id", s.Id)))) : a.Gif is { } g ? J.Obj(("gif", g.Json)) : J.Obj(("ref", a.Ref))))),
        ("reply_to", ReplyTo), ("nonce", Nonce), ("model", Model));
}

/// <summary>A chat's draft, and how it stands with the one Beetle keeps for the carbon's other devices.</summary>
public sealed record DraftState
{
    public Draft? Draft { get; init; }
    public string Version { get; init; } = "";
    public string? Change { get; init; }
    /// <summary>Only a write that actually started can explain a newer version after a lost answer.</summary>
    public bool Attempted { get; init; }
    public string? PreviousChange { get; init; }
    public Draft? Other { get; init; }
    public string OtherVersion { get; init; } = "";

    public DraftState() { }
    public DraftState(J j)
    {
        Draft = j.Opt("draft", x => new Draft(x)); Version = j.S("version"); Change = j.So("change"); Attempted = j.B("attempted");
        PreviousChange = j.So("previousChange"); Other = j.Opt("other", x => new Draft(x)); OtherVersion = j.S("otherVersion");
    }

    public J Json => J.Obj(("draft", Draft?.Json), ("version", Version), ("change", Change), ("attempted", Attempted), ("previousChange", PreviousChange), ("other", Other?.Json), ("otherVersion", OtherVersion));
    public bool Same(DraftState o) => Json.Equals(o.Json);

    public J Request => J.Obj(
        ("draft", Draft is null ? J.Null : J.Obj(("text", Draft.Text), ("replyTo", Draft.ReplyTo), ("replyFrom", Draft.ReplyFrom), ("replyText", Draft.ReplyText),
            ("attachments", J.Arr(Draft.Attachments.Select(a => a.Gif is { } g ? J.Obj(("gif", g.Json)) : J.Obj(("ref", a.Ref))))))),
        ("version", Version), ("change", Change), ("previousChange", PreviousChange));

    /// <summary>A preview signals a change. Only the full draft can replace the composer.</summary>
    public bool NeedsRead(RailItem item) => Other is null && (item.DraftVersion != Version || (item.DraftPreview is not null && Draft is null && Change is null));

    /// <summary>Null: use the server's preview. An empty text masks it during a clear that has not gone yet.</summary>
    public string? PendingPreview => Change is null ? null : Draft?.Preview ?? "";

    public DraftState Edited(Draft value) => this with
    {
        PreviousChange = Attempted ? Change : PreviousChange, Attempted = false, Draft = value.IsEmpty ? null : value, Change = Guid.NewGuid().ToString(),
    };

    /// <summary>What Beetle answered to <paramref name="sent"/>, laid over what is here now.</summary>
    public DraftState Answered(DraftState sent, Draft? remote, string rev, bool conflict, bool editing = false)
    {
        if (!Same(sent))
            return sent.Change is not null && !conflict && Version == sent.Version ? this with { Version = rev, PreviousChange = null } : this;
        if (conflict && Draft is not null) return this with { Attempted = false, PreviousChange = null, Other = remote, OtherVersion = rev };
        if (Change is not null && !conflict) return new DraftState { Draft = Draft, Version = rev };
        // While a message is edited the composer's own words are held aside: the newer draft waits for them.
        if (!editing && (Version != rev || Change is not null)) return new DraftState { Draft = remote, Version = rev };
        return this;
    }

    public DraftState? Answered(DraftState sent, J response, bool editing = false)
    {
        if (!response["version"].IsText || !response.Has("draft") || !(response["draft"].IsNull || response["draft"].IsObject)) return null;
        var remote = response.Opt("draft", x => new Draft(x));
        if (remote?.Attachments.All(a => a.Local is null && a.Ready) == false) return null;
        return Answered(sent, remote, response.S("version"), response.B("conflict"), editing);
    }
}

/// <summary>Drafts, messages on their way and each thread as it was last read: a file each, per account.</summary>
public sealed class Drafts(Places places, SessionStore session)
{
    private readonly object _lock = new();

    private string? Folder => session.Current is { } s ? Path.Combine(places.Drafts, s.Name) : null;

    private J? Read(string key)
    {
        if (Folder is not { } dir || Places.Read(Path.Combine(dir, Places.Hash(key))) is not { } b) return null;
        return J.Parse(b)?["value"];
    }

    private bool Write(string key, J? value)
    {
        if (Folder is not { } dir) return false;
        var file = Path.Combine(dir, Places.Hash(key));
        if (value is not null) return Places.Write(file, J.Obj(("key", key), ("value", value)).Utf8());
        try { File.Delete(file); return true; } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { return false; }
    }

    private IEnumerable<J> Records()
    {
        if (Folder is not { } dir || !Directory.Exists(dir)) yield break;
        foreach (var f in Directory.GetFiles(dir)) if (Places.Read(f) is { } b && J.Parse(b) is { } j) yield return j;
    }

    public DraftState State(string key) => Read("d:" + key) is { IsObject: true } j ? new DraftState(j) : new DraftState();
    public bool Save(string key, DraftState s) => Write("d:" + key, s.Json);

    public List<Outgoing> Outbox(string key) => Read("o:" + key)?.Items.Select(x => new Outgoing(x)).ToList() ?? [];
    public bool SaveOutbox(string key, IReadOnlyCollection<Outgoing> items) { lock (_lock) return Write("o:" + key, items.Count == 0 ? null : J.Arr(items.Select(i => i.Json))); }

    public void Update(string key, string nonce, Func<Outgoing, Outgoing?> change)
    {
        lock (_lock) SaveOutbox(key, Outbox(key).Select(o => o.Nonce == nonce ? change(o) : o).OfType<Outgoing>().ToList());
    }

    public bool Add(string key, Outgoing o) { lock (_lock) return SaveOutbox(key, [.. Outbox(key).Where(x => x.Nonce != o.Nonce), o]); }

    public List<string> OutboxKeys() => Records().Select(r => r.S("key")).Where(k => k.StartsWith("o:", StringComparison.Ordinal)).Select(k => k[2..]).ToList();
    /// <summary>Chats whose draft changed here and has not reached Beetle.</summary>
    public List<string> Pending() => Records().Where(r => r.S("key").StartsWith("d:", StringComparison.Ordinal) && r["value"].So("change") is not null).Select(r => r.S("key")[2..]).ToList();

    public List<Entry> Thread(string key) => Read("t:" + key)?.Items.Select(x => new Entry(x)).ToList() ?? [];
    public void SaveThread(string key, IEnumerable<Entry> entries) => Write("t:" + key, J.Arr(entries.TakeLast(150).Select(e => e.Json)));

    /// <summary>The newest calls of a chat, as they were last shown (CallLog.cs).</summary>
    public List<CallCard> Calls(string key) => Read("c:" + key)?.Items.Select(x => new CallCard(x)).ToList() ?? [];
    public void SaveCalls(string key, IEnumerable<CallCard> calls) => Write("c:" + key, J.Arr(calls.Select(c => c.Json)));

    /// <summary>This account's own drafts put into the list before the first answer.</summary>
    public RailItem Restored(RailItem item)
    {
        var s = State(item.Key);
        return item with { DraftPreview = s.Draft?.Preview, DraftVersion = s.Version };
    }

    /// <summary>What other accounts left here goes: somebody else signed in. False when nobody else had anything.</summary>
    public bool ClearOthers()
    {
        if (Folder is not { } mine) return false;
        try { var others = Directory.GetDirectories(places.Drafts).Where(d => !Path.GetFileName(d).Equals(Path.GetFileName(mine), StringComparison.OrdinalIgnoreCase)).ToList(); foreach (var d in others) Directory.Delete(d, true); return others.Count > 0; }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { return true; }
    }

    /// <summary>Everything kept of this account's chats, at sign-out.</summary>
    public void Clear() { try { if (Folder is { } d && Directory.Exists(d)) Directory.Delete(d, true); } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { } }
}
