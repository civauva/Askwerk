<!-- SPDX-License-Identifier: Apache-2.0 -->
# Verbindungen

*English: [connections.md](connections.md)*

Unter **Verwaltung → Verbindungen** stehen die Systeme, mit denen Askwerk arbeitet, etwa ein CRM, ein HR-System oder ein
Data Warehouse: was jedes tut, wie beide miteinander sprechen und ob es funktioniert. Inhaber und Admins sehen und
ändern sie.

## System verbinden
<!-- go: connections.new -->

1. Wählen Sie unter **Verbindungen** die Schaltfläche **+ System verbinden**.
2. Wählen Sie unter **Was es tun soll** eine oder mehrere Kacheln, dann **Weiter**.
3. Geben Sie unter **Details** einen **Namen** ein und füllen Sie aus, was die gewählten Kacheln brauchen. Alles andere
   ist voreingestellt.
4. Wählen Sie **Verbindung anlegen**.
5. Prüfen Sie unter **Test** beide Richtungen, kopieren Sie Zugangsdaten und Code und wählen Sie **Fertig**.

## Was jede Wahl bewirkt
<!-- go: connections.new -->

- **Antworten in mein System**: Jede vollständige Antwort geht an die Adresse unter **Antworten gehen an**. Lassen Sie
  die Adresse leer, wenn Ihr System die Antworten selbst abholt.
- **Personen aus meinem System schicken**: Ihr System legt Personen an und lädt sie ein, mit ihrer External ID, damit
  Antworten bei der richtigen Person ankommen.
- **Mit unserem Login anmelden**: Das Firmen-Login richtet ein Inhaber unter **Anmeldung** ein.
- **Umfragen in meiner App zeigen**: Einbetten wird pro Umfrage unter **Teilen → Einbetten** eingerichtet; die Seiten,
  die Umfragen zeigen dürfen, stehen unter **Domains**.

Eine Verbindung darf nie Benutzer oder Einstellungen verwalten.

## Wo sind die Zugangsdaten?
<!-- go: connections -->

Askwerk zeigt die Zugangsdaten nur einmal, gleich nach dem Anlegen, und behält nur einen Fingerabdruck. Kopieren Sie
sie dann.

Sind sie verloren, öffnen Sie die Verbindung und wählen Sie **Neue Secrets**. Die bisherigen funktionieren sofort nicht
mehr, und Ihr System braucht die neuen.

## Funktioniert eine Verbindung?
<!-- go: connections -->

Jede Zeile zeigt einen Zustand: **Funktioniert**, **Wartet**, **Bitte prüfen**, **Funktioniert nicht** oder
**Pausiert**, daneben die letzten 7 Tage und einen kurzen Grund, etwa fehlgeschlagene Zustellungen oder abgelehnte
Aufrufe.

Mit **Öffnen** sehen Sie die Einzelheiten. Dort senden Sie eine Test-Antwort, erstellen neue Secrets, pausieren die
Verbindung oder entfernen sie.

## Verbindung pausieren oder entfernen
<!-- go: connections -->

Öffnen Sie die Verbindung und wählen Sie **Pausieren**. Sie ruht dann in beide Richtungen, bis Sie **Fortsetzen**
wählen.

**Entfernen** fragt zuerst nach. Schlüssel oder Client funktionieren sofort nicht mehr, und der Webhook wird gelöscht.
Antworten und Personen bleiben.

## Ältere API-Schlüssel und Webhooks
<!-- go: connections -->

API-Schlüssel, OAuth-Clients und Webhooks von vor den Verbindungen stehen weiter unter **Entwickler & API →
Schlüssel**. **Verbindung daraus machen** fasst sie zu einer Verbindung zusammen.
