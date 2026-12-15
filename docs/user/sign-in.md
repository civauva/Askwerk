<!-- SPDX-License-Identifier: Apache-2.0 -->
# Sign-in

*Deutsch: [sign-in.de.md](sign-in.de.md)*

**Administration → Sign-in** says how people sign in to your organisation. Only owners see and change it. Everything
is off at first: people use Askwerk accounts with email, password and two-factor.

## Can owners be locked out?
<!-- go: sign-in -->

No. **Askwerk accounts** always stay on for owners, so nobody is locked out, even when your own sign-in does not work.

Nothing on this page changes until you choose **Save**.

## Set up single sign-on
<!-- go: sign-in -->

1. Switch on **Single sign-on (OpenID Connect)**.
2. Enter the **Issuer URL** of your provider (https only) and the **Client id**.
3. Enter the **Client secret**, or leave it empty for a public client.
4. Optionally, set the **Name on the button**.
5. Copy the **Redirect URI to register at your provider** and register it there.
6. Set the roles under **Roles from your system**, then choose **Save**.

Share the **Link to share with your people**. They sign in at your provider, and their groups give the role.

## Sign in with a directory
<!-- go: sign-in -->

1. Switch on **Directory (LDAP, Active Directory)** and choose the kind of **Directory**.
2. Enter the **Server**, the **Search account (DN)** with its password, and **Where people are (base DN)**.
3. Choose **Save**.
4. Under **Test connection with a test person**, enter a user name and password and choose **Test**.

Askwerk connects over LDAPS only and stores no passwords of the people who sign in. **More settings** holds the port,
the attribute names and a CA certificate.

## How groups become roles
<!-- go: sign-in -->

When single sign-on, a directory or the hand-over is on, **Roles from your system** appears.

- Each rule maps a **Group or role** to a role: Admin, Editor, Analyst or Viewer.
- The first rule that matches wins.
- **Anyone else who signs in** gets the role chosen there, or **Not let in**.
- Your system never makes anyone an owner.

## Hand-over from your product
<!-- go: sign-in -->

Your product signs a short token and sends its user to Askwerk.

1. Switch on **Hand-over from your product**.
2. Enter the **Issuer (iss)** and paste a **Public key (PEM)**, RSA or EC, or enter a **JWKS URL**.
3. Put the **Audience (aud)** shown there into your tokens.
4. Choose **Save**.

While you rotate keys, paste the new one as the second key.

## Users managed by your system
<!-- go: sign-in -->

Switch on **Provisioning API** to let your system create, change and deactivate users. It needs an API key with
**Manage users** (users:manage).

Enter the **Name of your system**. Members then shows **Managed by …** for those people, and their role and removal are
locked there.
