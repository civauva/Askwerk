// SPDX-License-Identifier: AGPL-3.0-only
using System.Text;
using Askwerk.Application.Backups;

namespace Askwerk.Tests.Application.Backups;

/// <summary>
/// The backup archive (W61, AWK-108): the database dump and the data directory's files with a manifest, optionally
/// encrypted with a password. Reading checks everything, so a damaged, cut-off or changed archive is refused.
/// </summary>
public sealed class BackupArchiveTests : IDisposable
{
    private static readonly BackupFacts Facts = new("0.3.0", "20261209120000_Backups", new DateTimeOffset(2026, 12, 9, 3, 0, 0, TimeSpan.Zero), "Surveys at Example", new BackupCounts(4, 37, 128, 52310, 3), "fingerprint");

    private readonly string folder = Directory.CreateTempSubdirectory("askwerk-backup-test-").FullName;

    public void Dispose() => Directory.Delete(folder, recursive: true);

    [Fact]
    public async Task Read_PlainArchive_ReturnsTheManifestAndEveryPart()
    {
        var archive = await WriteAsync(password: null);

        var (manifest, parts) = await ReadAsync(archive, password: null);

        Assert.Equal(("0.3.0", "20261209120000_Backups", "Surveys at Example", 52310, false), (manifest.AskwerkVersion, manifest.LastMigration, manifest.InstanceName, manifest.Counts.Responses, manifest.Encrypted));
        Assert.Equal("THE DUMP", parts["database.dump"]);
        Assert.Equal("KEY", parts["files/data-key"]);
        Assert.Equal("PICTURE", parts["files/assets/t1/a.webp"]);
        Assert.Equal(["database.dump", "files/assets/t1/a.webp", "files/data-key"], manifest.Parts.Select(part => part.Path).Order());
    }

    [Fact]
    public async Task Read_WithTheRightPassword_ReturnsTheSameAndTheBytesHideTheContent()
    {
        var archive = await WriteAsync(password: "correct horse");

        var (manifest, parts) = await ReadAsync(archive, password: "correct horse");

        Assert.True(manifest.Encrypted);
        Assert.Equal("PICTURE", parts["files/assets/t1/a.webp"]);
        Assert.DoesNotContain("PICTURE", Encoding.Latin1.GetString(archive), StringComparison.Ordinal);
        Assert.DoesNotContain("Surveys at Example", Encoding.Latin1.GetString(archive), StringComparison.Ordinal);
    }

    [Fact]
    public async Task Read_WrongPassword_IsRefusedAsWrongPassword()
    {
        var archive = await WriteAsync(password: "correct horse");

        var error = await Assert.ThrowsAsync<BackupArchiveException>(() => ReadAsync(archive, password: "wrong horse"));

        Assert.Equal(BackupArchiveException.PasswordWrong, error.Code);
    }

    [Fact]
    public async Task Read_EncryptedWithoutPassword_AsksForOne()
    {
        var archive = await WriteAsync(password: "correct horse");

        var error = await Assert.ThrowsAsync<BackupArchiveException>(() => ReadAsync(archive, password: null));

        Assert.Equal(BackupArchiveException.PasswordRequired, error.Code);
    }

    [Fact]
    public async Task Peek_TellsWhetherAPasswordIsNeeded()
    {
        Assert.True(await BackupArchive.IsEncryptedAsync(new MemoryStream(await WriteAsync(password: "p")), TestContext.Current.CancellationToken));
        Assert.False(await BackupArchive.IsEncryptedAsync(new MemoryStream(await WriteAsync(password: null)), TestContext.Current.CancellationToken));
    }

    [Fact]
    public async Task Read_SomethingElse_IsNotABackup()
    {
        var error = await Assert.ThrowsAsync<BackupArchiveException>(() => ReadAsync(Encoding.UTF8.GetBytes("PK\u0003\u0004 a zip file, not a backup"), password: null));

        Assert.Equal(BackupArchiveException.NotABackup, error.Code);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("correct horse")]
    public async Task Read_OneByteChanged_IsDamaged(string? password)
    {
        var archive = await WriteAsync(password);
        var plain = Encoding.Latin1.GetString(archive);
        var at = password is null ? plain.IndexOf("PICTURE", StringComparison.Ordinal) : archive.Length / 2;
        archive[at] ^= 0x20;

        var error = await Assert.ThrowsAsync<BackupArchiveException>(() => ReadAsync(archive, password));

        Assert.Equal(BackupArchiveException.Damaged, error.Code);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("correct horse")]
    public async Task Read_CutOff_IsDamaged(string? password)
    {
        var archive = await WriteAsync(password);

        var error = await Assert.ThrowsAsync<BackupArchiveException>(() => ReadAsync(archive[..(archive.Length - 700)], password));

        Assert.Equal(BackupArchiveException.Damaged, error.Code);
    }

    [Fact]
    public async Task Read_ManyChunks_RoundTrips()
    {
        var big = new byte[(3 * BackupArchive.ChunkSize) + 123];
        new Random(7).NextBytes(big);
        await File.WriteAllBytesAsync(Path.Combine(folder, "dump"), big, TestContext.Current.CancellationToken);
        var output = new MemoryStream();
        await BackupArchive.WriteAsync(output, Facts, Path.Combine(folder, "dump"), folder, [], "p", TestContext.Current.CancellationToken);
        byte[]? read = null;

        await BackupArchive.ReadAsync(new MemoryStream(output.ToArray()), "p", path => path == "database.dump" ? new CapturingStream(bytes => read = bytes) : null, TestContext.Current.CancellationToken);

        Assert.Equal(big, read);
    }

    private async Task<byte[]> WriteAsync(string? password)
    {
        var dump = Path.Combine(folder, "database.dump");
        await File.WriteAllTextAsync(dump, "THE DUMP", TestContext.Current.CancellationToken);
        var data = Path.Combine(folder, "data");
        Directory.CreateDirectory(Path.Combine(data, "assets", "t1"));
        await File.WriteAllTextAsync(Path.Combine(data, "data-key"), "KEY", TestContext.Current.CancellationToken);
        await File.WriteAllTextAsync(Path.Combine(data, "assets", "t1", "a.webp"), "PICTURE", TestContext.Current.CancellationToken);
        var output = new MemoryStream();

        await BackupArchive.WriteAsync(output, Facts, dump, data, ["data-key", "assets/t1/a.webp"], password, TestContext.Current.CancellationToken);

        return output.ToArray();
    }

    private static async Task<(BackupManifest Manifest, Dictionary<string, string> Parts)> ReadAsync(byte[] archive, string? password)
    {
        var parts = new Dictionary<string, string>();
        var manifest = await BackupArchive.ReadAsync(new MemoryStream(archive), password, path => new CapturingStream(bytes => parts[path] = Encoding.UTF8.GetString(bytes)), TestContext.Current.CancellationToken);

        return (manifest, parts);
    }

    /// <summary>Collects what is written and hands it over when disposed.</summary>
    private sealed class CapturingStream(Action<byte[]> done) : MemoryStream
    {
        protected override void Dispose(bool disposing)
        {
            if (disposing)
            {
                done(ToArray());
            }

            base.Dispose(disposing);
        }
    }
}
