using System.Diagnostics;
using Beetle.Core.Computer;
using Microsoft.Win32;

namespace Beetle.App.Sys;

/// <summary>What this PC tells about itself.</summary>
public sealed class PcFacts : IPcFacts
{
    private static object? Reg(string key, string name) { try { return Registry.GetValue(key, name, null); } catch (Exception e) when (e is IOException or System.Security.SecurityException) { return null; } }

    public string Name => Environment.MachineName;
    public string? Model
    {
        get
        {
            const string at = @"HKEY_LOCAL_MACHINE\HARDWARE\DESCRIPTION\System\BIOS";
            var m = (Reg(at, "SystemProductName") as string)?.Trim();
            // What makers write when they wrote nothing.
            return string.IsNullOrEmpty(m) || m.Contains("filled", StringComparison.OrdinalIgnoreCase) || m.Contains("System Product", StringComparison.OrdinalIgnoreCase) || m.Contains("Default", StringComparison.OrdinalIgnoreCase) ? null : m;
        }
    }
    public string? Machine => _machine.Value;
    /// <summary>Beetle ends the sign-in of a closed copy when another one of the same PC comes: a build for trying things out, or one with a folder or a server of its own, must never do that to somebody's real one.</summary>
    private static readonly Lazy<string?> _machine = new(() =>
    {
#if DEBUG
        return null;
#else
        if (new[] { "BEETLE_HOME", "BEETLE_SERVER" }.Any(v => !Environment.GetEnvironmentVariable(v).IsBlank())) return null;
        try
        {
            using var root = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, RegistryView.Registry64);
            using var key = root.OpenSubKey(@"SOFTWARE\Microsoft\Cryptography");
            using var me = System.Security.Principal.WindowsIdentity.GetCurrent();
            return key?.GetValue("MachineGuid") is string { Length: > 0 } guid && me.User?.Value is { } sid ? $"{guid}|{sid}" : null;
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or System.Security.SecurityException) { return null; }
#endif
    });
    public string Os
    {
        get
        {
            var v = Environment.OSVersion.Version;
            var shown = Reg(@"HKEY_LOCAL_MACHINE\SOFTWARE\Microsoft\Windows NT\CurrentVersion", "DisplayVersion") as string;
            var server = (Reg(@"HKEY_LOCAL_MACHINE\SOFTWARE\Microsoft\Windows NT\CurrentVersion", "InstallationType") as string)?.Contains("Server") == true;
            return $"Windows {(server ? "Server " : v.Build >= 22000 ? "11 " : "10 ")}{shown ?? v.Build.ToString()}".Trim();
        }
    }

    /// <summary>Windows asks nobody before an app of theirs runs programs, looks at the screen or uses other apps: those are true. Notifications and Wi-Fi can be off in its settings.</summary>
    public J Can => J.Obj([
        ..Parts.Here.Select(p => KeyValuePair.Create(p, (J)true!)), KeyValuePair.Create(Parts.Apps, (J)true!), KeyValuePair.Create("widgets", (J)true!), KeyValuePair.Create("triggers", (J)true!),
        KeyValuePair.Create("notify", Toasts.Off ? "denied"! : (J)true!), KeyValuePair.Create("wifi", _wifiDenied ? "denied"! : (J)true!), KeyValuePair.Create("location", (J)"off"!),
    ]);

    private bool _wifiDenied;
    private List<string>? _apps;
    private DateTime _appsAt;

    public J Signals(bool apps)
    {
        Win.GetSystemPowerStatus(out var p);
        var battery = p.Flag != 128 && p.Percent <= 100 ? p.Percent / 100.0 : (double?)null;
        if (apps && (_apps is null || DateTime.Now - _appsAt > TimeSpan.FromMinutes(10))) { _appsAt = DateTime.Now; _apps ??= []; Task.Run(() => _apps = WindowsPc.Installed().Select(a => a.Name).Distinct().ToList()); }
        return J.Obj(("tz", Zone), ("locale", System.Globalization.CultureInfo.CurrentUICulture.Name), ("battery", battery), ("charging", battery is null ? null : p.Ac == 1), ("low_power", p.Saver == 1), ("wifi", Wifi()), ("network", Network), ("os", "Windows"), ("model", Model),
            ("dark", (Reg(@"HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize", "AppsUseLightTheme") as int?) == 0), ("screen_on", !Desk.Locked && !Desk.Dark), ("idle_s", (int)Hand.Idle), ("volume", Volume()), ("apps", apps && _apps is { Count: > 0 } a ? J.Texts(a) : null));
    }

    /// <summary>The zone by the name the rest of the world uses: Windows has its own.</summary>
    public static string Zone { get { var z = TimeZoneInfo.Local.Id; return TimeZoneInfo.TryConvertWindowsIdToIanaId(z, out var iana) ? iana : z; } }

    private static string? Network
    {
        get
        {
            try
            {
                var up = System.Net.NetworkInformation.NetworkInterface.GetAllNetworkInterfaces().Where(n => n.OperationalStatus == System.Net.NetworkInformation.OperationalStatus.Up && n.GetIPProperties().GatewayAddresses.Count > 0).Select(n => n.NetworkInterfaceType).ToList();
                return up.Contains(System.Net.NetworkInformation.NetworkInterfaceType.Wireless80211) ? "wifi" : up.Any(t => t is System.Net.NetworkInformation.NetworkInterfaceType.Wwanpp or System.Net.NetworkInformation.NetworkInterfaceType.Wwanpp2) ? "cellular" : up.Count > 0 ? "ethernet" : "none";
            }
            catch (System.Net.NetworkInformation.NetworkInformationException) { return null; }
        }
    }

    // Windows 11 says the network's name only to apps that may know where the PC is.
    private string? Wifi()
    {
        try
        {
            var p = Windows.Networking.Connectivity.NetworkInformation.GetConnectionProfiles().FirstOrDefault(x => x.IsWlanConnectionProfile && x.GetNetworkConnectivityLevel() != Windows.Networking.Connectivity.NetworkConnectivityLevel.None);
            _wifiDenied = false;
            return p?.WlanConnectionProfileDetails.GetConnectedSsid().OrNull();
        }
        catch (UnauthorizedAccessException) { _wifiDenied = true; return null; }
        catch (Exception e) when (e is System.Runtime.InteropServices.COMException or InvalidOperationException) { return null; }
    }

    private static double? Volume()
    {
        try { using var all = new NAudio.CoreAudioApi.MMDeviceEnumerator(); using var d = all.GetDefaultAudioEndpoint(NAudio.CoreAudioApi.DataFlow.Render, NAudio.CoreAudioApi.Role.Multimedia); return d.AudioEndpointVolume.Mute ? 0 : Math.Round(d.AudioEndpointVolume.MasterVolumeLevelScalar, 2); }
        catch (System.Runtime.InteropServices.COMException) { return null; }
    }

    /// <summary>A part that Windows asks about in its own words, or that its settings have off.</summary>
    public async Task<bool> Settle(string part)
    {
        if (part == "notify" && Toasts.Off) { Wants.Notifications(); return false; }
        if (part == "wifi") { Wifi(); if (_wifiDenied && await Wants.Location()) Wifi(); return !_wifiDenied; }
        return true;
    }
}

/// <summary>The PC's own list of what starts at sign-in. Off until they turn it on.</summary>
public static class Startup
{
    private const string Run = @"Software\Microsoft\Windows\CurrentVersion\Run";
    public static bool On
    {
        get { using var k = Registry.CurrentUser.OpenSubKey(Run); return k?.GetValue("Beetle") is string s && s.Contains(Environment.ProcessPath!, StringComparison.OrdinalIgnoreCase); }
        set { using var k = Registry.CurrentUser.CreateSubKey(Run); if (value) k.SetValue("Beetle", $"\"{Environment.ProcessPath}\" --quiet"); else k.DeleteValue("Beetle", false); }
    }
}

/// <summary>"Send with Beetle" on a file in Explorer. Off until they turn it on.</summary>
public static class ExplorerMenu
{
    private const string At = @"Software\Classes\*\shell\Beetle";
    public static bool On
    {
        get { using var k = Registry.CurrentUser.OpenSubKey(At); return k is not null; }
        set
        {
            if (!value) { Registry.CurrentUser.DeleteSubKeyTree(At, false); return; }
            using var k = Registry.CurrentUser.CreateSubKey(At);
            k.SetValue("", "Send with Beetle");
            k.SetValue("Icon", $"\"{Environment.ProcessPath}\",0");
            // Several files open one Beetle, one after the other; it gathers them.
            k.SetValue("MultiSelectModel", "Player");
            using var c = k.CreateSubKey("command");
            c.SetValue("", $"\"{Environment.ProcessPath}\" --send \"%1\"");
        }
    }
}

/// <summary>The link the browser hands the sign-in back with, for this account only.</summary>
public static class Links
{
    public static void Remove() => Registry.CurrentUser.DeleteSubKeyTree(@"Software\Classes\" + SignInFlow.Scheme, false);

    public static void Register()
    {
        try
        {
            using var k = Registry.CurrentUser.CreateSubKey(@"Software\Classes\" + SignInFlow.Scheme);
            var line = $"\"{Environment.ProcessPath}\" \"%1\"";
            using var c = k.CreateSubKey(@"shell\open\command");
            if (c.GetValue("") as string == line) return;
            k.SetValue("", "URL:Beetle");
            k.SetValue("URL Protocol", "");
            c.SetValue("", line);
        }
        catch (Exception e) when (e is UnauthorizedAccessException or IOException) { }
    }
}

/// <summary>One shortcut that brings Beetle up from anywhere. None until they choose one.</summary>
public static class HotKey
{
    [System.Runtime.InteropServices.DllImport("user32.dll", SetLastError = true)] private static extern bool RegisterHotKey(IntPtr hwnd, int id, uint mods, uint key);
    [System.Runtime.InteropServices.DllImport("user32.dll")] private static extern bool UnregisterHotKey(IntPtr hwnd, int id);
    private static System.Windows.Interop.HwndSource? _on;

    public static string Say(ModifierKeys m, Key k) => string.Join("+", new[] { m.HasFlag(ModifierKeys.Control) ? "Ctrl" : null, m.HasFlag(ModifierKeys.Alt) ? "Alt" : null, m.HasFlag(ModifierKeys.Shift) ? "Shift" : null, m.HasFlag(ModifierKeys.Windows) ? "Win" : null, k >= Key.D0 && k <= Key.D9 ? $"{k - Key.D0}" : k.ToString() }.OfType<string>());

    /// <summary>False when another app has it.</summary>
    public static bool Set(string? said)
    {
        if (_on is null) { _on = System.Windows.Interop.HwndSource.FromHwnd(Native.Handle(Here.Shell)); _on?.AddHook((IntPtr _, int msg, IntPtr w, IntPtr _, ref bool done) => { if (msg == 0x312 && w == 77) { done = true; if (Here.Shell.IsActive) Here.Shell.WindowState = WindowState.Minimized; else Here.Shell.Raise(); } return 0; }); }
        if (_on is null) return false;
        UnregisterHotKey(_on.Handle, 77);
        if (said is null) return true;
        uint mods = 0x4000;
        Key key = Key.None;
        foreach (var p in said.Split('+')) switch (p) { case "Ctrl": mods |= 2; break; case "Alt": mods |= 1; break; case "Shift": mods |= 4; break; case "Win": mods |= 8; break; default: Enum.TryParse(p.Length == 1 && char.IsAsciiDigit(p[0]) ? "D" + p : p, out key); break; }
        return key != Key.None && RegisterHotKey(_on.Handle, 77, mods, (uint)KeyInterop.VirtualKeyFromKey(key));
    }
}

/// <summary>A press with the right button on Beetle in the taskbar: their chats, and a new one.</summary>
public static class JumpLists
{
    private static string? _is;
    public static void Set(IEnumerable<RailItem> all)
    {
        var chats = all.Where(i => !i.Request && !i.Unfinished).Take(6).ToList();
        // Only when it would read differently: Windows writes a file for each.
        var of = Here.Hub.Places.Account;
        var sign = $"{of}|{string.Join('|', chats.Select(i => i.Key + i.Name))}";
        if (sign == _is) return;
        _is = sign;
        var l = new System.Windows.Shell.JumpList { ShowFrequentCategory = false, ShowRecentCategory = false };
        foreach (var i in chats) l.JumpItems.Add(new System.Windows.Shell.JumpTask { Title = i.Name, Arguments = $"--as {of ?? "nobody"} --chat \"{i.Key}\"", ApplicationPath = Environment.ProcessPath, IconResourcePath = Environment.ProcessPath, CustomCategory = "Chats" });
        l.JumpItems.Add(new System.Windows.Shell.JumpTask { Title = "New silicon", Arguments = "--go new", ApplicationPath = Environment.ProcessPath, IconResourcePath = Environment.ProcessPath });
        System.Windows.Shell.JumpList.SetJumpList(Application.Current, l);
        try { l.Apply(); } catch (Exception e) when (e is InvalidOperationException or System.Runtime.InteropServices.COMException) { }
    }
}
