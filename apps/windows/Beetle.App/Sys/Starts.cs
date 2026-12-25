using System.Runtime.InteropServices;
using System.Text;
using Beetle.Core.Computer;
using Microsoft.Win32.SafeHandles;

namespace Beetle.App.Sys;

/// <summary>
/// A command or a terminal of a silicon's, started with less than the person's own rights (<see cref="Fence"/>)
/// and held with everything it starts in turn: ending it ends all of it, and so does Beetle's own end.
/// </summary>
internal sealed class Running : IRunning
{
    private readonly object _lock = new();
    private IntPtr _job, _process, _console;
    private int _id;
    private FileStream? _in;
    private bool _over;

    /// <summary>Where a program kept to folders may put its passing files: the one other place it can write.</summary>
    internal static string Passing => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "AppData", "LocalLow", "Beetle", "jobs");

    internal static Running Start(Launch l, Action<string> output, Action<int> ended)
    {
        if (Elevation.On) throw new PcException("Beetle was started as administrator, so it runs nothing for anyone.");
        if (Fence.Broken is { } why) throw new PcException($"Beetle could not close its own files to other programs, so it runs none: {why}");
        var low = l.Confine is { Count: > 0 };
        var env = new Dictionary<string, string>(l.Environment, StringComparer.OrdinalIgnoreCase);
        string? script = null;
        if (low)
        {
            // Linux runs beside Windows, where these limits do not hold.
            if (Path.GetFileNameWithoutExtension(l.Shell).Equals("wsl", StringComparison.OrdinalIgnoreCase)) throw new PcException("Linux (WSL) cannot be kept to the picked folders. Use PowerShell.");
            Fence.Open(l.Confine!);
            Fence.CloseLogins();
            // Under LocalLow everything has the low mark from the start.
            Directory.CreateDirectory(Passing);
            env["TEMP"] = env["TMP"] = Passing;
            env["npm_config_cache"] = Path.Combine(Passing, "npm");
            env["PIP_CACHE_DIR"] = Path.Combine(Passing, "pip");
            // Windows' PowerShell keeps a list of what every module holds, and takes half a minute to make one. It can read the
            // person's; where there is none yet, a list of its own is one it can write.
            if (!File.Exists(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Microsoft", "Windows", "PowerShell", "ModuleAnalysisCache"))) env["PSModuleAnalysisCachePath"] = Path.Combine(Passing, "modules");
        }
        var r = new Running();
        var line = Line(l, low ? Passing : Path.GetTempPath(), ref script);
        try { r.Begin(l, low, line, env, output, code => { Forget(script); ended(code); }); }
        catch { r.Free(); Forget(script); throw; }
        return r;
    }

    private static void Forget(string? file) { try { if (file is not null) File.Delete(file); } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { } }

    /// <summary>One argument, as Windows programs take their line apart.</summary>
    internal static string Quote(string a)
    {
        var b = new StringBuilder("\"");
        for (var i = 0; i < a.Length; i++)
        {
            var n = 0;
            while (i < a.Length && a[i] == '\\') { n++; i++; }
            if (i == a.Length) { b.Append('\\', n * 2); break; }
            if (a[i] == '"') b.Append('\\', n * 2 + 1).Append('"'); else b.Append('\\', n).Append(a[i]);
        }
        return b.Append('"').ToString();
    }

    // The usual commands are named first: where PowerShell was never used, it would look for them in every module there is, for half a minute.
    private const string Usual = "Import-Module Microsoft.PowerShell.Management,Microsoft.PowerShell.Utility";

    private static string Line(Launch l, string temp, ref string? script)
    {
        var shell = Path.GetFileNameWithoutExtension(l.Shell).ToLowerInvariant();
        var exe = Quote(l.Shell);
        if (l.Command is not { } c) return shell is "pwsh" or "powershell" ? exe + " -NoLogo -NoExit -Command " + Quote(Usual) : exe;
        switch (shell)
        {
            case "cmd": return $"{exe} /d /s /c \"chcp 65001>nul & {c}\"";
            case "wsl": return $"{exe} -e bash -lc {Quote(c)}";
            default:
                // Its words are read as UTF-8, and its own end is the command's end, as in a terminal.
                var whole = "$OutputEncoding=[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);$ProgressPreference='SilentlyContinue';" + Usual + "\n" + c + "\nif($?){exit 0}elseif($LASTEXITCODE){exit $LASTEXITCODE}else{exit 1}";
                const string how = " -NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass ";
                if (whole.Length < 20_000) return exe + how + "-Command " + Quote(whole);
                // Longer than a line may be.
                script = Path.Combine(temp, $"beetle-{Guid.NewGuid():N}.ps1");
                File.WriteAllText(script, whole, new UTF8Encoding(true));
                return exe + how + "-File " + Quote(script);
        }
    }

    private unsafe void Begin(Launch l, bool low, string line, Dictionary<string, string> env, Action<string> output, Action<int> ended)
    {
        _job = Win.CreateJobObjectW(0, null);
        if (_job == 0) throw Win.Failed("Windows did not hold the command");
        // All of it ends with this handle: nobody else has one, so it ends with Beetle too.
        var limits = new Win.JOB_LIMITS { Flags = 0x2000 | 0x400 };
        if (!Win.SetInformationJobObject(_job, 9, (IntPtr)(&limits), sizeof(Win.JOB_LIMITS))) throw Win.Failed("Windows did not hold the command");
        // It cannot press, type or read in a window that is not its own, nor go to another desktop. What is kept to folders starts
        // without a tap, so it does not read the clipboard either: that is a part of its own.
        if (!l.Reaches) { var ui = 0x1 | 0x40 | (low ? 0x2 : 0); if (!Win.SetInformationJobObject(_job, 4, (IntPtr)(&ui), 4)) throw Win.Failed("Windows did not hold the command"); }

        using var token = Fence.Token(low);
        var inherit = new Win.SECURITY_ATTRIBUTES { Length = sizeof(Win.SECURITY_ATTRIBUTES), Inherit = l.Terminal ? 0 : 1 };
        if (!Win.CreatePipe(out var childIn, out var write, ref inherit, 0) || !Win.CreatePipe(out var read, out var childOut, ref inherit, 1 << 16)) throw Win.Failed("Windows gave no pipe");
        var list = IntPtr.Zero;
        var block = Marshal.StringToHGlobalUni(string.Concat(env.OrderBy(e => e.Key, StringComparer.OrdinalIgnoreCase).Select(e => $"{e.Key}={e.Value}\0")) + "\0");
        try
        {
            var start = new Win.STARTUPINFOEX { Info = { Size = sizeof(Win.STARTUPINFOEX), Flags = 0x100 } };
            var size = IntPtr.Zero;
            Win.InitializeProcThreadAttributeList(0, 1, 0, ref size);
            list = Marshal.AllocHGlobal(size);
            if (!Win.InitializeProcThreadAttributeList(list, 1, 0, ref size)) throw Win.Failed("Windows did not start it");
            var handles = stackalloc IntPtr[2];
            if (l.Terminal)
            {
                var made = Win.CreatePseudoConsole(new() { X = (short)l.Cols, Y = (short)l.Rows }, childIn, childOut, 0, out _console);
                if (made != 0) throw new PcException($"Windows opened no terminal (0x{made:X8}).");
                if (!Win.UpdateProcThreadAttribute(list, 0, 0x20016, _console, IntPtr.Size, 0, 0)) throw Win.Failed("Windows opened no terminal");
            }
            else
            {
                Win.SetHandleInformation(write, 1, 0);
                Win.SetHandleInformation(read, 1, 0);
                (handles[0], handles[1]) = (childIn.DangerousGetHandle(), childOut.DangerousGetHandle());
                (start.Info.In, start.Info.Out, start.Info.Err) = (handles[0], handles[1], handles[1]);
                // These two and nothing else of Beetle's go along.
                if (!Win.UpdateProcThreadAttribute(list, 0, 0x20002, (IntPtr)handles, IntPtr.Size * 2, 0, 0)) throw Win.Failed("Windows did not start it");
            }
            start.Attributes = list;
            // Suspended (4), so that it is held before it does anything; its own environment (0x400); no window of its own.
            var flags = 0x4u | 0x400 | 0x80000 | (l.Terminal ? 0 : 0x08000000u);
            if (!Win.CreateProcessAsUserW(token, null, new StringBuilder(line), 0, 0, !l.Terminal, flags, block, l.Cwd, ref start, out var p)) throw Win.Failed("It did not start");
            (_process, _id) = (p.Process, p.ProcessId);
            if (!Win.AssignProcessToJobObject(_job, _process)) { var e = Win.Failed("Windows did not hold the command"); Win.TerminateProcess(_process, 1); Win.CloseHandle(p.Thread); throw e; }
            Win.ResumeThread(p.Thread);
            Win.CloseHandle(p.Thread);
        }
        catch { write.Dispose(); read.Dispose(); throw; }
        finally
        {
            if (list != 0) { Win.DeleteProcThreadAttributeList(list); Marshal.FreeHGlobal(list); }
            Marshal.FreeHGlobal(block);
            childIn.Dispose();
            childOut.Dispose();
        }

        _in = new FileStream(write, FileAccess.Write, 1);
        if (!l.Terminal) Task.Run(() => { try { if (l.Stdin is { } s) _in.Write(Encoding.UTF8.GetBytes(s)); _in.Dispose(); } catch (IOException) { } });
        var reading = new Thread(() =>
        {
            using var from = new FileStream(read, FileAccess.Read, 1);
            var text = new TextIn();
            var b = new byte[16 << 10];
            try { for (int n; (n = from.Read(b)) > 0;) { var t = text.Take(b.AsSpan(0, n)); if (t.Length > 0) output(t); } } catch (IOException) { }
        }) { IsBackground = true, Name = "reads" };
        reading.Start();
        new Thread(() =>
        {
            Win.WaitForSingleObject(_process, uint.MaxValue);
            Win.GetExitCodeProcess(_process, out var code);
            // What it left running ends with it: a silicon that wants something to stay opens a terminal.
            Win.TerminateJobObject(_job, 1);
            IntPtr console;
            lock (_lock) { _over = true; console = _console; _console = 0; }
            if (console != 0) Win.ClosePseudoConsole(console);
            reading.Join(5000);
            Free();
            ended(code);
        }) { IsBackground = true, Name = "waits" }.Start();
    }

    private void Free()
    {
        lock (_lock)
        {
            _over = true;
            if (_console != 0) { Win.ClosePseudoConsole(_console); _console = 0; }
            if (_process != 0) { Win.CloseHandle(_process); _process = 0; }
            if (_job != 0) { Win.CloseHandle(_job); _job = 0; }
        }
        try { _in?.Dispose(); } catch (IOException) { }
    }

    public void Write(string text)
    {
        var b = Encoding.UTF8.GetBytes(text);
        lock (_lock) { if (_over || _in is null) return; }
        try { _in.Write(b); _in.Flush(); } catch (Exception e) when (e is IOException or ObjectDisposedException) { }
    }

    public void Resize(int cols, int rows) { lock (_lock) if (_console != 0) Win.ResizePseudoConsole(_console, new() { X = (short)cols, Y = (short)rows }); }

    public void Kill() { lock (_lock) if (_job != 0) Win.TerminateJobObject(_job, 1); }

    public string? Program()
    {
        var ids = new List<int>();
        lock (_lock)
        {
            if (_job == 0) return null;
            var size = 8 + 512 * IntPtr.Size;
            var p = Marshal.AllocHGlobal(size);
            try { if (!Win.QueryInformationJobObject(_job, 3, p, size, out _)) return null; var n = Marshal.ReadInt32(p, 4); for (var i = 0; i < n; i++) ids.Add((int)Marshal.ReadIntPtr(p, 8 + i * IntPtr.Size)); }
            finally { Marshal.FreeHGlobal(p); }
        }
        (string Name, DateTime At)? newest = null;
        foreach (var id in ids.Where(i => i != _id))
            try { using var q = System.Diagnostics.Process.GetProcessById(id); if (!q.ProcessName.Equals("conhost", StringComparison.OrdinalIgnoreCase) && (newest is null || q.StartTime > newest.Value.At)) newest = (q.ProcessName, q.StartTime); }
            catch (Exception e) when (e is ArgumentException or InvalidOperationException or System.ComponentModel.Win32Exception) { }
        return newest?.Name;
    }
}
