using System.Security.Cryptography;

namespace Beetle.Core;

/// <summary>A newer Beetle for Windows, as <c>GET /api/get</c> says it.</summary>
public sealed record Update(string Name, int Code, string Url, string? Sha256, string? MinOs)
{
    /// <param name="server">Beetle's own address: a file it keeps itself is said without one.</param>
    /// <param name="version">This Beetle's, as people read it. Without it only the build can say which is newer.</param>
    public static Update? From(J get, int have, string server, Version? os = null, string? version = null)
    {
        var w = get["windows"];
        var url = w.S("url");
        if (url.StartsWith('/') && !url.StartsWith("//", StringComparison.Ordinal)) url = server.TrimEnd('/') + url;
        if (!new AppVersion(version, have).OlderThan(new(w.So("versionName"), w.Io("versionCode"))) || !Uri.TryCreate(url, UriKind.Absolute, out var at) || at.Scheme != "https" && !(at.Scheme == "http" && at.IsLoopback)) return null;
        if (os is not null && Version.TryParse(w.S("minOS"), out var min) && os < min) return null;
        var sha = w.S("sha256").ToLowerInvariant();
        return new(w.So("versionName") ?? "", w.I("versionCode"), url, sha.Length == 64 && sha.All(Uri.IsHexDigit) ? sha : null, w.Said("minOS"));
    }
}

/// <summary>One quiet offer to update: looked for at start and twice a day. Nothing is fetched before a press.</summary>
public sealed class Updates(Func<Hub> with, int have, Version? os = null, string? version = null)
{
    public Updates(Hub hub, int have, Version? os = null, string? version = null) : this(() => hub, have, os, version) { }
    // Whoever is signed in now asks.
    private Hub hub => with();


    /// <summary>The newer one that is offered above everything: not one that was put away.</summary>
    public Update? Ready { get; private set; }
    /// <summary>The newer one, also when it was put away: Settings has it all the same.</summary>
    public Update? Newest { get; private set; }
    /// <summary>Beetle has said which is the newest.</summary>
    public bool Answered { get; private set; }
    public double? Part { get; private set; }
    public string? Problem { get; private set; }
    public event Action? Changed;

    /// <param name="asked">By hand: one put away is offered again, and what went wrong is said.</param>
    public async Task Look(bool asked = false)
    {
        if (asked) hub.Prefs["update_later"] = J.Null;
        try
        {
            var u = Update.From(await hub.Api.Get("/api/get"), have, hub.Api.Base, os, version);
            (Newest, Answered) = (u, true);
            // The one put away stays away; the next version is said again.
            Ready = u is not null && hub.Prefs["update_later"].Number == u.Code ? null : u;
            Changed?.Invoke();
        }
        catch (ApiError) when (!asked) { }
    }

    public async Task Keep(CancellationToken ct)
    {
        while (!ct.IsCancellationRequested)
        {
            await Look();
            try { await Task.Delay(TimeSpan.FromHours(12), ct); } catch (OperationCanceledException) { return; }
        }
    }

    /// <summary>Put away, for this version.</summary>
    public void Later() { if (Ready is { } u) hub.Prefs["update_later"] = u.Code; Ready = null; Changed?.Invoke(); }

    /// <summary>The setup, checked against what Beetle said it is. Null when it is not that, or did not come.</summary>
    public async Task<string?> Fetch(CancellationToken ct = default)
    {
        if (Newest is not { Sha256: { } sha } u || Part is not null) return null;
        (Part, Problem) = (0, null);
        Changed?.Invoke();
        var file = Path.Combine(hub.Places.Device.Files, $"Beetle-Setup-{u.Code}.exe");
        try
        {
            await using (var f = new FileStream(file, FileMode.Create, FileAccess.ReadWrite))
            {
                // The pieces come on any thread, and what shows them has one of its own.
                var on = SynchronizationContext.Current;
                var told = 0.0;
                await hub.Api.Download(u.Url, f, ct, (n, all) =>
                {
                    if (all is not > 0) return;
                    var p = (double)n / all.Value;
                    if (p - told <= 0.02) return;
                    told = p;
                    void Show() { if (Part is null) return; Part = p; Changed?.Invoke(); }
                    if (on is null) Show(); else on.Post(_ => Show(), null);
                });
                f.Position = 0;
                if (Convert.ToHexString(await SHA256.HashDataAsync(f, ct)).Equals(sha, StringComparison.OrdinalIgnoreCase)) return file;
            }
            File.Delete(file);
            Problem = "What came is not the update Beetle offered, so it was thrown away.";
        }
        catch (ApiError e) { Problem = e.Saying; }
        catch (IOException) { Problem = "The update could not be saved. Is the disk full?"; }
        finally { Part = null; Changed?.Invoke(); }
        return null;
    }
}
