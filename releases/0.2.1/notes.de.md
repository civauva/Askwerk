---
version: 0.2.1
date: 2026-12-15
title: Sicherungen, Datenschutz, ein Protokoll und Listen aus Ihrem führenden System
---
- **Hilfe auf jeder Seite.** Hilfe rechts oben (oder F1) sagt, wo Sie sind und was als Nächstes zu tun ist, zeigt jedes Bedienelement mit „Zeig es mir“ und beantwortet Ihre Fragen aus der Anleitung. ![](help.webp)
- **Fehler sagen, warum.** Wenn etwas scheitert, sagt eine Meldung, was nicht geklappt hat, warum und was zu tun ist, mit einer Referenz. Unter Dieses Askwerk → Diagnose → Letzte Fehler finden Sie sie 30 Tage lang über diese Referenz. ![](errors.webp)
- **Teilnehmendenliste auf einmal leeren.** Mehr → Alle entfernen… zählt, wer geantwortet hat und wer nicht, und entfernt dann alle oder nur die ohne Antwort; Antworten bleiben in den Ergebnissen. ![](participants.webp)
- **Den Link einer Person testen.** Als diese Person testen zeigt, was sie sieht, in ihrer Sprache, ohne etwas zu speichern und ohne den Link als geöffnet zu markieren.
- **Personenlisten so, wie Ihr System sie schreibt.** Personen abholen liest das Teilnehmerformat von LimeSurvey so, wie es ist, behält Umlaute in Dateien aus Excel unter Windows und lässt Sie anhand einer Beispieldatei festlegen, was eine Spalte ist. Eine Person ist ihre Nummer innerhalb ihrer Kundennummer. Laden Sie eine Liste bei der Lieferung hoch, oder lassen Sie Ihr System sie per API schicken; eine Lieferung kann Listen auch nur durch Hochladen annehmen, ohne Server. ![](list-upload.webp)
- **Sicherungen aus der App.** Unter Dieses Askwerk → Sicherungen macht Askwerk sofort, täglich oder wöchentlich eine Sicherung, auf diesem Server oder per SFTP, auf Wunsch verschlüsselt. Eine neue Installation stellt eine Sicherung im ersten Schritt der Einrichtung wieder her.
- **Ein Protokoll.** Verwaltung → Protokoll zeigt alles, was Personen, API-Schlüssel und Askwerk getan haben, in einfachen Sätzen, mit Filtern und Export. Askwerk prüft jede Nacht, dass kein Eintrag geändert oder entfernt wurde. ![](audit-log.webp)
- **Datenschutz.** Legen Sie fest, wie lange Antworten aufbewahrt werden, löschen Sie die Daten einer Person über E-Mail oder Externe ID, und machen Sie eine Umfrage anonym. ![](privacy.webp)
- **Umfragen aus LimeSurvey und Qualtrics.** Neue Umfrage → Aus einer Datei macht aus einem Export einen Entwurf und sagt, was übernommen, vereinfacht oder weggelassen wurde. ![](import.webp)
- **Persönliche Links als CSV,** mit den Spalten Ihrer Wahl, in Ihrer Reihenfolge und mit Ihren Überschriften.
- **Personen abholen über die Brücke.** Die Brücke liest Personen aus einer Tabelle oder Sicht Ihres Systems, und Askwerk lädt sie in eine Umfrage ein, per Brief oder per E-Mail.
- **Die Felder der Person kommen mit den Antworten zurück,** in der API, in Antwortdateien und über die Brücke.
- **Diagnose für Administratoren.** Dieses Askwerk → Diagnose zeigt, ob jeder Teil funktioniert, die letzte Stunde und die jüngsten Fehler, ganz ohne Überwachungssystem. ![](diagnostics.webp)
- **Umfragen per API.** Ihr System kann Umfragen mit Askwerk JSON anlegen, ändern, veröffentlichen und beenden.
- **Große Umfragen öffnen sofort.** Startseite, Ergebnis-Übersicht und Antwortliste bleiben auch bei Hunderttausenden Antworten schnell.
- Behoben: Alle auswählen bei den Teilnehmenden nimmt nur die Personen, die die Liste zeigt, und Kopieren funktioniert auf jeder Adresse.
- Behoben: Die Ergebnisse einer großen Umfrage scheitern nicht mehr an einem Fehler beim gemeinsamen Speicher, und viele Anfragen auf einmal führen nicht mehr zu Serverfehlern.
