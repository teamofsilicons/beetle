namespace Beetle.Core.Computer;

/// <summary>
/// This PC, as each account signed in on it knows it: a <see cref="PcLink"/> of its own for each, with its own silicons, its own
/// permissions and its own line to Beetle. What is allowed in one account is never allowed in another, also where it is the same
/// person and the same silicon. They go on side by side, whichever is in use; what runs is shown, and can be stopped, in all of them.
/// </summary>
public sealed class Computers : IDisposable
{
    private readonly Accounts _accounts;
    private readonly Permissions _may;
    private readonly Func<Hub, Permissions, PcLink> _make;
    private readonly Dictionary<Hub, PcLink> _all = [];

    public event Action? Changed;
    /// <summary>One more account has this PC.</summary>
    public event Action<PcLink>? Came;

    /// <param name="accounts">Those signed in on this PC.</param>
    /// <param name="make">How one is made for an account, with its part of who may do what.</param>
    public Computers(Accounts accounts, Func<Hub, Permissions, PcLink> make)
    {
        (_accounts, _make) = (accounts, make);
        _may = new Permissions(accounts.Places, accounts.Now.Seal);
        if (accounts.SignIns.Now is { } first) _may.Give(first.Name);
        accounts.Came += h => Came?.Invoke(Of(h));
        accounts.Went += h => { if (_all.Remove(h, out var was)) was.Forget(); Changed?.Invoke(); };
        accounts.Before = h => Of(h).SignOut();
        foreach (var h in accounts.All) Of(h);
    }

    /// <summary>Of the account in use.</summary>
    public PcLink Now => Of(_accounts.Now);
    public IReadOnlyList<PcLink> All => [.. _accounts.All.Select(Of)];

    public PcLink Of(Hub hub)
    {
        if (_all.TryGetValue(hub, out var had)) return had;
        // Nobody's: there is one while no account is signed in, and no silicon can reach it.
        var made = _all[hub] = _make(hub, _may.Of(hub.Places.Account ?? "nobody"));
        made.Changed += () => Changed?.Invoke();
        return made;
    }
    /// <summary>Whose thing this is.</summary>
    public PcLink Of(Item i) => _all.Values.FirstOrDefault(p => p.Runner.Find(i.Id) == i) ?? Now;

    public IReadOnlyList<Item> Running => [.. All.SelectMany(p => p.Runner.Running).OrderBy(i => i.At)];
    public void StopAll() { foreach (var p in All) p.Runner.StopAll(); }
    /// <summary>Every account's part of who may do what: a folder stays open to silicons while any of them has it.</summary>
    public IReadOnlyList<Permissions> May => [.. All.Select(p => p.May)];

    /// <summary>The line of each.</summary>
    public void Start() { foreach (var p in All) p.Start(); }
    public void Stop() { foreach (var p in _all.Values) p.Stop(); }

    public void Dispose() { Stop(); _may.Dispose(); }
}
