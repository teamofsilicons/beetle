using System.Security.Cryptography;

namespace Beetle.Core;

/// <summary>A newer Beetle for Windows, as <c>GET /api/get</c> says it.</summary>
public sealed record Update(string Name, int Code, string Url, string? Sha256, string? MinOs)
{
    public static Update? From(J get, int have, Version? os = null)
    {
        var w = get["windows"];
        if (w.S("url").Length == 0 || (w.Io("versionCode") ?? 0) <= have || !w.S("url").StartsWith("https://", StringComparison.Ordinal)) return null;
        if (os is not null && Version.TryParse(w.S("minOS"), out var min) && os < min) return null;
        var sha = w.S("sha256").ToLowerInvariant();
        return new(w.So("versionName") ?? "", w.I("versionCode"), w.S("url"), sha.Length == 64 && sha.All(Uri.IsHexDigit) ? sha : null, w.Said("minOS"));
    }
}

/// <summary>One quiet offer to update: looked for at start and twice a day. Nothing is fetched before a press.</summary>
public sealed class Updates(Hub hub, int have, Version? os = null)
{
    public Update? Ready { get; private set; }
    public double? Part { get; private set; }
    public string? Problem { get; private set; }
    public event Action? Changed;

    public async Task Look()
    {
        try
        {
            var u = Update.From(await hub.Api.Get("/api/get"), have, os);
            // The same one put away once stays away; a newer one is said again.
            Ready = u is not null && (hub.Prefs["update_later"].Number ?? 0) >= u.Code ? null : u;
            Changed?.Invoke();
        }
        catch (ApiError) { }
    }

    public async Task Keep(CancellationToken ct)
    {
        while (!ct.IsCancellationRequested)
        {
            await Look();
            try { await Task.Delay(TimeSpan.FromHours(12), ct); } catch (OperationCanceledException) { return; }
        }
    }

    public void Later() { if (Ready is { } u) hub.Prefs["update_later"] = u.Code; Ready = null; Changed?.Invoke(); }

    /// <summary>The setup, checked against what Beetle said it is. Null when it is not that, or did not come.</summary>
    public async Task<string?> Fetch(CancellationToken ct = default)
    {
        if (Ready is not { Sha256: { } sha } u || Part is not null) return null;
        (Part, Problem) = (0, null);
        Changed?.Invoke();
        var file = Path.Combine(hub.Places.Files, $"Beetle-Setup-{u.Code}.exe");
        try
        {
            await using (var f = new FileStream(file, FileMode.Create, FileAccess.ReadWrite))
            {
                await hub.Api.Download(u.Url, f, ct, (n, all) => { if (all is > 0 && (double)n / all.Value - Part > 0.02) { Part = (double)n / all.Value; Changed?.Invoke(); } });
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
