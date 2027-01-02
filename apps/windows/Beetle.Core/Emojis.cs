using System.Reflection;

namespace Beetle.Core;

/// <summary>Every emoji by its names and by what it is for, as Beetle's web pages have them (web/vendor/emoji/emoji.json): for the picker, and for ":smile" while typing.</summary>
public static class Emojis
{
    /// <summary>One of them, or one of the person's own on Silicon DM: then it is ":name:" and has a picture.</summary>
    public sealed record One(string Emoji, string About, IReadOnlyList<string> Names, IReadOnlyList<string> Tags, int Category, string? Image = null)
    {
        public string Name => Names.Count > 0 ? Names[0] : About;
        /// <summary>The name shown with it for ":q": the one that was typed, or begun (the shortest); else its first.</summary>
        public string NameFor(string q)
        {
            var k = EmojiFinder.Key(q);
            return Names.FirstOrDefault(n => EmojiFinder.Key(n) == k) ?? Names.Where(n => EmojiFinder.Key(n).StartsWith(k, StringComparison.Ordinal)).MinBy(n => n.Length) ?? Name;
        }
    }

    private sealed record All(List<string> Categories, List<One> Items, Dictionary<string, string> Exact, EmojiFinder Finder);
    private static byte[] Kept(string name)
    {
        using var s = Assembly.GetExecutingAssembly().GetManifestResourceStream(name)!;
        using var m = new MemoryStream();
        s.CopyTo(m);
        return m.ToArray();
    }
    private static readonly Lazy<All> Set = new(() =>
    {
        var j = J.Parse(Kept("emoji.json")) ?? J.Null;
        var items = j["items"].Items.Where(r => r[0].Text is { Length: > 0 }).Select(r => new One(r[0].Text!, r[1].Text ?? "", r[2].Strings(), r[4].Strings(), (int)(r[3].Number ?? 0))).ToList();
        var exact = new Dictionary<string, string>();
        foreach (var i in items) foreach (var n in i.Names) exact.TryAdd(n, i.Emoji);
        return new(j.Strings("categories"), items, exact, new EmojiFinder(Kept("emoji.find")));
    });

    public static List<string> Categories => Set.Value.Categories;
    public static IEnumerable<One> In(int category) => Set.Value.Items.Where(i => i.Category == category);

    /// <summary>For the picker's search: by name and by what it means, the best first.</summary>
    public static List<One> Find(string q, int most = 64) => [.. Set.Value.Finder.Find(q, most).Select(i => Set.Value.Items[i])];

    /// <summary>What ":smi" may become, the best first and the person's own before all others, each with the name it goes by there.
    /// Words after a space belong to it only while they may be a name or a phrase (":ship it"); past that it is a sentence, and nothing is offered.</summary>
    public static List<(One Emoji, string Name)> For(string word, IEnumerable<One> own, int most = 40)
    {
        if (word.Contains(' ') && !Set.Value.Finder.Begins(word)) return [];
        var mine = own.Where(o => o.Name.Contains(word, StringComparison.OrdinalIgnoreCase)).OrderBy(o => o.Name.Equals(word, StringComparison.OrdinalIgnoreCase) ? 0 : o.Name.StartsWith(word, StringComparison.OrdinalIgnoreCase) ? 1 : 2);
        return [.. mine.Select(o => (o, o.Name)).Concat(Find(word, most).Select(i => (i, i.NameFor(word)))).Take(most)];
    }

    /// <summary>The one of exactly this name.</summary>
    public static string? Exact(string name) => Set.Value.Exact.GetValueOrDefault(name.ToLowerInvariant());
}
