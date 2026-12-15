// SPDX-License-Identifier: AGPL-3.0-only
namespace Askwerk.Application.Deliveries;

/// <summary>An SFTP server and folder (W49, AWK-105), with the decrypted secret.</summary>
/// <param name="Host">Host name.</param>
/// <param name="Port">Port.</param>
/// <param name="UserName">User name.</param>
/// <param name="Secret">Password, or a private key in OpenSSH or PEM form.</param>
/// <param name="Folder">The folder files go to or come from.</param>
/// <param name="HostKey">The pinned host key fingerprint (SHA-256, base64); null on the first connection.</param>
public sealed record SftpPlace(string Host, int Port, string UserName, string? Secret, string Folder, string? HostKey)
{
    /// <summary>Whether the secret is a private key rather than a password.</summary>
    public bool IsPrivateKey => Secret is { } secret && secret.TrimStart().StartsWith("-----BEGIN", StringComparison.Ordinal);
}

/// <summary>A file in an SFTP folder.</summary>
/// <param name="Name">The file's name.</param>
/// <param name="Size">Its size in bytes.</param>
public sealed record SftpFile(string Name, long Size);

/// <summary>Why an SFTP call failed, in words people can act on.</summary>
/// <param name="Code">host-unreachable, sign-in-failed, host-key-changed, folder-missing or failed.</param>
/// <param name="message">Details.</param>
public sealed class SftpTransferException(string Code, string message) : Exception(message)
{
    /// <summary>A stable code.</summary>
    public string Code { get; } = Code;
}

/// <summary>
/// Talks to an SFTP server; the edge that tests replace with an in-memory folder. Every call checks the host key:
/// a pinned key that no longer matches stops with host-key-changed, a first connection returns the key to pin.
/// </summary>
public interface ISftpTransfer
{
    /// <summary>Puts a file into the folder.</summary>
    /// <param name="place">Server and folder.</param>
    /// <param name="fileName">The file's name.</param>
    /// <param name="content">The content.</param>
    /// <param name="cancellationToken">Cancels the upload.</param>
    /// <returns>The server's host key fingerprint.</returns>
    Task<string> UploadAsync(SftpPlace place, string fileName, Stream content, CancellationToken cancellationToken);

    /// <summary>Lists the files directly in the folder.</summary>
    /// <param name="place">Server and folder.</param>
    /// <param name="cancellationToken">Cancels the call.</param>
    /// <returns>The files and the host key fingerprint.</returns>
    Task<(IReadOnlyList<SftpFile> Files, string HostKey)> ListAsync(SftpPlace place, CancellationToken cancellationToken);

    /// <summary>Reads a file of the folder.</summary>
    /// <param name="place">Server and folder.</param>
    /// <param name="fileName">The file's name.</param>
    /// <param name="cancellationToken">Cancels the download.</param>
    /// <returns>The content.</returns>
    Task<byte[]> DownloadAsync(SftpPlace place, string fileName, CancellationToken cancellationToken);

    /// <summary>Moves a file of the folder into a subfolder (done or failed), creating it when needed.</summary>
    /// <param name="place">Server and folder.</param>
    /// <param name="fileName">The file's name.</param>
    /// <param name="subfolder">done or failed.</param>
    /// <param name="cancellationToken">Cancels the call.</param>
    /// <returns>A task.</returns>
    Task MoveAsync(SftpPlace place, string fileName, string subfolder, CancellationToken cancellationToken);

    /// <summary>Copies a file of the folder into a stream, without holding it in memory (backups, AWK-108).</summary>
    /// <param name="place">Server and folder.</param>
    /// <param name="fileName">The file's name.</param>
    /// <param name="target">Where the content goes.</param>
    /// <param name="cancellationToken">Cancels the download.</param>
    /// <returns>A task.</returns>
    Task DownloadToAsync(SftpPlace place, string fileName, Stream target, CancellationToken cancellationToken);

    /// <summary>Deletes a file of the folder; a file that is not there is no error (backups, AWK-108).</summary>
    /// <param name="place">Server and folder.</param>
    /// <param name="fileName">The file's name.</param>
    /// <param name="cancellationToken">Cancels the call.</param>
    /// <returns>A task.</returns>
    Task DeleteAsync(SftpPlace place, string fileName, CancellationToken cancellationToken);
}
