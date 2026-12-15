// SPDX-License-Identifier: AGPL-3.0-only
import "./look.css";
import "../partners/partners.css";
import type { StoredTheme, ThemesClient } from "@askwerk/app-client";
import { checkTheme, contrastRatio, createTranslator, themePresets, type Locale, type ThemeIssue, type ThemeTokens } from "@askwerk/schema";
import { ComboBox, Switch } from "@askwerk/ui";
import { useEffect, useId, useMemo, useRef, useState, type ChangeEvent, type CSSProperties, type ReactNode } from "react";
import { DeviceSwitch, deviceWidth, ZoomBox, type Device } from "../designer/ZoomBox";
import { lookMessages, type LookMessageKey } from "./messages";
import { PageBar } from "../shell/PageBar";
import { checkFont, checkImage, fontAccept, imageAccept, uploadChecked } from "../designer/uploads";

type T = (key: LookMessageKey, values?: Record<string, string | number>) => string;
type Theme = StoredTheme<ThemeTokens>;
type Colours = ThemeTokens["colours"];

type LookPageProps = {
  client: ThemesClient;
  locale: Locale;
  /** Pause after the last change before saving; tests use 0. */
  saveDelayMs?: number;
  /** The theme to open on (W49c: "Edit Panorama in Themes" from a kit, /look?theme=…); the first otherwise. */
  initialThemeId?: string | null;
};

/** Self-hosted font families every theme can use; uploaded fonts come on top (decisions.md, AWK-17). */
const fontFamilies = ["IBM Plex Sans", "IBM Plex Sans Condensed", "IBM Plex Serif", "IBM Plex Mono"];

const dark = "#1a1917";
const white = "#ffffff";

/**
 * Library → Themes (AWK-17, W10 A, W32, W49c), stupid simple: pick a preset, set name, logo and accent colour;
 * everything else waits under More. Changes save by themselves once the theme checks pass. Laid out like a survey's
 * Look: the settings in a column beside the page on its stage.
 */
export function LookPage({ client, locale, saveDelayMs = 600, initialThemeId = null }: LookPageProps) {
  const t: T = useMemo(() => createTranslator(lookMessages, locale), [locale]);
  const [themes, setThemes] = useState<Theme[] | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [choosing, setChoosing] = useState(false);
  // Where the focus goes once a step is closed or a theme is gone (AWK-99): the list's New theme, or its first theme.
  const list = useRef<HTMLElement>(null);
  const page = useRef<HTMLElement>(null);
  const focusLater = (find: () => HTMLElement | null | undefined) => window.setTimeout(() => find()?.focus(), 0);

  useEffect(() => {
    client.list<ThemeTokens>().then((loaded) => {
      setThemes(loaded);
      setSelectedId((loaded.find((theme) => theme.id === initialThemeId) ?? loaded[0])?.id ?? null);
    }, () => setThemes([]));
  }, [client, initialThemeId]);
  const usedBy = (theme: Theme) =>
    theme.usedBy == null
      ? null
      : t("usedBy", {
          kits: theme.usedBy.kits === 1 ? t("kitsOne") : t("kitsMany", { count: theme.usedBy.kits }),
          surveys: theme.usedBy.surveys === 1 ? t("surveysOne") : t("surveysMany", { count: theme.usedBy.surveys }),
        });

  async function startFrom(presetId: string) {
    const preset = themePresets.find((each) => each.id === presetId)!;
    const base = preset.name[locale] ?? preset.name.en ?? preset.id;
    // A second theme from the same preset gets a number, so the list never shows two alike.
    const taken = new Set(themes?.map((theme) => theme.name));
    let name = base;

    for (let number = 2; taken.has(name); number += 1) {
      name = `${base} ${number}`;
    }

    const id = await client.create(name, preset.tokens);
    const loaded = await client.list<ThemeTokens>();
    setThemes(loaded);
    setSelectedId(id);
    setChoosing(false);
  }

  const selected = themes?.find((theme) => theme.id === selectedId);
  const head = (
    <>
      <PageBar path={[{ place: "library" }]} title={t("title")} />
      <p className="look-lead">{t("lead")}</p>
      {themes === null ? (
        <p role="status" aria-busy="true">
          {t("loading")}
        </p>
      ) : (
        themes.length > 0 && (
          <nav className="look-list" aria-label={t("themes")} ref={list} data-help="themes-list">
            {themes.map((theme) => (
              <button
                key={theme.id}
                type="button"
                className="look-list__theme"
                aria-current={theme.id === selectedId && !choosing ? "true" : undefined}
                onClick={() => {
                  setSelectedId(theme.id);
                  setChoosing(false);
                }}
              >
                <i className="look-swatch" style={{ background: theme.tokens.colours.accent }} aria-hidden="true" />
                <span>
                  {theme.name}
                  {usedBy(theme) !== null && <small className="look-list__used">{usedBy(theme)}</small>}
                </span>
                {theme.from != null && (
                  <>
                    {" "}
                    <span className="partner-chip">{theme.from}</span>
                  </>
                )}
                {theme.isDefault && (
                  <>
                    {" "}
                    <span className="look-badge">{t("default")}</span>
                  </>
                )}
              </button>
            ))}
            <button type="button" className="look-list__new" data-help="new-theme" onClick={() => setChoosing(true)}>
              {t("newTheme")}
            </button>
          </nav>
        )
      )}
    </>
  );

  // The same layout as a survey's Look (W32): the settings in a column, the page on a stage that fills the height.
  return (
    <main className="look look--stage" lang={locale} ref={page}>
      {themes !== null && selected !== undefined && selected.from != null && !choosing ? (
        <PartnerTheme
          key={selected.id}
          t={t}
          theme={selected}
          head={head}
          logoUrl={selected.tokens.logo?.asset !== undefined ? client.assetUrl(selected.tokens.logo.asset) : undefined}
          onCopy={() =>
            void client.copy(selected.id).then(async (id) => {
              setThemes(await client.list<ThemeTokens>());
              setSelectedId(id);
            })
          }
        />
      ) : themes !== null && selected !== undefined && themes.length > 0 && !choosing ? (
        <Editor
          key={selected.id}
          t={t}
          locale={locale}
          client={client}
          theme={selected}
          head={head}
          saveDelayMs={saveDelayMs}
          onSaved={(name, tokens) => setThemes((current) => current?.map((theme) => (theme.id === selected.id ? { ...theme, name, tokens } : theme)) ?? null)}
          onMadeDefault={(on) => setThemes((current) => current?.map((theme) => ({ ...theme, isDefault: on && theme.id === selected.id })) ?? null)}
          onDeleted={() => {
            const rest = themes.filter((theme) => theme.id !== selected.id);
            setThemes(rest);
            setSelectedId(rest[0]?.id ?? null);
            focusLater(() => list.current?.querySelector<HTMLElement>(".look-list__theme") ?? page.current?.querySelector<HTMLElement>(".look-presets__card"));
          }}
        />
      ) : (
        <>
          <div className="look-side">{head}</div>
          {themes !== null && (
            <Presets
              t={t}
              locale={locale}
              empty={themes.length === 0}
              onPick={(id) => void startFrom(id)}
              onCancel={
                themes.length > 0
                  ? () => {
                      setChoosing(false);
                      focusLater(() => list.current?.querySelector<HTMLElement>(".look-list__new"));
                    }
                  : undefined
              }
            />
          )}
        </>
      )}
    </main>
  );
}

/**
 * A theme the organisation's partner offers (W52, AWK-85): read-only here and kept up to date; surveys can use it, and
 * "Make a copy" gives the organisation its own to change.
 */
function PartnerTheme({ t, theme, head, logoUrl, onCopy }: { t: T; theme: Theme; head: ReactNode; logoUrl: string | undefined; onCopy: () => void }) {
  const partner = theme.from ?? "";

  return (
    <>
      <div className="look-side">
        {head}
        <section className="look-editor" aria-label={t("theme")}>
          <h2 className="look-partner__name">
            {theme.name} <span className="partner-chip">{t("fromPartner", { partner })}</span>
          </h2>
          <p className="look-note">{t("partnerReadOnly", { partner })}</p>
          {theme.isDefault && <p className="look-note">{t("partnerDefault")}</p>}
          <div className="look-actions">
            <button type="button" className="look-button look-button--primary" onClick={onCopy}>
              {t("makeCopy")}
            </button>
          </div>
        </section>
      </div>
      <section className="look-stage" aria-label={t("preview")}>
        <Preview t={t} tokens={theme.tokens} logoUrl={logoUrl} />
      </section>
    </>
  );
}

function Presets({ t, locale, empty, onPick, onCancel }: { t: T; locale: Locale; empty: boolean; onPick: (id: string) => void; onCancel: (() => void) | undefined }) {
  return (
    <section className="look-presets" aria-labelledby="look-presets-title" data-help="theme-presets">
      {empty && <p className="look-empty">{t("noTheme")}</p>}
      <h2 id="look-presets-title">{t("startFrom")}</h2>
      <div className="look-presets__grid">
        {themePresets.map((preset) => {
          const name = preset.name[locale] ?? preset.name.en ?? preset.id;

          return (
            <button key={preset.id} type="button" className="look-presets__card" aria-label={t("startFromPreset", { name })} onClick={() => onPick(preset.id)}>
              <Preview t={t} tokens={preset.tokens} logoUrl={undefined} small />
              <span>{name}</span>
            </button>
          );
        })}
      </div>
      {onCancel !== undefined && (
        <button type="button" className="look-button" onClick={onCancel}>
          {t("cancel")}
        </button>
      )}
    </section>
  );
}

type EditorProps = {
  t: T;
  locale: Locale;
  client: ThemesClient;
  theme: Theme;
  /** The page title and the list of themes, at the top of the settings column. */
  head: ReactNode;
  saveDelayMs: number;
  onSaved: (name: string, tokens: ThemeTokens) => void;
  /** The theme became the default (true), or is no longer: the organisation then has none (AWK-99). */
  onMadeDefault: (on: boolean) => void;
  onDeleted: () => void;
};

function Editor({ t, locale, client, theme, head, saveDelayMs, onSaved, onMadeDefault, onDeleted }: EditorProps) {
  const [device, setDevice] = useState<Device>("desktop");
  const [name, setName] = useState(theme.name);
  const [tokens, setTokens] = useState(theme.tokens);
  const [more, setMore] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const deleteButton = useRef<HTMLButtonElement>(null);
  const [status, setStatus] = useState<"saved" | "saving" | "failed">("saved");
  const [uploadError, setUploadError] = useState<string | null>(null);
  // In a partner (W52): whether the theme is offered to its customers; null elsewhere.
  const [offered, setOffered] = useState(theme.offered ?? null);
  const first = useRef(true);
  const errors = checkTheme(tokens).filter((issue) => issue.severity === "error");
  const blocked = errors.length > 0 || name.trim() === "";
  const latestSaved = useRef(onSaved);
  latestSaved.current = onSaved;

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return undefined;
    }

    if (blocked) {
      return undefined;
    }

    setStatus("saving");
    const timer = setTimeout(() => {
      client.update(theme.id, name.trim(), tokens).then(
        () => {
          setStatus("saved");
          latestSaved.current(name.trim(), tokens);
        },
        () => setStatus("failed"),
      );
    }, saveDelayMs);

    return () => clearTimeout(timer);
  }, [client, theme.id, name, tokens, blocked, saveDelayMs]);

  const setColours = (change: Partial<Colours>) => setTokens((current) => ({ ...current, colours: { ...current.colours, ...change } }));
  const set = <K extends keyof ThemeTokens>(key: K, value: ThemeTokens[K]) => setTokens((current) => ({ ...current, [key]: value }));

  async function upload(file: File | undefined, kind: "image" | "font", use: (assetId: string, file: File) => void) {
    if (file === undefined) {
      return;
    }

    setUploadError(null);

    // The same checks and words as every upload (AWK-100); a file that isn't a real font is refused by the server.
    const result = await uploadChecked(file, kind === "font" ? checkFont : checkImage, (chosen) => client.upload(chosen, kind).then((stored) => stored.id));

    if ("id" in result) {
      use(result.id, file);
    } else {
      setUploadError(t("uploadFailed", { reason: t(result.problem === "size" ? "fileTooLarge" : result.problem === "failed" ? "fileNotStored" : kind === "font" ? "fontNotAllowed" : "fileTypeNotAllowed") }));
    }
  }

  const logoUrl = tokens.logo?.asset !== undefined ? client.assetUrl(tokens.logo.asset) : undefined;

  // A part clicked in the preview (W44 A, AWK-69): its field scrolls into view, flashes once and takes the focus.
  const [picked, setPicked] = useState<{ field: string; at: number } | null>(null);
  const side = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (picked === null) {
      return undefined;
    }

    const field = side.current?.querySelector<HTMLElement>(`[data-field="${picked.field}"]`);
    field?.scrollIntoView?.({ block: "center", behavior: "smooth" });
    field?.classList.add("look-picked");
    field?.querySelector<HTMLElement>("input, button, select")?.focus({ preventScroll: true });
    const timer = window.setTimeout(() => field?.classList.remove("look-picked"), 1600);

    return () => window.clearTimeout(timer);
  }, [picked]);

  return (
    <>
      <div className="look-side" ref={side}>
        {head}
        <section className="look-editor" aria-label={t("theme")} data-help="theme-editor">
          <div className="look-field">
            <label htmlFor="look-name">{t("name")}</label>
            <input id="look-name" className="look-input" value={name} onChange={(event) => setName(event.target.value)} />
          </div>
          <div className="look-field" data-field="logo">
            <span className="look-label">{t("logo")}</span>
            <div className="look-row">
              {logoUrl !== undefined && <img className="look-logo" src={logoUrl} alt="" />}
              <FileButton label={t("uploadLogo")} fileLabel={t("logoFile")} accept={imageAccept} onFile={(file) => void upload(file, "image", (asset) => set("logo", { asset }))} />
              {tokens.logo !== undefined && (
                <button type="button" className="look-link" onClick={() => setTokens(({ logo: _, ...rest }) => rest as ThemeTokens)}>
                  {t("removeLogo")}
                </button>
              )}
            </div>
          </div>
          <ColourField
            field="accent"
            label={t("accent")}
            hexLabel={t("accentHex")}
            value={tokens.colours.accent}
            // Button text follows the accent, so a new colour never makes buttons unreadable.
            onChange={(accent) => setColours({ accent, onAccent: readableOn(accent) })}
          />
          <p className="look-note">{t("accentNote")}</p>
          {uploadError !== null && (
            <p className="look-error" role="alert">
              {uploadError}
            </p>
          )}
          {errors.length > 0 && (
            <div className="look-error" role="alert">
              {errors.map((issue) => (
                <p key={`${issue.code}-${issue.path}-${issue.against ?? ""}`}>{describe(t, locale, issue)}</p>
              ))}
              <p>
                <b>{t("notSaved")}</b>
              </p>
            </div>
          )}
          <button type="button" className="look-more" data-help="theme-more" aria-expanded={more} onClick={() => setMore((current) => !current)}>
            {more ? t("less") : t("more")} <span aria-hidden="true">{more ? "▴" : "▾"}</span>
          </button>
          {more && <More t={t} tokens={tokens} setColours={setColours} set={set} upload={upload} />}
          {offered !== null && (
            <div className="look-field look-offer">
              <Switch label={t("offer")} checked={offered} onChange={(on) => void client.offer(theme.id, on).then(() => setOffered(on))} />
              <p className="look-note">{t("offerHint")}</p>
            </div>
          )}
          <div className="look-actions">
            <span className="look-status" role="status">
              {!blocked && (status === "saved" ? t("saved") : status === "saving" ? t("saving") : t("saveFailed"))}
            </span>
            {/* The default can be given up (AWK-99): surveys without a theme then use Askwerk's. */}
            {theme.isDefault ? (
              <>
                <p className="look-note">{t("isDefault")}</p>
                <button type="button" className="look-button" data-help="theme-default" onClick={() => void client.removeDefault(theme.id).then(() => onMadeDefault(false))}>
                  {t("noDefault")}
                </button>
              </>
            ) : (
              <button type="button" className="look-button" data-help="theme-default" onClick={() => void client.makeDefault(theme.id).then(() => onMadeDefault(true))}>
                {t("makeDefault")}
              </button>
            )}
            <button type="button" className="look-link" ref={deleteButton} data-help="theme-delete" onClick={() => setConfirmDelete(true)}>
              {t("delete")}
            </button>
          </div>
          {confirmDelete && (
            <div className="look-confirm">
              <p>{t(theme.isDefault ? "deleteDefaultQuestion" : "deleteQuestion", { name: theme.name })}</p>
              <button type="button" className="look-button look-button--primary" onClick={() => void client.remove(theme.id).then(onDeleted)}>
                {t("deleteTheme")}
              </button>
              <button
                type="button"
                className="look-button"
                onClick={() => {
                  setConfirmDelete(false);
                  window.setTimeout(() => deleteButton.current?.focus(), 0);
                }}
              >
                {t("cancel")}
              </button>
            </div>
          )}
        </section>
      </div>
      <section className="look-stage" aria-label={t("preview")} data-help="theme-preview">
        <ZoomBox
          texts={{ zoom: t("zoom"), zoomIn: t("zoomIn"), zoomOut: t("zoomOut"), fit: t("fit") }}
          bar={<DeviceSwitch label={t("width")} texts={{ phone: t("phone"), tablet: t("tablet"), desktop: t("desktop") }} value={device} onChange={setDevice} />}
          width={deviceWidth(device)}
        >
          <Preview
            t={t}
            tokens={tokens}
            logoUrl={logoUrl}
            headerUrl={tokens.headerImage?.asset !== undefined ? client.assetUrl(tokens.headerImage.asset) : undefined}
            fontUrl={client.assetUrl}
            onPick={(field) => {
              // Logo and accent are always shown; the rest live under More.
              if (field !== "logo" && field !== "accent") {
                setMore(true);
              }

              setPicked({ field, at: Date.now() });
            }}
          />
        </ZoomBox>
      </section>
    </>
  );
}

type MoreProps = {
  t: T;
  tokens: ThemeTokens;
  setColours: (change: Partial<Colours>) => void;
  set: <K extends keyof ThemeTokens>(key: K, value: ThemeTokens[K]) => void;
  upload: (file: File | undefined, kind: "image" | "font", use: (assetId: string, file: File) => void) => Promise<void>;
};

/** Everything beyond name, logo and accent colour (W10 A, F2, F3). */
function More({ t, tokens, setColours, set, upload }: MoreProps) {
  const colours: [keyof Colours, LookMessageKey][] = [
    ["background", "colourBackground"],
    ["surface", "colourSurface"],
    ["text", "colourText"],
    ["muted", "colourMuted"],
    ["line", "colourLine"],
    ["onAccent", "colourOnAccent"],
  ];
  const uploadedFonts = [tokens.fonts.heading, tokens.fonts.body].filter((font) => font.asset !== undefined);
  const families = [...fontFamilies, ...uploadedFonts.map((font) => font.family).filter((family) => !fontFamilies.includes(family))];
  const background = tokens.background;
  const overlay = background?.overlayOpacity ?? 0.8;

  return (
    <div className="look-more-panel">
      <fieldset className="look-group">
        <legend>{t("colours")}</legend>
        {colours.map(([key, label]) => (
          <ColourField key={key} field={key} label={t(label)} hexLabel={t("hex", { name: t(label) })} value={tokens.colours[key]} onChange={(value) => setColours({ [key]: value })} />
        ))}
      </fieldset>
      <fieldset className="look-group" data-field="fonts">
        <legend>{t("fonts")}</legend>
        {(["heading", "body"] as const).map((which) => (
          <FontField
            key={which}
            t={t}
            label={t(which === "heading" ? "fontHeading" : "fontBody")}
            families={families}
            value={tokens.fonts[which].family}
            onChange={(family) => {
              const uploaded = uploadedFonts.find((font) => font.family === family);
              set("fonts", { ...tokens.fonts, [which]: uploaded ?? { family } });
            }}
          />
        ))}
        <FileButton
          label={t("uploadFont")}
          fileLabel={t("fontFile")}
          accept={fontAccept}
          onFile={(file) =>
            void upload(file, "font", (asset, chosen) => set("fonts", { ...tokens.fonts, heading: { family: chosen.name.replace(/\.[^.]+$/, ""), asset } }))
          }
        />
        <p className="look-note">{t("fontLicence")}</p>
      </fieldset>
      <Choice t={t} legend="layout" value={tokens.layout} options={[["card", "layoutCard"], ["header-image", "layoutHeader"], ["split-image", "layoutSplit"], ["minimal", "layoutMinimal"]]} onChange={(value) => set("layout", value)} />
      {(tokens.layout === "header-image" || tokens.layout === "split-image") && (
        <div className="look-field" data-field="headerImage">
          <span className="look-label">{t("headerImage")}</span>
          <FileButton label={t("uploadImage")} fileLabel={t("headerFile")} accept={imageAccept} onFile={(file) => void upload(file, "image", (asset) => set("headerImage", { asset }))} />
        </div>
      )}
      <Choice t={t} legend="corners" value={tokens.corners} options={[["sharp", "cornersSharp"], ["rounded", "cornersRounded"], ["pill", "cornersPill"]]} onChange={(value) => set("corners", value)} />
      <Choice t={t} legend="buttons" value={tokens.buttons} options={[["filled", "buttonsFilled"], ["outline", "buttonsOutline"]]} onChange={(value) => set("buttons", value)} />
      <Choice t={t} legend="controls" value={tokens.controls} options={[["boxes", "controlsBoxes"], ["pills", "controlsPills"], ["underline", "controlsUnderline"]]} onChange={(value) => set("controls", value)} />
      <Choice t={t} legend="progress" value={tokens.progress} options={[["ruler", "progressRuler"], ["bar", "progressBar"], ["steps", "progressSteps"], ["none", "progressNone"]]} onChange={(value) => set("progress", value)} />
      <Choice t={t} legend="scale" value={tokens.scale} options={[["xs", "scaleXs"], ["s", "scaleS"], ["m", "scaleM"], ["l", "scaleL"], ["xl", "scaleXl"], ["xxl", "scaleXxl"]]} onChange={(value) => set("scale", value)} />
      <Choice t={t} legend="spacing" value={tokens.spacing} options={[["compact", "spacingCompact"], ["normal", "spacingNormal"], ["airy", "spacingAiry"]]} onChange={(value) => set("spacing", value)} />
      <Choice
        t={t}
        legend="background"
        value={background?.kind === "image-overlay" ? "image-overlay" : "colour"}
        options={[["colour", "backgroundColour"], ["image-overlay", "backgroundImage"]]}
        onChange={(kind) => set("background", kind === "colour" ? { kind: "colour" } : { kind: "image-overlay", fit: "cover", overlay: tokens.colours.background, overlayOpacity: overlay, ...(background?.image !== undefined && { image: background.image }) })}
      />
      {background?.kind === "image-overlay" && (
        <>
          <FileButton
            label={t("uploadImage")}
            fileLabel={t("backgroundFile")}
            accept={imageAccept}
            onFile={(file) => void upload(file, "image", (asset) => set("background", { ...background, image: { asset } }))}
          />
          <Choice
            t={t}
            legend="overlay"
            value={String(overlay)}
            options={[["0.6", "overlayLight"], ["0.8", "overlayMedium"], ["0.9", "overlayStrong"]]}
            onChange={(value) => set("background", { ...background, overlay: tokens.colours.background, overlayOpacity: Number(value) })}
          />
        </>
      )}
    </div>
  );
}

function Choice<V extends string>({ t, legend, value, options, onChange }: { t: T; legend: LookMessageKey; value: V; options: readonly (readonly [V, LookMessageKey])[]; onChange: (value: V) => void }) {
  const name = useId();

  return (
    <fieldset className="look-group look-choice" data-field={legend}>
      <legend id={`${name}-legend`}>{t(legend)}</legend>
      {/* W46 B2: up to three options as an even track, four or more as a menu. */}
      {options.length > 3 ? (
        <ComboBox
          labelledBy={`${name}-legend`}
          options={options.map(([option, label]) => ({ value: option, label: t(label) }))}
          value={value}
          onChange={(next) => onChange(next as V)}
          texts={{ choose: t(legend), search: t(legend), results: (shown) => String(shown), noResults: "" }}
        />
      ) : (
      <div className="look-choice__options look-track">
        {options.map(([option, label]) => (
          <label key={option} className="look-choice__option">
            <input type="radio" name={name} value={option} checked={value === option} onChange={() => onChange(option)} />
            <span>{t(label)}</span>
          </label>
        ))}
      </div>
      )}
    </fieldset>
  );
}

function ColourField({ field, label, hexLabel, value, onChange }: { field?: string; label: string; hexLabel: string; value: string; onChange: (value: string) => void }) {
  const id = useId();
  const [text, setText] = useState(value);

  useEffect(() => setText(value), [value]);

  const change = (next: string) => {
    setText(next);

    if (/^#[0-9a-fA-F]{6}$/.test(next)) {
      onChange(next.toLowerCase());
    } else {
      onChange(next);
    }
  };

  return (
    <div className="look-field look-colour" data-field={field}>
      <label htmlFor={id}>{label}</label>
      <div className="look-row">
        <input id={id} type="color" aria-label={label} value={/^#[0-9a-fA-F]{6}$/.test(text) ? text : "#000000"} onChange={(event) => change(event.target.value)} />
        <input className="look-input look-input--hex" aria-label={hexLabel} value={text} spellCheck={false} onChange={(event) => change(event.target.value)} />
      </div>
    </div>
  );
}

function FontField({ t, label, families, value, onChange }: { t: T; label: string; families: readonly string[]; value: string; onChange: (family: string) => void }) {
  const id = useId();

  return (
    <div className="look-field">
      <span className="look-label" id={id}>
        {label}
      </span>
      <ComboBox
        labelledBy={id}
        options={families.map((family) => ({ value: family, label: family }))}
        value={value}
        onChange={onChange}
        texts={{ choose: t("chooseFont"), search: t("search"), results: (shown, total) => t("results", { shown, total }), noResults: t("noResults") }}
      />
    </div>
  );
}

function FileButton({ label, fileLabel, accept, onFile }: { label: string; fileLabel: string; accept: string; onFile: (file: File | undefined) => void }) {
  const input = useRef<HTMLInputElement>(null);

  return (
    <>
      <button type="button" className="look-button" onClick={() => input.current?.click()}>
        {label}
      </button>
      <input
        ref={input}
        type="file"
        className="look-visually-hidden"
        aria-label={fileLabel}
        accept={accept}
        tabIndex={-1}
        onChange={(event: ChangeEvent<HTMLInputElement>) => {
          onFile(event.target.files?.[0]);
          event.target.value = "";
        }}
      />
    </>
  );
}

/** A small survey in the theme: logo, title, a rating question and the start button, drawn from the tokens. */
/** The preview's parts and the field each opens (W44 A, AWK-69), with the name a pointer shows. */
const previewParts = {
  background: "colourBackground",
  headerImage: "headerImage",
  surface: "colourSurface",
  logo: "logo",
  fonts: "fonts",
  text: "colourText",
  accent: "accent",
  buttons: "buttons",
} as const satisfies Record<string, LookMessageKey>;

type PreviewPart = keyof typeof previewParts;

/** Uploaded fonts as @font-face rules (AWK-100), so the preview shows them as surveys do. */
export function fontFaces(tokens: ThemeTokens, fontUrl: (assetId: string) => string): string {
  const safe = (text: string) => text.replace(/["\\<>]/g, "");

  return [tokens.fonts.heading, tokens.fonts.body]
    .filter((font) => font.asset !== undefined)
    .map((font) => `@font-face { font-family: "${safe(font.family)}"; src: url("${safe(fontUrl(font.asset!))}"); font-display: swap; }`)
    .join("\n");
}

function Preview({ t, tokens, logoUrl, headerUrl, fontUrl, small = false, onPick }: { t: T; tokens: ThemeTokens; logoUrl: string | undefined; headerUrl?: string | undefined; fontUrl?: (assetId: string) => string; small?: boolean; onPick?: (part: PreviewPart) => void }) {
  const faces = fontUrl === undefined ? "" : fontFaces(tokens, fontUrl);
  // Without onPick (the small cards of the gallery) nothing is marked.
  const part = (name: PreviewPart) => (onPick === undefined ? {} : { "data-pick": name, "data-pick-label": t("clickToEdit", { part: t(previewParts[name]) }) });
  const style = {
    "--look-accent": tokens.colours.accent,
    "--look-on-accent": tokens.colours.onAccent,
    "--look-background": tokens.colours.background,
    "--look-surface": tokens.colours.surface,
    "--look-text": tokens.colours.text,
    "--look-muted": tokens.colours.muted,
    "--look-line": tokens.colours.line,
    "--look-heading-font": `"${tokens.fonts.heading.family.replace(/["\\]/g, "")}", system-ui, sans-serif`,
    "--look-body-font": `"${tokens.fonts.body.family.replace(/["\\]/g, "")}", system-ui, sans-serif`,
  } as CSSProperties;
  const showsHeader = tokens.layout === "header-image" || tokens.layout === "split-image";

  return (
    <div
      className={`look-preview${small ? " look-preview--small" : ""}${onPick !== undefined ? " look-preview--pick" : ""}`}
      style={style}
      {...part("background")}
      onClick={
        onPick === undefined
          ? undefined
          : (event) => {
              const picked = (event.target as Element).closest<HTMLElement>("[data-pick]")?.dataset.pick;

              if (picked !== undefined) {
                onPick(picked as PreviewPart);
              }
            }
      }
      data-corners={tokens.corners}
      data-buttons={tokens.buttons}
      data-controls={tokens.controls}
      data-layout={tokens.layout}
      data-scale={tokens.scale}
      data-spacing={tokens.spacing}
      aria-hidden={small ? true : undefined}
    >
      {faces !== "" && <style>{faces}</style>}
      {showsHeader && <div className="look-preview__header" {...part("headerImage")} style={headerUrl !== undefined ? { backgroundImage: `url("${headerUrl}")` } : undefined} />}
      <div className="look-preview__card" {...part("surface")}>
        <div className="look-preview__org" {...part("logo")}>{logoUrl !== undefined ? <img src={logoUrl} alt={t("logo")} /> : <i>{t("previewOrganisation")}</i>}</div>
        <Heading small={small} pick={part("fonts")}>
          {t("previewTitle")}
        </Heading>
        {!small && <p {...part("text")}>{t("previewText")}</p>}
        <p className="look-preview__question" {...part("text")}>
          {t("previewQuestion")}
        </p>
        <div className="look-preview__scale" {...part("accent")}>
          {[1, 2, 3, 4, 5].map((step) => (
            <span key={step} className={step === 4 ? "look-preview__step look-preview__step--on" : "look-preview__step"}>
              {step}
            </span>
          ))}
        </div>
        <span className="look-preview__button" {...part("buttons")}>
          {t("previewStart")}
        </span>
      </div>
    </div>
  );
}

function Heading({ small, pick = {}, children }: { small: boolean; pick?: object; children: ReactNode }) {
  return small ? (
    <b className="look-preview__title" {...pick}>
      {children}
    </b>
  ) : (
    <h2 className="look-preview__title" {...pick}>
      {children}
    </h2>
  );
}

/** White or dark text, whichever reads better on the colour. */
function readableOn(colour: string): string {
  if (!/^#[0-9a-fA-F]{6}$/.test(colour)) {
    return white;
  }

  const rgb = (hex: string) => [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16) / 255) as [number, number, number];

  return contrastRatio(rgb(white), rgb(colour)) >= 4.5 ? white : dark;
}

const what: Record<string, LookMessageKey> = {
  "colours/text|colours/surface": "whatText",
  "colours/text|colours/background": "whatTextBackground",
  "colours/muted|colours/surface": "whatMuted",
  "colours/onAccent|colours/accent": "whatOnAccent",
  "colours/accent|colours/surface": "whatAccent",
  "background/overlay|colours/text": "whatOverlay",
};

const fieldNames: Record<string, LookMessageKey> = {
  "colours/accent": "accent",
  "colours/onAccent": "colourOnAccent",
  "colours/background": "colourBackground",
  "colours/surface": "colourSurface",
  "colours/text": "colourText",
  "colours/muted": "colourMuted",
  "colours/line": "colourLine",
  "background/overlay": "overlay",
};

/** A finding of the theme checks in plain words. */
function describe(t: T, locale: Locale, issue: ThemeIssue): string {
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });

  if (issue.code === "contrast-too-low") {
    const key = what[`${issue.path}|${issue.against ?? ""}`] ?? "whatText";

    return t("ratio", { what: t(key), ratio: number.format(issue.ratio ?? 0), minimum: number.format(key === "whatAccent" ? 3 : 4.5) });
  }

  const field = fieldNames[issue.path];

  return issue.code === "colour-invalid" && field !== undefined ? t("notAColour", { what: t(field) }) : t("otherIssue", { what: issue.path });
}
