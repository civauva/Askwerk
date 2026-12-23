// SPDX-License-Identifier: AGPL-3.0-only
using System.Buffers.Binary;
using System.Collections.Concurrent;
using System.IO.Compression;
using PdfSharp.Fonts;

namespace Askwerk.Infrastructure.Pdf;

/// <summary>
/// Fonts for survey PDFs (AWK-17 step 7, AWK-143): the self-hosted faces the web uses (OFL, Pdf/Fonts/OFL.txt and
/// Pdf/Fonts/licenses), embedded as WOFF and unpacked to TrueType, which PDFsharp embeds into each PDF. Families a PDF cannot embed fall back to Plex Sans.
/// Each face comes as two files, as in the Plex packages the web uses: Latin and Latin Extended (AWK-100: ć, ž, Ł,
/// ő, ş …). Text is split into runs by <see cref="Runs"/>, and a run the Latin file lacks uses the family's
/// "Extended" face.
/// </summary>
public sealed class PdfFonts : IFontResolver
{
    private static readonly Dictionary<(string Family, bool Bold), string> Faces = new()
    {
        [("IBM Plex Sans", false)] = "ibm-plex-sans-latin-400-normal",
        [("IBM Plex Sans", true)] = "ibm-plex-sans-latin-600-normal",
        [("IBM Plex Sans Condensed", false)] = "ibm-plex-sans-condensed-latin-600-normal",
        [("IBM Plex Sans Condensed", true)] = "ibm-plex-sans-condensed-latin-700-normal",
        [("IBM Plex Serif", false)] = "ibm-plex-serif-latin-400-normal",
        [("IBM Plex Serif", true)] = "ibm-plex-serif-latin-700-normal",
        [("IBM Plex Mono", false)] = "ibm-plex-mono-latin-400-normal",
        [("IBM Plex Mono", true)] = "ibm-plex-mono-latin-400-normal",
        [("IBM Plex Sans Extended", false)] = "ibm-plex-sans-latin-ext-400-normal",
        [("IBM Plex Sans Extended", true)] = "ibm-plex-sans-latin-ext-600-normal",
        [("IBM Plex Sans Condensed Extended", false)] = "ibm-plex-sans-condensed-latin-ext-600-normal",
        [("IBM Plex Sans Condensed Extended", true)] = "ibm-plex-sans-condensed-latin-ext-700-normal",
        [("IBM Plex Serif Extended", false)] = "ibm-plex-serif-latin-ext-400-normal",
        [("IBM Plex Serif Extended", true)] = "ibm-plex-serif-latin-ext-700-normal",
        [("IBM Plex Mono Extended", false)] = "ibm-plex-mono-latin-ext-400-normal",
        [("IBM Plex Mono Extended", true)] = "ibm-plex-mono-latin-ext-400-normal",
        // The look fonts of AWK-143 (Pdf/Fonts/licenses), each with the weight its headings use as "bold". Orbitron has
        // no Latin Extended file: those letters come from IBM Plex Sans.
        [("Inter Tight", false)] = "inter-tight-latin-400-normal",
        [("Inter Tight", true)] = "inter-tight-latin-700-normal",
        [("Manrope", false)] = "manrope-latin-400-normal",
        [("Manrope", true)] = "manrope-latin-800-normal",
        [("Jost", false)] = "jost-latin-400-normal",
        [("Jost", true)] = "jost-latin-500-normal",
        [("Nunito", false)] = "nunito-latin-400-normal",
        [("Nunito", true)] = "nunito-latin-800-normal",
        [("Fraunces", false)] = "fraunces-latin-400-normal",
        [("Fraunces", true)] = "fraunces-latin-600-normal",
        [("Cormorant", false)] = "cormorant-latin-400-normal",
        [("Cormorant", true)] = "cormorant-latin-500-normal",
        [("Archivo Black", false)] = "archivo-black-latin-400-normal",
        [("Archivo Black", true)] = "archivo-black-latin-400-normal",
        [("Anton", false)] = "anton-latin-400-normal",
        [("Anton", true)] = "anton-latin-400-normal",
        [("Shrikhand", false)] = "shrikhand-latin-400-normal",
        [("Shrikhand", true)] = "shrikhand-latin-400-normal",
        [("Orbitron", false)] = "orbitron-latin-500-normal",
        [("Orbitron", true)] = "orbitron-latin-700-normal",
        [("Caveat", false)] = "caveat-latin-400-normal",
        [("Caveat", true)] = "caveat-latin-700-normal",
        [("Inter Tight Extended", false)] = "inter-tight-latin-ext-400-normal",
        [("Inter Tight Extended", true)] = "inter-tight-latin-ext-700-normal",
        [("Manrope Extended", false)] = "manrope-latin-ext-400-normal",
        [("Manrope Extended", true)] = "manrope-latin-ext-800-normal",
        [("Jost Extended", false)] = "jost-latin-ext-400-normal",
        [("Jost Extended", true)] = "jost-latin-ext-500-normal",
        [("Nunito Extended", false)] = "nunito-latin-ext-400-normal",
        [("Nunito Extended", true)] = "nunito-latin-ext-800-normal",
        [("Fraunces Extended", false)] = "fraunces-latin-ext-400-normal",
        [("Fraunces Extended", true)] = "fraunces-latin-ext-600-normal",
        [("Cormorant Extended", false)] = "cormorant-latin-ext-400-normal",
        [("Cormorant Extended", true)] = "cormorant-latin-ext-500-normal",
        [("Archivo Black Extended", false)] = "archivo-black-latin-ext-400-normal",
        [("Archivo Black Extended", true)] = "archivo-black-latin-ext-400-normal",
        [("Anton Extended", false)] = "anton-latin-ext-400-normal",
        [("Anton Extended", true)] = "anton-latin-ext-400-normal",
        [("Shrikhand Extended", false)] = "shrikhand-latin-ext-400-normal",
        [("Shrikhand Extended", true)] = "shrikhand-latin-ext-400-normal",
        [("Orbitron Extended", false)] = "ibm-plex-sans-latin-ext-400-normal",
        [("Orbitron Extended", true)] = "ibm-plex-sans-latin-ext-600-normal",
        [("Caveat Extended", false)] = "caveat-latin-ext-400-normal",
        [("Caveat Extended", true)] = "caveat-latin-ext-700-normal",
    };

    private static readonly ConcurrentDictionary<string, byte[]> Unpacked = new();
    private static readonly Lock InstallLock = new();

    /// <summary>The family a PDF uses for a theme's font: the same when Askwerk has it, else IBM Plex Sans.</summary>
    /// <param name="family">The theme's family.</param>
    /// <returns>A family the PDF can embed.</returns>
    public static string Usable(string? family) => family is not null && !family.EndsWith(" Extended", StringComparison.Ordinal) && Faces.ContainsKey((family, false)) ? family : "IBM Plex Sans";

    /// <summary>The face with the Latin Extended letters of a family.</summary>
    /// <param name="family">The theme's family.</param>
    /// <returns>A family name the resolver knows.</returns>
    public static string Extended(string? family) => $"{Usable(family)} Extended";

    /// <summary>
    /// The text in runs: those the Latin file has (Extended false) and those only the Latin Extended file has. The
    /// Latin range is the one of the subset files (U+0000–00FF, general punctuation, € and a few more).
    /// </summary>
    /// <param name="text">Any text.</param>
    /// <returns>The runs in order; nothing for an empty text.</returns>
    public static IEnumerable<(string Text, bool Extended)> Runs(string text)
    {
        ArgumentNullException.ThrowIfNull(text);
        var start = 0;

        for (var index = 1; index <= text.Length; index++)
        {
            if (index == text.Length || InLatin(text[index]) != InLatin(text[start]))
            {
                yield return (text[start..index], !InLatin(text[start]));
                start = index;
            }
        }
    }

    private static bool InLatin(char letter) => letter switch
    {
        <= '\u00ff' => true,
        '\u0131' or '\u0152' or '\u0153' or '\u02bb' or '\u02bc' or '\u02c6' or '\u02da' or '\u02dc' => true,
        >= '\u2000' and <= '\u206f' => true,
        '\u20ac' or '\u2122' or '\u2191' or '\u2193' or '\u2212' or '\u2215' or '\ufeff' or '\ufffd' => true,
        _ => false,
    };

    /// <summary>The TrueType bytes of a face.</summary>
    /// <param name="family">A hosted family, or its "Extended" face; any other falls back to IBM Plex Sans.</param>
    /// <param name="bold">Bold or regular.</param>
    /// <returns>The font file.</returns>
    public static byte[] Face(string family, bool bold) => Load(Faces.TryGetValue((family, bold), out var file) ? file : Faces[(Usable(family), bold)]);

    /// <summary>Makes PDFsharp use these fonts; safe to call more than once.</summary>
    public static void Install()
    {
        lock (InstallLock)
        {
            if (GlobalFontSettings.FontResolver is not PdfFonts)
            {
                GlobalFontSettings.FontResolver = new PdfFonts();
            }
        }
    }

    /// <inheritdoc />
    public FontResolverInfo? ResolveTypeface(string familyName, bool bold, bool italic) =>
        new(Faces[(familyName is not null && familyName.EndsWith(" Extended", StringComparison.Ordinal) ? Extended(familyName[..^" Extended".Length]) : Usable(familyName), bold)]);

    /// <inheritdoc />
    public byte[]? GetFont(string faceName) => Load(faceName);

    private static byte[] Load(string face) => Unpacked.GetOrAdd(face, name =>
    {
        using var stream = typeof(PdfFonts).Assembly.GetManifestResourceStream($"Askwerk.Infrastructure.Pdf.Fonts.{name}.woff")
            ?? throw new InvalidOperationException($"Font {name} is not embedded.");
        using var buffer = new MemoryStream();
        stream.CopyTo(buffer);

        // Both files of a family carry the same font name, and PDFsharp keeps one face per name: the Latin
        // Extended file gets a name of its own (AWK-100).
        return Woff.ToTrueType(buffer.ToArray(), name.Contains("-latin-ext-", StringComparison.Ordinal) ? Renamed : null);
    });

    /// <summary>The name table with " Extended" after the family, full and PostScript names.</summary>
    /// <param name="tag">The table.</param>
    /// <param name="table">Its bytes.</param>
    /// <returns>The table, changed when it is the name table.</returns>
    internal static byte[] Renamed(uint tag, byte[] table)
    {
        if (tag != 0x6E616D65 || table.Length < 6 || BinaryPrimitives.ReadUInt16BigEndian(table) != 0)
        {
            return table;
        }

        var count = BinaryPrimitives.ReadUInt16BigEndian(table.AsSpan(2));
        var storage = BinaryPrimitives.ReadUInt16BigEndian(table.AsSpan(4));
        var records = new List<(ushort Platform, ushort Encoding, ushort Language, ushort Name, byte[] Text)>();

        for (var index = 0; index < count; index++)
        {
            var at = table.AsSpan(6 + (index * 12), 12);
            var (platform, encoding, language, name) = (BinaryPrimitives.ReadUInt16BigEndian(at), BinaryPrimitives.ReadUInt16BigEndian(at[2..]), BinaryPrimitives.ReadUInt16BigEndian(at[4..]), BinaryPrimitives.ReadUInt16BigEndian(at[6..]));
            var text = table.AsSpan(storage + BinaryPrimitives.ReadUInt16BigEndian(at[10..]), BinaryPrimitives.ReadUInt16BigEndian(at[8..])).ToArray();

            if (name is 1 or 3 or 4 or 6 or 16 or 18)
            {
                var suffix = name == 6 ? "-Extended" : " Extended";
                text = [.. text, .. platform == 1 ? System.Text.Encoding.ASCII.GetBytes(suffix) : System.Text.Encoding.BigEndianUnicode.GetBytes(suffix)];
            }

            records.Add((platform, encoding, language, name, text));
        }

        using var output = new MemoryStream();
        Span<byte> head = stackalloc byte[12];
        BinaryPrimitives.WriteUInt16BigEndian(head, 0);
        BinaryPrimitives.WriteUInt16BigEndian(head[2..], count);
        BinaryPrimitives.WriteUInt16BigEndian(head[4..], (ushort)(6 + (count * 12)));
        output.Write(head[..6]);
        var offset = 0;

        foreach (var (platform, encoding, language, name, text) in records)
        {
            BinaryPrimitives.WriteUInt16BigEndian(head, platform);
            BinaryPrimitives.WriteUInt16BigEndian(head[2..], encoding);
            BinaryPrimitives.WriteUInt16BigEndian(head[4..], language);
            BinaryPrimitives.WriteUInt16BigEndian(head[6..], name);
            BinaryPrimitives.WriteUInt16BigEndian(head[8..], (ushort)text.Length);
            BinaryPrimitives.WriteUInt16BigEndian(head[10..], (ushort)offset);
            output.Write(head);
            offset += text.Length;
        }

        foreach (var record in records)
        {
            output.Write(record.Text);
        }

        return output.ToArray();
    }
}

/// <summary>Unpacks WOFF 1.0 (zlib-compressed tables) into the plain TrueType/OpenType file it wraps.</summary>
public static class Woff
{
    /// <summary>The font file inside a WOFF file.</summary>
    /// <param name="woff">The WOFF bytes.</param>
    /// <param name="change">Changes a table by its tag on the way, or null.</param>
    /// <returns>TrueType or OpenType bytes.</returns>
    public static byte[] ToTrueType(byte[] woff, Func<uint, byte[], byte[]>? change = null)
    {
        ArgumentNullException.ThrowIfNull(woff);
        ReadOnlySpan<byte> data = woff;

        if (!data[..4].SequenceEqual("wOFF"u8))
        {
            throw new ArgumentException("Not a WOFF file.", nameof(woff));
        }

        var flavor = BinaryPrimitives.ReadUInt32BigEndian(data[4..]);
        var count = BinaryPrimitives.ReadUInt16BigEndian(data[12..]);
        var tables = new List<(uint Tag, uint Checksum, byte[] Bytes)>();

        for (var index = 0; index < count; index++)
        {
            var entry = data.Slice(44 + (index * 20), 20);
            var tag = BinaryPrimitives.ReadUInt32BigEndian(entry);
            var offset = (int)BinaryPrimitives.ReadUInt32BigEndian(entry[4..]);
            var compressed = (int)BinaryPrimitives.ReadUInt32BigEndian(entry[8..]);
            var original = (int)BinaryPrimitives.ReadUInt32BigEndian(entry[12..]);
            var checksum = BinaryPrimitives.ReadUInt32BigEndian(entry[16..]);
            var bytes = woff.AsSpan(offset, compressed).ToArray();

            if (compressed < original)
            {
                using var zlib = new ZLibStream(new MemoryStream(bytes), CompressionMode.Decompress);
                using var unpacked = new MemoryStream(original);
                zlib.CopyTo(unpacked);
                bytes = unpacked.ToArray();
            }

            tables.Add((tag, checksum, change is null ? bytes : change(tag, bytes)));
        }

        var power = 1;
        var log = 0;

        while (power * 2 <= count)
        {
            power *= 2;
            log++;
        }

        using var font = new MemoryStream();
        Span<byte> header = stackalloc byte[12];
        BinaryPrimitives.WriteUInt32BigEndian(header, flavor);
        BinaryPrimitives.WriteUInt16BigEndian(header[4..], count);
        BinaryPrimitives.WriteUInt16BigEndian(header[6..], (ushort)(power * 16));
        BinaryPrimitives.WriteUInt16BigEndian(header[8..], (ushort)log);
        BinaryPrimitives.WriteUInt16BigEndian(header[10..], (ushort)((count * 16) - (power * 16)));
        font.Write(header);

        var position = 12 + (count * 16);
        Span<byte> record = stackalloc byte[16];

        foreach (var (tag, checksum, bytes) in tables)
        {
            BinaryPrimitives.WriteUInt32BigEndian(record, tag);
            BinaryPrimitives.WriteUInt32BigEndian(record[4..], checksum);
            BinaryPrimitives.WriteUInt32BigEndian(record[8..], (uint)position);
            BinaryPrimitives.WriteUInt32BigEndian(record[12..], (uint)bytes.Length);
            font.Write(record);
            position += (bytes.Length + 3) & ~3;
        }

        foreach (var (_, _, bytes) in tables)
        {
            font.Write(bytes);
            font.Write(new byte[((bytes.Length + 3) & ~3) - bytes.Length]);
        }

        return font.ToArray();
    }
}
