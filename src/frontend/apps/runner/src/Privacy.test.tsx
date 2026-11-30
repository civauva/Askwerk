// SPDX-License-Identifier: AGPL-3.0-only
// The privacy notice as respondents see it (AWK-101): information only, must agree, may agree to contact.
import type { PrivacyMode, Question, SurveyDefinition } from "@askwerk/schema";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Runner } from "./Runner";
import { FakeRunClient } from "./testing";

afterEach(cleanup);

const both = (de: string, en: string) => ({ de, en });

const notice = (mode: PrivacyMode, contact?: string[]): Question => ({
  id: "n",
  variable: "PRIVACY",
  type: "privacy",
  text: both("Informationen zum Datenschutz", "Information on data protection"),
  notice: both(
    "Da uns Ihre Meinung wichtig ist, speichern wir Ihre Antworten.\nInformationen zum Datenschutz: www.example.org/datenschutz.",
    "Because your opinion matters to us, we store your answers.\nInformation on data protection: https://www.example.org/privacy.",
  ),
  required: false,
  privacy: { mode, agree: both("Ich stimme zu", "I agree"), ...(contact !== undefined && { contact }) },
});

function survey(mode: PrivacyMode, layout?: SurveyDefinition["layout"]): SurveyDefinition {
  return {
    schemaVersion: 1,
    languages: ["de", "en"],
    defaultLanguage: "de",
    ...(layout !== undefined && { layout }),
    welcome: { title: both("Spenderumfrage 2026", "Donor survey 2026") },
    pages: [
      {
        id: "p1",
        questions: [
          notice(mode, mode === "contact" ? ["q4"] : undefined),
          { id: "q1", variable: "SOURCE", type: "short-text", text: both("Wie haben Sie von uns erfahren?", "How did you hear about us?"), required: false },
          { id: "q2", variable: "EMAIL", type: "short-text", format: "email", text: both("Ihre E-Mail-Adresse", "Your email address"), required: true },
        ],
      },
      {
        id: "p2",
        questions: [
          { id: "q4", variable: "CALL", type: "yes-no", text: both("Dürfen wir Sie anrufen?", "May we call you?"), required: false },
          { id: "q5", variable: "SAT", type: "rating", text: both("Wie zufrieden sind Sie?", "How satisfied are you?"), required: false, scale: { min: 1, max: 5 } },
        ],
      },
    ],
  };
}

function renderRunner(client: FakeRunClient, locale: "de" | "en" = "de") {
  render(<Runner client={client} surveyId="s1" initialLocale={locale} reducedMotion />);

  return client;
}

const agree = (name = "Ich stimme zu") => fireEvent.click(screen.getByRole("switch", { name }));
const callNames = (client: FakeRunClient) => client.calls.map(([name]) => name);

describe("Information only (AWK-101)", () => {
  it("shows the heading and the notice, and Weiter starts without an answer to the notice", async () => {
    const client = renderRunner(new FakeRunClient(survey("inform")));
    fireEvent.click(await screen.findByRole("button", { name: "Umfrage starten" }));

    expect(await screen.findByRole("heading", { name: "Informationen zum Datenschutz" })).toBeTruthy();
    expect(screen.getByText(/Da uns Ihre Meinung wichtig ist/)).toBeTruthy();
    expect(screen.queryByRole("switch")).toBeNull();
    expect(client.calls).toContainEqual(["start", "s1", "de"]);
    fireEvent.change(screen.getByRole("textbox", { name: "Ihre E-Mail-Adresse" }), { target: { value: "anna@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Weiter" }));

    await waitFor(() => expect(client.calls).toContainEqual(["savePage", "s1", "p1", { q2: { text: "anna@example.com" } }]));
  });

  it("makes web addresses in the notice links that open apart from the survey", async () => {
    renderRunner(new FakeRunClient(survey("inform")));
    fireEvent.click(await screen.findByRole("button", { name: "Umfrage starten" }));

    const link = await screen.findByRole("link", { name: "www.example.org/datenschutz" });
    expect(link.getAttribute("href")).toBe("https://www.example.org/datenschutz");
    expect(link.getAttribute("rel")).toContain("noopener");
  });
});

describe("Must agree (AWK-101)", () => {
  it("goes from Start to the notice without starting a response", async () => {
    const client = renderRunner(new FakeRunClient(survey("required")));
    fireEvent.click(await screen.findByRole("button", { name: "Umfrage starten" }));

    expect(await screen.findByRole("switch", { name: "Ich stimme zu" })).toBeTruthy();
    expect(callNames(client)).not.toContain("start");
  });

  it("ends on the closing screen with Weiter but no agreement, stores nothing, and Zurück returns to the notice", async () => {
    const client = renderRunner(new FakeRunClient(survey("required")));
    fireEvent.click(await screen.findByRole("button", { name: "Umfrage starten" }));
    fireEvent.click(await screen.findByRole("button", { name: "Weiter" }));

    const heading = await screen.findByRole("heading", { level: 1, name: "Danke für Ihre Zeit" });
    expect(screen.getByText("Ohne Ihre Zustimmung können wir Ihre Antworten nicht aufnehmen. Es wurde nichts gespeichert.")).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(heading));
    expect(callNames(client)).not.toContain("start");
    expect(callNames(client)).not.toContain("savePage");

    fireEvent.click(screen.getByRole("button", { name: "‹ Zurück" }));
    expect(await screen.findByRole("switch", { name: "Ich stimme zu" })).toBeTruthy();
  });

  it("starts the response with the agreement on Weiter (EN)", async () => {
    const client = renderRunner(new FakeRunClient(survey("required")), "en");
    fireEvent.click(await screen.findByRole("button", { name: "Start the survey" }));
    agree("I agree");
    fireEvent.change(screen.getByRole("textbox", { name: "Your email address" }), { target: { value: "anna@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Next" }));

    await waitFor(() => expect(client.calls).toContainEqual(["savePage", "s1", "p1", { n: { option: "agreed" }, q2: { text: "anna@example.com" } }]));
    expect(client.calls).toContainEqual(["start", "s1", "en", { n: { option: "agreed" } }]);
  });

  it("shows the closing screen in English", async () => {
    renderRunner(new FakeRunClient(survey("required")), "en");
    fireEvent.click(await screen.findByRole("button", { name: "Start the survey" }));
    fireEvent.click(await screen.findByRole("button", { name: "Next" }));

    expect(await screen.findByRole("heading", { level: 1, name: "Thank you for your time" })).toBeTruthy();
    expect(screen.getByText("Without your agreement we can't take your answers. Nothing was stored.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "‹ Back" })).toBeTruthy();
  });

  it("asks before withdrawing the agreement once answers are saved; Zurückziehen deletes them and ends on the closing screen", async () => {
    const client = renderRunner(new FakeRunClient(survey("required")));
    fireEvent.click(await screen.findByRole("button", { name: "Umfrage starten" }));
    agree();
    fireEvent.change(screen.getByRole("textbox", { name: "Ihre E-Mail-Adresse" }), { target: { value: "anna@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Weiter" }));
    await screen.findByRole("group", { name: /Wie zufrieden/ });
    fireEvent.click(screen.getByRole("button", { name: /Zurück/ }));
    agree();

    const confirm = await screen.findByRole("alertdialog", { name: "Zustimmung zurückziehen? Ihre Antworten werden gelöscht." });
    expect((screen.getByRole("switch", { name: "Ich stimme zu" }) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(within(confirm).getByRole("button", { name: "Zurückziehen" }));

    expect(await screen.findByRole("heading", { level: 1, name: "Danke für Ihre Zeit" })).toBeTruthy();
    expect(client.calls).toContainEqual(["withdraw", "s1"]);
  });

  it("forgets the unanswered withdraw question when the respondent moves on", async () => {
    const client = renderRunner(new FakeRunClient(survey("required")));
    fireEvent.click(await screen.findByRole("button", { name: "Umfrage starten" }));
    agree();
    fireEvent.change(screen.getByRole("textbox", { name: "Ihre E-Mail-Adresse" }), { target: { value: "anna@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Weiter" }));
    await screen.findByRole("group", { name: /Wie zufrieden/ });
    fireEvent.click(screen.getByRole("button", { name: /Zurück/ }));
    agree();
    await screen.findByRole("alertdialog");

    fireEvent.click(screen.getByRole("button", { name: "Weiter" }));
    await screen.findByRole("group", { name: /Wie zufrieden/ });
    fireEvent.click(screen.getByRole("button", { name: /Zurück/ }));
    await screen.findByRole("switch", { name: "Ich stimme zu" });

    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(callNames(client)).not.toContain("withdraw");
  });

  it("keeps the agreement with Behalten", async () => {
    const client = renderRunner(new FakeRunClient(survey("required")));
    fireEvent.click(await screen.findByRole("button", { name: "Umfrage starten" }));
    agree();
    fireEvent.change(screen.getByRole("textbox", { name: "Ihre E-Mail-Adresse" }), { target: { value: "anna@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Weiter" }));
    await screen.findByRole("group", { name: /Wie zufrieden/ });
    fireEvent.click(screen.getByRole("button", { name: /Zurück/ }));
    agree();
    fireEvent.click(await screen.findByRole("button", { name: "Behalten" }));

    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect((screen.getByRole("switch", { name: "Ich stimme zu" }) as HTMLInputElement).checked).toBe(true);
    expect(callNames(client)).not.toContain("withdraw");
  });

  it("switching language keeps the agreement", async () => {
    const client = renderRunner(new FakeRunClient(survey("required")));
    fireEvent.click(await screen.findByRole("button", { name: "Umfrage starten" }));
    agree();
    fireEvent.click(screen.getByRole("button", { name: /: (English|Deutsch)$/ }));
    fireEvent.click(screen.getByRole("menuitemradio", { name: /English/ }));

    expect((screen.getByRole("switch", { name: "I agree" }) as HTMLInputElement).checked).toBe(true);
    fireEvent.change(screen.getByRole("textbox", { name: "Your email address" }), { target: { value: "anna@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    await waitFor(() => expect(client.calls).toContainEqual(["start", "s1", "en", { n: { option: "agreed" } }]));
  });

  it("one-at-a-time: the notice is step 1, and Weiter without agreement ends on the closing screen", async () => {
    const client = renderRunner(new FakeRunClient(survey("required", "one-at-a-time")));
    fireEvent.click(await screen.findByRole("button", { name: "Umfrage starten" }));

    expect(await screen.findByRole("switch", { name: "Ich stimme zu" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /OK/ }));

    expect(await screen.findByRole("heading", { level: 1, name: "Danke für Ihre Zeit" })).toBeTruthy();
    expect(callNames(client)).not.toContain("start");
  });
});

describe("May agree to contact (AWK-101)", () => {
  it("hides the contact questions until the switch is on, and a hidden required email question doesn't block Weiter", async () => {
    const client = renderRunner(new FakeRunClient(survey("contact")));
    fireEvent.click(await screen.findByRole("button", { name: "Umfrage starten" }));

    expect(await screen.findByRole("switch", { name: "Ich stimme zu" })).toBeTruthy();
    expect(screen.queryByRole("textbox", { name: "Ihre E-Mail-Adresse" })).toBeNull();
    agree();
    expect(screen.getByRole("textbox", { name: "Ihre E-Mail-Adresse" })).toBeTruthy();
    agree();
    expect(screen.queryByRole("textbox", { name: "Ihre E-Mail-Adresse" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Weiter" }));
    await waitFor(() => expect(client.calls).toContainEqual(["savePage", "s1", "p1", {}]));
    expect(await screen.findByRole("group", { name: /Wie zufrieden/ })).toBeTruthy();
    expect(screen.queryByRole("group", { name: /Dürfen wir Sie anrufen/ })).toBeNull();
  });

  it("sends the agreement with the page and leaves the contact answers out once it is switched off", async () => {
    const client = renderRunner(new FakeRunClient(survey("contact")));
    fireEvent.click(await screen.findByRole("button", { name: "Umfrage starten" }));
    fireEvent.click(await screen.findByRole("switch", { name: "Ich stimme zu" }));
    fireEvent.change(await screen.findByRole("textbox", { name: "Ihre E-Mail-Adresse" }), { target: { value: "anna@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Weiter" }));
    await waitFor(() => expect(client.calls).toContainEqual(["savePage", "s1", "p1", { n: { option: "agreed" }, q2: { text: "anna@example.com" } }]));
    expect(client.calls).toContainEqual(["start", "s1", "de"]);

    await screen.findByRole("group", { name: /Wie zufrieden/ });
    fireEvent.click(screen.getByRole("button", { name: /Zurück/ }));
    agree();
    expect(screen.queryByRole("alertdialog")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Weiter" }));
    await waitFor(() => expect(client.calls.filter(([name]) => name === "savePage").at(-1)).toEqual(["savePage", "s1", "p1", {}]));
  });

  it("one-at-a-time: the notice is step 1; hidden contact questions are not counted", async () => {
    renderRunner(new FakeRunClient(survey("contact", "one-at-a-time")));
    fireEvent.click(await screen.findByRole("button", { name: "Umfrage starten" }));

    expect(await screen.findByRole("switch", { name: "Ich stimme zu" })).toBeTruthy();
    // Without agreement: How did you hear, How satisfied (Email and May we call are contact questions; the notice is no question).
    expect(screen.getAllByText("Frage 1 von 2").length).toBeGreaterThan(0);
    agree();
    expect(screen.getAllByText("Frage 1 von 4").length).toBeGreaterThan(0);
  });
});
