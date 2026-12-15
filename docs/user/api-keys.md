<!-- SPDX-License-Identifier: Apache-2.0 -->
# API keys, webhooks and OAuth clients

*Deutsch: [api-keys.de.md](api-keys.de.md)*

Other systems reach this organisation through the Public API. Owners and admins open **Developers & API → Your API
keys →** to give them a key, an OAuth client or a webhook.

## Create an API key
<!-- go: api-keys -->

1. Choose **Create key**.
2. Give it a **Name** that says which system uses it.
3. Choose the **Access**: **Read results** or **Full access**.
4. Choose **Create**, then **Copy**. The key is shown only this once.

The other system sends it as `Authorization: Bearer <key>`. Whoever knows the key can do what it allows, so keep it
like a password.

## Which access should a key have?
<!-- go: api-keys -->

- **Read results** reads surveys and responses and starts and downloads exports. It is enough for most systems.
- **Full access** allows everything the Public API can do, also what it learns later.

Under **More** you can pick single **Permissions** instead and choose when the key **Expires**: in 30 days, in 90 days
(the default), in 1 year or never. The list shows each key's access, when it was last used and when it expires.

## Revoke a key
<!-- go: api-keys -->

Choose **Revoke** at the end of the key's row and confirm. Systems using the key stop working at once. A revoked key
cannot be brought back; create a new one instead.

## Add a webhook
<!-- go: api-keys -->

A webhook sends an event to another system the moment it happens, for example when a response is completed.

1. Open **Webhooks** and choose **Add webhook…**.
2. Enter the **URL**, an https address of the other system, and choose the **Events**.
3. Choose **Add** and keep the secret that is shown. The other system uses it to check the `Askwerk-Signature`.

In a webhook's row, **Test** sends a test event and **Deliveries** shows what was sent, with **Replay**. A webhook
that keeps failing is paused; **Resume** starts it again. An organisation can have up to 20 webhooks.

## When do I need an OAuth client?
<!-- go: api-keys -->

Use an OAuth client when the other system expects the client credentials flow instead of a fixed key. The server
exchanges the client's ID and secret for an access token at `/api/v1/oauth/token`. A token works for 15 minutes; the
client works for 1 year.

Open **OAuth clients**, choose **Create client** and copy the secret: it is shown only once. Revoking the client ends
its tokens at once.
