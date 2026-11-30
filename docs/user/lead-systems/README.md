<!-- SPDX-License-Identifier: Apache-2.0 -->
# Connecting your lead system

*Deutsch: [README.de.md](README.de.md)*

Askwerk does every survey task: designing, inviting, collecting and analysing. Your **lead system** stays the place
where your people and the final answers live, whether that is a CRM, an HR system or your own database. Askwerk
connects to it in one of three ways. Which one fits depends on what your lead system can do.

![What can your lead system do? It has its own API: API. It imports and exports files: Files. It is only a database: Bridge.](images/chooser-en.png)

| Way | Choose it when your lead system… | Where you set it up | Read |
|---|---|---|---|
| **API** | has its own API, or a developer can call Askwerk's | Connections → Systems | [Connecting a CRM](../../api/connect-a-crm.md), [webhooks](../../api/webhooks.md) |
| **Files** | can import and export CSV or Excel files | Connections → File deliveries | [File deliveries](files.md) |
| **Bridge** | is only a database inside your network | Connections → Bridges | [The bridge](bridge.md) |

All three keep the same promises:

- **Your lead system stays the master.** Askwerk works with copies; people are matched by their number in your system
  (their *External ID*), so an address change never makes a second invitation.
- **Answers reach your system soon after they are given:** by webhook within seconds, by the bridge within a minute, by a
  file delivery on the schedule you choose.
- **Askwerk stays the same for every customer.** Nothing in Askwerk is built for one lead system; the connection is
  your settings, never code.

Askwerk can also show surveys, the designer and the results *inside* your own application. That brings Askwerk into
your product rather than moving data; see [embedding](../../api/embed.md).
