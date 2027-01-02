namespace Beetle.Core.Org;

/// <summary>
/// Coming into an organization, by a link or by an invitation. Both are for somebody's individual account, whichever is in use,
/// and both say what the organization can see before anything is agreed to. Joining makes a work account, which one tap at
/// Silicon Accounts opens.
/// </summary>
public sealed class JoinOrg : IDisposable
{
    public enum At
    {
        Opening,
        /// <summary>It is for an individual account, and none is signed in here.</summary>
        Own,
        /// <summary>It doesn't work any more, for whatever reason.</summary>
        Over,
        /// <summary>An invitation for somebody else.</summary>
        Other,
        /// <summary>They are in already.</summary>
        Member,
        /// <summary>They asked, and wait.</summary>
        Asked,
        /// <summary>It was a no: not who said it, nor why. It stands at the link until they close it, also when they weren’t here as it came.</summary>
        No,
        /// <summary>They waited and were let in, and an invitation waits for their yes (<see cref="Invite"/>).</summary>
        LetIn,
        /// <summary>Their sign-in is from before organizations: Silicon Accounts asks once more.</summary>
        Again,
        /// <summary>To say yes, or to ask.</summary>
        Open,
        /// <summary>They joined: Silicon Accounts is next.</summary>
        In,
        Failed,
    }

    private readonly Accounts _all;
    private readonly string _path;
    private Hub? _by;

    /// <summary>An invitation has its handle already, and can be declined.</summary>
    public bool Invited { get; }
    public At Now { get; private set; }
    public Space? Org { get; private set; }
    public string? By { get; private set; }
    public List<string> Teams { get; private set; } = [];
    /// <summary>Whoever made the link lets in each one themself.</summary>
    public bool Asks { get; private set; }
    public IdAsk Handle { get; }
    /// <summary>The account it gives them: "c:bea.acme".</summary>
    public string? Account { get; private set; }
    public ApiError? Problem { get; private set; }
    public bool Busy { get; private set; }
    public event Action? Changed;

    /// <summary>"bea.acme"</summary>
    public string You => $"{Handle.Value}.{Org?.OrgId}";
    public Hub? With => _by;

    /// <param name="all">The accounts of this PC.</param>
    /// <param name="link">What the link carries, or null.</param>
    /// <param name="invite">Which invitation, or null.</param>
    /// <param name="wait">How long after the last key a handle is asked about.</param>
    /// <param name="every">How often it is looked whether they were let in.</param>
    public JoinOrg(Accounts all, string? link, string? invite = null, TimeSpan? wait = null, TimeSpan? every = null)
    {
        _every = every ?? TimeSpan.FromSeconds(5);
        (_all, Invited, _path) = (all, link is null, link is null ? $"/api/org-invites/{invite!.Enc()}" : $"/api/org-links/{link.Enc()}");
        Handle = new(link is null ? null : v => _by!.Api.Get($"{_path}/handle?handle={v.Enc()}"), wait: wait);
    }

    private void To(At at, ApiError? why = null) { if (_gone) return; (Now, Problem, Busy) = (at, why, false); Changed?.Invoke(); if (at == At.Asked) _ = Look(); }

    private readonly TimeSpan _every;
    private bool _gone;
    private int _looks;
    /// <summary>The page is closed.</summary>
    public void Dispose() { _gone = true; _looks++; }
    /// <summary>The invitation that came of their question.</summary>
    public string? Invite { get; private set; }

    /// <summary>While they wait on the page it is looked at: the answer shows there.</summary>
    private async Task Look()
    {
        var mine = ++_looks;
        while (true)
        {
            await Task.Delay(_every);
            if (mine != _looks || Now != At.Asked) return;
            J me;
            // Out of reach, or the link over meanwhile: what they asked for still waits.
            try { me = (await _by!.Api.Get(_path))["me"]; } catch (ApiError) { continue; }
            if (mine != _looks || Now != At.Asked || me.S("state") is not ("new" or "member" or "no")) continue;
            if (me.S("state") == "no") { To(At.No); return; }
            await _all.Read(true);
            if (mine != _looks || Now != At.Asked) return;
            if (me.S("state") == "member") { await Read(); return; }
            Invite = _all.Device.Invites.FirstOrDefault(i => i.OrgId == Org!.OrgId)?.Id;
            // Taken back on another device: as if they had never asked.
            if (Invite is null) await Read(); else To(At.LetIn);
            return;
        }
    }
    private void Wrong(ApiError e) => To(e.Code is "link_over" || e.Status is 404 or 410 ? At.Over : e.Code switch { "other_account" => At.Other, "organizations_sign_in" => At.Again, _ => At.Failed }, e);

    public async Task Read()
    {
        To(At.Opening);
        if (_all.Individual is null) await _all.Read();
        _by = _all.Individual;
        if (Invited && _by is null) { To(At.Own); return; }
        J d;
        // A link says whose it is to anybody.
        try { d = await (_by ?? _all.Now).Api.Get(_path); } catch (ApiError e) { Wrong(e); return; }
        if (Invited)
        {
            var i = new OrgInvite(d);
            (Org, By, Teams) = (i.Space, i.By, i.Teams);
            Handle.Put(i.Handle);
            To(At.Open);
            return;
        }
        var me = d["me"];
        (Org, By, Teams, Asks) = (new(d["org"].Said("name") ?? d["org"].S("org_id"), d["org"].S("org_id"), d["org"].Said("logo_url")), d["by"].Said("name"), OrgInvite.Names(d["teams"]), d.B("ask"));
        if (me.S("state") == "member") { Account = _all.Device.Orgs.FirstOrDefault(o => o.Id == Org.OrgId)?.Account ?? (me.Said("handle") is { } h ? $"c:{h}.{Org.OrgId}" : null); To(At.Member); return; }
        if (!me.IsObject || _by is null || me.S("state") == "individual_only") { To(At.Own); return; }
        if (me.S("state") is "asked" or "no") { To(me.S("state") == "no" ? At.No : At.Asked); return; }
        if (me.Said("sign_in") is not null) { To(At.Again); return; }
        To(At.Open);
        Handle.Put(me.Said("handle"));
    }

    /// <summary>The account of theirs in it that is signed in here.</summary>
    public Hub? Here => _all.All.FirstOrDefault(h => h.Repo.Space.OrgId is { } o && o == Org?.OrgId);

    /// <param name="note">What its admins read, where they are asked.</param>
    public async Task Join(string? note = null)
    {
        if (Busy || !Handle.Ok) return;
        (Busy, Problem) = (true, null);
        Changed?.Invoke();
        try
        {
            var got = await _by!.Api.Request("POST", Invited ? $"{_path}/accept" : $"{_path}/join", Invited ? J.Obj() : J.Obj(("handle", Handle.Value), ("note", note?.Trim().OrNull())), default, 90);
            if (got.S("state") == "asked") { To(At.Asked); return; }
            Account = got["work_account"].Said("id") ?? $"c:{You}";
            To(At.In);
            _ = _all.Read(true);
        }
        catch (ApiError e)
        {
            if (e.Code == "handle_taken" && !Invited) { To(At.Open); Handle.Refuse(e.Saying); }
            else if (e.Code == "already_member") await Read();
            else if (e.Code is "link_over" or "organizations_sign_in" or "other_account") Wrong(e);
            else To(At.Open, e);
        }
    }

    /// <summary>An invitation is turned down, or the question to be let in is taken back, or its no closed.</summary>
    public async Task No()
    {
        _looks++;
        if (Invited) await _by!.Api.Post($"{_path}/decline"); else await _by!.Api.Delete($"{_path}/join");
        _ = _all.Read(true);
    }
}
