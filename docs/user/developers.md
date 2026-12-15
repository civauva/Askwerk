<!-- SPDX-License-Identifier: Apache-2.0 -->
# Developers

*Deutsch: [developers.de.md](developers.de.md)*

Askwerk works on its own. When you want other systems to read responses, start exports, create surveys or invite
people, they use the Public API. **Administration → Developers & API** has everything for that, with this Askwerk's
address already filled in. The full developer documentation is in [docs/api](../api/).

## Find the API address
<!-- go: developers -->

Open **Administration → Developers & API**. Under **Base URL** is the address of this Askwerk's Public API;
**Copy** puts it on the clipboard. Beside it, **Download Postman collection** gives you every request with the address
already set, and **OpenAPI** gives you the description for code generators.

## Try the API
<!-- go: developers -->

1. Open **Administration → Developers & API**.
2. Under **Get a key**, choose **Create a trial key**. It is a read-only key that works for 1 hour.
3. Askwerk opens the **API reference** with the key filled in. Choose an endpoint and **Send**.

**Try it** works with real data. Reads go at once; a change asks first. A key you paste in stays in this browser tab
only and is never stored. Only owners and admins create keys, a trial key included.

## Who can use the Developers hub?
<!-- go: developers -->

Every member of an organisation can open **Developers & API** and read the guides, the API reference and the tools.
Creating keys, trial keys included, is for owners and admins. They also see **Your API keys →** and
**Drop-in components →** in the list on the left.

## Put surveys into your own app
<!-- go: developers.drop-in -->

Drop-in components show a survey, the survey list, the designer, results or one person's answers inside your own
app.

1. Open **Developers & API → Drop-in components →**.
2. Under **1 · Which components**, choose the ones your app shows.
3. Under **2 · Where and in which look**, check **Allowed sites**. They come from **Domains**.
4. Under **3 · The code**, choose **Copy** and put the code into your app.

Each tag needs a token that your own server signs. How that works is described in [embed.md](../api/embed.md).

## Choose how drop-in components look
<!-- go: developers.drop-in -->

Under **Look**, choose one of three:

- **Follow the host app**: the components take the colours of your app. Set **Host look** (accent, background, font
  and corners) and **Save**; a page that gives its own look keeps it.
- **Askwerk**: Askwerk's own look.
- **The survey's look**: the theme the survey has in Askwerk.
