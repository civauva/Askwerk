// SPDX-License-Identifier: AGPL-3.0-only
// The file upload's texts (AWK-102), loaded with it, so the runner's first page stays within its budget.
import type { Catalogs } from "@askwerk/schema";

const en = {
  chooseFile: "Choose a file",
  addFile: "Add a file",
  orTakePhoto: "or take a photo",
  orDropHere: "or drop it here",
  fileLimits: "{kinds} · up to 10 MB",
  or: "or",
  filesMoreOne: "1 more",
  filesMore: "{count} more",
  uploading: "Uploading… {percent}%",
  removeFile: "Remove",
  removeFileNamed: "Remove {name}",
  cancelUpload: "Cancel",
  cancelUploadNamed: "Cancel uploading {name}",
  fileRefused: "\"{name}\" can't be added: choose a {kinds}.",
  fileTooLarge: "\"{name}\" is too large: up to 10 MB.",
  fileTooMany: "\"{name}\" can't be added: up to {count} files.",
  fileFailed: "\"{name}\" could not be uploaded. Please try again.",
} as const;

export type FileMessageKey = keyof typeof en;

export const fileMessages: Catalogs<FileMessageKey> = {
  en,
  de: {
    chooseFile: "Datei auswählen",
    addFile: "Datei hinzufügen",
    orTakePhoto: "oder ein Foto machen",
    orDropHere: "oder hierher ziehen",
    fileLimits: "{kinds} · bis 10 MB",
    or: "oder",
    filesMoreOne: "noch 1",
    filesMore: "noch {count}",
    uploading: "Wird hochgeladen … {percent} %",
    removeFile: "Entfernen",
    removeFileNamed: "{name} entfernen",
    cancelUpload: "Abbrechen",
    cancelUploadNamed: "Hochladen von {name} abbrechen",
    fileRefused: "„{name}“ passt nicht: bitte {kinds} wählen.",
    fileTooLarge: "„{name}“ ist zu groß: höchstens 10 MB.",
    fileTooMany: "„{name}“ passt nicht mehr dazu: höchstens {count} Dateien.",
    fileFailed: "„{name}“ konnte nicht hochgeladen werden. Bitte noch einmal versuchen.",
  },
};
