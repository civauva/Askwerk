<!-- SPDX-License-Identifier: Apache-2.0 -->
# Anmeldung

Wie sich Personen bei dieser Organisation anmelden. Nur Inhaber sehen diese Seite. Jeder Schalter zeigt nur, was er braucht.

## Was Sie hier tun können

- [Einmalanmeldung einrichten](#sign-in-oidc): Schalten Sie **Einmalanmeldung (OpenID Connect)** ein und geben Sie **Aussteller-URL** und **Client-ID** ein.
- [Verzeichnis anbinden](#sign-in-ldap): Schalten Sie **Verzeichnis (LDAP, Active Directory)** ein; nach dem Speichern prüfen Sie es mit einer Testperson.
- [Übergabe aus Ihrem Produkt erlauben](#sign-in-handover): Schalten Sie **Übergabe aus Ihrem Produkt** ein und geben Sie Aussteller und öffentlichen Schlüssel an.
- [Benutzer von Ihrem System verwalten lassen](#sign-in-provisioning): Schalten Sie **Bereitstellungs-API** ein; bei Mitgliedern steht dann **Verwaltet von …**.
- [Gruppen zu Rollen machen](#sign-in-roles): Unter **Rollen aus Ihrem System** gilt die erste passende Regel.
  - Braucht: Eine Anmeldung einschalten
  - Warum: Rollen kommen aus Single Sign-on, einem Verzeichnis oder der Übergabe.
  - [Schalten Sie Single Sign-on, ein Verzeichnis oder die Übergabe ein](#sign-in-oidc)
- [Einstellungen speichern](#sign-in-save): Nichts ändert sich, bis Sie **Speichern** wählen.

## Teile dieser Seite

- [Askwerk-Konten](#sign-in-accounts): E-Mail, Passwort und zweiter Faktor; für Inhaber immer an, damit niemand ausgesperrt wird.
- [Rollen aus Ihrem System](#sign-in-roles): Erscheint, sobald eine eigene Anmeldung an ist; Inhaber vergibt Ihr System nie.
  - Braucht: Eine Anmeldung einschalten
  - Warum: Rollen kommen aus Single Sign-on, einem Verzeichnis oder der Übergabe.
  - [Schalten Sie Single Sign-on, ein Verzeichnis oder die Übergabe ein](#sign-in-oidc)

## Häufige Fragen

- [Können Inhaber ausgesperrt werden?](../sign-in.de.md#können-inhaber-ausgesperrt-werden)
- [Wie richte ich die Einmalanmeldung ein?](../sign-in.de.md#einmalanmeldung-einrichten)
- [Wie werden Gruppen zu Rollen?](../sign-in.de.md#wie-gruppen-zu-rollen-werden)
