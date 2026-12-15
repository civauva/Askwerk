<!-- SPDX-License-Identifier: Apache-2.0 -->
# API-Schlüssel, Webhooks und OAuth-Clients

*English: [api-keys.md](api-keys.md)*

Andere Systeme erreichen diese Organisation über die Public API. Inhaber und Admins öffnen **Entwickler & API → Ihre
API-Schlüssel →**, um ihnen einen Schlüssel, einen OAuth-Client oder einen Webhook zu geben.

## Einen API-Schlüssel erstellen
<!-- go: api-keys -->

1. Wählen Sie **Schlüssel erstellen**.
2. Geben Sie einen **Namen** ein, der sagt, welches System ihn nutzt.
3. Wählen Sie den **Zugriff**: **Ergebnisse lesen** oder **Voller Zugriff**.
4. Wählen Sie **Erstellen**, dann **Kopieren**. Der Schlüssel wird nur dieses eine Mal angezeigt.

Das andere System sendet ihn als `Authorization: Bearer <Schlüssel>`. Wer den Schlüssel kennt, kann tun, was er
erlaubt. Bewahren Sie ihn deshalb wie ein Passwort auf.

## Welchen Zugriff braucht ein Schlüssel?
<!-- go: api-keys -->

- **Ergebnisse lesen** liest Umfragen und Antworten und startet und lädt Exporte. Das genügt den meisten Systemen.
- **Voller Zugriff** erlaubt alles, was die Public API kann, auch was sie später lernt.

Unter **Mehr** können Sie stattdessen einzelne **Berechtigungen** wählen und festlegen, wann der Schlüssel
**Läuft ab**: in 30 Tagen, in 90 Tagen (die Voreinstellung), in 1 Jahr oder nie. Die Liste zeigt zu jedem Schlüssel
den Zugriff, wann er zuletzt genutzt wurde und wann er abläuft.

## Einen Schlüssel widerrufen
<!-- go: api-keys -->

Wählen Sie **Widerrufen** am Ende der Zeile des Schlüssels und bestätigen Sie. Systeme, die ihn nutzen, funktionieren
sofort nicht mehr. Ein widerrufener Schlüssel lässt sich nicht zurückholen; erstellen Sie stattdessen einen neuen.

## Einen Webhook hinzufügen
<!-- go: api-keys -->

Ein Webhook schickt ein Ereignis an ein anderes System, sobald es passiert, zum Beispiel wenn eine Antwort
abgeschlossen ist.

1. Öffnen Sie **Webhooks** und wählen Sie **Webhook hinzufügen…**.
2. Geben Sie die **URL** ein, eine https-Adresse des anderen Systems, und wählen Sie die **Ereignisse**.
3. Wählen Sie **Hinzufügen** und bewahren Sie das angezeigte Geheimnis auf. Damit prüft das andere System die
   `Askwerk-Signature`.

In der Zeile eines Webhooks sendet **Testen** ein Testereignis, und **Zustellungen** zeigt, was gesendet wurde, mit
**Erneut senden**. Ein Webhook, der immer wieder fehlschlägt, wird pausiert; **Fortsetzen** startet ihn wieder. Eine
Organisation kann bis zu 20 Webhooks haben.

## Wann brauche ich einen OAuth-Client?
<!-- go: api-keys -->

Nutzen Sie einen OAuth-Client, wenn das andere System statt eines festen Schlüssels den Client-Credentials-Ablauf
erwartet. Der Server tauscht ID und Geheimnis des Clients unter `/api/v1/oauth/token` gegen ein Zugangstoken. Ein
Token gilt 15 Minuten, der Client 1 Jahr.

Öffnen Sie **OAuth-Clients**, wählen Sie **Client erstellen** und kopieren Sie das Geheimnis: Es wird nur einmal
angezeigt. Wer den Client widerruft, beendet seine Tokens sofort.
