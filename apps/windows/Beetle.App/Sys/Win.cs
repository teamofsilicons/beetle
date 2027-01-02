using System.ComponentModel;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;

namespace Beetle.App.Sys;

/// <summary>The parts of Windows that .NET has no words for, as they are.</summary>
internal static class Win
{
    // ---------- tokens ----------

    [DllImport("advapi32.dll", SetLastError = true)] internal static extern bool OpenProcessToken(IntPtr process, uint access, out SafeAccessTokenHandle token);
    [DllImport("advapi32.dll", SetLastError = true)] internal static extern bool CreateRestrictedToken(SafeAccessTokenHandle token, uint flags, int disableCount, SID_AND_ATTRIBUTES[]? disable, int deleteCount, IntPtr delete, int restrictCount, SID_AND_ATTRIBUTES[]? restrict, out SafeAccessTokenHandle made);
    [DllImport("advapi32.dll", SetLastError = true)] internal static extern bool GetTokenInformation(SafeAccessTokenHandle token, int what, IntPtr to, int size, out int needed);
    [DllImport("advapi32.dll", SetLastError = true)] internal static extern bool SetTokenInformation(SafeAccessTokenHandle token, int what, IntPtr from, int size);
    [StructLayout(LayoutKind.Sequential)] internal struct SID_AND_ATTRIBUTES { public IntPtr Sid; public uint Attributes; }

    // ---------- who may touch what ----------

    [DllImport("advapi32.dll", CharSet = CharSet.Unicode)] internal static extern uint SetNamedSecurityInfoW(string name, int type, uint what, IntPtr owner, IntPtr group, IntPtr dacl, IntPtr sacl);
    [DllImport("advapi32.dll")] internal static extern uint SetSecurityInfo(IntPtr handle, int type, uint what, IntPtr owner, IntPtr group, IntPtr dacl, IntPtr sacl);
    [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)] internal static extern bool ConvertStringSecurityDescriptorToSecurityDescriptorW(string sddl, uint revision, out IntPtr descriptor, out uint size);
    [DllImport("advapi32.dll", SetLastError = true)] internal static extern bool GetSecurityDescriptorSacl(IntPtr descriptor, out bool present, out IntPtr sacl, out bool defaulted);
    [DllImport("advapi32.dll", SetLastError = true)] internal static extern bool GetSecurityDescriptorDacl(IntPtr descriptor, out bool present, out IntPtr dacl, out bool defaulted);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] internal static extern SafeFileHandle CreateFileW(string path, uint access, uint share, IntPtr security, uint how, uint flags, IntPtr like);
    [DllImport("advapi32.dll", CharSet = CharSet.Unicode)] internal static extern uint GetNamedSecurityInfoW(string name, int type, uint what, IntPtr owner, IntPtr group, IntPtr dacl, IntPtr sacl, out IntPtr descriptor);
    [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)] internal static extern bool ConvertSecurityDescriptorToStringSecurityDescriptorW(IntPtr descriptor, uint revision, uint what, out IntPtr sddl, out uint length);
    [DllImport("kernel32.dll")] internal static extern IntPtr OpenThread(uint access, bool inherit, int id);
    [DllImport("kernel32.dll")] internal static extern IntPtr OpenProcess(uint access, bool inherit, int id);
    [DllImport("kernel32.dll")] internal static extern IntPtr LocalFree(IntPtr p);
    [DllImport("kernel32.dll")] internal static extern IntPtr GetCurrentProcess();

    // ---------- starting programs ----------

    [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    internal static extern bool CreateProcessAsUserW(SafeAccessTokenHandle token, string? app, System.Text.StringBuilder line, IntPtr processSecurity, IntPtr threadSecurity, bool inherit, uint flags, IntPtr environment, string? folder, ref STARTUPINFOEX start, out PROCESS_INFORMATION made);
    [DllImport("kernel32.dll", SetLastError = true)] internal static extern bool InitializeProcThreadAttributeList(IntPtr list, int count, int flags, ref IntPtr size);
    [DllImport("kernel32.dll", SetLastError = true)] internal static extern bool UpdateProcThreadAttribute(IntPtr list, uint flags, IntPtr what, IntPtr value, IntPtr size, IntPtr before, IntPtr returned);
    [DllImport("kernel32.dll")] internal static extern void DeleteProcThreadAttributeList(IntPtr list);
    [DllImport("kernel32.dll", SetLastError = true)] internal static extern bool CreatePipe(out SafeFileHandle read, out SafeFileHandle write, ref SECURITY_ATTRIBUTES how, int size);
    [DllImport("kernel32.dll", SetLastError = true)] internal static extern bool SetHandleInformation(SafeHandle h, uint mask, uint flags);
    [DllImport("kernel32.dll", SetLastError = true)] internal static extern uint ResumeThread(IntPtr thread);
    [DllImport("kernel32.dll", SetLastError = true)] internal static extern uint WaitForSingleObject(IntPtr h, uint ms);
    [DllImport("kernel32.dll", SetLastError = true)] internal static extern bool GetExitCodeProcess(IntPtr process, out int code);
    [DllImport("kernel32.dll", SetLastError = true)] internal static extern bool TerminateProcess(IntPtr process, int code);
    [DllImport("kernel32.dll", SetLastError = true)] internal static extern bool CloseHandle(IntPtr h);
    [DllImport("kernel32.dll")] internal static extern int CreatePseudoConsole(COORD size, SafeFileHandle input, SafeFileHandle output, uint flags, out IntPtr console);
    [DllImport("kernel32.dll")] internal static extern int ResizePseudoConsole(IntPtr console, COORD size);
    [DllImport("kernel32.dll")] internal static extern void ClosePseudoConsole(IntPtr console);

    [StructLayout(LayoutKind.Sequential)] internal struct COORD { public short X, Y; }
    [StructLayout(LayoutKind.Sequential)] internal struct SECURITY_ATTRIBUTES { public int Length; public IntPtr Descriptor; public int Inherit; }
    [StructLayout(LayoutKind.Sequential)] internal struct PROCESS_INFORMATION { public IntPtr Process, Thread; public int ProcessId, ThreadId; }
    [StructLayout(LayoutKind.Sequential)] internal struct STARTUPINFO { public int Size; public IntPtr Reserved, Desktop, Title; public int X, Y, W, H, Xc, Yc, Fill, Flags; public short Show, Cb2; public IntPtr Reserved2, In, Out, Err; }
    [StructLayout(LayoutKind.Sequential)] internal struct STARTUPINFOEX { public STARTUPINFO Info; public IntPtr Attributes; }

    // ---------- jobs: all that a program starts, held together ----------

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] internal static extern IntPtr CreateJobObjectW(IntPtr security, string? name);
    [DllImport("kernel32.dll", SetLastError = true)] internal static extern bool SetInformationJobObject(IntPtr job, int what, IntPtr from, int size);
    [DllImport("kernel32.dll", SetLastError = true)] internal static extern bool QueryInformationJobObject(IntPtr job, int what, IntPtr to, int size, out int needed);
    [DllImport("kernel32.dll", SetLastError = true)] internal static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
    [DllImport("kernel32.dll", SetLastError = true)] internal static extern bool TerminateJobObject(IntPtr job, int code);
    [StructLayout(LayoutKind.Sequential)] internal struct JOB_LIMITS { public long ProcessTime, JobTime; public uint Flags; public UIntPtr Min, Max; public uint Active; public UIntPtr Affinity; public uint Priority, Scheduling; public ulong R, W, O, Rb, Wb, Ob; public UIntPtr ProcessMemory, JobMemory, PeakProcess, PeakJob; }

    // ---------- windows ----------

    internal delegate bool EnumWindow(IntPtr hwnd, IntPtr l);
    [DllImport("user32.dll")] internal static extern bool EnumWindows(EnumWindow each, IntPtr l);
    [DllImport("user32.dll")] internal static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll")] internal static extern bool IsIconic(IntPtr hwnd);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] internal static extern int GetWindowTextW(IntPtr hwnd, System.Text.StringBuilder to, int max);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] internal static extern int GetClassNameW(IntPtr hwnd, System.Text.StringBuilder to, int max);
    [DllImport("user32.dll")] internal static extern int GetWindowThreadProcessId(IntPtr hwnd, out int process);
    [DllImport("user32.dll")] internal static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] internal static extern bool SetForegroundWindow(IntPtr hwnd);
    [DllImport("user32.dll")] internal static extern bool ShowWindow(IntPtr hwnd, int how);
    [DllImport("user32.dll")] internal static extern bool GetWindowRect(IntPtr hwnd, out RECT r);
    [DllImport("user32.dll")] internal static extern IntPtr GetAncestor(IntPtr hwnd, uint which);
    [DllImport("user32.dll")] internal static extern IntPtr WindowFromPoint(POINT p);
    [DllImport("user32.dll", SetLastError = true)] internal static extern bool PostMessageW(IntPtr hwnd, uint msg, IntPtr w, IntPtr l);
    [DllImport("user32.dll")] internal static extern int GetWindowLongW(IntPtr hwnd, int index);
    [DllImport("user32.dll")] internal static extern bool AttachThreadInput(int a, int b, bool on);
    [DllImport("kernel32.dll")] internal static extern int GetCurrentThreadId();
    [DllImport("dwmapi.dll")] internal static extern int DwmGetWindowAttribute(IntPtr hwnd, int what, out int value, int size);
    [DllImport("dwmapi.dll")] internal static extern int DwmGetWindowAttribute(IntPtr hwnd, int what, out RECT value, int size);
    [StructLayout(LayoutKind.Sequential)] internal struct RECT { public int L, T, R, B; public readonly int W => R - L; public readonly int H => B - T; }
    [StructLayout(LayoutKind.Sequential)] internal struct POINT { public int X, Y; }

    [DllImport("user32.dll", SetLastError = true)] internal static extern uint SendInput(uint n, INPUT[] all, int size);
    [StructLayout(LayoutKind.Sequential)] internal struct INPUT { public uint Type; public INPUTUNION U; }
    [StructLayout(LayoutKind.Explicit)] internal struct INPUTUNION { [FieldOffset(0)] public MOUSEINPUT Mouse; [FieldOffset(0)] public KEYBDINPUT Key; }
    [StructLayout(LayoutKind.Sequential)] internal struct MOUSEINPUT { public int X, Y; public uint Data, Flags, Time; public UIntPtr Extra; }
    [StructLayout(LayoutKind.Sequential)] internal struct KEYBDINPUT { public ushort Key, Scan; public uint Flags, Time; public UIntPtr Extra; }

    // ---------- the screen ----------

    internal delegate bool EnumMonitor(IntPtr monitor, IntPtr dc, ref RECT r, IntPtr l);
    [DllImport("user32.dll")] internal static extern bool EnumDisplayMonitors(IntPtr dc, IntPtr clip, EnumMonitor each, IntPtr l);
    [DllImport("user32.dll")] internal static extern IntPtr GetDC(IntPtr hwnd);
    [DllImport("user32.dll")] internal static extern int ReleaseDC(IntPtr hwnd, IntPtr dc);
    [DllImport("gdi32.dll")] internal static extern IntPtr CreateCompatibleDC(IntPtr dc);
    [DllImport("gdi32.dll")] internal static extern bool DeleteDC(IntPtr dc);
    [DllImport("gdi32.dll")] internal static extern IntPtr CreateCompatibleBitmap(IntPtr dc, int w, int h);
    [DllImport("gdi32.dll")] internal static extern IntPtr SelectObject(IntPtr dc, IntPtr o);
    [DllImport("gdi32.dll")] internal static extern bool DeleteObject(IntPtr o);
    [DllImport("gdi32.dll", SetLastError = true)] internal static extern bool BitBlt(IntPtr to, int x, int y, int w, int h, IntPtr from, int fx, int fy, uint how);
    [DllImport("user32.dll")] internal static extern bool PrintWindow(IntPtr hwnd, IntPtr dc, uint flags);

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] internal struct MONITORINFO { public int Size; public RECT Monitor, Work; public uint Flags; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string Device; }
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] internal static extern bool GetMonitorInfoW(IntPtr monitor, ref MONITORINFO info);
    /// <summary>The screen most of that is on; <paramref name="how"/> 2: the nearest when it is on none.</summary>
    [DllImport("user32.dll")] internal static extern IntPtr MonitorFromRect(ref RECT r, uint how);
    [StructLayout(LayoutKind.Sequential)] internal struct BITMAPINFO { public int Size, Width, Height; public short Planes, Bits; public uint Compression, Bytes; public int X, Y; public uint Used, Important, Colour; }
    [DllImport("gdi32.dll")] internal static extern IntPtr CreateDIBSection(IntPtr dc, ref BITMAPINFO info, uint use, out IntPtr bits, IntPtr section, uint offset);
    [DllImport("gdi32.dll")] internal static extern int SetStretchBltMode(IntPtr dc, int mode);
    [DllImport("gdi32.dll")] internal static extern bool SetBrushOrgEx(IntPtr dc, int x, int y, IntPtr was);
    [DllImport("gdi32.dll", SetLastError = true)] internal static extern bool StretchBlt(IntPtr to, int x, int y, int w, int h, IntPtr from, int fx, int fy, int fw, int fh, uint how);
    [DllImport("gdi32.dll")] internal static extern bool GdiFlush();
    [StructLayout(LayoutKind.Sequential)] internal struct CURSORINFO { public int Size, Flags; public IntPtr Cursor; public POINT At; }
    [DllImport("user32.dll")] internal static extern bool GetCursorInfo(ref CURSORINFO info);
    [StructLayout(LayoutKind.Sequential)] internal struct ICONINFO { public int Icon, X, Y; public IntPtr Mask, Colour; }
    [DllImport("user32.dll")] internal static extern bool GetIconInfo(IntPtr icon, out ICONINFO info);
    [DllImport("user32.dll")] internal static extern bool DrawIconEx(IntPtr dc, int x, int y, IntPtr icon, int w, int h, uint step, IntPtr brush, uint flags);
    [DllImport("user32.dll")] internal static extern bool SetWindowDisplayAffinity(IntPtr hwnd, uint affinity);

    [StructLayout(LayoutKind.Sequential)] internal struct LASTINPUT { public int Size; public uint Time; }
    [DllImport("user32.dll")] internal static extern bool GetLastInputInfo(ref LASTINPUT i);
    [DllImport("kernel32.dll")] internal static extern uint GetTickCount();
    [DllImport("kernel32.dll")] internal static extern bool GetSystemPowerStatus(out POWER p);
    [StructLayout(LayoutKind.Sequential)] internal struct POWER { public byte Ac, Flag, Percent, Saver; public int Life, Full; }

    internal static Exception Failed(string what) => new Core.Computer.PcException($"{what}: {new Win32Exception(Marshal.GetLastWin32Error()).Message.TrimEnd('.')}.");
}
