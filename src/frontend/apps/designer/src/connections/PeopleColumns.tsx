// SPDX-License-Identifier: AGPL-3.0-only
import type { PeopleColumn, PeopleColumnRole, PeopleTable } from "@askwerk/app-client";
import type { Translate } from "@askwerk/schema";
import { useId, useState } from "react";
import type { DeliveryMessageKey } from "./deliveryMessages";
import { useFailure } from "../shell/failure";

type T = Translate<DeliveryMessageKey>;

export const peopleRoles: readonly PeopleColumnRole[] = ["email", "firstName", "lastName", "name", "language", "birthdate", "street", "zip", "city", "externalId", "customerId", "token", "field", "skip"];

const roleKey: Record<PeopleColumnRole, DeliveryMessageKey> = {
  email: "roleEmail",
  firstName: "roleFirstName",
  lastName: "roleLastName",
  name: "roleName",
  language: "roleLanguage",
  birthdate: "roleBirthdate",
  street: "roleStreet",
  zip: "roleZip",
  city: "roleCity",
  externalId: "roleExternalId",
  customerId: "roleCustomerId",
  token: "roleToken",
  field: "roleField",
  skip: "roleSkip",
};

const same = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: "accent" }) === 0;

/**
 * Fetch people → Columns (W69, AWK-127): every column is guessed from its header on the server; a sample file opened
 * here shows each column with its first value and lets the person choose what it is. Only what differs from the guess
 * is kept. The sample is read for its columns only; nobody is invited.
 */
export function PeopleColumns({ t, value, onChange, readSample }: { t: T; value: readonly PeopleColumn[]; onChange: (columns: PeopleColumn[]) => void; readSample?: ((file: File) => Promise<PeopleTable>) | undefined }) {
  const id = useId();
  const [sample, setSample] = useState<{ name: string; table: PeopleTable } | null>(null);
  const [failed, setFailed] = useState(false);
  const { fail } = useFailure();
  const label = (role: PeopleColumnRole) => t(roleKey[role]);
  const setOf = (header: string) => value.find((column) => same(column.header, header));

  const open = async (file: File) => {
    setFailed(false);

    try {
      const table = await readSample!(file);
      setSample(table.columns.length === 0 ? null : { name: file.name, table });
      setFailed(table.columns.length === 0);
    } catch (caught) {
      // The server could not read it: a toast says why (W71); a file read without columns is said here.
      fail(t("sampleNotRead"), caught, { reasons: { "not-a-list": t("sampleFailed"), "no-rows": t("sampleFailed") } });
    }
  };

  /** Keeps a column only when it differs from the guess: another role, or a field with a name of its own. */
  const choose = (header: string, guess: PeopleColumnRole, role: PeopleColumnRole, field: string) => {
    const rest = value.filter((column) => !same(column.header, header));
    const named = role === "field" && field.trim() !== "";
    onChange(role === guess && !named ? rest : [...rest, { header, role, ...(named ? { field: field.trim() } : {}) }]);
  };

  return (
    <div className="fd-form__group">
      <span className="fd-form__label" id={`${id}-label`}>
        {t("peopleColumns")}
      </span>
      <p className="fd-form__note">{t("peopleColumnsHint")}</p>
      {readSample !== undefined && (
        <p className="fd-row">
          <label className="designer-button">
            {t("sampleOpen")}
            <input type="file" className="aw-visually-hidden" accept=".csv,.txt,.xlsx" onChange={(event) => event.target.files?.[0] && void open(event.target.files[0])} />
          </label>
          {sample !== null && <span className="fd-form__note">{t("sampleRead", { name: sample.name, count: sample.table.rows.length })}</span>}
        </p>
      )}
      <p className="fd-form__note">{t("sampleNote")}</p>
      {failed && <p className="fd-error" role="alert">{t("sampleFailed")}</p>}

      {sample !== null ? (
        <table className="fd-columns" aria-labelledby={`${id}-label`}>
          <thead>
            <tr>
              <th scope="col">{t("sampleColumn")}</th>
              <th scope="col">{t("sampleFirst")}</th>
              <th scope="col">{t("sampleReadAs")}</th>
              <th scope="col">
                <span className="aw-visually-hidden">{t("sampleSet")}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {sample.table.columns.map((header, index) => {
              const guess = (sample.table.guesses[index] ?? "field") as PeopleColumnRole;
              const chosen = setOf(header);
              const role = chosen?.role ?? guess;
              const first = sample.table.rows[0]?.[index] ?? "";

              return (
                <tr key={header}>
                  <td>
                    <code>{header}</code>
                  </td>
                  <td className="fd-columns__sample" title={first}>
                    {first}
                  </td>
                  <td>
                    <div className="fd-columns__role">
                    <select className="designer-input" aria-label={t("readAsOf", { name: header })} value={role} onChange={(event) => choose(header, guess, event.target.value as PeopleColumnRole, chosen?.field ?? "")}>
                      {peopleRoles.map((each) => (
                        <option key={each} value={each}>
                          {label(each)}
                        </option>
                      ))}
                    </select>
                    {role === "field" && (
                      <input className="designer-input" aria-label={t("fieldNameOf", { name: header })} placeholder={header} maxLength={100} value={chosen?.field ?? ""} onChange={(event) => choose(header, guess, "field", event.target.value)} />
                    )}
                    </div>
                  </td>
                  <td>{chosen !== undefined && <span className="fd-badge">{t("sampleSet")}</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : (
        value.length > 0 && (
          <table className="fd-columns" aria-labelledby={`${id}-label`}>
            <thead>
              <tr>
                <th scope="col">{t("sampleColumn")}</th>
                <th scope="col">{t("sampleReadAs")}</th>
                <th scope="col">
                  <span className="aw-visually-hidden">{t("remove")}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {value.map((column) => (
                <tr key={column.header}>
                  <td>
                    <code>{column.header}</code>
                  </td>
                  <td>{column.role === "field" && column.field ? t("roleFieldNamed", { name: column.field }) : label(column.role)}</td>
                  <td>
                    <button type="button" className="designer-button" aria-label={t("removeColumn", { name: column.header })} onClick={() => onChange(value.filter((each) => each !== column))}>
                      ×
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )
      )}
      <p className="fd-form__note">{t("peopleKeyHint")}</p>
    </div>
  );
}
