<!-- SPDX-License-Identifier: Apache-2.0 -->
# Domains

*English: [domains.md](domains.md)*

Unter **Verwaltung → Domains** legen Sie fest, wo Teilnehmende Ihre Umfragen öffnen. Inhaber und Admins finden die Seite im
Menü und ändern dort die Domains.

## Eigene Domain verwenden
<!-- go: domains -->

1. Geben Sie unter **Domain hinzufügen** eine Subdomain ein, die Ihnen gehört, zum Beispiel umfragen.ihre-firma.at, und
   wählen Sie **Domain hinzufügen**.
2. Askwerk zeigt zwei **DNS-Einträge**, einen CNAME und einen TXT. Kopieren Sie jeden mit **Kopieren** und tragen Sie
   ihn bei Ihrem DNS-Anbieter ein.
3. Wählen Sie **Prüfen**.

Ihre Website bleibt, wo sie ist. Auch die Systemadresse funktioniert weiter; sie braucht keine Einrichtung.

## Warum wartet meine Domain noch?
<!-- go: domains -->

DNS-Änderungen können bis zu einer Stunde dauern. Eine Domain mit **Wartet auf DNS** prüft Askwerk 7 Tage lang auch
selbst. Die Zeile unter den Einträgen zeigt, was die letzte Prüfung für jeden der beiden Einträge gefunden hat.

Werden die Einträge nach 7 Tagen nicht gefunden, zeigt die Domain **Nach 7 Tagen nicht gefunden**. Korrigieren Sie die
Einträge bei Ihrem DNS-Anbieter und wählen Sie **Erneut prüfen**.

## Die primäre Domain
<!-- go: domains -->

Die primäre Domain wird für Links, QR-Codes, das PDF und Einladungen verwendet. Wählen Sie **Zur primären machen** bei
einer bestätigten Domain, oder bei der Systemadresse, um zu ihr zurückzukehren.

Beim Entfernen einer Domain fragt Askwerk zuerst nach. Links darauf funktionieren dann nicht mehr. Ohne primäre Domain
ist die Systemadresse primär.

## Zertifikate
<!-- go: domains -->

Läuft Askwerk hinter seinem Caddy, entsteht das Zertifikat einer bestätigten Domain beim ersten Aufruf automatisch. Bei
einem anderen Proxy richtet es Ihr Betrieb ein.

## Umfragen auf Ihrer Website zeigen
<!-- go: domains -->

Geben Sie unter **Websites, die Ihre Umfragen zeigen dürfen** jede Website in einer eigenen Zeile ein, etwa
https://www.beispiel.at, und wählen Sie **Websites speichern**. Der Code zum Einbetten funktioniert nur auf diesen
Websites. Lassen Sie die Liste leer, um keine andere Website zu erlauben.

## Den Designer in Ihrem Produkt zeigen
<!-- go: domains -->

Wählen Sie unter **Einbettung des Designers** die Option **Auf diesen Websites erlauben**, geben Sie die Websites ein
und wählen Sie **Designer-Websites speichern**. Designer und Ergebnisse erscheinen dann in Ihrem Produkt. Ihr Produkt
meldet Personen mit der Übergabe unter **Anmeldung** an.
