---
version: 0.2.0
date: 2026-11-30
title: Connect your lead system by files or the bridge
---
- **Three ways to your lead system.** Under Connections, Askwerk now connects to the system where your people and answers live: by API, by files, or by the bridge. A short guide helps you choose the right one.
- **File deliveries.** Askwerk sends answers as CSV or Excel files, every day, every hour or soon after something new. It also sends personal links with QR codes for letters, and fetches lists of people to invite. Files go by SFTP or email, so there's nothing to install. "Send a test file now" lets you check a delivery first. ![](file-deliveries.webp)
- **The bridge, for a database in your own network.** A small program next to your SQL Server, PostgreSQL, MySQL or MariaDB database writes the answers into it. You pair it once with a code; after that you set it up and watch it in Askwerk. Database passwords stay on the bridge, and it only calls out, so no port has to be opened. ![](bridge-pair.webp)
- **Build what the bridge writes, step by step.** Pick the tables and columns: find a person, create a row, one row per answer, translate codes, or write a file. A preview on a real response shows exactly what will be written. Ready-made recipes cover the usual cases. Every change is a version, each response's activity is listed, and a response can be written again. ![](bridge.webp)
