<!-- SPDX-License-Identifier: Apache-2.0 -->
# Sign-in

How people sign in to this organisation. Only owners see this page. Each switch unfolds only what it needs.

## What you can do here

- [Set up single sign-on](#sign-in-oidc): Switch on **Single sign-on (OpenID Connect)** and enter the **Issuer URL** and **Client id**.
- [Connect a directory](#sign-in-ldap): Switch on **Directory (LDAP, Active Directory)**; after saving, test it with a test person.
- [Let your product hand users over](#sign-in-handover): Switch on **Hand-over from your product** and give its issuer and public key.
- [Let your system manage users](#sign-in-provisioning): Switch on **Provisioning API**; its people show **Managed by …** on Members.
- [Turn groups into roles](#sign-in-roles): Under **Roles from your system**, the first matching rule wins.
  - Needs: Switch a sign-in on
  - Why: Roles come from single sign-on, a directory or hand-over.
  - [Switch on single sign-on, a directory or hand-over](#sign-in-oidc)
- [Save the settings](#sign-in-save): Nothing changes until you choose **Save**.

## Parts of this page

- [Askwerk accounts](#sign-in-accounts): Email, password and two-factor; always on for owners, so nobody is locked out.
- [Roles from your system](#sign-in-roles): Shown once a sign-in of your own is on; owners are never given by your system.
  - Needs: Switch a sign-in on
  - Why: Roles come from single sign-on, a directory or hand-over.
  - [Switch on single sign-on, a directory or hand-over](#sign-in-oidc)

## Questions people ask

- [Can owners be locked out?](../sign-in.md#can-owners-be-locked-out)
- [How do I set up single sign-on?](../sign-in.md#set-up-single-sign-on)
- [How do groups become roles?](../sign-in.md#how-groups-become-roles)
