namespace Beetle.Core.Org;

/// <summary>What an organization is called and how it looks. Its id never changes.</summary>
public sealed class Profile : IDisposable
{
    private readonly Hub _hub;
    public OrgRead Read { get; }

    public Profile(Hub hub) => (_hub, Read) = (hub, new(hub, new Need("org", "/api/org")));
    public void Dispose() => Read.Dispose();

    private J Org => Read["org"]["org"];
    public Space Space => new(Org.Said("name") ?? _hub.Repo.Space.Name, _hub.Repo.Me!.Org!.Id, Org.Said("logo_url"));
    public DateTimeOffset? Made => When.Parse(Org.Said("made_at"));
    public bool May => _hub.Repo.Me?.Can.Settings == true;

    private async Task<Did> Save(J body) { Read.Set("org", await _hub.Api.Patch("/api/org", body)); return new("Saved."); }
    public async Task<Did> Call(string name) => name.Trim() is { Length: > 0 } n && n != Space.Name ? await Save(J.Obj(("name", n))) : Did.Nothing;
    public async Task<Did> Photo(byte[] data, string mime)
    {
        using var s = new MemoryStream(data);
        return await Save(J.Obj(("logo_id", (await _hub.Api.Upload("/api/orgs/logo", mime, "logo", s)).S("logo_id"))));
    }
    public Task<Did> NoPhoto() => Save(J.Obj(("logo_id", J.Null)));
}
