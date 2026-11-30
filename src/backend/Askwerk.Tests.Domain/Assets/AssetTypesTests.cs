// SPDX-License-Identifier: AGPL-3.0-only
using System.Buffers.Binary;
using Askwerk.Domain.Assets;

namespace Askwerk.Tests.Domain.Assets;

/// <summary>A font is checked as a whole (AWK-100): a right first word on junk is not a font.</summary>
public sealed class AssetTypesTests
{
    /// <summary>A WOFF or WOFF2 file whose header tells its own length and one table.</summary>
    private static byte[] Wrapped(string signature, int headerLength)
    {
        var bytes = new byte[headerLength + 20 + 8];
        System.Text.Encoding.ASCII.GetBytes(signature).CopyTo(bytes, 0);
        BinaryPrimitives.WriteUInt32BigEndian(bytes.AsSpan(8), (uint)bytes.Length);
        BinaryPrimitives.WriteUInt16BigEndian(bytes.AsSpan(12), 1);

        if (signature == "wOF2")
        {
            BinaryPrimitives.WriteUInt32BigEndian(bytes.AsSpan(20), 8);
        }
        else
        {
            // One table directory entry: tag, offset, compressed and original length, checksum.
            "cmap"u8.CopyTo(bytes.AsSpan(44));
            BinaryPrimitives.WriteUInt32BigEndian(bytes.AsSpan(48), 64);
            BinaryPrimitives.WriteUInt32BigEndian(bytes.AsSpan(52), 4);
            BinaryPrimitives.WriteUInt32BigEndian(bytes.AsSpan(56), 4);
        }

        return bytes;
    }

    private static byte[] TrueType()
    {
        var bytes = new byte[12 + 16 + 8];
        BinaryPrimitives.WriteUInt32BigEndian(bytes, 0x00010000);
        BinaryPrimitives.WriteUInt16BigEndian(bytes.AsSpan(4), 1);
        "cmap"u8.CopyTo(bytes.AsSpan(12));
        BinaryPrimitives.WriteUInt32BigEndian(bytes.AsSpan(20), 28);
        BinaryPrimitives.WriteUInt32BigEndian(bytes.AsSpan(24), 8);

        return bytes;
    }

    [Fact]
    public void IsWholeFont_WellFormedFiles_AreFonts()
    {
        Assert.True(AssetTypes.IsWholeFont(Wrapped("wOFF", 44)));
        Assert.True(AssetTypes.IsWholeFont(Wrapped("wOF2", 48)));
        Assert.True(AssetTypes.IsWholeFont(TrueType()));
    }

    [Fact]
    public void IsWholeFont_ASignatureOnJunk_IsNot()
    {
        byte[] junk = [.. "wOF2"u8.ToArray(), .. new byte[60]];
        byte[] cut = Wrapped("wOFF", 44)[..50];
        var tableOutside = TrueType();
        BinaryPrimitives.WriteUInt32BigEndian(tableOutside.AsSpan(20), 4000);

        Assert.False(AssetTypes.IsWholeFont(junk));
        Assert.False(AssetTypes.IsWholeFont(cut));
        Assert.False(AssetTypes.IsWholeFont(tableOutside));
        Assert.False(AssetTypes.IsWholeFont("true and then some text"u8.ToArray()));
    }
}
