// SPDX-License-Identifier: AGPL-3.0-only
using System.Collections.Concurrent;
using Askwerk.Application.Deliveries;

namespace Askwerk.Tests.Api;

/// <summary>An SFTP server as an in-memory folder tree (W49, AWK-105), with a host key that a test can change.</summary>
internal sealed class FakeSftp : ISftpTransfer
{
    /// <summary>Files by full path, e.g. /inbox/results.csv.</summary>
    public ConcurrentDictionary<string, byte[]> Files { get; } = new(StringComparer.Ordinal);

    /// <summary>The server's host key fingerprint.</summary>
    public string HostKey { get; set; } = "SHA256-first-key";

    /// <summary>The places each call was made with.</summary>
    public List<SftpPlace> Calls { get; } = [];

    public Task<string> UploadAsync(SftpPlace place, string fileName, Stream content, CancellationToken cancellationToken)
    {
        Check(place);
        using var copy = new MemoryStream();
        content.CopyTo(copy);
        Files[Path(place.Folder, fileName)] = copy.ToArray();

        return Task.FromResult(HostKey);
    }

    public Task<(IReadOnlyList<SftpFile> Files, string HostKey)> ListAsync(SftpPlace place, CancellationToken cancellationToken)
    {
        Check(place);
        var prefix = place.Folder.TrimEnd('/') + "/";
        IReadOnlyList<SftpFile> files = [.. Files.Where(file => file.Key.StartsWith(prefix, StringComparison.Ordinal) && !file.Key[prefix.Length..].Contains('/', StringComparison.Ordinal))
            .Select(file => new SftpFile(file.Key[prefix.Length..], file.Value.Length)).OrderBy(file => file.Name, StringComparer.Ordinal)];

        return Task.FromResult((files, HostKey));
    }

    public Task<byte[]> DownloadAsync(SftpPlace place, string fileName, CancellationToken cancellationToken)
    {
        Check(place);

        return Task.FromResult(Files[Path(place.Folder, fileName)]);
    }

    public Task MoveAsync(SftpPlace place, string fileName, string subfolder, CancellationToken cancellationToken)
    {
        Check(place);
        Files.Remove(Path(place.Folder, fileName), out var content);
        Files[Path(place.Folder, subfolder + "/" + fileName)] = content!;

        return Task.CompletedTask;
    }

    public async Task DownloadToAsync(SftpPlace place, string fileName, Stream target, CancellationToken cancellationToken)
    {
        Check(place);
        await target.WriteAsync(Files[Path(place.Folder, fileName)], cancellationToken);
    }

    public Task DeleteAsync(SftpPlace place, string fileName, CancellationToken cancellationToken)
    {
        Check(place);
        Files.Remove(Path(place.Folder, fileName), out _);

        return Task.CompletedTask;
    }

    private void Check(SftpPlace place)
    {
        lock (Calls)
        {
            Calls.Add(place);
        }

        if (place.HostKey is { } pinned && pinned != HostKey)
        {
            throw new SftpTransferException("host-key-changed", "Host key changed.");
        }

        if (place.Secret != "s3cret")
        {
            throw new SftpTransferException("sign-in-failed", "Permission denied.");
        }
    }

    private static string Path(string folder, string name) => folder.TrimEnd('/') + "/" + name;
}
