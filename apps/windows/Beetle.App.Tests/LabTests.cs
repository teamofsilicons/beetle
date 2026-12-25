using System.ComponentModel;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Text;
using Microsoft.Win32.SafeHandles;

namespace Beetle.App.Tests;

/// <summary>For a while only: what Windows does with programs whose rights were cut down in one way or another. It proves nothing and says what it saw.</summary>
public class LabTests
{
    private static readonly string? To = Environment.GetEnvironmentVariable("BEETLE_LAB");
    // As it goes, so that what it saw is there even when it is stopped.
    private static void Say(string s) { File.AppendAllText(To!, s + "\n"); }
    private static SecurityIdentifier Sid(string s) => new(s);

    private static SafeAccessTokenHandle Token(uint flags, IEnumerable<SecurityIdentifier> off, IEnumerable<SecurityIdentifier> only, string? level)
    {
        if (!Win.OpenProcessToken(Win.GetCurrentProcess(), 2 | 1 | 8 | 0x80, out var mine)) throw new Win32Exception();
        var pins = new List<GCHandle>();
        Win.SID_AND_ATTRIBUTES N(SecurityIdentifier s) { var b = new byte[s.BinaryLength]; s.GetBinaryForm(b, 0); var h = GCHandle.Alloc(b, GCHandleType.Pinned); pins.Add(h); return new() { Sid = h.AddrOfPinnedObject() }; }
        var (o, r) = (off.Select(N).ToArray(), only.Select(N).ToArray());
        if (!Win.CreateRestrictedToken(mine, flags, o.Length, o, 0, 0, r.Length, r, out var made)) throw new Win32Exception();
        if (level is not null)
        {
            var l = N(Sid(level));
            l.Attributes = 0x20;
            var at = Marshal.AllocHGlobal(Marshal.SizeOf<Win.SID_AND_ATTRIBUTES>());
            Marshal.StructureToPtr(l, at, false);
            if (!Win.SetTokenInformation(made, 25, at, Marshal.SizeOf<Win.SID_AND_ATTRIBUTES>() + Sid(level).BinaryLength)) throw new Win32Exception();
        }
        var acl = new RawAcl(2, 2);
        using var me = WindowsIdentity.GetCurrent();
        acl.InsertAce(0, new CommonAce(AceFlags.None, AceQualifier.AccessAllowed, 0x10000000, me.User!, false, null));
        acl.InsertAce(1, new CommonAce(AceFlags.None, AceQualifier.AccessAllowed, 0x10000000, Sid("S-1-5-18"), false, null));
        var raw = new byte[acl.BinaryLength];
        acl.GetBinaryForm(raw, 0);
        var acls = GCHandle.Alloc(raw, GCHandleType.Pinned);
        var to = Marshal.AllocHGlobal(IntPtr.Size);
        Marshal.WriteIntPtr(to, acls.AddrOfPinnedObject());
        if (!Win.SetTokenInformation(made, 6, to, IntPtr.Size)) throw new Win32Exception();
        acls.Free();
        foreach (var p in pins) p.Free();
        return made;
    }

    private static (string Out, int Code, double Seconds) Run(SafeAccessTokenHandle token, string line, Dictionary<string, string>? env = null)
    {
        var all = Environment.GetEnvironmentVariables().Cast<System.Collections.DictionaryEntry>().ToDictionary(e => (string)e.Key, e => (string?)e.Value ?? "", StringComparer.OrdinalIgnoreCase);
        foreach (var (k, v) in env ?? []) if (v.Length == 0) all.Remove(k); else all[k] = v;
        var block = Marshal.StringToHGlobalUni(string.Concat(all.OrderBy(e => e.Key, StringComparer.OrdinalIgnoreCase).Select(e => $"{e.Key}={e.Value}\0")) + "\0");
        var inherit = new Win.SECURITY_ATTRIBUTES { Length = Marshal.SizeOf<Win.SECURITY_ATTRIBUTES>(), Inherit = 1 };
        Win.CreatePipe(out var read, out var write, ref inherit, 1 << 16);
        Win.SetHandleInformation(read, 1, 0);
        var start = new Win.STARTUPINFOEX { Info = { Size = Marshal.SizeOf<Win.STARTUPINFO>(), Flags = 0x100, Out = write.DangerousGetHandle(), Err = write.DangerousGetHandle() } };
        var w = Stopwatch.StartNew();
        if (!Win.CreateProcessAsUserW(token, null, new StringBuilder(line), 0, 0, true, 0x400 | 0x08000000, block, Pc.One.Room, ref start, out var p)) { var e = new Win32Exception().Message; write.Dispose(); return ("did not start: " + e, -1, 0); }
        write.Dispose();
        var text = Task.Run(() => { try { using var s = new StreamReader(new FileStream(read, FileAccess.Read, 1)); return s.ReadToEnd(); } catch (IOException) { return ""; } });
        if (Win.WaitForSingleObject(p.Process, 90_000) != 0) Win.TerminateProcess(p.Process, 99);
        Win.GetExitCodeProcess(p.Process, out var code);
        var took = w.Elapsed.TotalSeconds;
        return (text.Wait(5000) ? text.Result : "", code, took);
    }
    private static string Short(string s) => string.Join(" / ", s.Split('\n', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries).Take(6)) is var t && t.Length > 420 ? t[..420] : string.Join(" / ", s.Split('\n', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries).Take(6));

    [Fact]
    public void What_Windows_does()
    {
        if (To is null) return;
        using var me = WindowsIdentity.GetCurrent();
        var user = me.User!;
        const string medium = "S-1-16-8192", low = "S-1-16-4096";
        var admin = Sid("S-1-5-32-544");
        var (organization, local) = (Sid("S-1-5-15"), Sid("S-1-2-0"));
        var groups = me.Groups!.Cast<SecurityIdentifier>().Where(g => !g.Equals(admin)).ToList();
        Say("groups " + string.Join(' ', groups.Select(g => { string n; try { n = g.Translate(typeof(NTAccount)).Value; } catch (IdentityNotMappedException) { n = "?"; } return $"{g}={n};"; })));
        var limits = groups.Append(user).Append(Sid("S-1-5-12")).Distinct().ToList();
        var logon = groups.Where(g => g.Value.StartsWith("S-1-5-5-")).ToList();
        var kinds = new Dictionary<string, Func<SafeAccessTokenHandle>>
        {
            ["as it is"] = () => Token(0, [], [], null),
            ["fence medium"] = () => Fence.Token(false),
            ["fence low"] = () => Fence.Token(true),
            ["limits, no mark"] = () => Token(1 | 4, [admin], limits, medium),
            ["limits only, privileges kept"] = () => Token(0, [], limits, null),
            ["limits + system + admin sids"] = () => Token(1 | 4, [admin], limits.Append(Sid("S-1-5-18")).Append(admin), medium),
            ["write restricted"] = () => Token(1 | 4 | 8, [admin], limits.Append(Fence.Mark), medium),
            ["groups off"] = () => Token(1 | 4, [admin, organization, local], [], medium),
            ["groups off, low"] = () => Token(1 | 4, [admin, organization, local], [], low),
        };
        var ps = $"\"{Environment.SystemDirectory}\\WindowsPowerShell\\v1.0\\powershell.exe\" -NoLogo -NoProfile -NonInteractive -Command ";
        foreach (var (name, make) in kinds)
        {
            try
            {
                using var t = make();
                var a = Run(t, "curl.exe -sS -o NUL -w \"%{http_code}\" https://github.com");
                Say($"[{name}] curl: {a.Code} {Short(a.Out)} {a.Seconds:0.0}s");
                var b = Run(t, ps + "\"[Net.ServicePointManager]::SecurityProtocol='Tls12'; try { (Invoke-WebRequest https://github.com -UseBasicParsing).StatusCode } catch { $e=$_.Exception; while ($e) { $e.GetType().Name + ': ' + $e.Message + ' ' + $e.NativeErrorCode; $e=$e.InnerException } }\"");
                Say($"[{name}] powershell: {b.Code} {Short(b.Out)} {b.Seconds:0.0}s");
            }
            catch (Exception e) { Say($"[{name}] {e.GetType().Name}: {e.Message}"); }
        }
        var events = Process.Start(new ProcessStartInfo("wevtutil", "qe System /q:\"*[System[Provider[@Name='Schannel']]]\" /c:12 /rd:true /f:text") { RedirectStandardOutput = true, RedirectStandardError = true, UseShellExecute = false })!;
        Say("events " + string.Join(" | ", events.StandardOutput.ReadToEnd().Split('\n').Select(l => l.Trim()).Where(l => l.Contains("fatal") || l.Contains("error") || l.StartsWith("Event ID")).Take(24)));

        // Why a command kept to folders takes so long to start.
        using (var l = Fence.Token(true))
        using (var m = Fence.Token(false))
        using (var plain = Token(1 | 4, [admin, organization, local], [], low))
        {
            var passing = Directory.CreateDirectory(Running.Passing).FullName;
            var empty = Path.Combine(passing, "none-" + Guid.NewGuid().ToString("N")[..6]);
            foreach (var (name, t, line, env) in new (string, SafeAccessTokenHandle, string, Dictionary<string, string>)[]
            {
                ("low, cmd", l, "cmd /d /c echo hi", []),
                ("low, only .NET", l, ps + "\"[Console]::Write('hi')\"", []),
                ("low, a command, usual list of modules", l, ps + "\"Get-Item . | Out-Null; 'hi'\"", []),
                ("low, again", l, ps + "\"Get-Item . | Out-Null; 'hi'\"", []),
                ("low, own empty list of modules", l, ps + "\"Get-Item . | Out-Null; 'hi'\"", new() { ["PSModuleAnalysisCachePath"] = empty }),
                ("low, own empty list, modules named first", l, ps + "\"Import-Module Microsoft.PowerShell.Management,Microsoft.PowerShell.Utility; Get-Item . | Out-Null; 'hi'\"", new() { ["PSModuleAnalysisCachePath"] = empty }),
                ("medium, own empty list of modules", m, ps + "\"Get-Item . | Out-Null; 'hi'\"", new() { ["PSModuleAnalysisCachePath"] = empty }),
                ("medium, usual list", m, ps + "\"Get-Item . | Out-Null; 'hi'\"", []),
                ("low without limits, usual list", plain, ps + "\"Get-Item . | Out-Null; 'hi'\"", []),
                ("low without limits, own empty list", plain, ps + "\"Get-Item . | Out-Null; 'hi'\"", new() { ["PSModuleAnalysisCachePath"] = empty }),
            })
            { var r = Run(t, line, env); Say($"[{name}] {r.Code} {Short(r.Out)} {r.Seconds:0.0}s"); }
            Say("modules " + string.Join(' ', (Environment.GetEnvironmentVariable("PSModulePath") ?? "").Split(';').Select(d => { try { return $"{d}: {Directory.GetDirectories(d).Length}"; } catch (Exception e) when (e is IOException or UnauthorizedAccessException or ArgumentException) { return d + ": -"; } })));
        }

        // Whether a folder open to one group only is closed to a program that has that group switched off.
        var room = Directory.CreateDirectory(Path.Combine(Pc.One.Room, "lab"));
        var s = new DirectorySecurity();
        s.SetAccessRuleProtection(true, false);
        const InheritanceFlags every = InheritanceFlags.ContainerInherit | InheritanceFlags.ObjectInherit;
        s.AddAccessRule(new FileSystemAccessRule(organization, FileSystemRights.FullControl, every, PropagationFlags.None, AccessControlType.Allow));
        s.AddAccessRule(new FileSystemAccessRule(Sid("S-1-5-18"), FileSystemRights.FullControl, every, PropagationFlags.None, AccessControlType.Allow));
        s.AddAccessRule(new FileSystemAccessRule(Sid("S-1-3-4"), FileSystemRights.ReadPermissions, every, PropagationFlags.None, AccessControlType.Allow));
        room.SetAccessControl(s);
        var secret = Path.Combine(room.FullName, "secret.txt");
        try
        {
            File.WriteAllText(secret, "the sign-in");
            Say("ours: " + File.ReadAllText(secret));
            foreach (var level in new[] { medium, low })
            {
                using var t = Token(1 | 4, [admin, organization, local], [], level);
                foreach (var c in new[] { $"cmd /d /c type \"{secret}\"", $"cmd /d /c echo x> \"{secret}\"", $"cmd /d /c dir \"{room.FullName}\"", $"icacls \"{room.FullName}\" /grant {user.Translate(typeof(NTAccount)).Value}:F", $"takeown /f \"{room.FullName}\"", $"cmd /d /c del \"{secret}\"", $"cmd /d /c rename \"{room.FullName}\" other" })
                { var r = Run(t, c); Say($"[group {level}] {c[..Math.Min(26, c.Length)]}: {r.Code} {Short(r.Out)}"); }
            }
            Say("still ours: " + File.ReadAllText(secret));
        }
        catch (Exception e) { Say($"group: {e.GetType().Name}: {e.Message}"); }
    }
}
