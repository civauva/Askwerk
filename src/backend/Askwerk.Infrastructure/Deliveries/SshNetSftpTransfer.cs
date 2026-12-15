// SPDX-License-Identifier: AGPL-3.0-only
using System.Net.Sockets;
using System.Text;
using Askwerk.Application.Deliveries;
using Renci.SshNet;
using Renci.SshNet.Common;

namespace Askwerk.Infrastructure.Deliveries;

/// <summary>
/// SFTP through SSH.NET (W49, AWK-105). The host key is checked on every connection: the first one returns the key
/// to pin, a pinned key that no longer matches refuses the connection, so a file never goes to a stranger.
/// </summary>
public sealed class SshNetSftpTransfer : ISftpTransfer
{
    private static readonly TimeSpan Timeout = TimeSpan.FromSeconds(30);

    /// <inheritdoc />
    public async Task<string> UploadAsync(SftpPlace place, string fileName, Stream content, CancellationToken cancellationToken) =>
        (await RunAsync(place, client =>
        {
            client.UploadFile(content, Combine(place.Folder, Safe(fileName)), canOverride: true);

            return 0;
        }, cancellationToken)).HostKey;

    /// <inheritdoc />
    public async Task<(IReadOnlyList<SftpFile> Files, string HostKey)> ListAsync(SftpPlace place, CancellationToken cancellationToken)
    {
        var (files, key) = await RunAsync(place, client =>
            (IReadOnlyList<SftpFile>)[.. client.ListDirectory(place.Folder).Where(file => file.IsRegularFile).Select(file => new SftpFile(file.Name, file.Length)).OrderBy(file => file.Name, StringComparer.Ordinal)], cancellationToken);

        return (files, key);
    }

    /// <inheritdoc />
    public async Task<byte[]> DownloadAsync(SftpPlace place, string fileName, CancellationToken cancellationToken) =>
        (await RunAsync(place, client =>
        {
            using var buffer = new MemoryStream();
            client.DownloadFile(Combine(place.Folder, Safe(fileName)), buffer);

            return buffer.ToArray();
        }, cancellationToken)).Result;

    /// <inheritdoc />
    public Task MoveAsync(SftpPlace place, string fileName, string subfolder, CancellationToken cancellationToken) =>
        RunAsync(place, client =>
        {
            var target = Combine(place.Folder, Safe(subfolder));

            if (!client.Exists(target))
            {
                client.CreateDirectory(target);
            }

            var moved = Combine(target, Safe(fileName));

            if (client.Exists(moved))
            {
                client.DeleteFile(moved);
            }

            client.RenameFile(Combine(place.Folder, Safe(fileName)), moved);

            return 0;
        }, cancellationToken);

    /// <inheritdoc />
    public Task DownloadToAsync(SftpPlace place, string fileName, Stream target, CancellationToken cancellationToken) =>
        RunAsync(place, client =>
        {
            client.DownloadFile(Combine(place.Folder, Safe(fileName)), target);

            return 0;
        }, cancellationToken);

    /// <inheritdoc />
    public Task DeleteAsync(SftpPlace place, string fileName, CancellationToken cancellationToken) =>
        RunAsync(place, client =>
        {
            var path = Combine(place.Folder, Safe(fileName));

            if (client.Exists(path))
            {
                client.DeleteFile(path);
            }

            return 0;
        }, cancellationToken);

    private static async Task<(T Result, string HostKey)> RunAsync<T>(SftpPlace place, Func<SftpClient, T> work, CancellationToken cancellationToken)
    {
        string? seen = null;
        var changed = false;

        using var client = new SftpClient(Connection(place)) { OperationTimeout = Timeout };
        client.HostKeyReceived += (_, key) =>
        {
            seen = key.FingerPrintSHA256;
            changed = place.HostKey is { } pinned && !string.Equals(pinned, seen, StringComparison.Ordinal);
            key.CanTrust = !changed;
        };

        try
        {
            await client.ConnectAsync(cancellationToken);

            return await Task.Run(() => (work(client), seen ?? ""), cancellationToken);
        }
        catch (Exception exception) when (exception is not OperationCanceledException and not SftpTransferException)
        {
            throw Explain(exception, changed);
        }
        finally
        {
            if (client.IsConnected)
            {
                client.Disconnect();
            }
        }
    }

    private static ConnectionInfo Connection(SftpPlace place)
    {
        AuthenticationMethod method = place.IsPrivateKey
            ? new PrivateKeyAuthenticationMethod(place.UserName, new PrivateKeyFile(new MemoryStream(Encoding.UTF8.GetBytes(place.Secret!))))
            : new PasswordAuthenticationMethod(place.UserName, place.Secret ?? "");

        return new ConnectionInfo(place.Host, place.Port, place.UserName, method) { Timeout = Timeout };
    }

    private static SftpTransferException Explain(Exception exception, bool hostKeyChanged) => exception switch
    {
        _ when hostKeyChanged => new SftpTransferException("host-key-changed", "The server's host key is not the one pinned on the first connection."),
        SshAuthenticationException => new SftpTransferException("sign-in-failed", exception.Message),
        SocketException or SshOperationTimeoutException => new SftpTransferException("host-unreachable", exception.Message),
        SftpPathNotFoundException => new SftpTransferException("folder-missing", exception.Message),
        SftpPermissionDeniedException => new SftpTransferException("not-allowed", exception.Message),
        _ => new SftpTransferException("failed", exception.Message),
    };

    private static string Combine(string folder, string name) => folder.TrimEnd('/') + "/" + name;

    // A name, never a path: no folders, no way up.
    private static string Safe(string name)
    {
        var clean = Path.GetFileName(name.Replace('\\', '/'));

        return clean.Length == 0 || clean is "." or ".." ? throw new SftpTransferException("failed", "Not a file name.") : clean;
    }
}
