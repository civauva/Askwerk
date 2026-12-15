<!-- SPDX-License-Identifier: Apache-2.0 -->
# Dieses Askwerk

*English: [installation.md](installation.md)*

Wer Askwerk betreibt, betreut es als Ganzes: seine Organisationen, seine Administratoren, seine Einstellungen,
Sicherungen und seinen Zustand. Installations-Administratoren finden das alles unter **Dieses Askwerk** in der
Seitenleiste.

## Wer betreut dieses Askwerk?
<!-- go: installation.administrators -->

Installations-Administratoren. Sie sehen alle Organisationen auf diesem Askwerk und die Einstellungen der
Installation und finden **Dieses Askwerk** in der Seitenleiste. Der erste wird beim Einrichten von Askwerk angelegt.

Inhaber und Admins einer Organisation betreuen nur ihre eigene Organisation.

## Einen Administrator hinzufügen
<!-- go: installation.administrators -->

1. Öffnen Sie **Dieses Askwerk → Administratoren**.
2. Geben Sie die E-Mail eines bestehenden Kontos ein und wählen Sie **Hinzufügen**.

Gibt es kein Konto mit dieser E-Mail, muss die Person zuerst einer Organisation beitreten. **Entfernen** am Ende einer
Zeile nimmt die Rolle wieder weg; Konto und Organisationen der Person bleiben. Der letzte Administrator bleibt immer.

## Eine Organisation anlegen
<!-- go: installation.organisations -->

1. Öffnen Sie **Dieses Askwerk → Organisationen** und wählen Sie **Neue Organisation**.
2. Geben Sie den **Namen** ein. Der **Kurzname** folgt ihm; Sie können ihn ändern.
3. Geben Sie die **E-Mail des ersten Inhabers** ein und wählen Sie **Anlegen**.

Ein bestehendes Konto wird sofort Inhaber. Alle anderen bekommen eine Einladung per E-Mail; ist E-Mail nicht
eingerichtet, zeigt Askwerk einen Link, den Sie dem Inhaber selbst schicken.

## Eine Organisation sperren oder löschen
<!-- go: installation.organisations -->

Die Schaltflächen am Ende der Zeile einer Organisation:

- **Sperren** setzt sie auf **Gesperrt**; **Freigeben** macht sie wieder **Aktiv**.
- **Löschen…** schließt sie: Die Mitglieder können nicht mehr darin arbeiten. Die Daten werden nach 30 Tagen entfernt;
  bis dahin holt **Wiederherstellen** sie zurück.
- **Daten entfernen…** entfernt bei einer gelöschten Organisation sofort alles. Zur Bestätigung tippen Sie ihren
  Kurznamen. Das lässt sich nicht rückgängig machen; Sicherungen von vor heute enthalten die Daten, bis sie ablaufen.

## Partner und ihre Kunden
<!-- go: installation.organisations -->

Ein Partner ist eine Organisation, die andere Organisationen betreut, ihre Kunden. Schalten Sie in der Zeile einer
Organisation **Partner** ein, um sie dazu zu machen. Dann wählt **Betreut von** für jede andere Organisation den
Partner oder **Niemand**. Ein Partner mit Kunden bleibt Partner, bis seine Partnerschaften beendet sind.

## E-Mail einrichten
<!-- go: installation -->

Askwerk schickt Einladungen, Erinnerungen und Anmeldecodes per E-Mail. Ohne Mailserver sind Einladungen Links zum
Weitergeben.

1. Öffnen Sie **Dieses Askwerk → Installation**.
2. Geben Sie unter **E-Mail** die Felder **Server**, **Port**, **Benutzer**, **Passwort** und **Absender** ein.
3. Wählen Sie **Test-E-Mail senden**, um die Einstellungen auszuprobieren, dann **Speichern**.

Askwerk sendet nur an Server, die STARTTLS anbieten. **Ohne Verschlüsselung senden** ist nur für einen Mail-Relay im
eigenen Netz gedacht.

## Warum kann ich eine Einstellung nicht ändern?
<!-- go: installation -->

Eine Einstellung mit dem Hinweis **In der Konfiguration festgelegt** ist in der Konfiguration der Installation
festgelegt, zum Beispiel in ihren Umgebungsvariablen. Ändern Sie sie dort. Die **Adresse** lässt sich hier gar nicht
ändern: Anmelde- und Umfragelinks verwenden sie, und eine Änderung würde sie unbrauchbar machen.

## Was hält das Protokoll der Installation fest?
<!-- go: installation.audit -->

**Dieses Askwerk → Protokoll** hält alles fest, was dieses Askwerk als Ganzes betrifft: Einrichtung, Organisationen,
Verwaltung, Einstellungen, Sicherungen und Anmeldungen. Wer es getan hat, wann, und was sich geändert hat. Einträge
werden nie geändert oder gelöscht. Was in einer Organisation geschieht, steht im eigenen Protokoll dieser
Organisation.

## Prüfen, ob das Protokoll unverändert ist
<!-- go: installation.audit -->

Jeder Eintrag ist mit dem vorigen verkettet, daher fällt eine Änderung direkt in der Datenbank auf. Askwerk prüft die
Kette jede Nacht. **Jetzt prüfen** prüft sofort und zeigt **Unverändert** oder **Verändert**.

Ist das Protokoll verändert, nennt ein Hinweis den ersten geänderten Eintrag, und die Verantwortlichen werden per
E-Mail informiert. Exportieren Sie das Protokoll dann und bewahren Sie eine Sicherung von vor der Änderung auf.

## Das Protokoll exportieren
<!-- go: installation.audit -->

Setzen Sie Suche und Filter, dann wählen Sie **Exportieren**:

- **CSV** für Excel, mit den angezeigten Einträgen.
- **JSON** mit allen Änderungen und den Prüfsummen.
