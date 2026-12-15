# AWK-128 In-app assistant ("Help") — outline

Status: approved by the owner on 2026-12-15 with mockup W72 (w72a–w72f) as proposed: Help at the top right of every page bar and F1; it opens only on a click; answers only from the user guide (no AI) in this step.

## Why
People open a page and don't know what it is for, what they can do there, or where the answer to their question
is. Today that answer lives in docs/user, outside the app, and only a few pages have one.

## What people get
One **Help** button with a "?" at the top right of every page, in the same place on every page. A click opens the
Help panel on the right; the page moves over and stays usable. Another click, Esc or F1 closes it. Askwerk
remembers per person whether it is open, so whoever wants it always on just leaves it open.

The panel follows the page you are on and has four parts, from top to bottom:
1. **You are here:** where you are (the same path as the breadcrumbs), one sentence on what the page is for, and
   its state in plain words ("Draft, not published · 12 questions · German, English").
2. **Next step:** only when Askwerk knows one, e.g. "3 questions have no German text yet", with **Show them**. It
   comes from the checks that exist already (publish checks, invitation status, missing settings), not from
   guesses.
3. **What you can do here:** the 4–6 things people do on this page. Each has **Show me**, which marks the control
   on the page with an orange ring and a one-line tip (W72 C). Nothing is clicked for you.
4. **Ask:** a field "Ask a question" with three questions people often have on this page. The answer comes from
   the user guide and opens in the panel: a short answer, the steps, **Go there**, and **Open in the guide**
   (W72 D).

At the bottom: **Parts of this page** (numbered marks on the page with a short text for each, W72 E), keyboard
shortcuts, What's new, and the full guide.

## Content as data, one source
- Each page has a help entry in docs/user/help/<page>.md (EN) and .de.md (DE): what the page is for, the things
  you can do with the control each one points at, the parts, and the questions with links into the guide.
- The same Markdown files make the user guide (B4), so help and guide never say different things.
- Search runs in the browser over an index built with the app: no server call, no internet, no new package. It
  works on every install, offline ones too.
- A test fails when a page has no help entry, when a "Show me" points at a control that no longer exists, or
  when EN and DE do not match.

## Not in this step
- AI answers. Askwerk could later let an organisation connect an AI service that writes answers from the guide,
  off by default, because the question then leaves the install. That needs its own decision (see the questions).
- Help for respondents: they see only the survey.
- Guided tours that click through the app on their own.

## Questions for the owner
1. Is the place right: Help at the top right of every page bar, plus F1?
2. Should the panel open by itself once, at a person's first sign-in, or only on a click?
3. Answers only from the guide for now (no AI), with AI as a later, optional step?

## Work (estimates, agent time, after approval)
- Help entries as data, index and tests first, for the 12 most used pages — 90 min
- Panel, toggle, F1, remembered per person, DE/EN — 90 min
- Show me (ring and tip) and Parts of this page — 60 min
- Ask: search, answer view, Go there — 60 min
- Help entries for the remaining pages, EN/DE — 90 min
- Docs, mockup match, full run, commit locally — 30 min
