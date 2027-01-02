using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Principal;
using Beetle.Core.Computer;
using Microsoft.Win32.SafeHandles;

namespace Beetle.App.Sys;

/// <summary>
/// What keeps a silicon's programs away from Beetle's own things. A program Beetle starts for one has a few groups
/// switched off that everybody who signs in at a PC is in. Beetle's folder, its program and its own process are open to
/// the person only where one of those groups is on: to all they start themself, and not to it. It can switch none on again.
/// (Windows has a kind of rights made for this, "restricted" ones, that check a second list. Its encryption takes no program
/// that has them, so nothing that such a program asks of the web by https would come.)
/// </summary>
public static class Fence
{
    /// <summary>"This organization" and "LOCAL": off in all that is started for a silicon.</summary>
    private static readonly string[] Theirs = ["S-1-5-15", "S-1-2-0"];
    /// <summary>
    /// Off too in what is kept to folders, which starts without a tap: at the screen, from another PC, by a local account,
    /// by an online one, by its password. Saved logins are open where any of them is on, so nobody is ever shut out of their own browser.
    /// </summary>
    private static readonly string[] Asked = [.. Theirs, "S-1-2-1", "S-1-5-14", "S-1-5-113", "S-1-5-64-36", "S-1-5-64-10"];
    private static readonly SecurityIdentifier OwnerRights = new("S-1-3-4"), TheSystem = new("S-1-5-18"), Admins = new("S-1-5-32-544");
    private const int File_ = 1, Kernel = 6, All = 0x1FFFFF, FileAll = 0x1F01FF, FileReads = 0x1200A9;
    private const uint Dacl = 4, Label = 0x10, Alone = 0x80000000, WithParents = 0x20000000;
    private const AceFlags Within = AceFlags.ContainerInherit | AceFlags.ObjectInherit;

    /// <summary>Said on the page when Windows did not let Beetle close something: then nothing runs.</summary>
    public static string? Broken { get; private set; }

    private static SecurityIdentifier Me() { using var who = WindowsIdentity.GetCurrent(); return who.User!; }

    // ---------- lists of who may do what ----------

    private static byte[] Where(string[] groups)
    {
        if (!Win.ConvertStringSecurityDescriptorToSecurityDescriptorW($"D:(XA;;FA;;;WD;(Member_of_Any {{{string.Join(", ", groups.Select(g => $"SID({g})"))}}}))", 1, out var d, out _)) throw Win.Failed("Windows did not take a rule");
        try { return ((CommonAce)ListIn(d)![0]).GetOpaque()!; } finally { Win.LocalFree(d); }
    }

    private static CommonAce May(SecurityIdentifier who, int what, AceFlags flags = AceFlags.None, byte[]? where = null) => new(flags, AceQualifier.AccessAllowed, what, who, where is not null, where);

    /// <summary>Windows itself, administrators, and the person where one of <see cref="Theirs"/> is on. An owner may always change who may open a thing, unless told otherwise here.</summary>
    private static RawAcl Own(int what, AceFlags flags, bool administrators, params CommonAce[] more)
    {
        CommonAce[] all = [May(TheSystem, what, flags), .. administrators ? new[] { May(Admins, what, flags) } : [], May(OwnerRights, 0x20000, flags), .. more, May(Me(), what, flags, Where(Theirs))];
        return List(all);
    }

    private static RawAcl List(IReadOnlyList<GenericAce> all) { var l = new RawAcl(2, all.Count); for (var i = 0; i < all.Count; i++) l.InsertAce(i, all[i]); return l; }

    private static RawAcl? ListIn(IntPtr descriptor)
    {
        if (!Win.GetSecurityDescriptorDacl(descriptor, out var there, out var acl, out _) || !there || acl == 0) return null;
        var b = new byte[(ushort)Marshal.ReadInt16(acl, 2)];
        Marshal.Copy(acl, b, 0, b.Length);
        return new RawAcl(b, 0);
    }

    private static List<CommonAce> ListOf(string path)
    {
        var r = Win.GetNamedSecurityInfoW(path, File_, Dacl, 0, 0, 0, 0, out var d);
        if (r != 0) throw new UnauthorizedAccessException($"{path}: {new System.ComponentModel.Win32Exception((int)r).Message}");
        try { return ListIn(d)?.Cast<GenericAce>().OfType<CommonAce>().ToList() ?? []; } finally { Win.LocalFree(d); }
    }

    private static uint With(RawAcl list, Func<IntPtr, uint> what)
    {
        var b = new byte[list.BinaryLength];
        list.GetBinaryForm(b, 0);
        var pin = GCHandle.Alloc(b, GCHandleType.Pinned);
        try { return what(pin.AddrOfPinnedObject()); } finally { pin.Free(); }
    }

    /// <summary>What is in it already is told as well, which takes a moment in a big one.</summary>
    private static void Give(string path, RawAcl list, uint how)
    {
        var r = With(list, l => Win.SetNamedSecurityInfoW(path, File_, Dacl | how, 0, 0, l, 0));
        if (r != 0) throw new UnauthorizedAccessException($"{path}: {new System.ComponentModel.Win32Exception((int)r).Message}");
    }

    // ---------- Beetle's own ----------

    public static void Close(Places places)
    {
        try
        {
            using (var mine = Mine()) if (!Groups(mine).Any(g => (g.Attributes & 0x14) == 4 && Theirs.Contains(g.Sid.Value))) throw new IOException("this sign-in to Windows is of a kind that Beetle does not know");
            CloseFolder(places.Root);
            // Beside it, as Windows' web view keeps parts of itself at lower levels, which the label below shuts out.
            CloseFolder(places.Web);
            if (LabelOf(places.Root) is not { } l || !l.Contains("NR") || !l.EndsWith(";;;ME)")) LabelIt(places.Root, "S:(ML;OICI;NRNWNX;;;ME)");
            // The program itself: read by all of the person's, changed by none of a silicon's. Under Program Files Windows sees to it already.
            var own = AppContext.BaseDirectory.TrimEnd('\\');
            if (own.StartsWith(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), StringComparison.OrdinalIgnoreCase)) CloseFolder(own, May(Me(), FileReads, Within));
            CloseProcess();
        }
        catch (Exception e) when (e is UnauthorizedAccessException or IOException or SystemException or PcException) { Broken = e.Message; }
    }

    private static void CloseFolder(string path, params CommonAce[] more)
    {
        Directory.CreateDirectory(path);
        var list = Own(FileAll, Within, true, more);
        if (!ListOf(path).SequenceEqual(list.Cast<CommonAce>())) Give(path, list, Alone);
        Hold(path);
    }

    /// <summary>
    /// Who may do anything in the folder around it may give it another name, or take it away, whatever is said of it. So it is
    /// held open for as long as Beetle is.
    /// </summary>
    private static void Hold(string path)
    {
        lock (Held)
        {
            if (Held.ContainsKey(path)) return;
            var h = Win.CreateFileW(path, 1, 3, 0, 3, 0x02000000, 0);
            if (h.IsInvalid) throw new IOException($"{path} could not be held");
            Held[path] = h;
        }
    }
    private static readonly Dictionary<string, SafeFileHandle> Held = new(StringComparer.OrdinalIgnoreCase);
    /// <summary>For the tests, which take their folders away at the end.</summary>
    internal static void LetGo() { lock (Held) { foreach (var h in Held.Values) h.Dispose(); Held.Clear(); } }

    private static SafeAccessTokenHandle Mine()
    {
        const uint duplicate = 2, assign = 1, query = 8, adjustDefault = 0x80;
        return Win.OpenProcessToken(Win.GetCurrentProcess(), duplicate | assign | query | adjustDefault, out var mine) ? mine : throw Win.Failed("Windows did not give Beetle its own rights");
    }

    /// <summary>Its memory holds the sign-in, and its threads could be made to press "Allow".</summary>
    private static void CloseProcess()
    {
        CloseObject(Win.GetCurrentProcess());
        // Threads made from now on are closed from the start; those there already, one by one.
        using (var token = Mine()) StartWith(token, Own(All, AceFlags.None, false));
        foreach (System.Diagnostics.ProcessThread t in System.Diagnostics.Process.GetCurrentProcess().Threads)
        {
            var h = Win.OpenThread(0x60000, false, t.Id);
            if (h == 0) continue;
            try { CloseObject(h); } catch (IOException) { } finally { Win.CloseHandle(h); }
        }
    }

    /// <summary>What a program with these rights makes is open to these.</summary>
    private static unsafe void StartWith(SafeAccessTokenHandle token, RawAcl list)
    {
        if (With(list, l => Win.SetTokenInformation(token, 6, (IntPtr)(&l), sizeof(IntPtr)) ? 0u : 1) != 0) throw Win.Failed("Windows did not limit who may touch it");
    }

    /// <summary>A program of Windows' own that Beetle has open for it, with a document in its memory. One that is closed already, or gone, stays as it is.</summary>
    internal static void CloseProgram(int id)
    {
        var h = Win.OpenProcess(0x60000, false, id);
        if (h == 0) return;
        try { CloseObject(h); } catch (IOException) { } finally { Win.CloseHandle(h); }
    }

    private static void CloseObject(IntPtr h) { if (With(Own(All, AceFlags.None, false), l => Win.SetSecurityInfo(h, Kernel, Dacl, 0, 0, l, 0)) != 0) throw new IOException("Windows did not close Beetle to other programs."); }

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
                if (Of.HoldsCareful(f)) throw new PcException($"{f} holds what PowerShell or Windows starts by itself, so it cannot be one of the picked folders. Pick a folder inside it.");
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
    /// may read the rest, and no work needs these. What is open to the person there stays open to all but it: to the browsers,
    /// to the person, and to a command they were shown first. New files in there are closed as they are made.
    /// </summary>
    public static void CloseLogins()
    {
        bool Is(string f) => (Kept is not { } k || k["closed"].Strings().Contains(f, StringComparer.OrdinalIgnoreCase)) && IsClosed(f);
        var saved = Of.Saved();
        try
        {
            if (saved.All(Is)) return;
            lock (Working)
            {
                HashSet<SecurityIdentifier> person;
                using (var mine = Mine()) person = Groups(mine).Where(g => (g.Attributes & 0x34) == 4 && !g.Sid.Equals(Admins)).Select(g => g.Sid).Append(Me()).ToHashSet();
                var where = Where(Asked);
                foreach (var f in saved.Where(f => !Is(f)))
                {
                    if (!IsClosed(f)) Give(f, List(ListOf(f).Select(a => ToPerson(a, person) ? May(a.SecurityIdentifier, a.AccessMask, a.AceFlags & ~AceFlags.Inherited, where) : new CommonAce(a.AceFlags & ~AceFlags.Inherited, a.AceQualifier, a.AccessMask, a.SecurityIdentifier, a.IsCallback, a.GetOpaque())).ToList()), Alone);
                    Remember("closed", f);
                }
            }
        }
        catch (Exception e) when (e is UnauthorizedAccessException or IOException or SystemException and not OutOfMemoryException) { throw new PcException($"Beetle could not close the browsers’ saved logins to it, so it did not start: {e.Message}"); }
    }

    private static bool ToPerson(CommonAce a, HashSet<SecurityIdentifier> person) => a is { AceQualifier: AceQualifier.AccessAllowed, IsCallback: false } && person.Contains(a.SecurityIdentifier);
    private static bool Ours(CommonAce a) => a.IsCallback && a.GetOpaque() is { } o && o.AsSpan().SequenceEqual(Where(Asked));
    private static bool IsClosed(string folder) => ListOf(folder).Any(Ours);

    /// <summary>As they were: what the folder around them says holds again, and nothing here says anything of Beetle's.</summary>
    internal static void OpenLogins()
    {
        foreach (var f in Of.Saved())
            try
            {
                if (!IsClosed(f)) continue;
                static (SecurityIdentifier, int, AceQualifier, AceFlags) What(CommonAce a) => (a.SecurityIdentifier, a.AccessMask, a.AceQualifier, a.AceFlags & Within);
                var all = ListOf(f).Select(a => Ours(a) ? May(a.SecurityIdentifier, a.AccessMask, a.AceFlags) : a).ToList();
                var around = ListOf(Path.GetDirectoryName(f)!).Where(a => (a.AceFlags & Within) != 0).Select(What).ToHashSet();
                var inherits = around.Count > 0 && around.IsSubsetOf(all.Select(What));
                Give(f, List(inherits ? all.Where(a => !around.Contains(What(a))).ToList() : all), inherits ? WithParents : Alone);
            }
            catch (Exception e) when (e is UnauthorizedAccessException or IOException or SystemException and not OutOfMemoryException) { }
    }

    /// <summary>Where the folders opened so far are remembered.</summary>
    public static Prefs? Kept { get; set; }

    /// <summary>Those no silicon has any more go back to how they were.</summary>
    public static void Reclose(IReadOnlyList<Permissions> may, Folders folders)
    {
        if (Kept?["opened"].Strings() is not { Count: > 0 } had) return;
        var still = may.SelectMany(m => m.All()).SelectMany(a => a.Parts.Values).Where(g => g.Level == Level.Folders).SelectMany(g => g.Folders).Select(f => folders.Real(f) ?? f).ToHashSet(StringComparer.OrdinalIgnoreCase);
        var left = had.Where(still.Contains).ToList();
        if (left.Count == had.Count) return;
        Kept["opened"] = J.Texts(left);
        foreach (var f in had.Except(left)) Task.Run(() => { try { if (Directory.Exists(f)) LabelIt(f, "S:"); } catch (PcException) { } });
    }

    /// <summary>All of them, at once: Beetle is being removed.</summary>
    public static void CloseAll(Prefs kept) { foreach (var f in kept["opened"].Strings()) try { if (Directory.Exists(f)) LabelIt(f, "S:"); } catch (PcException) { } kept["opened"] = J.Null; OpenLogins(); kept["closed"] = J.Null; }

    // ---------- the rights a silicon's program starts with ----------

    /// <summary>The person's own rights, less: no privileges, no administrator, and a few groups off; the low level and more groups off when it is kept to folders.</summary>
    internal static unsafe SafeAccessTokenHandle Token(bool low)
    {
        using var mine = Mine();
        var pins = new List<GCHandle>();
        Win.SID_AND_ATTRIBUTES Native(SecurityIdentifier s) { var b = new byte[s.BinaryLength]; s.GetBinaryForm(b, 0); var h = GCHandle.Alloc(b, GCHandleType.Pinned); pins.Add(h); return new() { Sid = h.AddrOfPinnedObject() }; }
        try
        {
            var off = Groups(mine).Select(g => g.Sid).Where(g => g.Equals(Admins) || (low ? Asked : Theirs).Contains(g.Value)).Select(Native).ToArray();
            // 1: no privileges but to pass through folders. 4: what an ordinary account would have.
            if (!Win.CreateRestrictedToken(mine, 1 | 4, off.Length, off, 0, 0, 0, null, out var made)) throw Win.Failed("Windows did not limit the rights of the command");
            try
            {
                var at = new SecurityIdentifier(low ? "S-1-16-4096" : "S-1-16-8192");
                var level = Native(at);
                level.Attributes = 0x20;
                if (!Win.SetTokenInformation(made, 25, (IntPtr)(&level), sizeof(Win.SID_AND_ATTRIBUTES) + at.BinaryLength)) throw Win.Failed("Windows did not limit the rights of the command");
                // What it makes belongs to the person, and to Windows: not to administrators, whom it is not.
                var owner = Native(Me()).Sid;
                if (!Win.SetTokenInformation(made, 4, (IntPtr)(&owner), sizeof(IntPtr))) throw Win.Failed("Windows did not limit the rights of the command");
                StartWith(made, List([May(Me(), 0x10000000), May(TheSystem, 0x10000000)]));
                return made;
            }
            catch { made.Dispose(); throw; }
        }
        finally { foreach (var p in pins) p.Free(); }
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
