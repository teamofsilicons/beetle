using Beetle.Core.Computer;
using Microsoft.Win32;

namespace Beetle.App.Sys;

/// <summary>What Windows itself has to let Beetle do. Beetle asks for itself, never for a silicon: Windows' own question where there is one, else the page of its settings, with one line that says why.</summary>
public static class Wants
{
    private static DateTime _folders;

    private static void Show(string line, string page, bool open = true)
    {
        Say.Line(line, "Settings", () => Settings_.Open(page));
        if (open) Settings_.Open(page);
    }

    public static void Notifications() => Show("Windows keeps Beetle’s notifications off. Turn on Beetle in its settings.", "ms-settings:notifications");

    /// <summary>Windows tells the network's name only to apps that may use the location.</summary>
    public static async Task<bool> Location()
    {
        try { if (await global::Windows.Devices.Geolocation.Geolocator.RequestAccessAsync() == global::Windows.Devices.Geolocation.GeolocationAccessStatus.Allowed) return true; }
        catch (Exception e) when (e is System.Runtime.InteropServices.COMException or UnauthorizedAccessException or InvalidOperationException or TypeLoadException) { }
        Show("Windows tells the Wi-Fi’s name only to apps that may use your location. Let desktop apps use it in its settings.", "ms-settings:privacy-location");
        return false;
    }

    /// <summary>The page opens at most once an hour: a silicon may try many files.</summary>
    /// <returns>What the silicon hears, or null when it is not Controlled folder access that keeps Beetle out.</returns>
    public static string? Folder(string path)
    {
        if (!Guards || Guarded(path, Folders_()) is not { } folder) return null;
        Application.Current?.Dispatcher.BeginInvoke(() =>
        {
            var open = DateTime.UtcNow - _folders > TimeSpan.FromHours(1);
            if (open) _folders = DateTime.UtcNow;
            Show($"Windows protects {folder} from apps. Let Beetle through in Windows Security, under Ransomware protection.", "ms-settings:windowsdefender", open);
        });
        return $"Windows protects {folder} on this PC, and Beetle has asked them to let it through, so try again once they say they have.";
    }

    private const string At = @"Microsoft\Windows Defender\Windows Defender Exploit Guard\Controlled Folder Access";
    private static readonly string[] Roots = [@"SOFTWARE\Policies\", @"SOFTWARE\"];

    // What an administrator set for the whole PC comes before what was chosen on it.
    private static bool Guards => Roots.Select(r => Read(r + At, k => k.GetValue("EnableControlledFolderAccess") as int?)).FirstOrDefault(v => v is not null) == 1;

    private static T? Read<T>(string key, Func<RegistryKey, T?> what)
    {
        try { using var k = Registry.LocalMachine.OpenSubKey(key); return k is null ? default : what(k); }
        catch (Exception e) when (e is IOException or System.Security.SecurityException or UnauthorizedAccessException) { return default; }
    }

    /// <summary>Those Windows protects by itself, and those that were added.</summary>
    private static IEnumerable<string> Folders_() => new[]
    {
        Environment.SpecialFolder.MyDocuments, Environment.SpecialFolder.MyPictures, Environment.SpecialFolder.MyVideos, Environment.SpecialFolder.MyMusic, Environment.SpecialFolder.Favorites,
        Environment.SpecialFolder.CommonDocuments, Environment.SpecialFolder.CommonPictures, Environment.SpecialFolder.CommonVideos, Environment.SpecialFolder.CommonMusic,
    }.Select(Environment.GetFolderPath).Concat(Roots.SelectMany(r => Read(r + At + @"\ProtectedFolders", k => k.GetValueNames()) ?? []));

    /// <summary>The name of the protected folder a path lies in.</summary>
    internal static string? Guarded(string path, IEnumerable<string> folders) => folders.Select(f => f.TrimEnd('\\')).Where(f => f.Length > 0 && (path.Equals(f, StringComparison.OrdinalIgnoreCase) || path.StartsWith(f + "\\", StringComparison.OrdinalIgnoreCase))).Select(f => Path.GetFileName(f).OrNull() ?? f).FirstOrDefault();
}
