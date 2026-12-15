<!-- SPDX-License-Identifier: Apache-2.0 -->
# Connections

*Deutsch: [connections.de.md](connections.de.md)*

**Administration → Connections** lists the systems Askwerk works with, such as a CRM, an HR system or a data warehouse:
what each does, how the two talk, and whether it works. Owners and admins see and change them.

## Connect a system
<!-- go: connections.new -->

1. In **Connections**, choose **+ Connect a system**.
2. Under **What it should do**, choose one or more tiles, then **Next**.
3. Under **Details**, give it a **Name** and fill in what the chosen tiles ask for. Everything else is preset.
4. Choose **Create the connection**.
5. Under **Test**, check both directions, copy the credentials and the code, then choose **Done**.

## What each choice does
<!-- go: connections.new -->

- **Get answers into my system**: each complete answer is sent to the address under **Answers go to**. Leave the
  address empty when your system fetches the answers itself.
- **Send people from my system**: your system adds people and invites them, with their External ID, so answers come
  back to the right person.
- **Sign in with our login**: company login is set up under **Sign-in**, by an owner.
- **Show surveys inside my app**: embedding is set up per survey under **Share → Embed**; the sites that may show
  surveys are under **Domains**.

A connection may never manage users or settings.

## Where are the secrets?
<!-- go: connections -->

Askwerk shows the credentials once, right after the connection is created, and keeps only a fingerprint. Copy them
then.

If they are lost, open the connection and choose **New secrets**. The current secrets stop working at once, and your
system needs the new ones.

## Is a connection working?
<!-- go: connections -->

Each row shows a state: **Works**, **Waiting**, **Needs a look**, **Not working** or **Paused**, with the last 7 days
beside it and a short reason, for example failed deliveries or refused calls.

Choose **Open** to see the details. There you can send a test answer, make new secrets, pause it, or remove it.

## Pause or remove a connection
<!-- go: connections -->

Open the connection and choose **Pause**. It stops in both directions until you choose **Resume**.

**Remove** asks first. Its key or client stops working at once and its webhook is deleted. Answers and people stay.

## Older API keys and webhooks
<!-- go: connections -->

API keys, OAuth clients and webhooks made before Connections are still listed under **Developers & API → Keys**.
**Make a connection of it** groups one into a connection.
