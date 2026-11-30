<!-- SPDX-License-Identifier: Apache-2.0 -->
# Ihr führendes System anbinden

*English: [README.md](README.md)*

Askwerk erledigt alle Aufgaben rund um Umfragen: gestalten, einladen, sammeln und auswerten. Ihr **führendes System**
bleibt der Ort, an dem Ihre Personen und die endgültigen Antworten liegen, ob CRM, Personalsystem oder eigene
Datenbank. Askwerk bindet es auf einem von drei Wegen an. Welcher passt, hängt davon ab, was Ihr führendes System kann.

![Was kann Ihr führendes System? Es hat eine eigene API: API. Es liest und schreibt Dateien: Dateien. Es ist nur eine Datenbank: Brücke.](images/chooser-de.png)

| Weg | Wählen Sie ihn, wenn Ihr führendes System … | Wo Sie ihn einrichten | Lesen |
|---|---|---|---|
| **API** | eine eigene API hat, oder ein Entwickler Askwerk aufrufen kann | Verbindungen → Systeme | [Ein CRM anbinden](../../api/connect-a-crm.md), [Webhooks](../../api/webhooks.md) (Englisch) |
| **Dateien** | CSV- oder Excel-Dateien einlesen und ausgeben kann | Verbindungen → Dateilieferungen | [Dateilieferungen](files.de.md) |
| **Brücke** | nur eine Datenbank in Ihrem Netzwerk ist | Verbindungen → Brücken | [Die Brücke](bridge.de.md) |

Alle drei halten dieselben Versprechen:

- **Ihr führendes System bleibt maßgeblich.** Askwerk arbeitet mit Kopien; Personen werden über ihre Nummer in Ihrem
  System erkannt (ihre *Externe ID*), deshalb führt eine geänderte Adresse nie zu einer zweiten Einladung.
- **Antworten erreichen Ihr System bald nach der Abgabe:** per Webhook innerhalb von Sekunden, per Brücke binnen einer
  Minute, per Dateilieferung nach dem Zeitplan, den Sie wählen.
- **Askwerk bleibt für alle gleich.** Nichts in Askwerk ist für ein bestimmtes führendes System gebaut; die Anbindung
  sind Ihre Einstellungen, nie Code.

Askwerk kann Umfragen, den Designer und die Ergebnisse auch *in* Ihrer eigenen Anwendung zeigen. Das bringt Askwerk in
Ihr Produkt, statt Daten zu bewegen; siehe [Einbetten](../../api/embed.md) (Englisch).
