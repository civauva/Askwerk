// SPDX-License-Identifier: AGPL-3.0-only
import { ApiError, type AnswerFile, type AnswerValue } from "@askwerk/app-client";
import { createTranslator, type Question, type SurveyDefinition } from "@askwerk/schema";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import type { FileTransferCalls } from "./fileTransfer";
import { runnerMessages } from "./messages";
import { QuestionField } from "./QuestionField";

afterEach(cleanup);

const both = (de: string, en: string) => ({ de, en });

const receipt: Question = {
  id: "q7",
  variable: "RECEIPT",
  type: "file",
  text: both("Bitte den Spendenbeleg anhängen", "Please attach your donation receipt"),
  help: both("Ein Foto oder ein PDF genügt.", "A photo or a PDF is fine."),
  required: true,
};

/** A hand-written transfer: each upload waits until the test lets it finish, fail or report progress. */
class FakeTransfer implements FileTransferCalls {
  readonly uploads: { questionId: string; file: File; progress: (percent: number) => void; finish: (stored: AnswerFile) => void; fail: (error: unknown) => void; signal?: AbortSignal }[] = [];
  readonly removed: string[] = [];

  upload = (questionId: string, file: File, onProgress: (percent: number) => void, signal?: AbortSignal) =>
    new Promise<AnswerFile>((finish, fail) => {
      this.uploads.push({ questionId, file, progress: onProgress, finish, fail, ...(signal !== undefined && { signal }) });
      signal?.addEventListener("abort", () => fail(new DOMException("cancelled", "AbortError")));
    });

  remove = (fileId: string) => {
    this.removed.push(fileId);
    return Promise.resolve();
  };
}

function Field({ question, transfer, initial, language }: { question: Question; transfer: FakeTransfer; initial?: AnswerValue; language: "de" | "en" }) {
  const [value, setValue] = useState<AnswerValue | undefined>(initial);
  const definition: SurveyDefinition = { schemaVersion: 1, languages: ["de", "en"], defaultLanguage: "de", pages: [{ id: "p1", questions: [question] }] };

  return (
    <>
      <QuestionField t={createTranslator(runnerMessages, language)} definition={definition} language={language} question={question} value={value} onChange={setValue} transfer={transfer} />
      <output data-testid="value">{JSON.stringify(value ?? null)}</output>
    </>
  );
}

/** Renders the field and waits for it: the file upload loads on demand. */
async function field(question: Question = receipt, initial?: AnswerValue, language: "de" | "en" = "en") {
  const transfer = new FakeTransfer();
  render(<Field question={question} transfer={transfer} {...(initial !== undefined && { initial })} language={language} />);
  await waitFor(() => expect(document.querySelector(".run-files")).not.toBeNull());

  return transfer;
}

const pdf = (name = "Spende-Maerz.pdf", size = 240 * 1024) => new File([new Uint8Array(size)], name, { type: "application/pdf" });

const choose = (...files: File[]) => fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files } });

const value = () => JSON.parse(screen.getByTestId("value").textContent ?? "null") as AnswerValue | null;

describe("File upload (AWK-102)", () => {
  it("offers to choose a file or take a photo, naming the kinds and the limit", async () => {
    await field();

    expect(screen.getByRole("button", { name: "Choose a file" })).toBeTruthy();
    expect(screen.getByText("or take a photo · JPEG, PNG or PDF · up to 10 MB")).toBeTruthy();
    expect(document.querySelector('input[type="file"]')!.getAttribute("accept")).toContain("application/pdf");
    expect(document.querySelector('input[type="file"]')!.hasAttribute("multiple")).toBe(false);
  });

  it("shows the upload with its progress and Cancel, then the file with its size and Remove", async () => {
    const transfer = await field();

    choose(pdf());
    act(() => transfer.uploads[0]!.progress(62));

    expect(screen.getByText("Uploading… 62%")).toBeTruthy();
    expect(screen.getByRole("progressbar", { name: "Spende-Maerz.pdf" }).getAttribute("aria-valuenow")).toBe("62");
    expect(screen.getByRole("button", { name: "Cancel uploading Spende-Maerz.pdf" })).toBeTruthy();

    await act(async () => transfer.uploads[0]!.finish({ id: "f1", name: "Spende-Maerz.pdf", size: 240 * 1024 }));

    expect(screen.getByText("Spende-Maerz.pdf")).toBeTruthy();
    expect(screen.getByText("240 KB")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Remove Spende-Maerz.pdf" })).toBeTruthy();
    expect(value()).toEqual({ files: [{ id: "f1", name: "Spende-Maerz.pdf", size: 240 * 1024 }] });
    expect(transfer.uploads[0]!.questionId).toBe("q7");
    expect(screen.queryByRole("button", { name: "Choose a file" })).toBeNull();
  });

  it("cancels an upload, and nothing is kept", async () => {
    const transfer = await field();
    choose(pdf());

    fireEvent.click(screen.getByRole("button", { name: "Cancel uploading Spende-Maerz.pdf" }));

    await waitFor(() => expect(screen.queryByText(/Uploading/)).toBeNull());
    expect(transfer.uploads[0]!.signal?.aborted).toBe(true);
    expect(value()).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("removes a file: it is deleted and the answer is empty again", async () => {
    const transfer = await field(receipt, { files: [{ id: "f1", name: "Spende-Maerz.pdf", size: 1000 }] });

    fireEvent.click(screen.getByRole("button", { name: "Remove Spende-Maerz.pdf" }));

    expect(transfer.removed).toEqual(["f1"]);
    expect(value()).toBeNull();
    expect(screen.getByRole("button", { name: "Choose a file" })).toBeTruthy();
  });

  it("refuses a kind the question does not take, and a file over 10 MB, without sending them", async () => {
    const transfer = await field();

    choose(new File(["x"], "Kontoauszug.xlsx"), new File([new Uint8Array(11 * 1024 * 1024)], "Video.mov"));

    expect(screen.getByRole("alert").textContent).toContain('"Kontoauszug.xlsx" can\'t be added: choose a JPEG, PNG or PDF.');
    expect(screen.getByRole("alert").textContent).toContain('"Video.mov" is too large: up to 10 MB.');
    expect(transfer.uploads).toHaveLength(0);
  });

  it("says what the server refused, by the file's name", async () => {
    const transfer = await field();
    choose(pdf("Fake.pdf"));

    await act(async () => transfer.uploads[0]!.fail(new ApiError(400, "t", "invalid", { errors: { file: ["file-type-not-allowed"] } })));

    expect(screen.getByRole("alert").textContent).toBe('"Fake.pdf" can\'t be added: choose a JPEG, PNG or PDF.');
  });

  it("with room for more, offers to add a file and says how many more", async () => {
    const transfer = await field({ ...receipt, upload: { kinds: ["pictures", "pdf"], count: 3 } }, { files: [{ id: "f1", name: "Spende-Maerz.pdf", size: 1000 }] });

    expect(screen.getByRole("button", { name: "Add a file" })).toBeTruthy();
    expect(screen.getByText("2 more")).toBeTruthy();
    expect(document.querySelector('input[type="file"]')!.hasAttribute("multiple")).toBe(true);

    choose(pdf("a.pdf"), pdf("b.pdf"), pdf("c.pdf"));

    expect(transfer.uploads.map((upload) => upload.file.name)).toEqual(["a.pdf", "b.pdf"]);
    expect(screen.getByRole("alert").textContent).toBe('"c.pdf" can\'t be added: up to 3 files.');
  });

  it("speaks German", async () => {
    await field(receipt, undefined, "de");

    expect(screen.getByRole("button", { name: "Datei auswählen" })).toBeTruthy();
    expect(screen.getByText("oder ein Foto machen · JPEG, PNG oder PDF · bis 10 MB")).toBeTruthy();
  });

  it("takes a dropped file", async () => {
    const transfer = await field({ ...receipt, upload: { kinds: ["pdf"] } });

    fireEvent.drop(screen.getByRole("button", { name: "Choose a file" }).closest(".run-drop")!, { dataTransfer: { files: [pdf()] } });

    expect(transfer.uploads.map((upload) => upload.file.name)).toEqual(["Spende-Maerz.pdf"]);
  });
});
