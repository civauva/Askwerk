<!-- SPDX-License-Identifier: Apache-2.0 -->
# Mitglieder

*English: [members.md](members.md)*

Mitglieder sind die Personen, die in Ihrer Organisation arbeiten. Jedes Mitglied hat eine Rolle. Inhaber und Admins
verwalten sie unter **Verwaltung → Mitglieder**.

## Mitglieder einladen
<!-- go: members -->

1. Wählen Sie **Mitglieder einladen…**.
2. Geben Sie die E-Mail-Adressen ein, eine pro Zeile. Askwerk zeigt, welche neu sind, welche schon Mitglied sind und
   welche keine Adresse sind.
3. Wählen Sie eine **Rolle**. Vorgewählt ist **Bearbeiten**.
4. Wählen Sie die Schaltfläche mit der Anzahl, zum Beispiel **3 einladen**.

Jeder Link gilt einmal, 7 Tage lang. Wer noch kein Konto hat, legt beim Öffnen Name und Passwort fest. Wer schon ein
Konto hat, meldet sich an, und Ihre Organisation kommt dazu.

## Einladungslink weitergeben
<!-- go: members -->

Ist E-Mail noch nicht eingerichtet, zeigt Askwerk die Links gleich nach dem Einladen. Kopieren Sie sie und geben Sie
sie weiter.

Offene Einladungen stehen unter **Offene Einladungen**. Dort können Sie:

- mit **Link kopieren** den Link selbst weitergeben;
- mit **Erneut senden** die Einladung noch einmal schicken, wenn E-Mail eingerichtet ist;
- mit **Zurückziehen** die Einladung beenden; der Link funktioniert dann nicht mehr.

Eine abgelaufene Einladung ist mit **abgelaufen** markiert. Laden Sie die Person erneut ein: Die neue Einladung ersetzt die alte.

## Was jede Rolle darf
<!-- go: members -->

- **Inhaber**: darf alles, auch Inhaber verwalten. Es gibt immer mindestens einen Inhaber.
- **Admin**: verwaltet Mitglieder, Themes, Domains und die API.
- **Bearbeiten**: baut und veröffentlicht Umfragen.
- **Auswerten**: liest Ergebnisse und exportiert sie.
- **Lesen**: liest Ergebnisse.

Dieselbe Liste steht auf der Seite unter **Rolle: was jede darf**.

## Rolle ändern oder Mitglied entfernen
<!-- go: members -->

Wählen Sie in der Spalte **Rolle** des Mitglieds eine neue Rolle; sie wird sofort gespeichert. Um jemanden zu
entfernen, wählen Sie **Entfernen** am Ende der Zeile und bestätigen Sie. Umfragen und Ergebnisse bleiben.

## Warum sich eine Rolle nicht ändern lässt
<!-- go: members -->

- Ihre eigene Rolle ändern Sie hier nicht, und Sie entfernen sich hier nicht selbst.
- Admins ändern oder entfernen keine Inhaber; das tun nur Inhaber.
- Der letzte Inhaber kann die Rolle nicht verlieren. Machen Sie zuerst jemand anderen zum Inhaber.
- **Verwaltet von …** heißt: Ihr eigenes System verwaltet diese Person über die Bereitstellungs-API. Ändern Sie sie
  dort.
- **von …** kennzeichnet das Team eines Partners, der Sie betreut. Nur der Partner ändert oder entfernt diese Personen.
