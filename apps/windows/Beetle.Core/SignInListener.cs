using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Text.RegularExpressions;

namespace Beetle.Core;

/// <summary>
/// Some providers end a sign-in by sending the browser to http://localhost on this PC, where nothing answers: the page
/// doesn't load, and its address has to be copied and pasted into Beetle. This answers there instead, for one sign-in:
/// only on this PC (the loopback address), only that page, only with the `state` Beetle said to expect, and only until it
/// is done, given up, or ten minutes old. What arrives goes to the sheet and nowhere else: never into a log.
/// The Mac's SignInListener.swift does the same.
/// </summary>
public sealed class SignInListener : IDisposable
{
    public static readonly TimeSpan Most = TimeSpan.FromMinutes(10);

    private readonly string _address, _path, _state;
    private readonly int _port;
    private readonly CancellationTokenSource _stop = new();
    private readonly TaskCompletionSource<string?> _arrived = new(TaskCreationOptions.RunContinuationsAsynchronously);
    private readonly SemaphoreSlim _visitors = new(8);
    private readonly List<TcpListener> _doors = [];

    private SignInListener(Uri address, string written, string state) => (_address, _path, _port, _state) = (written, address.AbsolutePath, address.Port, state);

    /// <summary>The address that arrived, or null once its time was over or it was given up.</summary>
    public Task<string?> Arrived => _arrived.Task;

    /// <summary>Listens as `listen` of a sign-in's step says (server/listen.js). Null when there is nothing to listen for, or the port is taken: another program's own sign-in may hold it, and then the address is pasted as before.</summary>
    public static SignInListener? Open(J listen, TimeSpan? most = null)
    {
        var (written, state) = (listen.S("address"), listen.S("state"));
        if (state.Length == 0 || !Uri.TryCreate(written, UriKind.Absolute, out var u) || u.Scheme != "http" || u.Host is not ("localhost" or "127.0.0.1" or "[::1]")
            || u.Port < 1024 || u.Query.Length > 0 || u.Fragment.Length > 0 || u.UserInfo.Length > 0) return null;
        var l = new SignInListener(u, written, state);
        if (!l.Start()) { l.Dispose(); return null; }
        _ = l.Until(most ?? Most);
        return l;
    }

    private bool Start()
    {
        foreach (var ip in new[] { IPAddress.Loopback, IPAddress.IPv6Loopback })
        {
            if (ip.AddressFamily == AddressFamily.InterNetworkV6 && !Socket.OSSupportsIPv6) continue;
            if (Answers(ip, _port)) return false;
            var door = new TcpListener(ip, _port) { ExclusiveAddressUse = true };       // nobody shares it, and it is taken from nobody
            try { door.Start(8); }
            catch (SocketException e) when (ip.AddressFamily == AddressFamily.InterNetworkV6 && e.SocketErrorCode == SocketError.AddressNotAvailable) { continue; }
            catch (SocketException) { return false; }
            _doors.Add(door);
            _ = Welcome(door);
        }
        return true;
    }

    private static bool Answers(IPAddress ip, int port)
    {
        using var s = new Socket(ip.AddressFamily, SocketType.Stream, ProtocolType.Tcp);
        try { return s.ConnectAsync(ip, port).Wait(300) && s.Connected; } catch (AggregateException) { return false; }
    }

    private async Task Until(TimeSpan most)
    {
        try { await Task.Delay(most, _stop.Token).ConfigureAwait(false); } catch (OperationCanceledException) { return; }
        End(null);
    }

    private void End(string? arrived)
    {
        if (!_arrived.TrySetResult(arrived)) return;
        Shut();
    }

    private void Shut()
    {
        _stop.Cancel();
        lock (_doors) { foreach (var d in _doors) d.Stop(); _doors.Clear(); }
    }

    /// <summary>Stops at once.</summary>
    public void Dispose() { End(null); Shut(); }

    // ---------- the browser comes ----------

    private async Task Welcome(TcpListener door)
    {
        while (!_stop.IsCancellationRequested)
        {
            TcpClient visitor;
            try { visitor = await door.AcceptTcpClientAsync(_stop.Token).ConfigureAwait(false); }
            catch (Exception e) when (e is OperationCanceledException or ObjectDisposedException or SocketException or InvalidOperationException) { return; }
            if (!_visitors.Wait(0)) { visitor.Dispose(); continue; }
            _ = Visit(visitor);
        }
    }

    private async Task Visit(TcpClient visitor)
    {
        string? arrived = null;
        try
        {
            using (visitor)
            {
                using var patience = new CancellationTokenSource(TimeSpan.FromSeconds(10));
                var line = visitor.GetStream();
                (var page, arrived) = Judge(await Request(line, patience.Token).ConfigureAwait(false));
                await line.WriteAsync(page, patience.Token).ConfigureAwait(false);
                visitor.Client.Shutdown(SocketShutdown.Send);
            }
        }
        catch (Exception e) when (e is IOException or SocketException or OperationCanceledException or ObjectDisposedException) { }
        finally { _visitors.Release(); }
        if (arrived is not null) End(arrived);
    }

    /// <summary>The page to show, and the whole address when this is the one that was waited for.</summary>
    private (byte[] Page, string? Arrived) Judge(string? asked)
    {
        var at = asked?.IndexOf('?') ?? -1;
        var (path, query) = at < 0 ? (asked, "") : (asked![..at], asked[(at + 1)..]);
        if (path != _path || _arrived.Task.IsCompleted) return (Page(404, "There is nothing here."), null);
        // Only what an address may hold, and every % followed by what it stands for.
        if (!Regex.IsMatch(query, @"^(?:[A-Za-z0-9._~!$&'()*+,;=:@/?-]|%[0-9A-Fa-f]{2})*\z")) return (Page(400, "That address can’t be read."), null);
        var said = query.Split('&').Select(x => x.Split('=', 2)).Select(x => (Name: Plain(x[0]), Value: x.Length > 1 ? Plain(x[1]) : "")).ToList();
        if (said.Where(x => x.Name == "state").Select(x => x.Value).ToList() is not [var state] || state != _state || !said.Any(x => x.Name is "code" or "error" && x.Value.Length > 0))
            return (Page(400, "This isn’t the sign-in Beetle is waiting for.", "Go back to Beetle and open the page from there."), null);
        return (Page(200, "You can go back to Beetle", "You can close this page."), $"{_address}?{query}");
    }

    private static string Plain(string s) => Uri.UnescapeDataString(s.Replace('+', ' '));

    /// <summary>What a GET asks for (path and query), once its head is in.</summary>
    private static async Task<string?> Request(NetworkStream line, CancellationToken ct)
    {
        var got = new StringBuilder();
        var part = new byte[4096];
        while (!got.ToString().Contains("\r\n\r\n", StringComparison.Ordinal))
        {
            if (got.Length > 32_768) return null;
            var n = await line.ReadAsync(part, ct).ConfigureAwait(false);
            if (n == 0) return null;
            got.Append(Encoding.Latin1.GetString(part, 0, n));
        }
        var first = got.ToString();
        return first[..first.IndexOf('\r')].Split(' ') is ["GET", ['/', ..] asked, var v] && v.StartsWith("HTTP/1.", StringComparison.Ordinal) ? asked : null;
    }

    private static byte[] Page(int status, string title, string more = "")
    {
        var html = $$"""
            <!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Beetle</title>
            <style>:root{color-scheme:light dark}body{margin:0;min-height:100vh;display:grid;place-content:center;text-align:center;font:16px/1.5 -apple-system,"Segoe UI",system-ui,sans-serif}h1{font-size:22px;font-weight:600;margin:0 24px 6px}p{margin:0 24px;opacity:.65}</style>
            <h1>{{title}}</h1><p>{{more}}</p></html>
            """;
        return Encoding.UTF8.GetBytes(string.Join("\r\n", $"HTTP/1.1 {status} {status switch { 200 => "OK", 400 => "Bad Request", _ => "Not Found" }}", "Content-Type: text/html; charset=utf-8", $"Content-Length: {Encoding.UTF8.GetByteCount(html)}",
            "Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'", "Referrer-Policy: no-referrer", "Cache-Control: no-store", "Connection: close", "", html));
    }
}
