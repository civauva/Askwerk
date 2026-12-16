---
version: 0.2.1
date: 2026-12-15
title: Backups, privacy, an audit log and lists from your lead system
---
- **Help on every page.** Help at the top right (or F1) says where you are and what to do next, shows each control with Show me, and answers your questions from the user guide. ![](help.webp)
- **Errors say why.** When something fails, a message says what failed, why and what to do, with a reference. This Askwerk → Diagnostics → Recent errors finds it by that reference for 30 days. ![](errors.webp)
- **Clear the participants list in one go.** More → Remove everyone… counts who has and has not answered, then removes everyone or only those who have not answered; answers stay in Results. ![](participants.webp)
- **Test a person's link.** Test as this person opens what they see, in their language, without saving anything or marking the link as opened.
- **Lists of people, the way your system writes them.** Fetch people reads LimeSurvey's participant format as it is, keeps umlauts in files from Excel on Windows, and lets you choose what a column is from a sample file. A person is their number within their customer number. Upload a list on the delivery's page, or let your system send it by API; a delivery can take lists by upload only, with no server. ![](list-upload.webp)
- **Backups from the app.** Under This Askwerk → Backups, Askwerk makes a backup now or daily or weekly, on this server or by SFTP, encrypted if you like. A fresh install restores one in the first step of the setup.
- **An audit log.** Administration → Audit log shows everything people, API keys and Askwerk did, in plain sentences, with filters and an export. Askwerk checks every night that no entry was changed or removed. ![](audit-log.webp)
- **Privacy.** Choose how long responses are kept, erase one person's data by email or External ID, and make a survey anonymous. ![](privacy.webp)
- **Surveys from LimeSurvey and Qualtrics.** New survey → From a file turns an export into a draft and tells you what was taken over, simplified or left out. ![](import.webp)
- **Personal links as a CSV,** with the columns you choose, in your order and with your headings.
- **Fetch people on the bridge.** The bridge reads people from a table or view of your system, and Askwerk invites them into a survey, by letter or by email.
- **The person's fields come back with the answers,** in the API, in answer files and on the bridge.
- **Diagnostics for administrators.** This Askwerk → Diagnostics shows whether every part works, the last hour and the latest errors, without a monitoring system. ![](diagnostics.webp)
- **Surveys by API.** Your system can create, change, publish and close surveys with Askwerk JSON.
- **Large surveys open at once.** The start page, the Results overview and the response list stay quick with hundreds of thousands of responses.
- Fixed: Select all in Participants now takes only the people the list shows, and Copy works on every address.
- Fixed: Results of a large survey no longer fail with a shared memory error, and many requests at once no longer cause server errors.
