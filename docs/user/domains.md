<!-- SPDX-License-Identifier: Apache-2.0 -->
# Domains

*Deutsch: [domains.de.md](domains.de.md)*

**Administration → Domains** says where respondents open your surveys. Owners and admins find it in the menu
and change the domains there.

## Use your own domain
<!-- go: domains -->

1. Under **Add a domain**, enter a subdomain you own, for example surveys.your-company.com, and choose **Add domain**.
2. Askwerk shows two **DNS records**, a CNAME and a TXT. Copy each with **Copy** and add them at your DNS provider.
3. Choose **Verify**.

Your main website stays where it is. The system address keeps working too; it needs no setup.

## Why is my domain still waiting?
<!-- go: domains -->

DNS changes can take up to an hour. A domain marked **Waiting for DNS** is also checked by Askwerk itself for 7 days.
The line under the records says what the last check found, for each of the two records.

If the records are not found after 7 days, the domain shows **Not found after 7 days**. Fix the records at your DNS
provider and choose **Verify again**.

## The primary domain
<!-- go: domains -->

The primary domain is used for links, QR codes, the PDF and invitations. Choose **Make primary** on a verified domain,
or on the system address to go back to it.

Removing a domain asks first. Links on it stop working. Without a primary domain, the system address is primary.

## Certificates
<!-- go: domains -->

When Askwerk runs behind its Caddy, the certificate for a verified domain is issued automatically on the first visit.
With another proxy, your operator sets it up.

## Show your surveys on your website
<!-- go: domains -->

Under **Websites that may show your surveys**, enter each website on its own line, such as https://www.example.com, and
choose **Save websites**. The embed code works only on these websites. Leave the list empty to allow no other website.

## Show the designer in your own product
<!-- go: domains -->

Under **Embedding the designer**, choose **Allow on these websites**, enter the websites and choose **Save designer
websites**. The designer and Results then show inside your product. Your product signs people in with the hand-over
under **Sign-in**.
