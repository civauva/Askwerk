<!-- SPDX-License-Identifier: Apache-2.0 -->
# Entwickler

*English: [developers.md](developers.md)*

Askwerk funktioniert für sich allein. Sollen andere Systeme Antworten lesen, Exporte starten, Umfragen anlegen oder
Personen einladen, nutzen sie die Public API. Unter **Verwaltung → Entwickler & API** finden Sie alles dafür, die
Adresse dieses Askwerk ist schon eingetragen. Die vollständige Dokumentation für Entwickler liegt in
[docs/api](../api/).

## Die API-Adresse finden
<!-- go: developers -->

Öffnen Sie **Verwaltung → Entwickler & API**. Unter **Basis-URL** steht die Adresse der Public API dieses Askwerk;
**Kopieren** legt sie in die Zwischenablage. Daneben liefert **Postman-Sammlung laden** alle Anfragen mit bereits
eingetragener Adresse und **OpenAPI** die Beschreibung für Code-Generatoren.

## Die API ausprobieren
<!-- go: developers -->

1. Öffnen Sie **Verwaltung → Entwickler & API**.
2. Wählen Sie unter **Schlüssel holen** die Schaltfläche **Test-Schlüssel anlegen**. Das ist ein Lese-Schlüssel, der
   1 Stunde gilt.
3. Askwerk öffnet die **API-Referenz** mit eingetragenem Schlüssel. Wählen Sie einen Endpunkt und **Senden**.

**Ausprobieren** arbeitet mit echten Daten. Lesen geht sofort; eine Änderung fragt vorher. Ein Schlüssel, den Sie
einfügen, bleibt nur in diesem Browser-Tab und wird nie gespeichert. Schlüssel legen nur Inhaber und Admins an, auch
Test-Schlüssel.

## Wer kann den Bereich für Entwickler nutzen?
<!-- go: developers -->

Jedes Mitglied einer Organisation kann **Entwickler & API** öffnen und die Anleitungen, die API-Referenz und die
Werkzeuge lesen. Schlüssel anlegen, auch Test-Schlüssel, können Inhaber und Admins. Sie sehen links außerdem
**Ihre API-Schlüssel →** und **Drop-in-Komponenten →**.

## Umfragen in Ihre eigene App bringen
<!-- go: developers.drop-in -->

Drop-in-Komponenten zeigen eine Umfrage, die Umfrageliste, den Designer, Ergebnisse oder die Antworten einer Person in
Ihrer eigenen App.

1. Öffnen Sie **Entwickler & API → Drop-in-Komponenten →**.
2. Wählen Sie unter **1 · Welche Komponenten** die aus, die Ihre App zeigt.
3. Prüfen Sie unter **2 · Wo und in welchem Aussehen** die Angabe **Erlaubte Seiten**. Sie kommt aus **Domains**.
4. Wählen Sie unter **3 · Der Code** die Schaltfläche **Kopieren** und fügen Sie den Code in Ihre App ein.

Jedes Tag braucht ein Token, das Ihr eigener Server signiert. Wie das geht, steht in [embed.md](../api/embed.md).

## Das Aussehen der Drop-in-Komponenten wählen
<!-- go: developers.drop-in -->

Wählen Sie unter **Aussehen** eine von drei Möglichkeiten:

- **Der Host-App folgen**: Die Komponenten übernehmen die Farben Ihrer App. Legen Sie **Host-Aussehen** fest (Akzent,
  Hintergrund, Schrift und Ecken) und wählen Sie **Speichern**; eine Seite, die ein eigenes Aussehen angibt, behält es.
- **Askwerk**: das Aussehen von Askwerk.
- **Aussehen der Umfrage**: das Theme, das die Umfrage in Askwerk hat.
