// SPDX-License-Identifier: AGPL-3.0-only
using System.Buffers.Binary;
using System.Formats.Tar;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace Askwerk.Application.Backups;

/// <summary>
/// The backup archive (W61, AWK-108; agents/decisions.md 2026-12-09). An 8-byte header and a mode byte, then a tar
/// stream with database.dump, the data directory's files under files/ and manifest.json as the last entry. With a
/// password the tar stream is encrypted in chunks (<see cref="EncryptingStream"/>); the header then carries the salt,
/// the PBKDF2 rounds, the nonce prefix and a check value for the password.
/// </summary>
public static class BackupArchive
{
    /// <summary>The file name ending.</summary>
    public const string Extension = ".askwerk-backup";

    /// <summary>Bytes per encrypted chunk.</summary>
    public const int ChunkSize = 1024 * 1024;

    /// <summary>The part that holds the database.</summary>
    public const string DatabasePart = "database.dump";

    /// <summary>The prefix of the data directory's files.</summary>
    public const string FilesPrefix = "files/";

    private const string ManifestName = "manifest.json";
    private const byte Plain = 0;
    private const byte Encrypted = 1;
    private static readonly byte[] Magic = "AWKBACK1"u8.ToArray();
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web) { WriteIndented = true };

    /// <summary>Writes a backup.</summary>
    /// <param name="output">Where the archive goes.</param>
    /// <param name="facts">What the installation says about itself.</param>
    /// <param name="databaseDump">The pg_dump file.</param>
    /// <param name="dataDirectory">The data directory.</param>
    /// <param name="files">The files to include, relative to the data directory, with '/'.</param>
    /// <param name="password">Encrypts the archive; null or empty for none.</param>
    /// <param name="cancellationToken">Cancels the writing.</param>
    /// <returns>The manifest written.</returns>
    public static async Task<BackupManifest> WriteAsync(Stream output, BackupFacts facts, string databaseDump, string dataDirectory, IReadOnlyList<string> files, string? password, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(output);
        ArgumentNullException.ThrowIfNull(facts);
        ArgumentNullException.ThrowIfNull(files);

        var encrypted = !string.IsNullOrEmpty(password);
        output.Write(Magic);
        output.WriteByte(encrypted ? Encrypted : Plain);
        Stream body = output;

        if (encrypted)
        {
            var salt = RandomNumberGenerator.GetBytes(BackupKeys.SaltLength);
            var prefix = RandomNumberGenerator.GetBytes(BackupChunks.NoncePrefixLength);
            var keys = BackupKeys.Derive(password!, salt, BackupKeys.Iterations);
            Span<byte> rounds = stackalloc byte[4];
            BinaryPrimitives.WriteInt32BigEndian(rounds, BackupKeys.Iterations);
            output.Write(salt);
            output.Write(rounds);
            output.Write(prefix);
            output.Write(keys.Check);
            body = new EncryptingStream(output, keys.Encryption, prefix, ChunkSize);
        }

        var parts = new List<BackupPart>();

        await using (body.ConfigureAwait(false))
        {
            await using var tar = new TarWriter(body, TarEntryFormat.Pax, leaveOpen: true);
            parts.Add(await AddFileAsync(tar, databaseDump, DatabasePart, cancellationToken));

            foreach (var file in files)
            {
                parts.Add(await AddFileAsync(tar, Path.Combine(dataDirectory, file.Replace('/', Path.DirectorySeparatorChar)), FilesPrefix + file, cancellationToken));
            }

            var manifest = new BackupManifest(1, facts.AskwerkVersion, facts.LastMigration, facts.CreatedAt, facts.InstanceName, facts.Counts, facts.DataKeyFingerprint, encrypted, parts);
            var bytes = JsonSerializer.SerializeToUtf8Bytes(manifest, Json);
            var entry = new PaxTarEntry(TarEntryType.RegularFile, ManifestName) { DataStream = new MemoryStream(bytes) };
            await tar.WriteEntryAsync(entry, cancellationToken);

            return manifest;
        }
    }

    /// <summary>Whether the archive is encrypted; reads the header only.</summary>
    /// <param name="input">The archive at its start.</param>
    /// <param name="cancellationToken">Cancels the reading.</param>
    /// <returns>True when a password is needed.</returns>
    public static async Task<bool> IsEncryptedAsync(Stream input, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(input);
        var header = new byte[Magic.Length + 1];

        if (await input.ReadAtLeastAsync(header, header.Length, throwOnEndOfStream: false, cancellationToken) < header.Length || !header.AsSpan(0, Magic.Length).SequenceEqual(Magic))
        {
            throw new BackupArchiveException(BackupArchiveException.NotABackup, "The file does not start like an Askwerk backup.");
        }

        return header[^1] == Encrypted;
    }

    /// <summary>
    /// Reads a backup and checks every part against the manifest. Each part is handed to <paramref name="open"/> as it
    /// comes, before the manifest at the end has confirmed it: throw away what was extracted when this throws.
    /// </summary>
    /// <param name="input">The archive.</param>
    /// <param name="password">The password; null when there is none.</param>
    /// <param name="open">Gives a stream for a part (its path), or null to skip it; the stream is disposed after the part.</param>
    /// <param name="cancellationToken">Cancels the reading.</param>
    /// <returns>The manifest, once everything matched.</returns>
    /// <exception cref="BackupArchiveException">The archive is not a backup, needs another password or is damaged.</exception>
    public static async Task<BackupManifest> ReadAsync(Stream input, string? password, Func<string, Stream?> open, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(open);
        var encrypted = await IsEncryptedAsync(input, cancellationToken);
        Stream body = input;

        if (encrypted)
        {
            if (string.IsNullOrEmpty(password))
            {
                throw new BackupArchiveException(BackupArchiveException.PasswordRequired, "The backup is encrypted.");
            }

            var header = new byte[BackupKeys.SaltLength + 4 + BackupChunks.NoncePrefixLength + BackupKeys.CheckLength];

            if (await input.ReadAtLeastAsync(header, header.Length, throwOnEndOfStream: false, cancellationToken) < header.Length)
            {
                throw new BackupArchiveException(BackupArchiveException.Damaged, "The backup's header is cut off.");
            }

            var salt = header[..BackupKeys.SaltLength];
            var rounds = BinaryPrimitives.ReadInt32BigEndian(header.AsSpan(BackupKeys.SaltLength, 4));
            var prefix = header.AsSpan(BackupKeys.SaltLength + 4, BackupChunks.NoncePrefixLength).ToArray();
            var check = header.AsSpan(header.Length - BackupKeys.CheckLength).ToArray();

            if (rounds is < 100_000 or > 10_000_000)
            {
                throw new BackupArchiveException(BackupArchiveException.Damaged, $"The backup claims {rounds} rounds.");
            }

            var keys = BackupKeys.Derive(password, salt, rounds);

            if (!CryptographicOperations.FixedTimeEquals(keys.Check, check))
            {
                throw new BackupArchiveException(BackupArchiveException.PasswordWrong, "The password does not match the backup.");
            }

            body = new DecryptingStream(input, keys.Encryption, prefix, ChunkSize);
        }

        try
        {
            return await ReadTarAsync(body, encrypted, open, cancellationToken);
        }
        catch (Exception error) when (error is InvalidDataException or EndOfStreamException or FormatException or JsonException or ArgumentException)
        {
            throw new BackupArchiveException(BackupArchiveException.Damaged, error.Message);
        }
        finally
        {
            if (encrypted)
            {
                await body.DisposeAsync();
            }
        }
    }

    private static async Task<BackupManifest> ReadTarAsync(Stream body, bool encrypted, Func<string, Stream?> open, CancellationToken cancellationToken)
    {
        await using var tar = new TarReader(body, leaveOpen: true);
        var found = new Dictionary<string, BackupPart>(StringComparer.Ordinal);
        BackupManifest? manifest = null;

        while (await tar.GetNextEntryAsync(copyData: false, cancellationToken) is { } entry)
        {
            if (manifest is not null)
            {
                throw new BackupArchiveException(BackupArchiveException.Damaged, "There is an entry after the manifest.");
            }

            if (entry.EntryType is not (TarEntryType.RegularFile or TarEntryType.V7RegularFile) || entry.DataStream is null)
            {
                throw new BackupArchiveException(BackupArchiveException.Damaged, $"The entry {entry.Name} is not a plain file.");
            }

            if (entry.Name == ManifestName)
            {
                manifest = await JsonSerializer.DeserializeAsync<BackupManifest>(entry.DataStream, Json, cancellationToken)
                    ?? throw new BackupArchiveException(BackupArchiveException.Damaged, "The manifest is empty.");
                continue;
            }

            if (!IsSafePart(entry.Name) || found.ContainsKey(entry.Name))
            {
                throw new BackupArchiveException(BackupArchiveException.Damaged, $"The entry {entry.Name} is not a part a backup has.");
            }

            found[entry.Name] = await CopyPartAsync(entry.Name, entry.DataStream, open(entry.Name), cancellationToken);
        }

        if (manifest is null)
        {
            throw new BackupArchiveException(BackupArchiveException.Damaged, "The manifest is missing; the backup is cut off.");
        }

        var expected = manifest.Parts.ToDictionary(part => part.Path, StringComparer.Ordinal);

        if (manifest.Format != 1 || manifest.Encrypted != encrypted || expected.Count != found.Count || found.Values.Any(part => !expected.TryGetValue(part.Path, out var listed) || listed != part))
        {
            throw new BackupArchiveException(BackupArchiveException.Damaged, "The parts do not match the manifest.");
        }

        return manifest;
    }

    private static async Task<BackupPart> CopyPartAsync(string path, Stream data, Stream? target, CancellationToken cancellationToken)
    {
        using var hash = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
        var buffer = new byte[81920];
        long size = 0;

        await using (target)
        {
            int read;

            while ((read = await data.ReadAsync(buffer, cancellationToken)) > 0)
            {
                hash.AppendData(buffer, 0, read);
                size += read;

                if (target is not null)
                {
                    await target.WriteAsync(buffer.AsMemory(0, read), cancellationToken);
                }
            }
        }

        return new BackupPart(path, size, Convert.ToHexStringLower(hash.GetHashAndReset()));
    }

    private static async Task<BackupPart> AddFileAsync(TarWriter tar, string source, string path, CancellationToken cancellationToken)
    {
        string sha;

        await using (var read = File.OpenRead(source))
        {
            sha = Convert.ToHexStringLower(await SHA256.HashDataAsync(read, cancellationToken));
        }

        await using var data = File.OpenRead(source);
        var entry = new PaxTarEntry(TarEntryType.RegularFile, path) { DataStream = data };
        await tar.WriteEntryAsync(entry, cancellationToken);

        return new BackupPart(path, data.Length, sha);
    }

    /// <summary>database.dump, or files/ and a relative path without "..", backslashes or empty segments.</summary>
    /// <param name="path">An entry's name.</param>
    /// <returns>Whether a backup may hold it.</returns>
    public static bool IsSafePart(string path)
    {
        ArgumentNullException.ThrowIfNull(path);

        if (path == DatabasePart)
        {
            return true;
        }

        if (!path.StartsWith(FilesPrefix, StringComparison.Ordinal) || path.Contains('\\', StringComparison.Ordinal) || path.Contains(':', StringComparison.Ordinal))
        {
            return false;
        }

        var segments = path[FilesPrefix.Length..].Split('/');

        return segments.Length > 0 && segments.All(segment => segment.Length > 0 && segment is not ("." or ".."));
    }

    /// <summary>A fingerprint of the data key: a backup made with another key than a configured one is refused.</summary>
    /// <param name="dataKey">The data key.</param>
    /// <returns>16 bytes as hex.</returns>
    public static string Fingerprint(string dataKey) =>
        Convert.ToHexStringLower(HMACSHA256.HashData(Encoding.UTF8.GetBytes(dataKey), "askwerk-backup-data-key"u8)[..16]);
}
