<!-- SPDX-License-Identifier: Apache-2.0 -->
# Askwerk Bridge

A small program that runs next to a lead system's database (SQL Server, PostgreSQL, MySQL or MariaDB) and writes
Askwerk's answers into it, or CSV and Excel files into a folder or onto an SFTP server, by a mapping set up in Askwerk
under Connections → Bridges (W50, AWK-106; W51, AWK-107). It only calls out to Askwerk over HTTPS; database and SFTP
passwords stay here.

- `Askwerk.Bridge`: the program (a container or a Windows service); `bridge.json` holds its settings.
- `Askwerk.Bridge.Recipes`: the step engine (Find, Create, Update, For each answer, Translate, Copy from, Write a file,
  Custom SQL), shared with Askwerk's live preview so both plan a response with the same code.
- `Askwerk.Tests.Bridge`: unit tests; the end-to-end tests against the three databases live with Askwerk's API tests
  (`BridgeDatabaseTests`).

How to install, pair and set it up: [docs/user/lead-systems/bridge.md](../../docs/user/lead-systems/bridge.md)
(Deutsch: [bridge.de.md](../../docs/user/lead-systems/bridge.de.md)).

Licence: Apache-2.0 ([LICENSE](LICENSE)), so customers and partners can read, build and extend it.
