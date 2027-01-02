namespace Beetle.Core.Org;

/// <summary>
/// The invitation to talk to one silicon ("#/invite/…"): of a person, or of an organization, whose guest one becomes. It is for
/// the account in use, and says what can be seen of it before anything is agreed to. (The web's is invitePage in web/social.js.)
/// </summary>
public sealed class GuestInvite(Hub hub, string token, TimeSpan? every = null) : IDisposable
{
    public enum At
    {
        Opening,
        /// <summary>To accept, or to ask.</summary>
        Open,
        /// <summary>They asked, and wait. It is looked at while the page is on screen.</summary>
        Asked,
        /// <summary>It was a no: not who said it, nor why. It stands at the link until they close it.</summary>
        No,
        /// <summary>They can talk to it.</summary>
        In,
        /// <summary>They are in the organization, and this silicon isn't for them.</summary>
        NotYours,
        /// <summary>It doesn't work any more, for whatever reason.</summary>
        Over,
        Failed,
    }

    private readonly string _path = $"/api/invites/{token.Enc()}";
    private bool _gone;
    private int _looks;

    public Hub Hub => hub;
    public At Now { get; private set; }
    public Who? Silicon { get; private set; }
    public string Handle { get; private set; } = "";
    public string About { get; private set; } = "";
    public string? By { get; private set; }
    /// <summary>The organization it belongs to, if any.</summary>
    public Space? Org { get; private set; }
    /// <summary>Somebody lets in each one.</summary>
    public bool Asks { get; private set; }
    /// <summary>They look after it themself.</summary>
    public bool Theirs { get; private set; }
    public ApiError? Problem { get; private set; }
    public bool Busy { get; private set; }
    public event Action? Changed;

    public string Name => Silicon?.Label ?? "a silicon";
    public string Title => $"{By ?? "Somebody"} invited you to talk to {Name}";
    /// <summary>The one thing most who come here don't know yet.</summary>
    public string What => $"{Name} is a silicon: an AI with an account of its own. " + (Org is { } o
        ? $"You talk to {Name} from your own account, and you don’t become a member of {o.Name}." : $"{By ?? "Whoever invited you"} runs it, so they may see what you send it.");

    public void Dispose() { _gone = true; _looks++; }
    private void To(At at, ApiError? why = null) { if (_gone) return; (Now, Problem, Busy) = (at, why, false); Changed?.Invoke(); if (at == At.Asked) _ = Look(); }

    private async Task<string> Take()
    {
        var d = await hub.Api.Get(_path);
        var (s, me) = (d["silicon"], d["me"]);
        (Silicon, Handle, About, By, Asks) = (new Who(s.S("id"), s.Said("name") ?? s.S("handle"), s.Said("pfp"), "silicon", null, s.Said("seed")), s.S("handle"), s.S("description"), d["by"].Said("name"), d.B("ask"));
        Org = d["org"].Said("name") is { } o ? new Space(o, d["org"].S("org_id"), d["org"].Said("logo_url")) : null;
        Theirs = me.S("role") == "custodian";
        return me.Said("role") is not null ? "in" : me.S("state");
    }

    public async Task Read()
    {
        To(At.Opening);
        try { To(await Take() switch { "in" => At.In, "asked" => At.Asked, "no" => At.No, _ => At.Open }); }
        catch (ApiError e) { Wrong(e); return; }
        // Let in just now: into the list.
        if (Now == At.In && hub.Repo.Item("s:" + Handle) is null) await hub.Repo.Load();
    }
    private void Wrong(ApiError e) => To(e.Code is "link_over" or "invite_gone" || e.Status is 404 or 410 ? At.Over : At.Failed, e);

    private async Task Look()
    {
        var mine = ++_looks;
        while (true)
        {
            await Task.Delay(every ?? TimeSpan.FromSeconds(5));
            if (mine != _looks || Now != At.Asked) return;
            string state;
            // Beetle out of reach, or the link over meanwhile: what they asked for still waits.
            try { state = await Take(); } catch (ApiError) { continue; }
            if (mine != _looks || Now != At.Asked || state == "asked") continue;
            if (state == "in") await hub.Repo.Load();
            // Taken back on another device: as if they had never asked.
            To(state switch { "in" => At.In, "no" => At.No, _ => At.Open });
            return;
        }
    }

    /// <summary>The question is taken back, or its no closed.</summary>
    public async Task No() { _looks++; await hub.Api.Delete($"{_path}/accept"); }

    /// <param name="note">What those read who let people in, where they are asked.</param>
    public async Task Accept(string? note = null)
    {
        if (Busy || Now != At.Open) return;
        (Busy, Problem) = (true, null);
        Changed?.Invoke();
        try
        {
            var got = await hub.Api.Post($"{_path}/accept", note?.Trim().OrNull() is { } n ? J.Obj(("note", n)) : J.Obj());
            if (got.S("state") == "asked") { To(At.Asked); return; }
            Handle = got.Said("handle") ?? Handle;
            await hub.Repo.Load();
            To(At.In);
        }
        catch (ApiError e) { if (e.Code == "in_organization" && Org is not null) To(At.NotYours, e); else if (e.Code is "link_over" or "invite_gone") Wrong(e); else To(At.Open, e); }
    }
}
