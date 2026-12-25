using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Principal;
using Beetle.Core.Computer;
using Microsoft.Win32.SafeHandles;

namespace Beetle.App.Sys;

/// <summary>
/// What keeps a silicon's programs away from Beetle's own things. Every program Beetle starts for one
/// carries a mark (a SID only used here) that Windows checks beside the person's own rights: whatever is
/// closed to the mark is closed to the program, though the person themself may open it.
/// Beetle's folder, its program and its own process are closed to it.
/// </summary>
public static class Fence
{
    /// <summary>Of no account and no group: it only ever says "a silicon's program".</summary>
    internal static readonly SecurityIdentifier Mark = new("S-1-9-3125842019-1874460215-2968301477-1402719836");
    /// <summary>Carried too by programs kept to folders, which start without a tap: saved logins are closed to it.</summary>
    internal static readonly SecurityIdentifier Unasked = new("S-1-9-3125842019-1874460215-2968301477-1402719837");
    private static readonly SecurityIdentifier OwnerRights = new("S-1-3-4");
    private const int File_ = 1, Kernel = 6;
    private const uint Dacl = 4, Label = 0x10;

    /// <summary>Said on the page when Windows did not let Beetle close something: then nothing runs.</summary>
    public static string? Broken { get; private set; }

    public static void Close(Places places)
    {
        try
        {
            CloseFolder(places.Root, FileSystemRights.FullControl);
            // Beside it, as Windows' web view keeps parts of itself at lower levels, which the label below shuts out.
            CloseFolder(places.Web, FileSystemRights.FullControl);
            if (LabelOf(places.Root) is not { } l || !l.Contains("NR") || !l.EndsWith(";;;ME)")) LabelIt(places.Root, "S:(ML;OICI;NRNWNX;;;ME)");
            // The program itself: read by all, changed by none of them. Under Program Files Windows sees to it already.
            var own = AppContext.BaseDirectory.TrimEnd('\\');
            if (own.StartsWith(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), StringComparison.OrdinalIgnoreCase))
                CloseFolder(own, FileSystemRights.Write | FileSystemRights.Delete | FileSystemRights.DeleteSubdirectoriesAndFiles | FileSystemRights.ChangePermissions | FileSystemRights.TakeOwnership);
            CloseProcess();
        }
        catch (Exception e) when (e is UnauthorizedAccessException or IOException or SystemException) { Broken = e.Message; }
    }

    private static void CloseFolder(string path, FileSystemRights rights)
    {
        var d = Directory.CreateDirectory(path);
        var s = d.GetAccessControl(AccessControlSections.Access);
        const InheritanceFlags all = InheritanceFlags.ContainerInherit | InheritanceFlags.ObjectInherit;
        var there = s.GetAccessRules(true, false, typeof(SecurityIdentifier)).Cast<FileSystemAccessRule>().ToList();
        if (there.Any(r => r.IdentityReference.Equals(Mark) && r.AccessControlType == AccessControlType.Deny && (r.FileSystemRights & rights) == rights) && there.Any(r => r.IdentityReference.Equals(OwnerRights))) return;
        s.AddAccessRule(new FileSystemAccessRule(Mark, rights, all, PropagationFlags.None, AccessControlType.Deny));
        // An owner may always change who may open a file, unless told otherwise here.
        s.AddAccessRule(new FileSystemAccessRule(OwnerRights, FileSystemRights.ReadPermissions, all, PropagationFlags.None, AccessControlType.Allow));
        d.SetAccessControl(s);
    }

    /// <summary>Its memory holds the sign-in, and its threads could be made to press "Allow".</summary>
    private static unsafe void CloseProcess()
    {
        var me = Win.GetCurrentProcess();
        CloseObject(me);
        // Threads made from now on are closed from the start; those there already, one by one.
        if (!Win.OpenProcessToken(me, 0x8 | 0x80, out var token)) throw new IOException("Windows did not close Beetle to other programs.");
        using (token)
        using (var who = WindowsIdentity.GetCurrent())
        {
            var acl = new RawAcl(2, 4);
            acl.InsertAce(0, new CommonAce(AceFlags.None, AceQualifier.AccessDenied, 0x1FFFFF, Mark, false, null));
            acl.InsertAce(1, new CommonAce(AceFlags.None, AceQualifier.AccessAllowed, 0x20000, OwnerRights, false, null));
            acl.InsertAce(2, new CommonAce(AceFlags.None, AceQualifier.AccessAllowed, 0x10000000, who.User!, false, null));
            acl.InsertAce(3, new CommonAce(AceFlags.None, AceQualifier.AccessAllowed, 0x10000000, new SecurityIdentifier(WellKnownSidType.LocalSystemSid, null), false, null));
            var raw = new byte[acl.BinaryLength];
            acl.GetBinaryForm(raw, 0);
            fixed (byte* a = raw) { var at = (IntPtr)a; if (!Win.SetTokenInformation(token, 6, (IntPtr)(&at), sizeof(IntPtr))) throw new IOException("Windows did not close Beetle to other programs."); }
        }
        foreach (System.Diagnostics.ProcessThread t in System.Diagnostics.Process.GetCurrentProcess().Threads)
        {
            var h = Win.OpenThread(0x60000, false, t.Id);
            if (h == 0) continue;
            try { CloseObject(h); } catch (IOException) { } finally { Win.CloseHandle(h); }
        }
    }

    /// <summary>A program of Windows' own that Beetle has open for it, with a document in its memory. One that is closed already, or gone, stays as it is.</summary>
    internal static void CloseProgram(int id)
    {
        var h = Win.OpenProcess(0x60000, false, id);
        if (h == 0) return;
        try { CloseObject(h); } catch (IOException) { } finally { Win.CloseHandle(h); }
    }

    private static void CloseObject(IntPtr h)
    {
        if (Win.GetSecurityInfo(h, Kernel, Dacl, out _, out _, out var old, out _, out var descriptor) != 0) throw new IOException("Windows did not say who may touch Beetle.");
        try
        {
            var raw = Bytes(old);
            var acl = raw is null ? new RawAcl(2, 4) : new RawAcl(raw, 0);
            var made = new RawAcl(2, acl.Count + 2);
            made.InsertAce(0, new CommonAce(AceFlags.None, AceQualifier.AccessDenied, 0x1FFFFF, Mark, false, null));
            made.InsertAce(1, new CommonAce(AceFlags.None, AceQualifier.AccessAllowed, 0x20000, OwnerRights, false, null));
            foreach (GenericAce a in acl) if (a is not KnownAce k || !k.SecurityIdentifier.Equals(Mark) && !k.SecurityIdentifier.Equals(OwnerRights)) made.InsertAce(made.Count, a);
            var b = new byte[made.BinaryLength];
            made.GetBinaryForm(b, 0);
            var p = Marshal.AllocHGlobal(b.Length);
            try { Marshal.Copy(b, 0, p, b.Length); if (Win.SetSecurityInfo(h, Kernel, Dacl, 0, 0, p, 0) != 0) throw new IOException("Windows did not close Beetle to other programs."); }
            finally { Marshal.FreeHGlobal(p); }
        }
        finally { Win.LocalFree(descriptor); }
    }

    private static byte[]? Bytes(IntPtr acl) { if (acl == 0) return null; var b = new byte[(ushort)Marshal.ReadInt16(acl, 2)]; Marshal.Copy(acl, b, 0, b.Length); return b; }

    // ---------- the folders a silicon was given ----------

    /// <summary>The label a folder has of its own, as Windows writes it: "S:(ML;OICI;NW;;;LW)".</summary>
    internal static string? LabelOf(string path)
    {
        if (Win.GetNamedSecurityInfoW(path, File_, Label, 0, 0, 0, 0, out var d) != 0) return null;
        try
        {
            if (!Win.ConvertSecurityDescriptorToStringSecurityDescriptorW(d, 1, Label, out var s, out _)) return null;
            try { return Marshal.PtrToStringUni(s); } finally { Win.LocalFree(s); }
        }
        finally { Win.LocalFree(d); }
    }

    private static void LabelIt(string path, string sddl)
    {
        if (!Win.ConvertStringSecurityDescriptorToSecurityDescriptorW(sddl, 1, out var d, out _)) throw Win.Failed("Windows did not take a label");
        try
        {
            if (!Win.GetSecurityDescriptorSacl(d, out _, out var sacl, out _)) throw Win.Failed("Windows did not take a label");
            var r = Win.SetNamedSecurityInfoW(path, File_, Label, 0, 0, 0, sacl);
            if (r != 0) throw new PcException($"Windows did not let Beetle open {path} to it: {new System.ComponentModel.Win32Exception((int)r).Message}");
        }
        finally { Win.LocalFree(d); }
    }

    /// <summary>
    /// Programs kept to folders run at Windows' "low" level: they can write nothing on this PC but what is
    /// marked low as well. The folders the person picked are, for as long as a silicon has them. A big one takes a
    /// moment, as Windows marks each file in it.
    /// </summary>
    public static void Open(IEnumerable<string> folders)
    {
        var all = folders.ToList();
        foreach (var f in all) if (!Directory.Exists(f)) throw new PcException($"{f} is not there any more.");
        // One that was cut short is not remembered, and is done again.
        bool Is(string f) => (Kept is not { } k || k["opened"].Strings().Contains(f, StringComparer.OrdinalIgnoreCase)) && LabelOf(f) is { } l && l.Contains("OICI") && l.EndsWith(";;;LW)");
        if (all.All(Is)) return;
        lock (Working)
            foreach (var f in all.Where(f => !Is(f)))
            {
                if (Of.HoldsSecrets(f)) throw new PcException($"{f} holds saved passwords, so it cannot be one of the picked folders. Ask for another.");
                LabelIt(f, "S:(ML;OICI;NW;;;LW)");
                Remember("opened", f);
            }
    }

    private static readonly object Working = new();
    private static void Remember(string list, string folder) { if (Kept is { } k && k[list].Strings() is var had && !had.Contains(folder, StringComparer.OrdinalIgnoreCase)) k[list] = J.Texts([.. had, folder]); }

    /// <summary>Whose saved logins these are. The tests have a person of their own.</summary>
    internal static Folders Of { get; set; } = new(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), []);

    /// <summary>
    /// The browsers' and password managers' own folders, closed to what is kept to folders: it starts without a tap and
    /// may read the rest, and no work needs these. Nobody else carries the mark, so nothing changes for the browsers, for
    /// the person, or for a command they were shown first. New files in there are closed as they are made.
    /// </summary>
    public static void CloseLogins()
    {
        bool Is(string f) => (Kept is not { } k || k["closed"].Strings().Contains(f, StringComparer.OrdinalIgnoreCase)) && IsClosed(f);
        var saved = Of.Saved();
        try
        {
            if (saved.All(Is)) return;
            lock (Working)
                foreach (var f in saved.Where(f => !Is(f)))
                {
                    var d = new DirectoryInfo(f);
                    var s = d.GetAccessControl(AccessControlSections.Access);
                    s.AddAccessRule(new FileSystemAccessRule(Unasked, FileSystemRights.FullControl, InheritanceFlags.ContainerInherit | InheritanceFlags.ObjectInherit, PropagationFlags.None, AccessControlType.Deny));
                    d.SetAccessControl(s);
                    Remember("closed", f);
                }
        }
        catch (Exception e) when (e is UnauthorizedAccessException or IOException or SystemException and not OutOfMemoryException) { throw new PcException($"Beetle could not close the browsers’ saved logins to it, so it did not start: {e.Message}"); }
    }

    private static bool IsClosed(string folder) => new DirectoryInfo(folder).GetAccessControl(AccessControlSections.Access).GetAccessRules(true, false, typeof(SecurityIdentifier)).Cast<FileSystemAccessRule>().Any(r => r.IdentityReference.Equals(Unasked) && r.AccessControlType == AccessControlType.Deny);

    internal static void OpenLogins()
    {
        foreach (var f in Of.Saved())
            try
            {
                if (!IsClosed(f)) continue;
                var d = new DirectoryInfo(f);
                var s = d.GetAccessControl(AccessControlSections.Access);
                s.PurgeAccessRules(Unasked);
                d.SetAccessControl(s);
            }
            catch (Exception e) when (e is UnauthorizedAccessException or IOException or SystemException and not OutOfMemoryException) { }
    }

    /// <summary>Where the folders opened so far are remembered.</summary>
    public static Prefs? Kept { get; set; }

    /// <summary>Those no silicon has any more go back to how they were.</summary>
    public static void Reclose(Permissions may, Folders folders)
    {
        if (Kept?["opened"].Strings() is not { Count: > 0 } had) return;
        var still = may.All().SelectMany(a => a.Parts.Values).Where(g => g.Level == Level.Folders).SelectMany(g => g.Folders).Select(f => folders.Real(f) ?? f).ToHashSet(StringComparer.OrdinalIgnoreCase);
        var left = had.Where(still.Contains).ToList();
        if (left.Count == had.Count) return;
        Kept["opened"] = J.Texts(left);
        foreach (var f in had.Except(left)) Task.Run(() => { try { if (Directory.Exists(f)) LabelIt(f, "S:"); } catch (PcException) { } });
    }

    /// <summary>All of them, at once: Beetle is being removed.</summary>
    public static void CloseAll(Prefs kept) { foreach (var f in kept["opened"].Strings()) try { if (Directory.Exists(f)) LabelIt(f, "S:"); } catch (PcException) { } kept["opened"] = J.Null; OpenLogins(); kept["closed"] = J.Null; }

    // ---------- the rights a silicon's program starts with ----------

    /// <summary>The person's own rights, less: no privileges, no administrator, the mark; and the low level and the second mark when it is kept to folders.</summary>
    internal static unsafe SafeAccessTokenHandle Token(bool low)
    {
        const uint duplicate = 2, assign = 1, query = 8, adjustDefault = 0x80;
        if (!Win.OpenProcessToken(Win.GetCurrentProcess(), duplicate | assign | query | adjustDefault, out var mine)) throw Win.Failed("Windows did not give Beetle its own rights");
        using (mine)
        using (var me = WindowsIdentity.GetCurrent())
        {
            var user = me.User!;
            var groups = Groups(mine);
            var admin = new SecurityIdentifier(WellKnownSidType.BuiltinAdministratorsSid, null);
            var limits = groups.Where(g => (g.Attributes & 0x30) == 0 && !g.Sid.Equals(admin)).Select(g => g.Sid).Append(user).Append(new SecurityIdentifier(WellKnownSidType.RestrictedCodeSid, null)).Append(Mark).Concat(low ? [Unasked] : Array.Empty<SecurityIdentifier>()).Distinct().ToList();
            var pins = new List<GCHandle>();
            Win.SID_AND_ATTRIBUTES Native(SecurityIdentifier s) { var b = new byte[s.BinaryLength]; s.GetBinaryForm(b, 0); var h = GCHandle.Alloc(b, GCHandleType.Pinned); pins.Add(h); return new() { Sid = h.AddrOfPinnedObject() }; }
            try
            {
                var off = new[] { Native(admin) };
                var restrict = limits.Select(Native).ToArray();
                // 1: no privileges but to pass through folders. 4: what an ordinary account would have.
                if (!Win.CreateRestrictedToken(mine, 1 | 4, off.Length, off, 0, 0, restrict.Length, restrict, out var made)) throw Win.Failed("Windows did not limit the rights of the command");
                try
                {
                    var level = Native(new SecurityIdentifier(low ? "S-1-16-4096" : "S-1-16-8192"));
                    level.Attributes = 0x20;
                    if (!Win.SetTokenInformation(made, 25, (IntPtr)(&level), sizeof(Win.SID_AND_ATTRIBUTES) + new SecurityIdentifier(low ? "S-1-16-4096" : "S-1-16-8192").BinaryLength)) throw Win.Failed("Windows did not limit the rights of the command");
                    // What it makes belongs to the person, and to Windows: not to administrators, whom it is not.
                    var owner = Native(user).Sid;
                    if (!Win.SetTokenInformation(made, 4, (IntPtr)(&owner), sizeof(IntPtr))) throw Win.Failed("Windows did not limit the rights of the command");
                    var acl = new RawAcl(2, 3);
                    acl.InsertAce(0, new CommonAce(AceFlags.None, AceQualifier.AccessAllowed, 0x10000000, user, false, null));
                    acl.InsertAce(1, new CommonAce(AceFlags.None, AceQualifier.AccessAllowed, 0x10000000, new SecurityIdentifier(WellKnownSidType.LocalSystemSid, null), false, null));
                    var raw = new byte[acl.BinaryLength];
                    acl.GetBinaryForm(raw, 0);
                    fixed (byte* a = raw) { var at = (IntPtr)a; if (!Win.SetTokenInformation(made, 6, (IntPtr)(&at), sizeof(IntPtr))) throw Win.Failed("Windows did not limit the rights of the command"); }
                    return made;
                }
                catch { made.Dispose(); throw; }
            }
            finally { foreach (var p in pins) p.Free(); }
        }
    }

    private static List<(SecurityIdentifier Sid, uint Attributes)> Groups(SafeAccessTokenHandle token)
    {
        Win.GetTokenInformation(token, 2, 0, 0, out var size);
        var p = Marshal.AllocHGlobal(size);
        try
        {
            if (!Win.GetTokenInformation(token, 2, p, size, out _)) throw Win.Failed("Windows did not say which groups this account is in");
            var n = Marshal.ReadInt32(p);
            var one = Marshal.SizeOf<Win.SID_AND_ATTRIBUTES>();
            var all = new List<(SecurityIdentifier, uint)>();
            for (var i = 0; i < n; i++) { var s = Marshal.PtrToStructure<Win.SID_AND_ATTRIBUTES>(p + IntPtr.Size + i * one); all.Add((new SecurityIdentifier(s.Sid), s.Attributes)); }
            return all;
        }
        finally { Marshal.FreeHGlobal(p); }
    }
}
