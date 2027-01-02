using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Windows.Interop;

namespace Beetle.App.Sys;

/// <summary>Said to the person when Windows does not let Beetle do something, with where to change it.</summary>
public sealed class PcProblem(string message, string? settings = null) : Exception(message) { public string? Settings { get; } = settings; }

public static class Settings_
{
    /// <summary>A page of Windows' own settings.</summary>
    public static void Open(string uri) { if (uri.StartsWith("ms-settings:", StringComparison.Ordinal)) try { System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(uri) { UseShellExecute = true }); } catch (Win32Exception) { } }
}

/// <summary>Small things of windows that WPF has no word for.</summary>
public static class Native
{
    [DllImport("dwmapi.dll")] private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attribute, ref int value, int size);
    [DllImport("user32.dll")] private static extern bool SetForegroundWindow(IntPtr hwnd);
    [DllImport("user32.dll")] private static extern IntPtr GetWindowLongPtrW(IntPtr hwnd, int index);
    [DllImport("user32.dll")] private static extern IntPtr SetWindowLongPtrW(IntPtr hwnd, int index, IntPtr value);
    [DllImport("user32.dll")] private static extern bool SetWindowPos(IntPtr hwnd, IntPtr after, int x, int y, int w, int h, uint flags);
    [DllImport("user32.dll")] private static extern bool FlashWindowEx(ref FLASHWINFO f);
    [StructLayout(LayoutKind.Sequential)] private struct FLASHWINFO { public uint Size; public IntPtr Hwnd; public uint Flags, Count, Timeout; }

    public static IntPtr Handle(Window w) => new WindowInteropHelper(w).Handle;

    /// <summary>The window's own frame in the page's colour, with Windows 11's round corners. Earlier Windows ignore it.</summary>
    public static void Frame(Window w, int rgb)
    {
        var h = Handle(w);
        var dark = rgb < 0x808080;
        int bgr = (rgb & 0xff) << 16 | rgb & 0xff00 | rgb >> 16, ink = dark ? 0xf3f3f3 : 0x1b1b1b, round = 2, light = dark ? 1 : 0;
        DwmSetWindowAttribute(h, 20, ref light, 4);
        DwmSetWindowAttribute(h, 33, ref round, 4);
        DwmSetWindowAttribute(h, 35, ref bgr, 4);
        DwmSetWindowAttribute(h, 36, ref ink, 4);
    }

    /// <summary>Out of the taskbar, as it was before: also over the whole screen.</summary>
    public static void Back(Window w) { var h = Handle(w); if (Win.IsIconic(h)) Win.ShowWindow(h, 9); }

    /// <summary>
    /// In front of the others, with the keyboard. Windows lets a program do that only right after it was clicked; where it
    /// will not, the window is put over the others all the same, so that it is seen, and its button says so.
    /// </summary>
    public static void Front(Window w)
    {
        var h = Handle(w);
        if (SetForegroundWindow(h) && Win.GetForegroundWindow() == h) return;
        const uint seen = 0x43;              // neither moved nor sized, and shown
        SetWindowPos(h, -1, 0, 0, 0, 0, seen);
        if (!w.Topmost) SetWindowPos(h, -2, 0, 0, 0, 0, seen);
        SetForegroundWindow(h);
        if (Win.GetForegroundWindow() != h) Flash(w);
    }
    /// <summary>Never takes the keyboard, and is no part of Alt+Tab.</summary>
    public static void Quiet(Window w) { var h = Handle(w); SetWindowLongPtrW(h, -20, GetWindowLongPtrW(h, -20) | 0x08000000 | 0x80); }
    /// <summary>Not in a picture of the screen, also not in a call that shows it.</summary>
    public static void Unseen(Window w) => Win.SetWindowDisplayAffinity(Handle(w), 0x11);
    public static void Behind(Window w) => SetWindowPos(Handle(w), 1, 0, 0, 0, 0, 0x13);
    public static void Flash(Window w) { var f = new FLASHWINFO { Size = (uint)Marshal.SizeOf<FLASHWINFO>(), Hwnd = Handle(w), Flags = 3 | 12, Count = 8 }; FlashWindowEx(ref f); }

}

/// <summary>Whether Beetle has an administrator's rights now. It never asks for them, and with them it runs nothing for a silicon.</summary>
public static class Elevation
{
    private static readonly Lazy<bool> Now = new(() => { using var me = System.Security.Principal.WindowsIdentity.GetCurrent(); return new System.Security.Principal.WindowsPrincipal(me).IsInRole(System.Security.Principal.WindowsBuiltInRole.Administrator); });
    public static bool On => Now.Value;
}

/// <summary>
/// Whether the last press came from a hand. A program can move the mouse and press keys too, and marks
/// it leaves (Windows calls such input "injected"): while a silicon works on this PC they are watched
/// for, so that nothing it starts can press "Allow". Only that there was a press is looked at, never which key.
/// </summary>
public static class Hand
{
    private delegate IntPtr Hook(int code, IntPtr w, IntPtr l);
    [DllImport("user32.dll", SetLastError = true)] private static extern IntPtr SetWindowsHookExW(int id, Hook proc, IntPtr module, uint thread);
    [DllImport("user32.dll")] private static extern bool UnhookWindowsHookEx(IntPtr hook);
    [DllImport("user32.dll")] private static extern IntPtr CallNextHookEx(IntPtr hook, int code, IntPtr w, IntPtr l);
    [DllImport("user32.dll")] private static extern int GetMessageW(out MSG m, IntPtr hwnd, uint min, uint max);
    [DllImport("user32.dll")] private static extern bool PostThreadMessageW(uint thread, uint msg, IntPtr w, IntPtr l);
    [DllImport("kernel32.dll")] private static extern uint GetCurrentThreadId();

    private static readonly Hook Mouse_ = MouseSeen, Keys_ = KeySeen;
    private static Thread? _thread;
    private static uint _id;
    // When a hand last pressed something in Beetle; 0 after anything else.
    private static long _at;
    // When a hand last did anything at all, and when a program last did as if it were one.
    private static long _real, _made;
    private static void Did(bool made) => Interlocked.Exchange(ref made ? ref _made : ref _real, Environment.TickCount64);

    /// <summary>
    /// Seconds since a hand last did anything on this PC. Windows' own count takes what a program sends for input
    /// too: where that is all it saw, it goes by the last that was a hand's.
    /// </summary>
    public static double Idle
    {
        get
        {
            var i = new Win.LASTINPUT { Size = 8 };
            if (!Win.GetLastInputInfo(ref i)) return 0;
            var now = Environment.TickCount64;
            var last = now - unchecked(Win.GetTickCount() - i.Time);
            if (last <= Interlocked.Read(ref _made) + 200) last = Interlocked.Read(ref _real);
            return Math.Max(0, now - last) / 1000.0;
        }
    }

    private static bool Ours(IntPtr hwnd) => Win.GetWindowThreadProcessId(hwnd, out var p) != 0 && p == Environment.ProcessId;
    private static void Seen(bool made, bool ours) => Interlocked.Exchange(ref _at, !made && ours ? Environment.TickCount64 : 0);

    private static IntPtr MouseSeen(int code, IntPtr w, IntPtr l)
    {
        // In the flags, bit 0: made by a program; bit 1: by one with fewer rights.
        if (code >= 0) Did((Marshal.ReadInt32(l, 12) & 3) != 0);
        // A press is a button, not movement.
        if (code >= 0 && (int)w is 0x201 or 0x202 or 0x204 or 0x205) Seen((Marshal.ReadInt32(l, 12) & 3) != 0, Ours(Win.WindowFromPoint(new() { X = Marshal.ReadInt32(l), Y = Marshal.ReadInt32(l, 4) })));
        return CallNextHookEx(0, code, w, l);
    }
    private static IntPtr KeySeen(int code, IntPtr w, IntPtr l) { if (code >= 0) Did((Marshal.ReadInt32(l, 8) & 0x12) != 0); if (code >= 0) Seen((Marshal.ReadInt32(l, 8) & 0x12) != 0, Ours(Win.GetForegroundWindow())); return CallNextHookEx(0, code, w, l); }

    /// <summary>On while anything of a silicon's runs here.</summary>
    public static void Watch(bool on)
    {
        if (on == _thread is not null) return;
        if (!on) { PostThreadMessageW(_id, 0x12, 0, 0); _thread = null; return; }
        Interlocked.Exchange(ref _at, 0);
        Interlocked.Exchange(ref _real, Environment.TickCount64 - (long)(Idle * 1000));
        var ready = new ManualResetEventSlim();
        _thread = new Thread(() =>
        {
            _id = GetCurrentThreadId();
            var a = SetWindowsHookExW(14, Mouse_, 0, 0);
            var b = SetWindowsHookExW(13, Keys_, 0, 0);
            ready.Set();
            while (GetMessageW(out _, 0, 0, 0) > 0) { }
            UnhookWindowsHookEx(a);
            UnhookWindowsHookEx(b);
        }) { IsBackground = true, Name = "hands" };
        _thread.Start();
        ready.Wait(1000);
    }

    public static bool Real()
    {
        if (_thread is null || Environment.TickCount64 - Interlocked.Read(ref _at) < 3000) return true;
        Say.Line("A silicon works on this PC now, so this one needs a press of yours, with the mouse or a key.");
        return false;
    }
}

/// <summary>The number of unread messages on Beetle's button in the taskbar.</summary>
public static class TaskBar
{
    public static void Count(Window w, int n)
    {
        w.TaskbarItemInfo ??= new System.Windows.Shell.TaskbarItemInfo();
        if (n == 0) { w.TaskbarItemInfo.Overlay = null; return; }
        var v = new DrawingVisual();
        using (var d = v.RenderOpen())
        {
            d.DrawRoundedRectangle(Skin.Accent, null, new Rect(0, 0, 32, 32), 11, 11);
            var t = new FormattedText(n > 99 ? "99" : $"{n}", System.Globalization.CultureInfo.InvariantCulture, FlowDirection.LeftToRight, new Typeface(Skin.Font, FontStyles.Normal, FontWeights.Bold, FontStretches.Normal), n > 9 ? 18 : 22, Skin.White, 1);
            d.DrawText(t, new((32 - t.Width) / 2, (32 - t.Height) / 2));
        }
        var b = new System.Windows.Media.Imaging.RenderTargetBitmap(32, 32, 96, 96, PixelFormats.Pbgra32);
        b.Render(v);
        b.Freeze();
        w.TaskbarItemInfo.Overlay = b;
        w.TaskbarItemInfo.Description = $"{n} new";
    }
}

/// <summary>The PC stays awake while a silicon works on it, if they want that.</summary>
public static class Awake
{
    [DllImport("kernel32.dll")] private static extern uint SetThreadExecutionState(uint flags);
    /// <summary>A video call is looked at, not touched: the screen stays on with it.</summary>
    public static void Watched(bool on) { if (_watched == on) return; _watched = on; Look(); }
    private static bool _watched;
    public static void Look()
    {
        var on = Here.Pcs is { } pcs && Here.Accounts.Prefs.On("awake", true) && pcs.Running.Count > 0;
        SetThreadExecutionState(0x80000000 | (on || _watched ? 1u : 0) | (_watched ? 2u : 0));
    }
}

/// <summary>Windows Hello: a face, a finger or the PIN says that it is really them. Where it is not set up, the press alone counts.</summary>
public static class Hello
{
    public static async Task<bool> Sure(string why)
    {
        try
        {
            if (await Windows.Security.Credentials.UI.UserConsentVerifier.CheckAvailabilityAsync() != Windows.Security.Credentials.UI.UserConsentVerifierAvailability.Available) return true;
            return await Windows.Security.Credentials.UI.UserConsentVerifier.RequestVerificationAsync(why) == Windows.Security.Credentials.UI.UserConsentVerificationResult.Verified;
        }
        catch (Exception e) when (e is COMException or TypeLoadException or FileNotFoundException or InvalidOperationException) { return true; }
    }
}

/// <summary>Sealed by Windows for this account on this PC: a copy of the file is no use anywhere else.</summary>
public sealed class DpapiSeal : ISeal
{
    private static readonly byte[] For = "Beetle for Windows"u8.ToArray();
    public byte[] Seal(byte[] plain) => System.Security.Cryptography.ProtectedData.Protect(plain, For, System.Security.Cryptography.DataProtectionScope.CurrentUser);
    public byte[]? Open(byte[] kept) { try { return System.Security.Cryptography.ProtectedData.Unprotect(kept, For, System.Security.Cryptography.DataProtectionScope.CurrentUser); } catch (System.Security.Cryptography.CryptographicException) { return null; } }
}
