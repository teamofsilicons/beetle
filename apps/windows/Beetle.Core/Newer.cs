namespace Beetle.Core;

/// <summary>A version of Beetle: as people read it ("1.3.1") and its build number. A different one is not a newer one: whoever
/// has 1.3.1 is not asked to take 1.3.0. Beetle's server (server/newer.js) and its other apps decide the same way
/// (apps/apple/Shared/Core/Newer.swift, update/Newer.kt), with the same cases in their tests.</summary>
public readonly record struct AppVersion(string? Name, int? Code)
{
    /// <summary>The version decides, and between two of one version the build. Without a version on either side only the build
    /// can say it. What can't be told is not newer.</summary>
    public bool OlderThan(AppVersion than)
    {
        if (Numbers(Name) is { } a && Numbers(than.Name) is { } b)
            for (var i = 0; i < 4; i++) if (a[i] != b[i]) return a[i] < b[i];
        return Code is > 0 and var x && than.Code is > 0 and var y && x < y;
    }

    /// <summary>"1.3.1" as four numbers, or null for what is not a version ("dev").</summary>
    public static int[]? Numbers(string? v)
    {
        var parts = v?.Split('.');
        if (parts is not { Length: >= 1 and <= 4 } || parts.Any(p => p.Length is 0 or > 9 || !p.All(char.IsAsciiDigit))) return null;
        return [.. parts.Select(int.Parse), .. new int[4 - parts.Length]];
    }
}

/// <summary>One of Beetle's apps, as <c>GET /api/apps</c> says it. A Beetle from before has no such answer.</summary>
public sealed record AppOut(string Id, string Name, string? Url, string? Version, string? MinOs, IReadOnlyList<string> News, IReadOnlyList<AppOut.Holder> Devices)
{
    public sealed record Holder(string Name, string? Version, bool Waits);

    /// <summary>"1.4.0 · macOS 14 or later"</summary>
    public string About
    {
        get
        {
            var least = AppVersion.Numbers(MinOs) is { } n ? n[1] == 0 ? $"{n[0]}" : $"{n[0]}.{n[1]}" : null;
            var system = Id switch { "macos" when least is not null => $"macOS {least} or later", "ios" when least is not null => $"iOS {least} or later", "windows" => "Windows 10 or later", _ => null };
            return string.Join(" · ", new[] { Version, system }.OfType<string>());
        }
    }

    public static IReadOnlyList<AppOut> From(J said) => [.. said["apps"].Items.Where(a => a.Said("id") is not null && a.Said("name") is not null).Select(a =>
        new AppOut(a.S("id"), a.S("name"), a.Said("url"), a.Said("version"), a.Said("min_os"), a["news"].Strings(), a.List("devices", d => new Holder(d.Said("name") ?? a.S("name"), d.Said("version"), d.B("waits")))))];
}
