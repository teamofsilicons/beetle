using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;

namespace Beetle.Core.Computer;

/// <summary>
/// Where Windows itself says that a file it opened is. One file has many names there (short ones, a drive letter made for a
/// folder, a link, this PC's own name on the network), and comparing names alone would take one of them for another file.
/// </summary>
internal static class Opened
{
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] private static extern SafeFileHandle CreateFileW(string path, uint access, uint share, IntPtr security, uint how, uint flags, IntPtr template);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] private static extern uint GetFinalPathNameByHandleW(SafeFileHandle file, [Out] char[] to, uint size, uint how);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] private static extern uint QueryDosDeviceW(string drive, [Out] char[] to, uint size);
    [DllImport("kernel32.dll", SetLastError = true)] private static extern bool GetFileInformationByHandleEx(SafeFileHandle file, int what, [Out] byte[] to, int size);

    /// <summary>Null when it cannot be opened, or when nobody can say where it is.</summary>
    public static string? Real(string path)
    {
        if (path.Length > 240 && !path.StartsWith(@"\\?\", StringComparison.Ordinal)) path = path.StartsWith(@"\\", StringComparison.Ordinal) ? @"\\?\UNC\" + path[2..] : @"\\?\" + path;
        // For nothing but its name (0), whoever else has it open (7), a folder too.
        using var h = CreateFileW(path, 0, 7, 0, 3, 0x02000000, 0);
        return h.IsInvalid ? null : Real(h);
    }

    public static string? Real(SafeFileHandle h)
    {
        const string far = @"\\?\UNC\", near = @"\\?\";
        // Some servers know only the name it was opened by.
        if ((Name(h, 0) ?? (Name(h, 8) is { } q && q.StartsWith(far, StringComparison.OrdinalIgnoreCase) ? q : null)) is { } p)
        {
            if (p.StartsWith(far, StringComparison.OrdinalIgnoreCase)) return ThisPc(h, p[far.Length..]) ? null : @"\\" + p[far.Length..];
            // One without a letter keeps the long name of its volume.
            return p.Length > 6 && p[5] == ':' ? p[near.Length..] : p;
        }
        // A drive that a program made (a cloud's, a RAM disk): Windows knows it by its device alone.
        if ((Name(h, 2) ?? (Name(h, 10) is { } n && !n.Contains('~') ? n : null)) is not { } device) return null;
        foreach (var d in Environment.GetLogicalDrives())
        {
            var to = new char[1024];
            if (QueryDosDeviceW(d.TrimEnd('\\'), to, (uint)to.Length) == 0) continue;
            var own = new string(to, 0, Array.IndexOf(to, '\0'));
            if (own.Length > 0 && device.StartsWith(own + "\\", StringComparison.OrdinalIgnoreCase)) return d + device[(own.Length + 1)..];
        }
        return null;
    }

    private static string? Name(SafeFileHandle h, uint how)
    {
        for (var size = 600; ;)
        {
            var to = new char[size];
            var n = (int)GetFinalPathNameByHandleW(h, to, (uint)size, how);
            if (n == 0) return null;
            if (n < size) return new string(to, 0, n);
            size = n + 1;
        }
    }

    /// <summary>This PC over the network, or its folders seen from its own Linux: by such a name the same files would pass for others.</summary>
    private static bool ThisPc(SafeFileHandle h, string path)
    {
        var server = path.Split('\\')[0];
        if (server.StartsWith("wsl", StringComparison.OrdinalIgnoreCase) && server[3..].ToLowerInvariant() is "$" or ".localhost") return true;
        if (server.Equals("localhost", StringComparison.OrdinalIgnoreCase) || server.StartsWith("127.", StringComparison.Ordinal) || server.Equals(Environment.MachineName, StringComparison.OrdinalIgnoreCase)) return true;
        // FileRemoteProtocolInfo, and in it the mark of a line that comes back here.
        var said = new byte[256];
        return GetFileInformationByHandleEx(h, 13, said, said.Length) && (BitConverter.ToInt32(said, 16) & 1) != 0;
    }
}
