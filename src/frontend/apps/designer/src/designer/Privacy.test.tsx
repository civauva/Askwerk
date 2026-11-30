// SPDX-License-Identifier: AGPL-3.0-only
import { newPrivacyNotice, privacyTemplate, type Question, type SurveyDefinition } from "@askwerk/schema";
import { expectNoAxeViolations } from "@askwerk/ui/testing";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Designer } from "./Designer";
import { FakeDesignerApi, sampleDraft, sequentialIds } from "./testing";
import { missingTexts } from "./translations";

afterEach(cleanup);

const ask = (id: string, en: string, de: string, extra: Partial<Question> = {}): Question => ({ id, variable: id.toUpperCase(), type: "short-text", text: { en, de }, required: false, ...extra });

/** The survey of the mockup (AWK-101, section 1): contact questions on page 1, satisfaction on page 2. */
const contactSurvey: SurveyDefinition = {
  schemaVersion: 1,
  languages: ["de", "en"],
  defaultLanguage: "en",
  pages: [
    {
      id: "p1",
      questions: [
        ask("q1", "How did you hear about us?", "Wie haben Sie von uns erfahren?"),
        ask("q2", "Your email address", "Ihre E-Mail-Adresse", { format: "email" }),
        ask("q3", "Your phone number", "Ihre Telefonnummer", { format: "phone" }),
        ask("q4", "May we call you?", "Dürfen wir Sie anrufen?", { type: "yes-no" }),
      ],
    },
    { id: "p2", questions: [ask("q5", "How satisfied are you?", "Wie zufrieden sind Sie?", { type: "rating", scale: { min: 1, max: 5 } })] },
  ],
};

async function loaded() {
  const api = new FakeDesignerApi({ ...sampleDraft, definition: contactSurvey });
  const view = render(<Designer api={api} surveyId="s1" initialLocale="en" newId={sequentialIds()} autosaveDelayMs={0} />);
  await screen.findByRole("navigation", { name: "Outline" });
  await act(async () => {});

  return { api, ...view };
}

const outline = () => within(screen.getByRole("navigation", { name: "Outline" }));
const inspector = () => within(screen.getByRole("complementary", { name: /settings$/ }));
const noticeCard = () => screen.getByRole("article", { name: /^Privacy notice/ });

/** Adds the notice from the type menu, opened below "Your phone number" (Q3). */
async function addNotice() {
  const view = await loaded();

  fireEvent.click(outline().getByRole("button", { name: /Your phone number/ }));
  fireEvent.click(screen.getByRole("button", { name: "Insert question here" }));
  fireEvent.click(screen.getByRole("option", { name: "Privacy notice" }));

  return view;
}

describe("The privacy notice in the designer (AWK-101)", () => {
  it("is added from the type menu first on page 1, with the template in both languages, and only once", async () => {
    const { api } = await addNotice();

    await waitFor(() => expect(api.saved.at(-1)?.pages[0]?.questions[0]?.type).toBe("privacy"));
    const notice = api.saved.at(-1)!.pages[0]!.questions[0]!;
    expect(notice.text).toEqual({ en: privacyTemplate("en")!.heading, de: privacyTemplate("de")!.heading });
    expect(notice.notice).toEqual({ en: privacyTemplate("en")!.notice, de: privacyTemplate("de")!.notice });
    expect(api.saved.at(-1)!.pages[0]!.questions.map((question) => question.id)).toEqual(["new1", "q1", "q2", "q3", "q4"]);

    fireEvent.click(screen.getAllByRole("button", { name: "+ Add question" })[0]!);
    expect(screen.queryByRole("option", { name: "Privacy notice" })).toBeNull();
    expect(screen.getByRole("option", { name: "Text block" })).toBeTruthy();
  });

  it("names only the type in the selected notice's footer, without its variable", async () => {
    await addNotice();

    const footer = noticeCard().querySelector(".designer-card__footer")!;
    expect(footer.textContent).toContain("PRIVACY NOTICE");
    expect(footer.textContent).not.toContain("· PRIVACY");
  });

  it("refuses Alt+ArrowDown on the notice and says why", async () => {
    await addNotice();

    fireEvent.keyDown(within(noticeCard()).getByRole("button", { name: /^Move Privacy notice/ }), { key: "ArrowDown", altKey: true });

    expect(screen.getByText("The privacy notice always comes first: it can't be moved below another question.")).toBeTruthy();
    expect(within(screen.getByRole("main")).getAllByRole("article")[0]).toBe(noticeCard());
  });

  it("shows the notice on the canvas with its placeholders marked and the mode named", async () => {
    await addNotice();

    expect(within(noticeCard()).getByText("Privacy notice · always first")).toBeTruthy();
    expect(within(noticeCard()).getByRole("heading", { name: "Information on data protection" })).toBeTruthy();
    expect(noticeCard().querySelectorAll("mark.designer-ph")).toHaveLength(4);
    expect(within(noticeCard()).getByText("Information only · nothing to tick")).toBeTruthy();
    expect(within(noticeCard()).queryByText("I agree")).toBeNull();
  });

  it("names the placeholders left at once, and lists the contact questions for “May agree to contact”", async () => {
    const { api, container } = await addNotice();

    expect(inspector().getByText("4 placeholders left in English: replace them before publishing.")).toBeTruthy();
    expect(inspector().getByRole("textbox", { name: "Heading" })).toBeTruthy();
    expect(inspector().getByRole("textbox", { name: "Notice" }).tagName).toBe("TEXTAREA");
    expect(inspector().queryByRole("group", { name: "Contact questions" })).toBeNull();

    fireEvent.click(inspector().getByRole("radio", { name: /^May agree to contact/ }));

    const contacts = within(inspector().getByRole("group", { name: "Contact questions" }));
    const email = contacts.getByRole("checkbox", { name: /Q2 · Your email address/ }) as HTMLInputElement;
    const phone = contacts.getByRole("checkbox", { name: /Q3 · Your phone number/ }) as HTMLInputElement;
    expect([email.checked, email.disabled, phone.checked, phone.disabled]).toEqual([true, true, true, true]);
    expect(contacts.getByText("always (Email)")).toBeTruthy();
    expect(contacts.getByText("always (Phone)")).toBeTruthy();
    expect(contacts.getAllByRole("checkbox").map((box) => (box.closest("label")?.textContent ?? "").split(" · ")[0])).toEqual(["Q1", "Q2", "Q3", "Q4", "Q5"]);
    expect(within(noticeCard()).getByRole("switch", { name: "I agree" })).toBeTruthy();
    expect(within(noticeCard()).getByText("May agree to contact · without it, Q2 and Q3 are not shown and not stored")).toBeTruthy();

    fireEvent.click(contacts.getByRole("checkbox", { name: /Q4 · May we call you/ }));

    await waitFor(() => expect(api.saved.at(-1)?.pages[0]?.questions[0]?.privacy).toMatchObject({ mode: "contact", contact: ["q4"] }));
    expect(within(noticeCard()).getByText("May agree to contact · without it, Q2, Q3 and Q4 are not shown and not stored")).toBeTruthy();
    await expectNoAxeViolations(container);
  });

  it("lists the placeholders in the publish checks with a jump to the notice", async () => {
    await addNotice();
    fireEvent.click(outline().getByRole("button", { name: /How satisfied/ }));

    fireEvent.click(within(screen.getByRole("banner")).getByRole("button", { name: /^Publish/ }));
    const dialog = within(screen.getByRole("dialog"));
    expect(dialog.getByText("Privacy notice: 4 placeholders left (English, German)")).toBeTruthy();
    // The separator and the link wrap together, never " ·" alone at a line's end.
    const goTo = dialog.getByRole("button", { name: "Go to the notice" });
    expect([goTo.parentElement?.className, goTo.parentElement?.textContent]).toEqual(["designer-privacy__goto", "· Go to the notice"]);
    fireEvent.click(goTo);

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(inspector().getByRole("textbox", { name: "Heading" })).toBeTruthy();
  });

  it("numbers questions the same everywhere: the notice takes no number in the publish checks", async () => {
    await addNotice();
    fireEvent.click(outline().getByRole("button", { name: /How did you hear/ }));
    fireEvent.click(inspector().getByRole("button", { name: "More settings" }));
    fireEvent.change(inspector().getByRole("textbox", { name: "Variable name" }), { target: { value: "bad name" } });

    expect(within(screen.getByRole("article", { name: /^Q1/ })).getByText("How did you hear about us?")).toBeTruthy();
    fireEvent.click(within(screen.getByRole("banner")).getByRole("button", { name: /^Publish/ }));

    expect(within(screen.getByRole("dialog")).getByText("Variable name “bad name” is not valid (Q1).")).toBeTruthy();
  });

  it("numbers the missing translations without the notice", () => {
    const notice = newPrivacyNotice("pn", "PRIVACY", ["de", "en"]);
    const [first, ...rest] = contactSurvey.pages;
    const untranslated = { ...first!.questions[0]!, text: { en: "How did you hear about us?" } };
    const definition = { ...contactSurvey, pages: [{ ...first!, questions: [notice, untranslated, ...first!.questions.slice(1)] }, ...rest] };

    expect(missingTexts(definition).find((text) => text.questionId === "q1")?.reference).toBe("Q1");
  });

  it("replaces a placeholder clicked on the canvas everywhere in the notice, in the language being edited", async () => {
    const { api, container } = await addNotice();

    fireEvent.click(within(noticeCard()).getByRole("button", { name: "Replace [Organisation]" }));
    const box = within(screen.getByRole("dialog", { name: "Replace [Organisation]" }));
    expect(box.getByText("In English · everywhere in the notice")).toBeTruthy();
    const field = box.getByRole("textbox", { name: "Replace [Organisation]" });
    expect(document.activeElement).toBe(field);
    expect((box.getByRole("button", { name: "Replace" }) as HTMLButtonElement).disabled).toBe(true);
    await expectNoAxeViolations(container);

    fireEvent.change(field, { target: { value: "Nordbach Hilfe" } });
    expect((box.getByRole("button", { name: "Replace" }) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.keyDown(field, { key: "Enter" });

    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => expect(api.saved.at(-1)?.pages[0]?.questions[0]?.notice?.en).toContain("Nordbach Hilfe"));
    const notice = api.saved.at(-1)!.pages[0]!.questions[0]!.notice!;
    expect(notice.en).not.toContain("[Organisation]");
    expect(notice.de).toContain("[Organisation]");
    expect(inspector().getByText("3 placeholders left in English: replace them before publishing.")).toBeTruthy();
    expect(noticeCard().querySelectorAll("mark.designer-ph")).toHaveLength(3);
  });

  it("moves the focus after Replace to the next placeholder left, and to the notice's heading when none is left", async () => {
    await addNotice();
    const replace = (placeholder: string) => {
      fireEvent.click(within(noticeCard()).getByRole("button", { name: `Replace ${placeholder}` }));
      const field = within(screen.getByRole("dialog")).getByRole("textbox");
      fireEvent.change(field, { target: { value: "Nordbach Hilfe" } });
      fireEvent.keyDown(field, { key: "Enter" });
    };

    replace("[Organisation]");
    expect(document.activeElement).toBe(within(noticeCard()).getByRole("button", { name: "Replace [Link to the data protection web service]" }));

    replace("[Link to the data protection web service]");
    expect(document.activeElement).toBe(within(noticeCard()).getByRole("button", { name: /^Replace \[purpose of the contact data/ }));

    replace("[Link to the privacy policy]");
    replace("[purpose of the contact data, e.g. future donor communication]");
    expect(noticeCard().querySelectorAll("mark.designer-ph")).toHaveLength(0);
    expect(document.activeElement).toBe(within(noticeCard()).getByRole("heading", { name: "Information on data protection" }));
  });

  it("closes the replace box on Escape without a change, and gives the focus back to the placeholder", async () => {
    const { api } = await addNotice();
    await waitFor(() => expect(api.saved.length).toBeGreaterThan(0));
    const saves = api.saved.length;
    const chip = within(noticeCard()).getByRole("button", { name: "Replace [Organisation]" });

    fireEvent.click(chip);
    const field = within(screen.getByRole("dialog")).getByRole("textbox");
    fireEvent.change(field, { target: { value: "Nordbach Hilfe" } });
    fireEvent.keyDown(field, { key: "Escape" });

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(chip);
    expect(noticeCard().textContent).not.toContain("Nordbach Hilfe");
    expect(api.saved.length).toBe(saves);

    fireEvent.click(chip);
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("asks for a web address for the link placeholders", async () => {
    await addNotice();

    fireEvent.click(within(noticeCard()).getByRole("button", { name: "Replace [Link to the privacy policy]" }));

    expect((within(screen.getByRole("dialog")).getByRole("textbox") as HTMLInputElement).placeholder).toBe("A web address, e.g. www.example.org/privacy");
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole("dialog")).toBeNull();

    fireEvent.click(within(noticeCard()).getByRole("button", { name: "Replace [Organisation]" }));
    expect((within(screen.getByRole("dialog")).getByRole("textbox") as HTMLInputElement).placeholder).toBe("");
  });

  it("offers neither a type change for the notice nor the notice in a rule's conditions", async () => {
    await addNotice();
    expect(inspector().queryByRole("button", { name: /^Type/ })).toBeNull();

    fireEvent.click(outline().getByRole("button", { name: /How satisfied/ }));
    fireEvent.click(inspector().getByRole("button", { name: "More settings" }));
    fireEvent.click(inspector().getByRole("radio", { name: "Only when …" }));
    fireEvent.click(inspector().getByRole("button", { name: /^Condition 1: question/ }));

    expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual(["Q1", "Q2", "Q3", "Q4"]);
  });
});
