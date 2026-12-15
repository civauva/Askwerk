// SPDX-License-Identifier: AGPL-3.0-only
import { Checkbox, Dialog, DialogActions, encodeQr, Menu, MenuLink, Tabs } from "@askwerk/ui";
import { ComboBox, QrCode } from "@askwerk/ui";
import type { ParticipantsClient, SurveyEmbedding } from "@askwerk/app-client";
import type { Locale, Translate } from "@askwerk/schema";
import { useEffect, useId, useRef, useState } from "react";
import type { SurveyLink } from "./api";
import type { DesignerMessageKey } from "./messages";
import { InviteDialog } from "../participants/InviteDialog";
import { pdfUrl } from "./Preview";

type PublishedProps = {
  t: Translate<DesignerMessageKey>;
  surveyId: string;
  title: string;
  /** The language being edited: the PDF uses it unless the link opens in a set language. */
  language: string;
  /** The survey's languages (W34): the link can open in one of them, or in the respondent's own. */
  languages?: readonly string[];
  links: readonly SurveyLink[];
  writeClipboard: (text: string) => Promise<void>;
  saveFile: (name: string, file: Blob) => void;
  /** Invitations (AWK-7); "Invite participants…" shows when given. */
  participants?: ParticipantsClient | undefined;
  preview?: ((language: string) => Promise<{ subject: string; text: string }>) | undefined;
  locale?: Locale;
  /** The survey's own websites (AWK-13, W21 3); "Only on these sites" shows when given. */
  embedSites?: { load: () => Promise<SurveyEmbedding>; save: (origins: readonly string[]) => Promise<void> } | undefined;
};

/** The survey's short code: the last segment of its link. */
const codeOf = (url: string) => new URL(url).pathname.split("/").filter(Boolean).pop() ?? "";

/** A QR code as a PNG: 10 pixels per module, black on white; null where the browser has no canvas. */
function qrPng(value: string): Promise<Blob | null> {
  const modules = encodeQr(value);
  const scale = 10;
  const extent = (modules.length + 8) * scale;
  const canvas = document.createElement("canvas");
  canvas.width = extent;
  canvas.height = extent;
  const context = canvas.getContext("2d");

  if (context === null) {
    return Promise.resolve(null);
  }

  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, extent, extent);
  context.fillStyle = "#000000";
  modules.forEach((row, y) => row.forEach((dark, x) => dark && context.fillRect((x + 4) * scale, (y + 4) * scale, scale, scale)));

  return new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
}

/** The text selected in the page: a field's whole value, or an element's text. */
function selectText(element: HTMLElement | null) {
  if (element instanceof HTMLTextAreaElement || element instanceof HTMLInputElement) {
    element.focus();
    element.select();
  } else if (element !== null) {
    const range = document.createRange();
    range.selectNodeContents(element);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
  }
}

/** Copies the selection the old way, where the clipboard cannot be written (plain HTTP, no permission). */
function copySelection(): boolean {
  try {
    return typeof document.execCommand === "function" && document.execCommand("copy");
  } catch {
    return false;
  }
}

/** Copies text by selecting it in a field for a moment. */
function copyThroughField(text: string): boolean {
  const field = document.createElement("textarea");
  field.value = text;
  field.setAttribute("readonly", "");
  field.style.position = "fixed";
  field.style.opacity = "0";
  document.body.appendChild(field);
  field.select();
  const done = copySelection();
  field.remove();

  return done;
}

/**
 * What a published survey offers (AWK-7, W12 B, W34): the link with its QR code first, then the other ways as equal
 * cards (email, a website, paper). The address and the "Opens in" language go into all of them.
 */
export function Published(props: PublishedProps) {
  // The server always gives the system address; nothing to show without a link.
  return props.links.length === 0 ? null : <Addresses {...props} />;
}

function Addresses({ t, surveyId, title, language, languages = [], links, writeClipboard, saveFile, participants, preview, locale = "en", embedSites }: PublishedProps) {
  const addressId = useId();
  const [hostname, setHostname] = useState(links[0]!.hostname);
  const [embed, setEmbed] = useState<"script" | "iframe">("script");
  const [copied, setCopied] = useState<string | null>(null);
  const [inviting, setInviting] = useState(false);
  const [embedding, setEmbedding] = useState(false);
  // Invited and answered (W34), from the participants' counts.
  const [people, setPeople] = useState<{ invited: number; answered: number } | null>(null);
  const link = links.find((each) => each.hostname === hostname) ?? links[0]!;
  // The respondent's own language by default; a set language goes into the link, the QR code and the embed code.
  const [opensIn, setOpensIn] = useState<string | null>(null);
  const url = opensIn === null ? link.url : `${link.url}?lang=${opensIn}`;
  const origin = new URL(link.url).origin;
  const code = codeOf(link.url);
  const snippet =
    embed === "script"
      ? `<script src="${origin}/s/embed.js" data-survey="${code}"${opensIn === null ? "" : ` data-lang="${opensIn}"`} async></script>`
      : `<iframe src="${link.url}?embed${opensIn === null ? "" : `&lang=${opensIn}`}" title="${title.replaceAll('"', "&quot;")}" style="width:100%;height:720px;border:0" loading="lazy"></iframe>`;
  const languageName = (code: string) => {
    try {
      return new Intl.DisplayNames([locale], { type: "language" }).of(code) ?? code.toUpperCase();
    } catch {
      return code.toUpperCase();
    }
  };
  // The PDF in the link's language, else in each of the survey's languages (W34 "Download PDF ▾").
  const pdfLanguages = opensIn !== null ? [opensIn] : languages.length > 0 ? languages : [language];

  useEffect(() => {
    if (participants === undefined) {
      return;
    }

    participants.list(surveyId, { limit: 1 }).then(
      (list) => setPeople({ invited: list.total, answered: list.counts.answered ?? 0 }),
      () => setPeople(null),
    );
  }, [participants, surveyId, inviting]);

  const [notCopied, setNotCopied] = useState<string | null>(null);
  const linkText = useRef<HTMLElement>(null);
  const codeText = useRef<HTMLTextAreaElement>(null);
  // The clipboard first; without it (plain HTTP, no permission) the old way; if that fails too, the text is selected and
  // the person is told to copy it.
  const tryClipboard = (text: string) => {
    try {
      return writeClipboard(text);
    } catch (error) {
      return Promise.reject(error);
    }
  };
  const copy = (what: "link" | "embed", text: string) =>
    tryClipboard(text)
      .catch(() => {
        if (!copyThroughField(text)) {
          throw new Error("not-copied");
        }
      })
      .then(
        () => {
          setNotCopied(null);
          setCopied(what);
        },
        () => {
          setCopied(null);
          setNotCopied(what);
          selectText(what === "link" ? linkText.current : codeText.current);
        },
      );

  return (
    <div className="designer-published">
      {/* The link first, with its QR code beside it (W34): the way most people share. */}
      <section className="designer-share designer-share--link" aria-labelledby={addressId} data-help="share-link">
        <div className="designer-share__main">
          <h2 id={addressId} className="designer-share__title">
            {t("linkTitle")}
          </h2>
          <p className="designer-published__hint">{t("linkHint")}</p>
          <span id={`${addressId}-address`} className="designer-visually-hidden">
            {t("address")}
          </span>
          <div className="designer-published__address">
            {links.length > 1 && (
              <ComboBox
                labelledBy={`${addressId}-address`}
                options={links.map((each) => ({ value: each.hostname, label: each.isPrimary ? t("addressPrimary", { hostname: each.hostname }) : each.hostname }))}
                value={link.hostname}
                onChange={setHostname}
                texts={{ choose: t("address") }}
              />
            )}
            <code ref={linkText}>{url}</code>
            <button type="button" className="designer-button" aria-label={t("copyLink", { url })} data-help="share-copy" onClick={() => void copy("link", url)}>
              {copied === "link" ? t("copied") : t("copy")}
            </button>
            <a className="designer-button" href={url} target="_blank" rel="noopener">
              {t("openLink")}
            </a>
          </div>
          <p className={notCopied === "link" ? "designer-published__hint designer-meta--bad" : "designer-visually-hidden"} role="status">
            {notCopied === "link" ? t("notCopied") : ""}
          </p>
          {languages.length > 1 && (
            <div className="designer-share__lang">
              <span id={`${addressId}-lang`}>{t("opensIn")}</span>
              <span className="designer-segment" role="group" aria-labelledby={`${addressId}-lang`}>
                <button type="button" aria-pressed={opensIn === null} onClick={() => setOpensIn(null)}>
                  {t("respondentsChoice")}
                </button>
                {languages.map((each) => (
                  <button key={each} type="button" aria-pressed={opensIn === each} onClick={() => setOpensIn(each)}>
                    {each.toUpperCase()}
                  </button>
                ))}
              </span>
            </div>
          )}
        </div>
        <div className="designer-published__qr" aria-label={t("qrCode")} role="group">
          <QrCode value={url} label={t("qrFor", { url })} size={92} />
          <button type="button" className="designer-button designer-button--small" data-help="share-qr" onClick={() => void qrPng(url).then((png) => png !== null && saveFile(`${code}-qr.png`, png))}>
            {t("downloadQr")}
          </button>
        </div>
      </section>
      {/* Then the other ways, as three equal cards: email, a website, paper. */}
      <div className="designer-share__ways" data-help="share-ways">
        {participants !== undefined && (
          <section className="designer-share" aria-labelledby={`${addressId}-invite`}>
            <h2 id={`${addressId}-invite`} className="designer-share__title">
              {t("personalInvitations")}
            </h2>
            <p className="designer-published__hint">
              {t("personalInvitationsHint")}
              {people !== null && people.invited > 0 && ` ${t("invitedAnswered", { invited: people.invited, answered: people.answered })}`}
            </p>
            <div>
              <button type="button" className="designer-button" data-help="share-invite" onClick={() => setInviting(true)}>
                {t("invitePeople")}
              </button>
            </div>
            {inviting && (
              <InviteDialog
                client={participants}
                surveyId={surveyId}
                locale={locale}
                host={link.hostname}
                {...(preview === undefined ? {} : { preview })}
                onClose={() => setInviting(false)}
              />
            )}
          </section>
        )}
        <section className="designer-share" aria-labelledby={`${addressId}-embed`}>
          <h2 id={`${addressId}-embed`} className="designer-share__title">
            {t("onWebsite")}
          </h2>
          <p className="designer-published__hint">{t("onWebsiteHint")}</p>
          <div>
            <button type="button" className="designer-button" data-help="share-embed" onClick={() => setEmbedding(true)}>
              {t("getEmbedCode")}
            </button>
          </div>
          {/* The code, its kind and where it may run, in a dialog (W34). */}
          {embedding && (
            <Dialog title={t("embedCode")} onClose={() => setEmbedding(false)}>
              <p className="designer-published__hint">{t("embedHint")}</p>
              <Tabs label={t("embed")} tabs={[["script", t("embedScript")], ["iframe", "iframe"]]} value={embed} onChange={setEmbed} />
              <textarea ref={codeText} className="designer-published__code" readOnly rows={4} aria-label={t("embedCode")} value={snippet} />
              <div>
                <button type="button" className="designer-button" onClick={() => void copy("embed", snippet)}>
                  {copied === "embed" ? t("copied") : t("copyEmbed")}
                </button>
              </div>
              <p className={notCopied === "embed" ? "designer-published__hint designer-meta--bad" : "designer-visually-hidden"} role="status">
                {notCopied === "embed" ? t("notCopied") : ""}
              </p>
              {embedSites !== undefined && <EmbedSites t={t} sites={embedSites} />}
              <DialogActions>
                <button type="button" className="designer-button" onClick={() => setEmbedding(false)}>
                  {t("done")}
                </button>
              </DialogActions>
            </Dialog>
          )}
        </section>
        <section className="designer-share" aria-labelledby={`${addressId}-paper`}>
          <h2 id={`${addressId}-paper`} className="designer-share__title">
            {t("onPaper")}
          </h2>
          <p className="designer-published__hint">{t("paperHint")}</p>
          <div>
            <Menu
              label={t("downloadPdf")}
              alignEnd={false}
              trigger={(props) => (
                <button type="button" className="designer-button" data-help="share-pdf" {...props}>
                  {t("downloadPdf")} <span aria-hidden="true">▾</span>
                </button>
              )}
            >
              {pdfLanguages.map((each) => (
                <MenuLink key={each} href={pdfUrl(surveyId, each, link.hostname)} newTab>
                  {t("pdfIn", { language: languageName(each) })}
                </MenuLink>
              ))}
            </Menu>
          </div>
        </section>
      </div>
    </div>
  );
}

/** Share → Embed → "Only on these sites": some of the organisation's websites; none ticked allows them all. */
function EmbedSites({ t, sites }: { t: Translate<DesignerMessageKey>; sites: NonNullable<PublishedProps["embedSites"]> }) {
  const [choice, setChoice] = useState<SurveyEmbedding | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    sites.load().then(setChoice, () => setChoice(null));
  }, [sites]);

  if (choice === null || choice.organisation.length < 2) {
    return null;
  }

  const toggle = (origin: string, on: boolean) => {
    const origins = choice.organisation.filter((each) => (each === origin ? on : choice.origins.includes(each)));
    setChoice({ ...choice, origins });
    setSaved(false);
    void sites.save(origins).then(() => setSaved(true), () => undefined);
  };

  return (
    <details className="designer-published__sites">
      <summary>{t("embedOnlySites")}</summary>
      <p className="designer-published__hint">{t("embedOnlySitesHint")}</p>
      {choice.organisation.map((origin) => (
        <Checkbox key={origin} label={origin} checked={choice.origins.includes(origin)} onChange={(on) => toggle(origin, on)} />
      ))}
      {saved && <span role="status">{t("embedSitesSaved")}</span>}
    </details>
  );
}
