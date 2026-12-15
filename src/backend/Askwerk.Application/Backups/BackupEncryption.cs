// SPDX-License-Identifier: AGPL-3.0-only
using System.Buffers.Binary;
using System.Security.Cryptography;
using System.Text;

namespace Askwerk.Application.Backups;

/// <summary>
/// The keys of an encrypted backup (W61, AWK-108): one key for AES-256-GCM and one for a short check value, so a wrong
/// password is told apart from a damaged file. Both come from the password with PBKDF2-SHA256 and a random salt.
/// </summary>
internal sealed class BackupKeys
{
    /// <summary>PBKDF2 rounds (OWASP's figure for SHA-256).</summary>
    public const int Iterations = 600_000;

    public const int SaltLength = 16;

    public const int CheckLength = 16;

    private BackupKeys(byte[] encryption, byte[] check)
    {
        Encryption = encryption;
        Check = check;
    }

    public byte[] Encryption { get; }

    public byte[] Check { get; }

    public static BackupKeys Derive(string password, byte[] salt, int iterations)
    {
        var bytes = Rfc2898DeriveBytes.Pbkdf2(Encoding.UTF8.GetBytes(password), salt, iterations, HashAlgorithmName.SHA256, 64);
        var check = HMACSHA256.HashData(bytes.AsSpan(32, 32), "askwerk-backup-key-check"u8)[..CheckLength];

        return new BackupKeys(bytes[..32], check);
    }
}

/// <summary>
/// Writes the bytes given to it as AES-256-GCM chunks: a 4-byte length, the cipher text and the 16-byte tag. The
/// chunk's number and whether it is the last one are associated data, so reordering, dropping or cutting off chunks
/// fails on reading. Disposing writes the last chunk.
/// </summary>
internal sealed class EncryptingStream(Stream inner, byte[] key, byte[] noncePrefix, int chunkSize) : Stream
{
    private readonly AesGcm aes = new(key, AesGcm.TagByteSizes.MaxSize);
    private readonly byte[] buffer = new byte[chunkSize];
    private int filled;
    private long counter;
    private bool finished;

    public override bool CanRead => false;

    public override bool CanSeek => false;

    public override bool CanWrite => true;

    public override long Length => throw new NotSupportedException();

    public override long Position { get => throw new NotSupportedException(); set => throw new NotSupportedException(); }

    public override void Write(byte[] buffer, int offset, int count) => Write(buffer.AsSpan(offset, count));

    public override void Write(ReadOnlySpan<byte> data)
    {
        while (data.Length > 0)
        {
            var take = Math.Min(data.Length, buffer.Length - filled);
            data[..take].CopyTo(buffer.AsSpan(filled));
            filled += take;
            data = data[take..];

            if (filled == buffer.Length)
            {
                WriteChunk(final: false);
            }
        }
    }

    public override Task WriteAsync(byte[] buffer, int offset, int count, CancellationToken cancellationToken)
    {
        Write(buffer.AsSpan(offset, count));
        return Task.CompletedTask;
    }

    public override ValueTask WriteAsync(ReadOnlyMemory<byte> buffer, CancellationToken cancellationToken = default)
    {
        Write(buffer.Span);
        return ValueTask.CompletedTask;
    }

    public override void Flush() => inner.Flush();

    public override int Read(byte[] buffer, int offset, int count) => throw new NotSupportedException();

    public override long Seek(long offset, SeekOrigin origin) => throw new NotSupportedException();

    public override void SetLength(long value) => throw new NotSupportedException();

    protected override void Dispose(bool disposing)
    {
        if (disposing && !finished)
        {
            WriteChunk(final: true);
            finished = true;
            aes.Dispose();
        }

        base.Dispose(disposing);
    }

    private void WriteChunk(bool final)
    {
        var cipher = new byte[filled];
        var tag = new byte[AesGcm.TagByteSizes.MaxSize];
        aes.Encrypt(BackupChunks.Nonce(noncePrefix, counter), buffer.AsSpan(0, filled), cipher, tag, BackupChunks.AssociatedData(counter, final));
        Span<byte> length = stackalloc byte[4];
        BinaryPrimitives.WriteInt32BigEndian(length, filled);
        inner.Write(length);
        inner.Write(cipher);
        inner.Write(tag);
        counter++;
        filled = 0;
    }
}

/// <summary>Reads what <see cref="EncryptingStream"/> wrote; anything changed, missing or after the last chunk is <see cref="BackupArchiveException.Damaged"/>.</summary>
internal sealed class DecryptingStream(Stream inner, byte[] key, byte[] noncePrefix, int chunkSize) : Stream
{
    private readonly AesGcm aes = new(key, AesGcm.TagByteSizes.MaxSize);
    private byte[] plain = [];
    private int position;
    private long counter;
    private bool final;

    public override bool CanRead => true;

    public override bool CanSeek => false;

    public override bool CanWrite => false;

    public override long Length => throw new NotSupportedException();

    public override long Position { get => throw new NotSupportedException(); set => throw new NotSupportedException(); }

    public override int Read(byte[] buffer, int offset, int count) => Read(buffer.AsSpan(offset, count));

    public override int Read(Span<byte> buffer)
    {
        while (position == plain.Length)
        {
            if (final)
            {
                return 0;
            }

            ReadChunk();
        }

        var take = Math.Min(buffer.Length, plain.Length - position);
        plain.AsSpan(position, take).CopyTo(buffer);
        position += take;

        return take;
    }

    public override Task<int> ReadAsync(byte[] buffer, int offset, int count, CancellationToken cancellationToken) => Task.FromResult(Read(buffer.AsSpan(offset, count)));

    public override ValueTask<int> ReadAsync(Memory<byte> buffer, CancellationToken cancellationToken = default) => ValueTask.FromResult(Read(buffer.Span));

    public override void Flush()
    {
    }

    public override long Seek(long offset, SeekOrigin origin) => throw new NotSupportedException();

    public override void SetLength(long value) => throw new NotSupportedException();

    public override void Write(byte[] buffer, int offset, int count) => throw new NotSupportedException();

    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            aes.Dispose();
        }

        base.Dispose(disposing);
    }

    private void ReadChunk()
    {
        Span<byte> header = stackalloc byte[4];

        if (!BackupChunks.TryReadExactly(inner, header))
        {
            throw new BackupArchiveException(BackupArchiveException.Damaged, "The backup ends before its last chunk.");
        }

        var length = BinaryPrimitives.ReadInt32BigEndian(header);

        if (length < 0 || length > chunkSize)
        {
            throw new BackupArchiveException(BackupArchiveException.Damaged, $"A chunk claims {length} bytes.");
        }

        var cipher = new byte[length];
        var tag = new byte[AesGcm.TagByteSizes.MaxSize];

        if (!BackupChunks.TryReadExactly(inner, cipher) || !BackupChunks.TryReadExactly(inner, tag))
        {
            throw new BackupArchiveException(BackupArchiveException.Damaged, "The backup is cut off inside a chunk.");
        }

        var result = new byte[length];

        // A chunk shorter than full may be the last one; the tag tells, since "last" is part of the associated data.
        if (length < chunkSize && TryDecrypt(cipher, tag, result, last: true))
        {
            final = true;

            if (inner.ReadByte() != -1)
            {
                throw new BackupArchiveException(BackupArchiveException.Damaged, "There is data after the last chunk.");
            }
        }
        else if (!TryDecrypt(cipher, tag, result, last: false))
        {
            throw new BackupArchiveException(BackupArchiveException.Damaged, $"Chunk {counter} does not match its tag.");
        }

        plain = result;
        position = 0;
        counter++;
    }

    private bool TryDecrypt(byte[] cipher, byte[] tag, byte[] result, bool last)
    {
        try
        {
            aes.Decrypt(BackupChunks.Nonce(noncePrefix, counter), cipher, tag, result, BackupChunks.AssociatedData(counter, last));
            return true;
        }
        catch (AuthenticationTagMismatchException)
        {
            return false;
        }
    }
}

/// <summary>Nonces and associated data of the chunks.</summary>
internal static class BackupChunks
{
    public const int NoncePrefixLength = 4;

    /// <summary>A 12-byte nonce: the archive's random prefix and the chunk number. A key is used for one archive only.</summary>
    public static byte[] Nonce(byte[] prefix, long counter)
    {
        var nonce = new byte[12];
        prefix.CopyTo(nonce, 0);
        BinaryPrimitives.WriteInt64BigEndian(nonce.AsSpan(4), counter);

        return nonce;
    }

    public static byte[] AssociatedData(long counter, bool final)
    {
        var data = new byte[9];
        BinaryPrimitives.WriteInt64BigEndian(data, counter);
        data[8] = final ? (byte)1 : (byte)0;

        return data;
    }

    public static bool TryReadExactly(Stream stream, Span<byte> buffer)
    {
        var read = 0;

        while (read < buffer.Length)
        {
            var count = stream.Read(buffer[read..]);

            if (count == 0)
            {
                return false;
            }

            read += count;
        }

        return true;
    }
}
