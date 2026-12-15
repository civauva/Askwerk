// SPDX-License-Identifier: AGPL-3.0-only
import type { ContactsClient, ErasePreview } from "@askwerk/app-client";
import { createTranslator, type Locale } from "@askwerk/schema";
import { Dialog, DialogActions } from "@askwerk/ui";
import { useEffect, useId, useMemo, useState } from "react";
import { LoadFailed, useFailure } from "../shell/failure";
import { eraseMessages } from "./eraseMessages";

/**
 * Erase a person (W65, AWK-113): when someone asks to be forgotten. Their email address or External ID finds what
 * Askwerk holds about them; one red button that names what goes erases it.
 */
export function EraseDialog({ client, locale, onClose }: { client: Pick<ContactsClient, "erasePreview" | "erase">; locale: Locale; onClose: (erased: string | null) => void }) {
  const t = useMemo(() => createTranslator(eraseMessages, locale), [locale]);
  const id = useId();
  const [who, setWho] = useState("");
  const [found, setFound] = useState<ErasePreview | null>(null);
  const [removePerson, setRemovePerson] = useState(true);
  // The look-up could not be made: said in place of what it found (W71); a failed erase is a toast.
  const [failed, setFailed] = useState<unknown>(null);
  const { fail } = useFailure();
  const [busy, setBusy] = useState(false);

  // Looks the person up as the address is typed; a late answer for an older text is dropped.
  useEffect(() => {
    const text = who.trim();
    setFound(null);
    setFailed(null);

    if (text.length < 3) {
      return;
    }

    let current = true;
    const timer = setTimeout(() => {
      client.erasePreview(text).then(
        (preview) => current && setFound(preview),
        (caught: unknown) => current && setFailed(caught ?? new Error()),
      );
    }, 300);

    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [client, who]);

  const responses = found?.surveys.reduce((sum, survey) => sum + survey.responses, 0) ?? 0;
  const contact = removePerson && found?.person != null;
  const nothing = found !== null && responses === 0 && found.person === null && found.invitations === 0;
  const button =
    responses === 0 ? t("eraseContact")
    : contact ? t(responses === 1 ? "eraseOneAndContact" : "eraseManyAndContact", { count: responses })
    : t(responses === 1 ? "eraseOne" : "eraseMany", { count: responses });
  const erase = () => {
    setBusy(true);
    client.erase(who.trim(), removePerson).then(
      (erased) => onClose(Number(erased.responses) === 1 ? t("erasedOne") : t("erased", { count: erased.responses })),
      (caught: unknown) => (setBusy(false), fail(t("notErased"), caught)),
    );
  };

  return (
    <Dialog title={t("title")} onClose={() => onClose(null)}>
      <p className="erase__lead">{t("lead")}</p>
      <label className="erase__label" htmlFor={`${id}-who`}>
        {t("who")}
      </label>
      <input id={`${id}-who`} className="designer-input erase__input" autoComplete="off" spellCheck={false} value={who} onChange={(event) => setWho(event.target.value)} />
      {found !== null && !nothing && (
        <ul className="erase__found" aria-label={t("found")}>
          {found.person !== null && (
            <li>
              <span>
                {found.person.name != null && <b>{found.person.name} · </b>}
                {[found.person.email, found.person.externalId].filter((part) => part != null && part !== "").join(" · ")}
              </span>
              <small>{t("contact")}</small>
            </li>
          )}
          {found.surveys.map((survey) => (
            <li key={survey.id}>
              <span>{survey.title}</span>
              <small>
                {t(survey.responses === 1 ? "oneResponse" : "manyResponses", { count: survey.responses })}
                {survey.files > 0 && ` · ${t(survey.files === 1 ? "oneFile" : "manyFiles", { count: survey.files })}`}
              </small>
            </li>
          ))}
          {found.invitations > 0 && (
            <li>
              <span>{Number(found.invitations) === 1 ? t("invitationsOne") : t("invitations", { count: found.invitations })}</span>
              <small>{found.invitations}</small>
            </li>
          )}
        </ul>
      )}
      {nothing && <p className="erase__none" role="status">{t("nothing")}</p>}
      {found !== null && !nothing && (found.person !== null || found.invitations > 0) && (
        <label className="erase__check">
          <input type="checkbox" checked={removePerson} onChange={(event) => setRemovePerson(event.target.checked)} />
          <span>{t("removePerson")}</span>
        </label>
      )}
      <p className="erase__note">{t("note")}</p>
      {failed !== null && <LoadFailed title={t("notLookedUp")} caught={failed} locale={locale} />}
      <DialogActions>
        <button type="button" className="participants__button" onClick={() => onClose(null)}>
          {t("cancel")}
        </button>
        <button type="button" className="participants__button erase__button" disabled={busy || found === null || nothing || (responses === 0 && !contact && !removePerson)} onClick={erase}>
          {button}
        </button>
      </DialogActions>
    </Dialog>
  );
}
