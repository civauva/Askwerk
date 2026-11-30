// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import { fileAccept, fileKindNames, fileKindOfName, formatFileSize, joinWithOr } from "./files";

describe("file uploads (AWK-102)", () => {
  it("names the kinds as people know them", () => {
    expect(fileKindNames(["pictures", "pdf"])).toEqual(["JPEG", "PNG", "PDF"]);
    expect(fileKindNames(["office"])).toEqual(["Word", "Excel", "PowerPoint"]);
  });

  it("joins names with the language's or, without a comma before it", () => {
    expect(joinWithOr(["JPEG", "PNG", "PDF"], "or")).toBe("JPEG, PNG or PDF");
    expect(joinWithOr(["PDF"], "oder")).toBe("PDF");
  });

  it("offers the browser the kinds' types and endings, so phones offer their camera for pictures", () => {
    expect(fileAccept(["pictures", "pdf"])).toBe("image/jpeg,image/png,image/webp,image/heic,image/heif,.jpg,.jpeg,.png,.webp,.heic,.heif,application/pdf,.pdf");
    expect(fileAccept(["office"])).toBe(".docx,.xlsx,.pptx");
  });

  it("guesses a kind from a file's name, only to spare a round trip", () => {
    expect(fileKindOfName("IMG_2041.JPG")).toBe("pictures");
    expect(fileKindOfName("Beleg.pdf")).toBe("pdf");
    expect(fileKindOfName("Kontoauszug.xlsx")).toBe("office");
    expect(fileKindOfName("Video.mov")).toBeUndefined();
  });

  it("writes sizes in KB below a megabyte and in MB above, in the language's numbers", () => {
    expect(formatFileSize(240 * 1024, "en")).toBe("240 KB");
    expect(formatFileSize(3.1 * 1024 * 1024, "en")).toBe("3.1 MB");
    expect(formatFileSize(3.1 * 1024 * 1024, "de")).toBe("3,1 MB");
    expect(formatFileSize(18 * 1024 * 1024, "en")).toBe("18 MB");
    expect(formatFileSize(12, "en")).toBe("1 KB");
  });
});
