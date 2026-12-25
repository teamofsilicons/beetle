using System.Reflection;

namespace Beetle.Core;

/// <summary>Every emoji by its names and by what it is for, as Beetle's web pages have them (web/vendor/emoji/emoji.json): for the picker, and for ":smile" while typing.</summary>
public static class Emojis
{
    /// <summary>One of them, or one of the person's own on Silicon DM: then it is ":name:" and has a picture.</summary>
    public sealed record One(string Emoji, string About, IReadOnlyList<string> Names, IReadOnlyList<string> Tags, int Category, string? Image = null)
    {
        public string Name => Names.Count > 0 ? Names[0] : About;
        /// <summary>How well a word being typed fits, from 0 for its whole name to 4; null when it does not.</summary>
        internal (int How, string Name)? Fits(string q)
        {
            if (Names.Contains(q)) return (0, q);
            if (Names.FirstOrDefault(n => n.StartsWith(q, StringComparison.Ordinal)) is { } n) return (1, n);
            if (Tags.Contains(q)) return (2, Name);
            if (Tags.Any(t => t.StartsWith(q, StringComparison.Ordinal))) return (3, Name);
            return Names.Concat(Tags).Any(x => x.Contains(q, StringComparison.Ordinal)) || About.Replace(' ', '_').Contains(q, StringComparison.OrdinalIgnoreCase) ? (4, Name) : null;
        }
        internal bool Says(string[] words) => words.All(w => About.Contains(w, StringComparison.OrdinalIgnoreCase) || Names.Concat(Tags).Any(x => x.Replace('_', ' ').Contains(w, StringComparison.Ordinal)));
    }

    private sealed record All(List<string> Categories, List<One> Items, Dictionary<string, string> Exact);
    private static readonly Lazy<All> Set = new(() =>
    {
        using var s = Assembly.GetExecutingAssembly().GetManifestResourceStream("emoji.json")!;
        using var m = new MemoryStream();
        s.CopyTo(m);
        var j = J.Parse(m.ToArray()) ?? J.Null;
        var items = j["items"].Items.Where(r => r[0].Text is { Length: > 0 }).Select(r => new One(r[0].Text!, r[1].Text ?? "", r[2].Strings(), r[4].Strings(), (int)(r[3].Number ?? 0))).ToList();
        var exact = new Dictionary<string, string>();
        foreach (var i in items) foreach (var n in i.Names) exact.TryAdd(n, i.Emoji);
        return new(j.Strings("categories"), items, exact);
    });

    public static List<string> Categories => Set.Value.Categories;
    public static IEnumerable<One> In(int category) => Set.Value.Items.Where(i => i.Category == category);

    /// <summary>For the picker's search: every word is somewhere in it.</summary>
    public static List<One> Find(string q)
    {
        var words = q.ToLowerInvariant().Split(' ', StringSplitOptions.RemoveEmptyEntries);
        return Set.Value.Items.Where(i => i.Says(words)).OrderByDescending(i => i.Name.StartsWith(q, StringComparison.OrdinalIgnoreCase)).Take(96).ToList();
    }

    /// <summary>What ":smi" may become, the best first and the person's own before all others, each with the name it was found by.</summary>
    public static List<(One Emoji, string Name)> For(string word, IEnumerable<One> own, int most = 8)
    {
        var q = word.ToLowerInvariant();
        IEnumerable<(One, string)> Best(IEnumerable<One> from) => from.Select(i => (i, Fit: i.Fits(q))).Where(x => x.Fit is not null).OrderBy(x => x.Fit!.Value.How).Select(x => (x.i, x.Fit!.Value.Name));
        return [.. Best(own).Concat(Best(Set.Value.Items)).Take(most)];
    }

    /// <summary>The one of exactly this name.</summary>
    public static string? Exact(string name) => Set.Value.Exact.GetValueOrDefault(name.ToLowerInvariant());
}
