using System.Runtime.InteropServices;
using System.Windows.Interop;
using Microsoft.Win32;

namespace Beetle.App.Sys;

/// <summary>Who is in front of this PC, as far as Windows can say.</summary>
public sealed class Desk : IDesk
{
    [DllImport("shell32.dll")] private static extern int SHQueryUserNotificationState(out int state);
    [DllImport("user32.dll", SetLastError = true)] private static extern IntPtr RegisterPowerSettingNotification(IntPtr to, ref Guid setting, int flags);

    /// <summary>Locked, somebody else's (another user was switched to, or a remote session ended), asleep, or its screen is off. Each comes and goes by itself.</summary>
    public static bool Locked { get; internal set; }
    public static bool Elsewhere { get; internal set; }
    public static bool Asleep { get; internal set; }
    public static bool Dark { get; internal set; }

    public bool Away => Locked || Elsewhere || Asleep || Dark;
    public double Idle => Hand.Idle;

    // Asked of Windows now and then: it takes a moment, and is looked at every second.
    private bool _speaks;
    private long _asked = long.MinValue / 2;
    public bool Speaks
    {
        get
        {
            if (Environment.TickCount64 - _asked < 4000) return _speaks;
            _asked = Environment.TickCount64;
            return _speaks = !Toasts.None && !Toasts.Off && !Filled;
        }
    }

    public bool? Notices => !Toasts.None && !Toasts.Off;

    /// <summary>A game or a film fills the screen, or somebody presents: Windows shows no notification then.</summary>
    private static bool Filled => SHQueryUserNotificationState(out var s) == 0 && s is 2 or 3 or 4;

    /// <summary>Windows says when the session is locked or somebody else's.</summary>
    /// <returns>Whether it says anything of who is here.</returns>
    public static bool Switched(SessionSwitchReason why)
    {
        switch (why)
        {
            case SessionSwitchReason.SessionLock: Locked = true; return true;
            case SessionSwitchReason.SessionUnlock: Locked = Elsewhere = false; return true;
            case SessionSwitchReason.ConsoleDisconnect or SessionSwitchReason.RemoteDisconnect: Elsewhere = true; return true;
            case SessionSwitchReason.ConsoleConnect or SessionSwitchReason.RemoteConnect: Elsewhere = false; return true;
            default: return false;
        }
    }

    /// <summary>Windows tells this window when the session's screen goes off and on again.</summary>
    public static void Watch(Window w, Action changed)
    {
        var session = new Guid("2B84C20E-AD23-4ddf-93DB-05FFBD7EFCA5");
        var on = HwndSource.FromHwnd(Native.Handle(w));
        on?.AddHook((IntPtr _, int msg, IntPtr what, IntPtr more, ref bool _) =>
        {
            // A setting that changed: which one, how long its value is, and the value. 0 is off, 1 on, 2 dimmed.
            if (msg != 0x218 || (int)what != 0x8013 || more == 0 || Marshal.PtrToStructure<Guid>(more) != session) return 0;
            var dark = Marshal.ReadInt32(more, 20) == 0;
            if (dark != Dark) { Dark = dark; changed(); }
            return 0;
        });
        if (on is not null) RegisterPowerSettingNotification(on.Handle, ref session, 0);
    }
}

/// <summary>Two soft notes: something came for the chat in front of them, and nobody was looking.</summary>
public static class Soft
{
    private const int Rate = 44100;
    private static System.Media.SoundPlayer? _it;

    /// <summary>As a sound file: 16 bits, one channel.</summary>
    internal static byte[] Notes()
    {
        var n = Rate / 2;
        var sound = new double[n];
        foreach (var (f, from) in new[] { (783.99, 0.0), (1046.5, 0.09) })
            for (var i = (int)(from * Rate); i < n; i++)
            {
                var t = i / (double)Rate - from;
                sound[i] += Math.Sin(2 * Math.PI * f * t) * 0.07 * Math.Min(1, t / 0.015) * Math.Exp(-t * 14);
            }
        using var m = new MemoryStream();
        using var w = new BinaryWriter(m);
        w.Write("RIFF"u8); w.Write(36 + n * 2); w.Write("WAVEfmt "u8); w.Write(16); w.Write((short)1); w.Write((short)1); w.Write(Rate); w.Write(Rate * 2); w.Write((short)2); w.Write((short)16);
        w.Write("data"u8); w.Write(n * 2);
        foreach (var s in sound) w.Write((short)(Math.Clamp(s, -1, 1) * 32767));
        w.Flush();
        return m.ToArray();
    }

    public static void Play()
    {
        try { (_it ??= new(new MemoryStream(Notes()))).Play(); }
        catch (Exception e) when (e is InvalidOperationException or TimeoutException or IOException) { }
    }
}
