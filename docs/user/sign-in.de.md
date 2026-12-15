<!-- SPDX-License-Identifier: Apache-2.0 -->
# Anmeldung

*English: [sign-in.md](sign-in.md)*

Unter **Verwaltung → Anmeldung** legen Sie fest, wie sich Personen bei Ihrer Organisation anmelden. Nur Inhaber sehen
und ändern das. Zu Beginn ist alles aus: Personen nutzen Askwerk-Konten mit E-Mail, Passwort und zweitem Faktor.

## Können Inhaber ausgesperrt werden?
<!-- go: sign-in -->

Nein. **Askwerk-Konten** bleiben für Inhaber immer an, damit niemand ausgesperrt wird, auch wenn Ihre eigene Anmeldung
nicht funktioniert.

Auf dieser Seite ändert sich nichts, bis Sie **Speichern** wählen.

## Einmalanmeldung einrichten
<!-- go: sign-in -->

1. Schalten Sie **Einmalanmeldung (OpenID Connect)** ein.
2. Geben Sie die **Aussteller-URL** Ihres Anbieters (nur https) und die **Client-ID** ein.
3. Geben Sie das **Client-Geheimnis** ein, oder lassen Sie es für einen öffentlichen Client leer.
4. Legen Sie bei Bedarf den **Namen auf der Schaltfläche** fest.
5. Kopieren Sie die **Weiterleitungs-URI für Ihren Anbieter** und tragen Sie sie dort ein.
6. Legen Sie die Rollen unter **Rollen aus Ihrem System** fest und wählen Sie **Speichern**.

Geben Sie den **Link für Ihre Leute** weiter. Sie melden sich bei Ihrem Anbieter an, und ihre Gruppen bestimmen die
Rolle.

## Mit einem Verzeichnis anmelden
<!-- go: sign-in -->

1. Schalten Sie **Verzeichnis (LDAP, Active Directory)** ein und wählen Sie die Art des **Verzeichnisses**.
2. Geben Sie den **Server**, das **Suchkonto (DN)** mit seinem Passwort und **Wo die Personen sind (Basis-DN)** ein.
3. Wählen Sie **Speichern**.
4. Geben Sie unter **Verbindung mit einer Testperson prüfen** einen Benutzernamen und ein Passwort ein und wählen Sie
   **Prüfen**.

Askwerk verbindet sich nur über LDAPS und speichert keine Passwörter der Personen, die sich anmelden. Unter **Weitere
Einstellungen** stehen Port, Attributnamen und ein CA-Zertifikat.

## Wie Gruppen zu Rollen werden
<!-- go: sign-in -->

Ist die Einmalanmeldung, ein Verzeichnis oder die Übergabe eingeschaltet, erscheint **Rollen aus Ihrem System**.

- Jede Regel ordnet einer **Gruppe oder Rolle** eine Rolle zu: Admin, Bearbeiten, Auswerten oder Lesen.
- Die erste passende Regel gilt.
- **Alle anderen, die sich anmelden** bekommen die dort gewählte Rolle, oder **Kein Zugang**.
- Ihr System macht niemanden zum Inhaber.

## Übergabe aus Ihrem Produkt
<!-- go: sign-in -->

Ihr Produkt signiert ein kurzes Token und schickt seinen Benutzer zu Askwerk.

1. Schalten Sie **Übergabe aus Ihrem Produkt** ein.
2. Geben Sie den **Aussteller (iss)** ein und fügen Sie einen **Öffentlichen Schlüssel (PEM)** ein, RSA oder EC, oder
   geben Sie eine **JWKS-URL** an.
3. Tragen Sie die angezeigte **Zielgruppe (aud)** in Ihre Tokens ein.
4. Wählen Sie **Speichern**.

Beim Schlüsselwechsel fügen Sie den neuen Schlüssel als zweiten ein.

## Benutzer aus Ihrem System verwalten
<!-- go: sign-in -->

Schalten Sie **Bereitstellungs-API** ein, damit Ihr System Benutzer anlegt, ändert und deaktiviert. Es braucht dafür
einen API-Schlüssel mit **Benutzer verwalten** (users:manage).

Geben Sie den **Namen Ihres Systems** ein. Bei Mitgliedern steht dann **Verwaltet von …** bei diesen Personen, und
Rolle und Entfernen sind dort gesperrt.
