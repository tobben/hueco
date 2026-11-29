namespace Cloze.Importer;

/// <summary>Minimal parser för <c>--namn värde</c> och <c>--flagga</c>.</summary>
public sealed class Args
{
    private readonly Dictionary<string, string?> _values = new(StringComparer.OrdinalIgnoreCase);

    public static Args Parse(IEnumerable<string> args)
    {
        var a = new Args();
        var list = args.ToList();
        for (var i = 0; i < list.Count; i++)
        {
            if (!list[i].StartsWith("--", StringComparison.Ordinal)) throw new ArgumentException($"Oväntat argument: {list[i]}");
            var name = list[i][2..];
            var hasValue = i + 1 < list.Count && !list[i + 1].StartsWith("--", StringComparison.Ordinal);
            a._values[name] = hasValue ? list[++i] : null;
        }
        return a;
    }

    public bool Has(string name) => _values.ContainsKey(name);
    public string? Get(string name) => _values.GetValueOrDefault(name);
    public int? GetInt(string name) =>
        Get(name) is { } v ? (int.TryParse(v, out var n) ? n : throw new ArgumentException($"--{name} måste vara ett heltal.")) : null;
}
