// SPDX-License-Identifier: AGPL-3.0-only
namespace Askwerk.Application.Backups;

/// <summary>How much a backup holds, shown before a restore (W61 C).</summary>
/// <param name="Organisations">Organisations.</param>
/// <param name="People">People with an account.</param>
/// <param name="Surveys">Surveys.</param>
/// <param name="Responses">Responses.</param>
/// <param name="Files">Files in the data directory.</param>
public sealed record BackupCounts(int Organisations, int People, int Surveys, int Responses, int Files);

/// <summary>What the installation says about itself when a backup is made.</summary>
/// <param name="AskwerkVersion">The running version.</param>
/// <param name="LastMigration">The last database migration applied; a restore refuses one it does not know.</param>
/// <param name="CreatedAt">When the backup was made (UTC).</param>
/// <param name="InstanceName">The installation's name.</param>
/// <param name="Counts">How much it holds.</param>
/// <param name="DataKeyFingerprint">A fingerprint of the data key, never the key itself.</param>
public sealed record BackupFacts(string AskwerkVersion, string LastMigration, DateTimeOffset CreatedAt, string InstanceName, BackupCounts Counts, string DataKeyFingerprint);

/// <summary>One part of a backup.</summary>
/// <param name="Path">database.dump, or files/ followed by the path in the data directory.</param>
/// <param name="Size">Bytes.</param>
/// <param name="Sha256">SHA-256 of the content, lower-case hex.</param>
public sealed record BackupPart(string Path, long Size, string Sha256);

/// <summary>The manifest, the last entry of every backup (W61, AWK-108).</summary>
/// <param name="Format">The archive format; 1.</param>
/// <param name="AskwerkVersion">The version that made it.</param>
/// <param name="LastMigration">The last database migration it holds.</param>
/// <param name="CreatedAt">When it was made (UTC).</param>
/// <param name="InstanceName">The installation's name.</param>
/// <param name="Counts">How much it holds.</param>
/// <param name="DataKeyFingerprint">A fingerprint of the data key it was made with.</param>
/// <param name="Encrypted">Whether it is encrypted with a password.</param>
/// <param name="Parts">Every part with its size and checksum.</param>
public sealed record BackupManifest(
    int Format,
    string AskwerkVersion,
    string LastMigration,
    DateTimeOffset CreatedAt,
    string InstanceName,
    BackupCounts Counts,
    string DataKeyFingerprint,
    bool Encrypted,
    IReadOnlyList<BackupPart> Parts)
{
    /// <summary>The bytes of all parts together.</summary>
    public long Size => Parts.Sum(part => part.Size);
}

/// <summary>Why an archive cannot be read, as a stable code.</summary>
/// <param name="code">One of the constants.</param>
/// <param name="message">Details for the log.</param>
public sealed class BackupArchiveException(string code, string message) : Exception(message)
{
    /// <summary>The file is not an Askwerk backup.</summary>
    public const string NotABackup = "not-a-backup";

    /// <summary>The backup is encrypted and no password was given.</summary>
    public const string PasswordRequired = "password-required";

    /// <summary>The password is not the one it was made with.</summary>
    public const string PasswordWrong = "password-wrong";

    /// <summary>The backup is damaged, cut off or changed.</summary>
    public const string Damaged = "damaged";

    /// <summary>A stable code.</summary>
    public string Code { get; } = code;
}
