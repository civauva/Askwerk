// SPDX-License-Identifier: AGPL-3.0-only
using System.Net;
using System.Net.Mail;
using System.Text.RegularExpressions;
using Askwerk.Application.Email;
using Askwerk.Application.Setup;
using Microsoft.AspNetCore.DataProtection;

namespace Askwerk.Api.Identity;

/// <summary>Encrypts stored secrets with the instance's data-protection keys.</summary>
public sealed class DataProtectionSecrets(IDataProtectionProvider protection) : ISecretProtector
{
    private readonly IDataProtector _protector = protection.CreateProtector("askwerk.secrets.v1");

    /// <inheritdoc />
    public string Protect(string secret) => _protector.Protect(secret);

    /// <inheritdoc />
    public string Unprotect(string protectedSecret) => _protector.Unprotect(protectedSecret);
}

/// <summary>
/// Sends through the SMTP server with .NET's built-in client (no extra dependency); STARTTLS is required unless an
/// administrator allowed plain mail (AWK-102).
/// </summary>
public sealed class SmtpEmailSender : IEmailSender
{
    /// <inheritdoc />
    public async Task SendAsync(SmtpSettings smtp, EmailMessage message, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(smtp);
        ArgumentNullException.ThrowIfNull(message);

        using var client = new SmtpClient(smtp.Host, smtp.Port) { EnableSsl = !smtp.Plain };

        if (!string.IsNullOrEmpty(smtp.UserName))
        {
            client.Credentials = new NetworkCredential(smtp.UserName, smtp.Password);
        }

        using var mail = new MailMessage(MailAddress(smtp.Sender, smtp.SenderName), new MailAddress(message.To)) { Subject = message.Subject, Body = message.Body };

        // Plain text first, HTML as the alternative mail clients prefer when they can show it.
        if (message.Html is { } html)
        {
            mail.AlternateViews.Add(AlternateView.CreateAlternateViewFromString(html, System.Text.Encoding.UTF8, "text/html"));
        }

        // Attachments, e.g. a file delivery's file (W49, AWK-105); the streams live as long as the message.
        foreach (var attachment in message.Attachments ?? [])
        {
            mail.Attachments.Add(new Attachment(new MemoryStream(attachment.Content), attachment.FileName, attachment.ContentType));
        }

        try
        {
            await client.SendMailAsync(mail, cancellationToken);
        }
        catch (SmtpFailedRecipientException exception) when (exception.StatusCode is SmtpStatusCode.MailboxUnavailable or SmtpStatusCode.MailboxNameNotAllowed or SmtpStatusCode.UserNotLocalTryAlternatePath or SmtpStatusCode.ExceededStorageAllocation)
        {
            throw new EmailRejectedException(exception.Message);
        }
    }

    /// <summary>The From address; without a name of its own it carries the installation's (AWK-100), e.g. Acme Surveys &lt;surveys@acme.at&gt;.</summary>
    /// <param name="sender">The configured sender.</param>
    /// <param name="name">The installation's name.</param>
    /// <returns>The address.</returns>
    public static MailAddress MailAddress(string sender, string? name)
    {
        var address = new MailAddress(sender);

        return string.IsNullOrWhiteSpace(address.DisplayName) && !string.IsNullOrWhiteSpace(name) ? new MailAddress(address.Address, name.Trim()) : address;
    }
}

/// <summary>The instance's SMTP settings, with the password decrypted; null while email is not set up.</summary>
public sealed class EmailSettingsProvider(IInstanceSettingsRepository settings, ISecretProtector secrets)
{
    /// <summary>Reads the settings.</summary>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The SMTP settings and the instance's base address and language, or null.</returns>
    public async Task<(SmtpSettings Smtp, string BaseAddress, string Language)?> FindAsync(CancellationToken cancellationToken)
    {
        var stored = await settings.FindAsync(cancellationToken);

        if (stored?.SmtpHost is null || stored.SmtpSender is null)
        {
            return null;
        }

        var password = stored.SmtpPassword is null ? null : secrets.Unprotect(stored.SmtpPassword);

        return (new SmtpSettings(stored.SmtpHost, stored.SmtpPort ?? 587, stored.SmtpUserName, password, stored.SmtpSender, stored.Name, stored.SmtpPlain), stored.BaseAddress, stored.DefaultLanguage);
    }
}

/// <summary>
/// Short, factual account emails in German and English (ui-design-system.md, voice), under the installation's name
/// (AWK-100), as plain text with a simple HTML part: the name on top, paragraphs, and links that can be clicked.
/// </summary>
public static partial class EmailTexts
{
    /// <summary>The name system emails go under when the installation has none.</summary>
    public const string DefaultProduct = "Askwerk";

    /// <summary>The installation's name for the emails sent through these settings.</summary>
    /// <param name="smtp">The settings, with the installation's name as the sender's name.</param>
    /// <returns>The name, or Askwerk.</returns>
    public static string Product(SmtpSettings smtp) => smtp is null || string.IsNullOrWhiteSpace(smtp.SenderName) ? DefaultProduct : smtp.SenderName.Trim();

    /// <summary>The test email of setup step 4 and Installation.</summary>
    /// <param name="to">Recipient.</param>
    /// <param name="language">de or en.</param>
    /// <param name="product">The installation's name.</param>
    /// <returns>The message.</returns>
    public static EmailMessage Test(string to, string language, string product = DefaultProduct) => German(language)
        ? Mail(to, product, $"{product}: Test-E-Mail", $"Diese E-Mail kommt von {product}. Der E-Mail-Versand funktioniert.")
        : Mail(to, product, $"{product}: Test email", $"This email comes from {product}. Sending email works.");

    /// <summary>The password reset link.</summary>
    /// <param name="to">Recipient.</param>
    /// <param name="link">The reset link.</param>
    /// <param name="language">de or en.</param>
    /// <param name="product">The installation's name.</param>
    /// <returns>The message.</returns>
    public static EmailMessage PasswordReset(string to, string link, string language, string product = DefaultProduct) => German(language)
        ? Mail(to, product, $"{product}: Passwort zurücksetzen", $"Mit diesem Link setzen Sie ein neues Passwort. Er funktioniert einmal, 30 Minuten lang:\n\n{link}\n\nWenn Sie das nicht angefordert haben, ignorieren Sie diese E-Mail.")
        : Mail(to, product, $"{product}: Reset your password", $"Use this link to set a new password. It works once, for 30 minutes:\n\n{link}\n\nIf you did not ask for this, ignore this email.");

    /// <summary>The notice after the password was reset or changed (AWK-100), so a change by someone else does not go unnoticed.</summary>
    /// <param name="to">Recipient.</param>
    /// <param name="signIn">The sign-in page (the installation's address), where "Forgot password" is.</param>
    /// <param name="language">de or en.</param>
    /// <param name="product">The installation's name.</param>
    /// <returns>The message.</returns>
    public static EmailMessage PasswordChanged(string to, string signIn, string language, string product = DefaultProduct) => German(language)
        ? Mail(to, product, $"{product}: Ihr Passwort wurde geändert", $"Das Passwort für {to} wurde gerade geändert.\n\nWenn Sie das nicht waren, setzen Sie Ihr Passwort sofort mit „Passwort vergessen“ zurück:\n\n{signIn}")
        : Mail(to, product, $"{product}: Your password was changed", $"The password for {to} was just changed.\n\nIf this was not you, reset your password at once with “Forgot password”:\n\n{signIn}");

    /// <summary>The notice after a lockout.</summary>
    /// <param name="to">Recipient.</param>
    /// <param name="until">When signing in is possible again.</param>
    /// <param name="language">de or en.</param>
    /// <param name="product">The installation's name.</param>
    /// <returns>The message.</returns>
    public static EmailMessage Lockout(string to, DateTimeOffset until, string language, string product = DefaultProduct) => German(language)
        ? Mail(to, product, $"{product}: Anmeldung pausiert", $"Nach 5 falschen Passwörtern ist die Anmeldung für Ihr Konto bis {until:HH:mm} UTC pausiert. Wenn Sie das nicht waren, setzen Sie Ihr Passwort zurück.")
        : Mail(to, product, $"{product}: Sign-in paused", $"After 5 wrong passwords, signing in to your account is paused until {until:HH:mm} UTC. If this was not you, reset your password.");

    /// <summary>An invitation into an organisation (AWK-30).</summary>
    /// <param name="to">Recipient.</param>
    /// <param name="organisation">The organisation's name.</param>
    /// <param name="invitedBy">Who invites.</param>
    /// <param name="link">The link to join; it works once, for 7 days.</param>
    /// <param name="language">de or en.</param>
    /// <param name="product">The installation's name.</param>
    /// <returns>The message.</returns>
    public static EmailMessage MemberInvitation(string to, string organisation, string invitedBy, string link, string language, string product = DefaultProduct) => German(language)
        ? Mail(to, product, $"Einladung zu {organisation} auf {product}", $"{invitedBy} lädt Sie zu {organisation} auf {product} ein.\n\nMit diesem Link treten Sie bei. Er funktioniert einmal, 7 Tage lang:\n\n{link}\n\nWenn Sie das nicht erwartet haben, ignorieren Sie diese E-Mail.")
        : Mail(to, product, $"Invitation to {organisation} on {product}", $"{invitedBy} invites you to {organisation} on {product}.\n\nUse this link to join. It works once, for 7 days:\n\n{link}\n\nIf you did not expect this, ignore this email.");

    /// <summary>A partnership ended (W52, AWK-85), to the partner's owners.</summary>
    /// <param name="to">Recipient.</param>
    /// <param name="partner">The partner's name.</param>
    /// <param name="customer">The customer's name.</param>
    /// <param name="language">de or en.</param>
    /// <param name="product">The installation's name.</param>
    /// <returns>The message.</returns>
    public static EmailMessage PartnershipEnded(string to, string partner, string customer, string language, string product = DefaultProduct) => German(language)
        ? Mail(to, product, $"{product}: {customer} wird nicht mehr von {partner} betreut", $"Die Partnerschaft zwischen {partner} und {customer} ist beendet. Ihr Team hat keinen Zugang mehr zu {customer}; die Organisation bleibt mit ihren Daten bestehen.\n\nDas Protokoll von {partner} hält fest, wer sie beendet hat.")
        : Mail(to, product, $"{product}: {partner} no longer supports {customer}", $"The partnership between {partner} and {customer} has ended. Your team no longer has access to {customer}; the organisation stays, with its data.\n\nThe audit log of {partner} records who ended it.");

    /// <summary>A backup failed (W61, AWK-108), to the installation administrators.</summary>
    /// <param name="to">Recipient.</param>
    /// <param name="reason">Why, in words.</param>
    /// <param name="link">The Backups page.</param>
    /// <param name="language">de or en.</param>
    /// <param name="product">The installation's name.</param>
    /// <returns>The message.</returns>
    public static EmailMessage BackupFailed(string to, string reason, string link, string language, string product = DefaultProduct) => German(language)
        ? Mail(to, product, $"{product}: Sicherung fehlgeschlagen", $"Die Sicherung von {product} ist fehlgeschlagen: {reason}\n\nUnter Sicherungen sehen Sie die Einzelheiten und können es erneut versuchen:\n\n{link}")
        : Mail(to, product, $"{product}: Backup failed", $"The backup of {product} failed: {reason}\n\nBackups shows the details and lets you try again:\n\n{link}");

    /// <summary>An audit log was changed in the database (W64, AWK-112), to the installation administrators and the organisation's owners.</summary>
    /// <param name="to">Recipient.</param>
    /// <param name="organisation">The organisation whose log it is; null for the installation's log.</param>
    /// <param name="brokenAt">The first entry that no longer matches.</param>
    /// <param name="link">The Audit log page.</param>
    /// <param name="language">de or en.</param>
    /// <param name="product">The installation's name.</param>
    /// <returns>The message.</returns>
    public static EmailMessage AuditLogBroken(string to, string? organisation, long brokenAt, string link, string language, string product = DefaultProduct) => German(language)
        ? Mail(to, product, $"{product}: Protokoll verändert", $"Im Protokoll {(organisation is null ? $"von {product}" : $"von {organisation}")} wurde Eintrag {brokenAt} in der Datenbank geändert oder entfernt. {product} ändert sein Protokoll nie; jemand mit direktem Zugriff auf die Datenbank hat das getan. Die Einträge vor {brokenAt} sind unverändert.\n\nExportieren Sie das Protokoll jetzt und bewahren Sie eine Sicherung von vor der Änderung auf:\n\n{link}")
        : Mail(to, product, $"{product}: Audit log changed", $"In the audit log {(organisation is null ? $"of {product}" : $"of {organisation}")}, entry {brokenAt} was changed or removed in the database. {product} never changes its log, so someone with direct access to the database did. Entries before {brokenAt} are as they were written.\n\nExport the log now and keep a backup from before the change:\n\n{link}");

    private static bool German(string language) => language.StartsWith("de", StringComparison.OrdinalIgnoreCase);

    /// <summary>The text, and the same as simple HTML: the installation's name on top, the paragraphs, links as links.</summary>
    private static EmailMessage Mail(string to, string product, string subject, string text)
    {
        var paragraphs = text.Split("\n\n").Select(paragraph =>
        {
            var encoded = WebUtility.HtmlEncode(paragraph).Replace("\n", "<br>", StringComparison.Ordinal);
            var linked = Link().Replace(encoded, match => $"<a href=\"{match.Value}\" style=\"color:#1a1a1a;word-break:break-all\">{match.Value}</a>");

            return $"<p style=\"margin:0 0 16px\">{linked}</p>";
        });
        var html = string.Concat(
            "<!doctype html><html><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width\"></head>",
            "<body style=\"margin:0;padding:24px 16px;background:#f5f3ef;font:15px/1.5 Arial,Helvetica,sans-serif;color:#1a1a1a\">",
            "<table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" style=\"max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e2ded6\"><tr><td style=\"padding:28px 32px\">",
            $"<p style=\"margin:0 0 20px;font-weight:700;font-size:13px;letter-spacing:.04em;text-transform:uppercase;color:#6b665e\">{WebUtility.HtmlEncode(product)}</p>",
            string.Concat(paragraphs),
            "</td></tr></table></body></html>");

        return new EmailMessage(to, subject, text, html);
    }

    [GeneratedRegex(@"https?://[^\s<]+")]
    private static partial Regex Link();
}
