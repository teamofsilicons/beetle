using System.Diagnostics;
using System.Net;
using System.Net.Http;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;

namespace Beetle.Core.Tests;

/// <summary>Needs LiveKit's own server on this computer: on the PATH, or at BEETLE_LIVEKIT.</summary>
public sealed class RoomFact : FactAttribute
{
    public static string? Server { get; } = Environment.GetEnvironmentVariable("BEETLE_LIVEKIT") is { Length: > 0 } at ? at
        : (Environment.GetEnvironmentVariable("PATH") ?? "").Split(Path.PathSeparator).Select(p => Path.Combine(p, OperatingSystem.IsWindows() ? "livekit-server.exe" : "livekit-server")).FirstOrDefault(File.Exists);
    public RoomFact() { if (Server is null) Skip = "Needs livekit-server, on the PATH or at BEETLE_LIVEKIT."; }
}

/// <summary>A LiveKit server of a test's own, asked on this computer only, with a key made for it.</summary>
public sealed class RoomServer : IDisposable
{
    private readonly Process _it;
    private readonly string _secret = Convert.ToHexString(RandomNumberGenerator.GetBytes(24));
    private readonly StringBuilder _said = new();
    public string Url { get; }

    private static int Free() { using var l = new TcpListener(IPAddress.Loopback, 0); l.Start(); return ((IPEndPoint)l.LocalEndpoint).Port; }

    /// <summary>
    /// Where the media goes. The library sends it from this computer's own address, and Windows lets nothing go from there
    /// to 127.0.0.1: there it is that address itself. (Naming a place to go chooses the address; nothing is sent.)
    /// </summary>
    private static string Media()
    {
        if (!OperatingSystem.IsWindows()) return "127.0.0.1";
        try { using var s = new Socket(AddressFamily.InterNetwork, SocketType.Dgram, ProtocolType.Udp); s.Connect(IPAddress.Parse("192.0.2.1"), 9); return ((IPEndPoint)s.LocalEndPoint!).Address.ToString(); }
        catch (SocketException) { return "127.0.0.1"; }
    }

    public RoomServer()
    {
        var media = Media();
        var (port, udp) = (Free(), Free());
        Url = $"ws://127.0.0.1:{port}";
        // Its settings by the environment, so that the key is in no list of programs.
        var how = new ProcessStartInfo(RoomFact.Server!) { UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true, RedirectStandardError = true };
        how.Environment["LIVEKIT_CONFIG"] = $"port: {port}\nbind_addresses: [\"127.0.0.1\"]\nrtc:\n  tcp_port: 0\n  udp_port: {udp}\n  node_ip: {media}\n  use_external_ip: false\n  enable_loopback_candidate: true\n  ips:\n    includes: [\"{media}/32\"]\nlogging:\n  level: warn\nkeys:\n  test: {_secret}\n";
        _it = Process.Start(how)!;
        void Heard(object _, DataReceivedEventArgs e) { lock (_said) if (_said.Length < 20_000) _said.AppendLine(e.Data); }
        _it.OutputDataReceived += Heard;
        _it.ErrorDataReceived += Heard;
        _it.BeginOutputReadLine();
        _it.BeginErrorReadLine();
        using var web = new HttpClient { Timeout = TimeSpan.FromSeconds(2) };
        for (var i = 0; i < 150; i++)
        {
            if (_it.HasExited) break;
            try { if (web.GetAsync($"http://127.0.0.1:{port}/").GetAwaiter().GetResult().IsSuccessStatusCode) return; } catch (Exception e) when (e is HttpRequestException or TaskCanceledException) { }
            Thread.Sleep(100);
        }
        Dispose();
        lock (_said) throw new InvalidOperationException("LiveKit did not start: " + _said);
    }

    /// <summary>A way into a room, as Silicon Ring's grants are made.</summary>
    public MediaGrant Into(string room, string who)
    {
        static string B(byte[] b) => Convert.ToBase64String(b).TrimEnd('=').Replace('+', '-').Replace('/', '_');
        var now = DateTimeOffset.UtcNow.ToUnixTimeSeconds();
        var head = B(Encoding.UTF8.GetBytes("""{"alg":"HS256","typ":"JWT"}"""));
        var body = B(Encoding.UTF8.GetBytes(J.Obj(("iss", "test"), ("sub", who), ("nbf", now - 10), ("exp", now + 600), ("video", J.Obj(("room", room), ("roomJoin", true), ("canPublish", true), ("canSubscribe", true)))).ToString()));
        return new MediaGrant(Url, $"{head}.{body}.{B(HMACSHA256.HashData(Encoding.UTF8.GetBytes(_secret), Encoding.UTF8.GetBytes($"{head}.{body}")))}", who);
    }

    public void Dispose() { try { if (!_it.HasExited) { _it.Kill(true); _it.WaitForExit(5000); } } catch (InvalidOperationException) { } _it.Dispose(); }
}

/// <summary>A made-up picture: one half red, the other blue, so that a mirrored, cut or miscoloured one shows.</summary>
public static class Paint
{
    public static readonly (byte Y, byte U, byte V) Red = (81, 90, 240), Blue = (41, 240, 110);
    public static byte[] RedAndBlue(int w, int h) => Halves(w, h, Red, Blue, w);
    public static Nv12 Made(int w, int h, byte[] b, int stride) => new(b.AsSpan(0, stride * h), stride, b.AsSpan(stride * h), stride, w, h);
    public static byte[] Halves(int w, int h, (byte Y, byte U, byte V) left, (byte Y, byte U, byte V) right, int stride)
    {
        var b = new byte[stride * h + stride * (h / 2)];
        for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) b[y * stride + x] = x < w / 2 ? left.Y : right.Y;
        for (var y = 0; y < h / 2; y++) for (var x = 0; x < w / 2; x++) { var p = x < w / 4 ? left : right; b[stride * h + y * stride + x * 2] = p.U; b[stride * h + y * stride + x * 2 + 1] = p.V; }
        return b;
    }
}
