// SPDX-License-Identifier: AGPL-3.0-only
using System.Collections.Frozen;

namespace Askwerk.Api.App.Auditing;

/// <summary>
/// What each audit action means in plain words, in English and German, and which kind of activity it belongs to
/// (W64, AWK-112). The screen and the CSV export read the same sentences. An action that is not listed shows its
/// code, so a new action is never hidden.
/// </summary>
public static class AuditTexts
{
    /// <summary>The kinds the list filters by.</summary>
    public static readonly IReadOnlyList<string> Kinds = ["people", "surveys", "results", "settings", "integrations"];

    private static readonly (string Action, string En, string De)[] Table =
    [
        ("api-key.created", "Created an API key", "Hat einen API-Schlüssel erstellt"),
        ("api-key.revoked", "Revoked an API key", "Hat einen API-Schlüssel widerrufen"),
        ("asset.picture-used", "Used a picture", "Hat ein Bild verwendet"),
        ("asset.uploaded", "Uploaded a picture", "Hat ein Bild hochgeladen"),
        ("audit.broken", "Found the log changed", "Hat eine Änderung im Protokoll gefunden"),
        ("audit.exported", "Exported the audit log", "Hat das Protokoll exportiert"),
        ("backup.deleted", "Deleted a backup", "Hat eine Sicherung gelöscht"),
        ("backup.downloaded", "Downloaded a backup", "Hat eine Sicherung heruntergeladen"),
        ("backup.failed", "A backup failed", "Eine Sicherung ist fehlgeschlagen"),
        ("backup.made", "Made a backup", "Hat eine Sicherung erstellt"),
        ("backup.schedule-changed", "Changed the backup settings", "Hat die Sicherungseinstellungen geändert"),
        ("bridge.mapping-changed", "Changed a bridge step", "Hat einen Schritt der Brücke geändert"),
        ("bridge.mapping-created", "Added a bridge step", "Hat einen Schritt zur Brücke hinzugefügt"),
        ("bridge.mapping-paused", "Paused a bridge step", "Hat einen Schritt der Brücke pausiert"),
        ("bridge.mapping-removed", "Removed a bridge step", "Hat einen Schritt der Brücke entfernt"),
        ("bridge.mapping-replayed", "Sent answers through a bridge again", "Hat Antworten erneut über die Brücke gesendet"),
        ("bridge.mapping-run", "Asked a bridge to fetch people now", "Hat eine Brücke gebeten, jetzt Personen zu holen"),
        ("bridge.mapping-restored", "Restored a bridge step", "Hat einen Schritt der Brücke wiederhergestellt"),
        ("bridge.mapping-resumed", "Resumed a bridge step", "Hat einen Schritt der Brücke fortgesetzt"),
        ("bridge.mapping-tested", "Tested a bridge step", "Hat einen Schritt der Brücke getestet"),
        ("bridge.paired", "Connected a bridge", "Hat eine Brücke verbunden"),
        ("bridge.recipe-removed", "Removed a bridge recipe", "Hat ein Rezept der Brücke entfernt"),
        ("bridge.recipe-saved", "Saved a bridge recipe", "Hat ein Rezept der Brücke gespeichert"),
        ("bridge.removed", "Removed a bridge", "Hat eine Brücke entfernt"),
        ("bridge.renamed", "Renamed a bridge", "Hat eine Brücke umbenannt"),
        ("connection.created", "Added a connection", "Hat eine Verbindung hinzugefügt"),
        ("connection.paused", "Paused a connection", "Hat eine Verbindung pausiert"),
        ("connection.removed", "Removed a connection", "Hat eine Verbindung entfernt"),
        ("connection.resumed", "Resumed a connection", "Hat eine Verbindung fortgesetzt"),
        ("connection.secrets-changed", "Changed a connection's credentials", "Hat die Zugangsdaten einer Verbindung geändert"),
        ("connection.updated", "Changed a connection", "Hat eine Verbindung geändert"),
        ("contact.added", "Added a contact", "Hat einen Kontakt hinzugefügt"),
        ("contact.changed", "Changed a contact", "Hat einen Kontakt geändert"),
        ("contact.removed", "Removed a contact", "Hat einen Kontakt entfernt"),
        ("contacts.exported", "Exported contacts", "Hat Kontakte exportiert"),
        ("contacts.group-deleted", "Deleted a contact group", "Hat eine Kontaktgruppe gelöscht"),
        ("contacts.imported", "Imported contacts", "Hat Kontakte importiert"),
        ("contacts.joined-group", "Added contacts to a group", "Hat Kontakte zu einer Gruppe hinzugefügt"),
        ("contacts.left-group", "Took contacts out of a group", "Hat Kontakte aus einer Gruppe genommen"),
        ("contacts.removed", "Removed contacts", "Hat Kontakte entfernt"),
        ("privacy.person-erased", "Erased a person's data", "Hat die Daten einer Person gelöscht"),
        ("responses.purged", "Deleted responses older than they are kept", "Hat Antworten gelöscht, die älter sind als ihre Aufbewahrungsfrist"),
        ("domain.added", "Added a domain", "Hat eine Domain hinzugefügt"),
        ("domain.failed", "A domain stopped working", "Eine Domain funktioniert nicht mehr"),
        ("domain.primary-chosen", "Chose the main domain", "Hat die Hauptdomain gewählt"),
        ("domain.removed", "Removed a domain", "Hat eine Domain entfernt"),
        ("domain.verified", "A domain was verified", "Eine Domain wurde bestätigt"),
        ("embed.session-started", "Opened Askwerk inside another app", "Hat Askwerk in einer anderen Anwendung geöffnet"),
        ("embedding.changed", "Changed where Askwerk may be embedded", "Hat geändert, wo Askwerk eingebettet werden darf"),
        ("export.completed", "An export was ready", "Ein Export war fertig"),
        ("export.downloaded", "Downloaded an export", "Hat einen Export heruntergeladen"),
        ("file-delivery.changed", "Changed a file delivery", "Hat eine Dateiübergabe geändert"),
        ("file-delivery.created", "Added a file delivery", "Hat eine Dateiübergabe hinzugefügt"),
        ("file-delivery.deleted", "Removed a file delivery", "Hat eine Dateiübergabe entfernt"),
        ("file-delivery.key-trusted", "Trusted a server's key", "Hat dem Schlüssel eines Servers vertraut"),
        ("file-delivery.list-uploaded", "Uploaded a list of people", "Hat eine Personenliste hochgeladen"),
        ("file-delivery.paused", "Paused a file delivery", "Hat eine Dateiübergabe pausiert"),
        ("file-delivery.resumed", "Resumed a file delivery", "Hat eine Dateiübergabe fortgesetzt"),
        ("file-delivery.run", "Delivered answer files", "Hat Antwortdateien übergeben"),
        ("file-delivery.tested", "Tested a file delivery", "Hat eine Dateiübergabe getestet"),
        ("host-look.changed", "Changed the look inside another app", "Hat das Aussehen in einer anderen Anwendung geändert"),
        ("installation.admin-added", "Made someone an installation administrator", "Hat jemanden zur Installationsverwaltung gemacht"),
        ("installation.admin-removed", "Removed an installation administrator", "Hat jemanden aus der Installationsverwaltung entfernt"),
        ("installation.changed", "Changed the installation settings", "Hat die Installationseinstellungen geändert"),
        ("instance.initialized", "Askwerk started for the first time", "Askwerk wurde zum ersten Mal gestartet"),
        ("invitation.revoked", "Withdrew an invitation", "Hat eine Einladung zurückgezogen"),
        ("member.invited", "Invited a member", "Hat ein Mitglied eingeladen"),
        ("member.joined", "Joined the organisation", "Ist der Organisation beigetreten"),
        ("member.left", "Left the organisation", "Hat die Organisation verlassen"),
        ("member.partner-added", "Gave a partner's member access", "Hat einem Mitglied des Partners Zugang gegeben"),
        ("member.partner-removed", "Took a partner's member's access away", "Hat einem Mitglied des Partners den Zugang entzogen"),
        ("member.partner-role-changed", "Changed a partner member's role", "Hat die Rolle eines Partner-Mitglieds geändert"),
        ("member.removed", "Removed a member", "Hat ein Mitglied entfernt"),
        ("member.role-changed", "Changed a member's role", "Hat die Rolle eines Mitglieds geändert"),
        ("membership.created", "Became a member", "Wurde Mitglied"),
        ("message.saved", "Changed a message", "Hat eine Nachricht geändert"),
        ("oauth-client.created", "Added an app that signs in with OAuth", "Hat eine Anwendung mit OAuth-Anmeldung hinzugefügt"),
        ("oauth-client.revoked", "Revoked an OAuth app", "Hat eine OAuth-Anwendung widerrufen"),
        ("organisation.changed", "Changed the organisation's settings", "Hat die Einstellungen der Organisation geändert"),
        ("organisation.contacts-off", "Turned contacts off", "Hat Kontakte ausgeschaltet"),
        ("organisation.contacts-on", "Turned contacts on", "Hat Kontakte eingeschaltet"),
        ("organisation.created", "Created an organisation", "Hat eine Organisation erstellt"),
        ("organisation.deleted", "Deleted an organisation", "Hat eine Organisation gelöscht"),
        ("organisation.logo-removed", "Removed the logo", "Hat das Logo entfernt"),
        ("organisation.logo-set", "Changed the logo", "Hat das Logo geändert"),
        ("organisation.ownership-transferred", "Handed over the organisation", "Hat die Organisation übergeben"),
        ("organisation.retention-changed", "Changed how long responses are kept", "Hat geändert, wie lange Antworten aufbewahrt werden"),
        ("organisation.partner-marked", "Made an organisation a partner", "Hat eine Organisation zum Partner gemacht"),
        ("organisation.partner-unmarked", "Ended an organisation's partner role", "Hat die Partnerrolle einer Organisation beendet"),
        ("organisation.removed", "Removed an organisation", "Hat eine Organisation entfernt"),
        ("organisation.restored", "Restored an organisation", "Hat eine Organisation wiederhergestellt"),
        ("organisation.resumed", "Resumed an organisation", "Hat eine Organisation fortgesetzt"),
        ("organisation.supported-by", "Chose a supporting partner", "Hat einen betreuenden Partner gewählt"),
        ("organisation.suspended", "Suspended an organisation", "Hat eine Organisation gesperrt"),
        ("participant.changed", "Changed a person in a survey", "Hat eine Person in einer Umfrage geändert"),
        ("participant.reminders-off", "Stopped reminders for a person", "Hat Erinnerungen für eine Person beendet"),
        ("participant.reminders-on", "Turned reminders on for a person", "Hat Erinnerungen für eine Person eingeschaltet"),
        ("participants.exported", "Exported the people of a survey", "Hat die Personen einer Umfrage exportiert"),
        ("participants.invited", "Invited people", "Hat Personen eingeladen"),
        ("participants.invited-again", "Invited people again", "Hat Personen erneut eingeladen"),
        ("participants.links-exported", "Exported personal links", "Hat persönliche Links exportiert"),
        ("participants.reminded", "Reminded people", "Hat Personen erinnert"),
        ("participants.removed", "Removed people from a survey", "Hat Personen aus einer Umfrage entfernt"),
        ("participants.saved-to-contacts", "Saved people to contacts", "Hat Personen in die Kontakte übernommen"),
        ("partner.access-changed", "Changed a partner's access", "Hat den Zugang eines Partners geändert"),
        ("partner.customer-created", "Created a customer", "Hat einen Kunden erstellt"),
        ("partner.customer-linked", "Linked a customer", "Hat einen Kunden verknüpft"),
        ("partnership.ended", "Ended a partnership", "Hat eine Partnerschaft beendet"),
        ("response-file.downloaded", "Downloaded an answer file", "Hat eine Antwortdatei heruntergeladen"),
        ("response-files.downloaded", "Downloaded answer files", "Hat Antwortdateien heruntergeladen"),
        ("response.submitted", "Sent a response by the API", "Hat eine Antwort über die API gesendet"),
        ("response.withdrawn", "Withdrew a response", "Hat eine Antwort zurückgezogen"),
        ("results.exported", "Downloaded results", "Hat Ergebnisse heruntergeladen"),
        ("run.response-withdrawn", "A response was withdrawn", "Eine Antwort wurde zurückgezogen"),
        ("setup.completed", "Set up Askwerk", "Hat Askwerk eingerichtet"),
        ("sign-in.changed", "Changed how members sign in", "Hat die Anmeldung der Mitglieder geändert"),
        ("survey.approval-withdrawn", "Withdrew a survey's approval", "Hat die Freigabe einer Umfrage zurückgezogen"),
        ("survey.approved", "Approved a survey", "Hat eine Umfrage freigegeben"),
        ("survey.archived", "Archived a survey", "Hat eine Umfrage archiviert"),
        ("survey.closed", "Closed a survey", "Hat eine Umfrage beendet"),
        ("survey.closing-date-removed", "Removed a survey's closing date", "Hat das Enddatum einer Umfrage entfernt"),
        ("survey.closing-date-set", "Set a survey's closing date", "Hat das Enddatum einer Umfrage gesetzt"),
        ("survey.created", "Created a survey", "Hat eine Umfrage erstellt"),
        ("survey.created-from-sample", "Created a survey from an example", "Hat eine Umfrage aus einem Beispiel erstellt"),
        ("survey.definition-replaced", "Replaced a survey's draft", "Hat den Entwurf einer Umfrage ersetzt"),
        ("survey.duplicated", "Duplicated a survey", "Hat eine Umfrage dupliziert"),
        ("survey.embedding-changed", "Changed where a survey may be embedded", "Hat geändert, wo eine Umfrage eingebettet werden darf"),
        ("survey.import-note-closed", "Closed the notes from importing a survey", "Hat die Hinweise zum Import einer Umfrage geschlossen"),
        ("survey.imported", "Imported a survey from a file", "Hat eine Umfrage aus einer Datei importiert"),
        ("survey.look-changed", "Changed a survey's look", "Hat das Aussehen einer Umfrage geändert"),
        ("survey.anonymous-changed", "Changed whether responses are anonymous", "Hat geändert, ob Antworten anonym sind"),
        ("survey.one-response-changed", "Changed whether people may answer more than once", "Hat geändert, ob Personen mehrfach antworten dürfen"),
        ("survey.published", "Published a survey", "Hat eine Umfrage veröffentlicht"),
        ("survey.reminders-changed", "Changed a survey's reminders", "Hat die Erinnerungen einer Umfrage geändert"),
        ("survey.renamed", "Renamed a survey", "Hat eine Umfrage umbenannt"),
        ("survey.reopened", "Reopened a survey", "Hat eine Umfrage wieder geöffnet"),
        ("survey.restored", "Restored a survey", "Hat eine Umfrage wiederhergestellt"),
        ("survey.theme-chosen", "Chose a survey's theme", "Hat das Design einer Umfrage gewählt"),
        ("template.deleted", "Deleted a survey kit", "Hat ein Umfrage-Set gelöscht"),
        ("template.edited", "Changed a survey kit", "Hat ein Umfrage-Set geändert"),
        ("template.offered", "Offered a survey kit to customers", "Hat Kunden ein Umfrage-Set angeboten"),
        ("template.saved", "Saved a survey kit", "Hat ein Umfrage-Set gespeichert"),
        ("template.withdrawn", "Withdrew a survey kit from customers", "Hat ein Umfrage-Set für Kunden zurückgezogen"),
        ("tenant.created", "Created the organisation", "Hat die Organisation erstellt"),
        ("theme.changed", "Changed a theme", "Hat ein Design geändert"),
        ("theme.copied", "Copied a theme", "Hat ein Design kopiert"),
        ("theme.created", "Created a theme", "Hat ein Design erstellt"),
        ("theme.default-removed", "Removed the default theme", "Hat das Standarddesign entfernt"),
        ("theme.deleted", "Deleted a theme", "Hat ein Design gelöscht"),
        ("theme.made-default", "Made a theme the default", "Hat ein Design zum Standard gemacht"),
        ("theme.offered", "Offered a theme to customers", "Hat Kunden ein Design angeboten"),
        ("theme.withdrawn", "Withdrew a theme from customers", "Hat ein Design für Kunden zurückgezogen"),
        ("user.created", "Created an account", "Hat ein Konto erstellt"),
        ("user.deactivated", "Deactivated an account", "Hat ein Konto deaktiviert"),
        ("user.demos-shown-changed", "Changed whether examples are shown", "Hat geändert, ob Beispiele gezeigt werden"),
        ("user.locked-out", "Was locked out after failed sign-ins", "Wurde nach fehlgeschlagenen Anmeldungen gesperrt"),
        ("user.passkey-added", "Added a passkey", "Hat einen Passkey hinzugefügt"),
        ("user.passkey-removed", "Removed a passkey", "Hat einen Passkey entfernt"),
        ("user.password-changed", "Changed their password", "Hat das Passwort geändert"),
        ("user.password-reset", "Reset their password", "Hat das Passwort zurückgesetzt"),
        ("user.password-reset-requested", "Asked to reset their password", "Hat das Zurücksetzen des Passworts angefordert"),
        ("user.play-changed", "Changed how surveys are tried out", "Hat geändert, wie Umfragen ausprobiert werden"),
        ("user.preferences-changed", "Changed their preferences", "Hat die eigenen Einstellungen geändert"),
        ("user.provisioned", "Was added by the organisation's directory", "Wurde über das Verzeichnis der Organisation angelegt"),
        ("user.recovery-codes-renewed", "Renewed their recovery codes", "Hat die Wiederherstellungscodes erneuert"),
        ("user.seen-version-changed", "Read what's new", "Hat die Neuigkeiten gelesen"),
        ("user.sign-in-failed", "Failed to sign in", "Anmeldung fehlgeschlagen"),
        ("user.signed-in", "Signed in", "Hat sich angemeldet"),
        ("user.signed-in-passkey", "Signed in with a passkey", "Hat sich mit einem Passkey angemeldet"),
        ("user.signed-out-everywhere", "Signed out everywhere", "Hat sich überall abgemeldet"),
        ("user.two-factor-disabled", "Turned two-factor sign-in off", "Hat die Zwei-Faktor-Anmeldung ausgeschaltet"),
        ("user.two-factor-enabled", "Turned two-factor sign-in on", "Hat die Zwei-Faktor-Anmeldung eingeschaltet"),
        ("user.two-factor-failed", "Entered a wrong sign-in code", "Hat einen falschen Anmeldecode eingegeben"),
        ("user.two-factor-reset", "Reset someone's two-factor sign-in", "Hat die Zwei-Faktor-Anmeldung zurückgesetzt"),
        ("user.view-changed", "Changed their view", "Hat die eigene Ansicht geändert"),
        ("webhook.created", "Added a webhook", "Hat einen Webhook hinzugefügt"),
        ("webhook.deleted", "Removed a webhook", "Hat einen Webhook entfernt"),
        ("webhook.updated", "Changed a webhook", "Hat einen Webhook geändert"),
    ];

    private static readonly FrozenDictionary<string, (string En, string De)> Texts =
        Table.ToFrozenDictionary(row => row.Action, row => (row.En, row.De), StringComparer.Ordinal);

    /// <summary>Exceptions to the prefix rule in <see cref="KindOf"/>: taking data out is "results".</summary>
    private static readonly FrozenSet<string> TakingDataOut = FrozenSet.ToFrozenSet(
    [
        "audit.exported", "backup.downloaded", "contacts.exported", "export.completed", "export.downloaded", "participants.exported",
        "participants.links-exported", "response-file.downloaded", "response-files.downloaded", "results.exported",
    ], StringComparer.Ordinal);

    private static readonly (string Prefix, string Kind)[] Prefixes =
    [
        ("user.", "people"), ("member.", "people"), ("membership.", "people"), ("invitation.", "people"), ("installation.admin-", "people"),
        ("survey.", "surveys"), ("template.", "surveys"), ("theme.", "surveys"), ("asset.", "surveys"), ("message.", "surveys"),
        ("participant.", "surveys"), ("participants.", "surveys"), ("contact.", "surveys"), ("contacts.", "surveys"), ("run.", "surveys"), ("response.", "surveys"),
        ("results.", "results"), ("export.", "results"), ("response-file", "results"), ("responses.", "results"), ("privacy.", "people"),
        ("api-key.", "integrations"), ("oauth-client.", "integrations"), ("webhook.", "integrations"), ("connection.", "integrations"),
        ("bridge.", "integrations"), ("file-delivery.", "integrations"), ("embed.", "integrations"), ("partner.", "integrations"), ("partnership.", "integrations"),
    ];

    /// <summary>The sentence for an action, e.g. "Published a survey"; the code itself when it is not known.</summary>
    /// <param name="action">The dotted action.</param>
    /// <param name="language">de or en.</param>
    /// <returns>The sentence.</returns>
    public static string What(string action, string language) =>
        Texts.TryGetValue(action, out var text) ? (German(language) ? text.De : text.En) : action;

    /// <summary>Which kind an action belongs to: people, surveys, results, settings or integrations.</summary>
    /// <param name="action">The dotted action.</param>
    /// <returns>The kind; settings when nothing else fits.</returns>
    public static string KindOf(string action)
    {
        ArgumentNullException.ThrowIfNull(action);

        if (TakingDataOut.Contains(action))
        {
            return "results";
        }

        foreach (var (prefix, kind) in Prefixes)
        {
            if (action.StartsWith(prefix, StringComparison.Ordinal))
            {
                return kind;
            }
        }

        return "settings";
    }

    /// <summary>Every known action of a kind, to filter the list in the database.</summary>
    /// <param name="kind">A kind from <see cref="Kinds"/>.</param>
    /// <param name="stored">The actions that occur in the chain.</param>
    /// <returns>The actions of that kind.</returns>
    public static IReadOnlyList<string> ActionsOf(string kind, IEnumerable<string> stored) => [.. stored.Where(action => KindOf(action) == kind)];

    /// <summary>Whether the language is German.</summary>
    /// <param name="language">A language tag.</param>
    /// <returns>True for de, de-AT and the like.</returns>
    public static bool German(string? language) => language?.StartsWith("de", StringComparison.OrdinalIgnoreCase) == true;

    /// <summary>Every action with a sentence, for the test that each one written somewhere has one.</summary>
    public static IEnumerable<string> Known => Texts.Keys;
}
