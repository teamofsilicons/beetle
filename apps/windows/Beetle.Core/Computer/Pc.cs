namespace Beetle.Core.Computer;

/// <summary>A program to start: a command, a script, or a terminal's shell.</summary>
/// <param name="Command">The exact text the shell gets; null for a terminal.</param>
/// <param name="Confine">It can change files only in these folders. It can still read others, but for what <see cref="Folders.Saved"/> names.</param>
public sealed record Launch(string Shell, string? Command, string? Stdin, string Cwd, IReadOnlyList<string>? Confine, IReadOnlyDictionary<string, string> Environment, bool Terminal, int Cols = 120, int Rows = 32)
{
    /// <summary>A script the person let reach into other apps. Everything else cannot touch a window it did not open.</summary>
    public bool Reaches { get; init; }
}

/// <summary>Something started on this PC, with everything it started in turn.</summary>
public interface IRunning
{
    void Write(string text);
    void Resize(int cols, int rows);
    /// <summary>Ends it and everything it started, now.</summary>
    void Kill();
    /// <summary>The program that runs inside the shell, or null while the shell waits for a command.</summary>
    string? Program();
}

/// <summary>What only the PC itself can do. Windows does it in the app; the tests do it their own way.</summary>
public interface IPc
{
    /// <summary>Opens the picked folders to what is kept to them, which takes a moment for a big one, and closes the rest.</summary>
    Task Ready(IReadOnlyList<string>? confine, CancellationToken ct) => Task.CompletedTask;
    /// <summary><paramref name="output"/> and <paramref name="ended"/> (with the exit code) may come on any thread, and never before this returns.</summary>
    IRunning Start(Launch launch, Action<string> output, Action<int> ended);
    /// <summary>Apps, windows, the screen and the clipboard. A picture comes back as a file.</summary>
    Task<(J? Result, byte[]? File)> Do(Job job, CancellationToken ct);
    /// <summary>Which program an app's name leads to, with what is passed to it, when a person should see that first: null for one that Windows or an installer put there.</summary>
    Task<string?> Leads(Job job, CancellationToken ct) => Task.FromResult<string?>(null);
    /// <summary>What a number from ui.tree stands for now, in words. Another ui.tree makes it another string, also where the words are the same.</summary>
    string? Meant(Job job) => null;
    /// <summary>Where Windows itself keeps Beetle out of the folder of a file: the person is shown the page to change it on, and this is what the silicon hears. Null when it is not that.</summary>
    string? Kept(Job job, string path) => null;
    /// <summary>The shell a name (from <see cref="Gate.Shell"/>) means here, "" for the one the person uses. Null when it is not installed.</summary>
    string? ShellPath(string name);
}

/// <summary>Said to the silicon as the reason it did not work.</summary>
public sealed class PcException(string message) : Exception(message);
