// SPDX-License-Identifier: AGPL-3.0-only
import "./runner.css";
import "./runner-motion.css";
import { ApiError, type AnswerValue, type Answers, type ResponseSeen, type RunClient, type RunResponse, type RunSurvey } from "@askwerk/app-client";
import { contactQuestionIds, createTranslator, privacyAgreedCode, privacyNoticeOf, route, surveyMinutes, surveyQuestions, type Question, type SurveyDefinition, type ThemeTokens, type TranslatedText } from "@askwerk/schema";
import { hostLookVariables, type HostLook, LanguageMenu } from "@askwerk/ui";
import { createContext, lazy, Suspense, useCallback, useContext, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import type { FileTransferCalls } from "./fileTransfer";
import { runnerMessages } from "./messages";
import { answerForKey, AssetUrl, choosesOnce, isAnswered, QuestionField, startingAnswers, textOf, withPerson } from "./QuestionField";
import { themeLook, ThemeFonts, usePrefersDark, type Look, type LookPicture } from "./theme";
import { startPicking } from "./lookPick";
import { changePage, effectAttributes, Motion, motionFor, nearestMiddle, scrollToMiddle, speedFactor, type PlayableEffect } from "./motion";
import { Welcome } from "./Welcome";
import { missingCodes, pageProblems } from "./check";

type RunnerProps = {
  client: RunClient;
  surveyId: string;
  /** The browser's language; the survey's default language when the survey does not offer it. */
  initialLocale: string;
  /** Skip the short pause before moving on (prefers-reduced-motion; W8 note 4). */
  reducedMotion?: boolean;
  /** The editor's preview of the draft (AWK-22, W9): a banner on every screen says that nothing is saved. */
  preview?: boolean;
  /** A member tests a person's link (AWK-130, W73): the banner names the person and says that nothing is saved. */
  test?: boolean;
  /** The preview inside the designer's panel (W26): takes the look being edited and goes where it shows. */
  liveLook?: boolean;
  /** An answer clicked in the invitation email (AWK-17 step 6): the survey opens with it chosen, past the welcome page. */
  initialAnswer?: { questionId: string; value: string };
  /** A personal link or a named respondent (AWK-7, AWK-13): the welcome page then does not say "Anonymous". */
  personal?: boolean;
  /** The editor's Play (W58): the preview opens where this effect shows and runs it, even with reduced motion. */
  play?: PlayableEffect;
  /** A response as the person saw it (W77, AWK-139): its pages, read-only, with their answers; nothing is stored. */
  seen?: ResponseSeen<SurveyDefinition>;
  /** With seen: only this page (W77 B, page by page). */
  seenPage?: string;
};

/** A response as the person saw it (W77): loaded only in a member's Results pane, so the survey's first page stays small. */
const SeenScreens = lazy(() => import("./Seen"));
// The Conversation look's earlier messages (AWK-143), loaded only for it.
const ChatThread = lazy(() => import("./Conversation"));

/** Whether the editor's Play runs an effect (W58): the reduced-motion rules then step aside. */
const Playing = createContext(false);

/** Whether this is the preview, or a test of a person's link with their name; every Frame then shows the banner. */
const PreviewMode = createContext<boolean | { testAs: string }>(false);

/** The survey's look (AWK-17); null until the survey is loaded, and for the Werkstatt look. */
const LookContext = createContext<Look | null>(null);

/** The host app's look from the frame's address (W37, <askwerk-survey look="host">); it wins over the survey's look. */
export const HostStyle = createContext<HostLook | null>(null);

/** The organisation's saved host look, under the one from the address. */
const SavedHostLook = createContext<HostLook | null>(null);

type Screen =
  | { kind: "loading" }
  | { kind: "not-found" }
  | { kind: "closed"; closedAt?: string | undefined }
  | { kind: "already" }
  | { kind: "failed"; traceId: string | undefined; retry: () => void }
  | { kind: "welcome" }
  | { kind: "welcome-back"; response: RunResponse }
  | { kind: "answering"; page: number; step: number }
  /** A must-agree privacy notice left without agreement (AWK-101): nothing is stored. */
  | { kind: "declined" }
  | { kind: "done" };

type Errors = Readonly<Record<string, string>>;

/** Not questions on a page (AWK-100, AWK-101): text blocks, pictures and the privacy notice are not numbered or counted. */
const isQuestion = (question: Question) => question.type !== "text-block" && question.type !== "image" && question.type !== "privacy";

/** A survey whose privacy notice must be agreed to (AWK-101): no response is started before the agreement. */
const mustAgree = (survey: SurveyDefinition) => privacyNoticeOf(survey)?.privacy?.mode === "required";

/** The runner (AWK-6, W8 rev. 2, M4): welcome, the classic or one-at-a-time layout, errors, the end and other screens. */
export function Runner({ preview = false, test = false, ...props }: RunnerProps) {
  const [testAs, setTestAs] = useState("");

  return (
    <PreviewMode.Provider value={test ? { testAs } : preview}>
      <RunnerScreens {...props} {...(test && { onTestAs: setTestAs })} />
    </PreviewMode.Provider>
  );
}

type ScreensProps = Omit<RunnerProps, "preview" | "test"> & {
  /** The person a test opening is for (AWK-130), once the survey is loaded. */
  onTestAs?: (name: string) => void;
};

function RunnerScreens(props: ScreensProps) {
  const [look, setLook] = useState<Look | null>(null);
  const [savedHost, setSavedHost] = useState<HostLook | null>(null);
  const { client, surveyId } = props;
  const preview = props.liveLook === true;
  const ownHeader = useRef<SurveyDefinition["headerImage"]>(undefined);
  // Stable, so loading the survey does not start again when the look is set.
  const onTheme = useCallback(
    (theme: ThemeTokens | undefined, own?: SurveyDefinition["headerImage"], host?: HostLook | null) => {
      ownHeader.current = own;
      host !== undefined && setSavedHost(host);
      setLook(theme === undefined ? null : themeLook(theme, (assetId, width) => client.assetUrl(surveyId, assetId, width), own));
    },
    [client, surveyId],
  );

  // The preview beside Look (W26) takes the look being edited at once, from the designer on the same origin only.
  useEffect(() => {
    if (!preview) {
      return undefined;
    }

    const received = (event: MessageEvent) => {
      const data = event.data as { type?: string; tokens?: ThemeTokens; headerImage?: SurveyDefinition["headerImage"] | null } | null;

      if (event.origin === window.location.origin && data?.type === "askwerk:look" && data.tokens !== undefined) {
        // The survey's own header picture comes along (AWK-100): a new or removed one shows without a reload.
        if (data.headerImage !== undefined) {
          ownHeader.current = data.headerImage ?? undefined;
        }

        setLook(themeLook(data.tokens, (assetId, width) => client.assetUrl(surveyId, assetId, width), ownHeader.current));
      }
    };
    window.addEventListener("message", received);

    return () => window.removeEventListener("message", received);
  }, [preview, client, surveyId]);

  const assetUrl = useCallback((assetId: string, width?: number) => client.assetUrl(surveyId, assetId, width), [client, surveyId]);

  // Play (W58): page transitions run even where the device asks for less motion.
  useEffect(() => {
    if (props.play === undefined) {
      return undefined;
    }

    document.documentElement.dataset.runPlay = "on";

    return () => void delete document.documentElement.dataset.runPlay;
  }, [props.play]);

  return (
    <LookContext.Provider value={look}>
      <SavedHostLook.Provider value={savedHost}>
      <AssetUrl.Provider value={assetUrl}>
        {look !== null && <ThemeFonts look={look} />}
        <Motion.Provider value={motionFor(look?.motion, look?.motionEffects, props.reducedMotion === true, props.play)}>
          <Playing.Provider value={props.play !== undefined}>
            {props.seen !== undefined ? (
              <Suspense fallback={null}>
                <SeenScreens seen={props.seen} page={props.seenPage} onTheme={onTheme} Frame={Frame} welcomeStylesFor={welcomeStylesFor} />
              </Suspense>
            ) : (
              <SurveyScreens {...props} onTheme={onTheme} />
            )}
          </Playing.Provider>
        </Motion.Provider>
      </AssetUrl.Provider>
      </SavedHostLook.Provider>
    </LookContext.Provider>
  );
}

function SurveyScreens({ client, surveyId, initialLocale, initialAnswer, liveLook, personal = false, play, onTheme, onTestAs }: ScreensProps & { onTheme: (theme: ThemeTokens | undefined, own?: SurveyDefinition["headerImage"], host?: HostLook | null) => void }) {
  const preview = liveLook === true;
  // The survey as opened: its definition, organisation and collecting settings (W24: whether a browser that finished may answer
  // again, the time zone dates are shown in; W65: anonymous). One state, to keep the runner within its budget.
  const [info, setInfo] = useState<RunSurvey<SurveyDefinition>["survey"]>();
  const definition = info?.definition ?? null;
  const organisation = info?.organisation ?? "";
  const timeZone = info?.timeZone;
  const [language, setLanguage] = useState(initialLocale);
  const [screen, setScreen] = useState<Screen>({ kind: "loading" });
  const [values, setValues] = useState<Record<string, AnswerValue>>({});
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  // Switching a must-agree notice off once answers are stored asks first (AWK-101).
  const [withdrawing, setWithdrawing] = useState(false);
  const summary = useRef<HTMLDivElement>(null);
  // With the welcome page switched off, the response starts with the first page saved, not on opening the link.
  const started = useRef(false);
  const backToWelcome = useRef(false);
  const uiLanguage = language === "de" ? "de" : "en";
  const t = createTranslator(runnerMessages, uiLanguage);
  const motion = useContext(Motion);
  const motionNow = useRef(motion);
  motionNow.current = motion;
  const look = useContext(LookContext);
  // A look whose questions flow as a conversation (AWK-143) asks one at a time, whatever the survey's layout.
  const chatFlow = look?.data["data-flow"] === "conversation";
  const valuesNow = useRef(values);
  valuesNow.current = values;
  // Classic layout (W56): the question in focus, and "Saved" for a moment after a page is saved.
  const [focused, setFocused] = useState<string | null>(null);
  const [savedNote, setSavedNote] = useState(0);
  const advance = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const keys = useRef<((event: globalThis.KeyboardEvent) => void) | null>(null);
  /** Changes the screen with a page transition (W56); back slides the other way. */
  const go = (next: Screen, back = false) => {
    setFocused(null);
    // A withdraw question left unanswered does not come back on its own (AWK-101).
    setWithdrawing(false);
    changePage(motion, back, () => setScreen(next));
  };

  const failed = useCallback(
    (error: unknown, retry: () => void) => setScreen({ kind: "failed", traceId: error instanceof ApiError ? error.traceId : undefined, retry }),
    [],
  );

  const load = useCallback(() => {
    setScreen({ kind: "loading" });
    client.open<SurveyDefinition>(surveyId).then(async (opened) => {
      if (opened === null) {
        setScreen({ kind: "not-found" });
        return;
      }

      const survey = opened.survey.definition;
      // Fields in texts (AWK-132) fill from the person's own values; an anonymous link shows the texts for empty fields.
      withPerson(survey, opened.survey.person);
      const starts = startingAnswers(survey, opened.survey.person);
      onTestAs?.(opened.testAs ?? "");
      await welcomeStylesFor(survey, opened.survey.theme as ThemeTokens | undefined, preview);
      onTheme(opened.survey.theme as ThemeTokens | undefined, survey.headerImage, hostLookOf(opened.hostLook));

      // The designer's Look sends the look being edited once the preview has its survey (W26).
      if (preview && window.parent !== window) {
        window.parent.postMessage({ type: "askwerk:preview-ready" }, window.location.origin);
      }
      setInfo(opened.survey);
      setLanguage((current) => opened.response?.language ?? (survey.languages.includes(current) ? current : survey.defaultLanguage));

      const fromEmail = initialAnswer === undefined ? undefined : answerFromEmail(survey, initialAnswer);

      if (play !== undefined) {
        playEffect(play, survey, setScreen, () => motionNow.current);
      } else if (opened.response?.status === "complete") {
        setScreen({ kind: opened.survey.oneResponsePerPerson === false ? "done" : "already" });
      } else if (fromEmail !== undefined && opened.survey.state !== "closed" && !mustAgree(survey)) {
        // The answer clicked in the email is stored at once (AWK-100), also into a response begun earlier; a must-agree
        // survey takes no answer before the agreement (AWK-101), and its email offers none.
        const { question, value } = fromEmail;
        const page = Math.max(0, survey.pages.findIndex((each) => each.questions.includes(question)));
        const begun = opened.response?.language;
        setValues({ ...starts, ...opened.response?.answers, [question.id]: value });
        client.start(surveyId, begun ?? (survey.languages.includes(initialLocale) ? initialLocale : survey.defaultLanguage), { [question.id]: value }).then(
          (response) => {
            started.current = true;
            setValues({ ...starts, ...opened.response?.answers, ...response.answers, [question.id]: value });
            setScreen({ kind: "answering", page, step: Math.max(0, survey.pages.slice(0, page).reduce((count, each) => count + each.questions.length, 0) + survey.pages[page]!.questions.indexOf(question)) });
          },
          (error: unknown) => failed(error, load),
        );
      } else if (opened.response) {
        started.current = true;
        setValues({ ...opened.response.answers });
        setScreen({ kind: "welcome-back", response: opened.response });
      } else if (opened.survey.state === "closed") {
        setScreen({ kind: "closed", closedAt: opened.survey.closedAt ?? undefined });
      } else if (survey.welcome?.enabled === false) {
        setValues(starts);
        setScreen({ kind: "answering", page: 0, step: 0 });
      } else {
        setValues(starts);
        setScreen({ kind: "welcome" });
      }
    }, (error: unknown) => failed(error, load));
  }, [client, surveyId, failed, onTheme, initialAnswer, initialLocale, preview, play]);

  useEffect(load, [load]);

  // The preview beside Look (W26) goes where the look being changed shows: welcome, end, or a page with that question type.

  useEffect(() => {
    if (!preview || definition === null) {
      return undefined;
    }

    const received = (event: MessageEvent) => {
      const data = event.data as { type?: string; target?: string } | null;

      if (event.origin !== window.location.origin || data?.type !== "askwerk:goto" || typeof data.target !== "string") {
        return;
      }

      if (data.target === "welcome" || data.target === "end") {
        setScreen({ kind: data.target === "welcome" ? "welcome" : "done" });
        return;
      }

      const types = data.target.split(",");
      const page = definition.pages.findIndex((each) => each.questions.some((question) => types.includes(question.type)));

      if (page >= 0) {
        const first = definition.pages.slice(0, page).reduce((count, each) => count + each.questions.length, 0);
        // A conversation opens where the answers end (AWK-143), so the earlier replies show.
        const answered = chatFlow ? definition.pages[page]!.questions.findLastIndex((question) => isAnswered(valuesNow.current[question.id])) : -1;
        setErrors({});
        setScreen({ kind: "answering", page, step: first + Math.max(0, answered) });
      }
    };
    window.addEventListener("message", received);

    return () => window.removeEventListener("message", received);
  }, [preview, definition, chatFlow]);

  // Beside Look the preview is a map of its parts (W44 A, AWK-69): the editor turns it on with the parts' names, and a
  // click on a part opens its settings there instead of answering.
  useEffect(() => {
    if (!preview || window.parent === window) {
      return undefined;
    }

    let stop: (() => void) | null = null;
    const received = (event: MessageEvent) => {
      const data = event.data as { type?: string; labels?: Record<string, string>; off?: boolean } | null;

      if (event.origin === window.location.origin && data?.type === "askwerk:pick-mode") {
        stop?.();
        stop = data.labels !== undefined ? startPicking(data.labels, (pick) => window.parent.postMessage({ type: "askwerk:pick", ...pick }, window.location.origin)) : null;
      }
    };
    window.addEventListener("message", received);

    return () => {
      window.removeEventListener("message", received);
      stop?.();
    };
  }, [preview]);

  // The Preview beside Look says where the survey is (W32): "Page 2 of 4", the welcome or the end.
  const at = screen.kind === "answering" ? screen.page + 1 : screen.kind === "welcome" ? "welcome" : screen.kind === "done" ? "end" : null;

  useEffect(() => {
    if (preview && definition !== null && at !== null && window.parent !== window) {
      window.parent.postMessage({ type: "askwerk:preview-page", at, pages: definition.pages.length }, window.location.origin);
    }
  }, [preview, definition, at]);

  useEffect(() => {
    document.documentElement.lang = uiLanguage;
  }, [uiLanguage]);

  useEffect(() => {
    if (savedNote === 0) {
      return undefined;
    }

    const timer = setTimeout(() => setSavedNote(0), 1600);

    return () => clearTimeout(timer);
  }, [savedNote]);

  useEffect(() => () => clearTimeout(advance.current), []);

  // While scrolling, the question nearest the middle is in focus (W56).
  const chat = chatFlow;
  const classicPage = screen.kind === "answering" && definition?.layout !== "one-at-a-time" && !chat;

  useEffect(() => {
    if (!classicPage) {
      return undefined;
    }

    let frame = 0;
    const scrolled = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const nearest = nearestMiddle([...document.querySelectorAll<HTMLElement>(".run-page fieldset.run-q")]);

        if (nearest !== undefined) {
          setFocused(nearest.id.slice(2));
        }
      });
    };
    window.addEventListener("scroll", scrolled, { passive: true });

    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", scrolled);
    };
  }, [classicPage]);

  // Keys with nothing focused (W56): 1–9 answer the question in focus.
  useEffect(() => {
    if (!classicPage) {
      return undefined;
    }

    const pressed = (event: globalThis.KeyboardEvent) => keys.current?.(event);
    window.addEventListener("keydown", pressed);

    return () => window.removeEventListener("keydown", pressed);
  }, [classicPage]);

  // Each new screen takes the focus to its heading (AWK-100), so screen readers say where the respondent is now; the
  // first screen after opening the link leaves the focus where the browser puts it.
  const screenKey = screen.kind === "answering" ? `answering:${screen.page}:${screen.step}` : screen.kind;
  const firstScreen = useRef<string | null>(null);

  useEffect(() => {
    // Beside Look the preview is a picture of the survey; it never takes the focus from the editor.
    if (screenKey === "loading" || preview) {
      return;
    }

    if (firstScreen.current === null) {
      firstScreen.current = screenKey;
      return;
    }

    const main = document.querySelector<HTMLElement>(".run-main");
    const heading = main?.querySelector<HTMLElement>(".run-ptitle") ?? main?.querySelector<HTMLElement>("h1");

    if (heading != null) {
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
    }
  }, [screenKey, preview]);

  // The error summary takes the focus, so screen readers read what is missing first (W8 B).
  useEffect(() => {
    if (Object.keys(errors).length > 0) {
      summary.current?.focus();
    }
  }, [errors]);

  if (screen.kind === "loading" || definition === null) {
    return (
      <Frame organisation={organisation} t={t}>
        {screen.kind === "not-found" ? (
          <Message title={t("notFoundTitle")} text={t("notFoundText")} />
        ) : screen.kind === "failed" ? (
          <Failure t={t} traceId={screen.traceId} onRetry={screen.retry} />
        ) : (
          <p role="status" aria-busy="true" className="run-muted">
            {t("loading")}
          </p>
        )}
      </Frame>
    );
  }

  const survey = definition;
  const surveyTitle = textOf(definition.welcome?.title, language, definition) || t("welcome");
  const oneAtATime = survey.layout === "one-at-a-time" || chat;
  // Logic (AWK-31): the respondent's way with the answers so far; hidden questions and skipped pages are left out.
  const way = route(survey, values, info?.person ?? undefined);
  const pages = way.map((routed) => routed.page);
  const shownOn = (pageIndex: number) => way[pageIndex]?.questions ?? [];
  const steps = way.flatMap((routed, pageIndex) => routed.questions.map((question, index) => ({ pageIndex, index, question })));
  const answerable = steps.filter((step) => isQuestion(step.question));
  const notice = privacyNoticeOf(survey);
  const agreementNeeded = mustAgree(survey);
  /**
   * Starts the response once, before the first page is saved or the first file goes up (AWK-102). A must-agree survey
   * starts with the agreement and nothing else (AWK-101); without it the server refuses, and nothing is stored.
   */
  const startOnce = async () => {
    if (!started.current) {
      await client.start(surveyId, language, agreementNeeded && notice !== undefined ? { [notice.id]: values[notice.id] ?? {} } : undefined);
      started.current = true;
    }
  };
  /** Files go up into the started response (AWK-102). */
  const transfer: FileTransferCalls = {
    upload: (questionId, file, onProgress, signal) => startOnce().then(() => client.uploadFile(surveyId, questionId, file, onProgress, signal)),
    remove: (fileId) => client.removeFile(surveyId, fileId),
  };
  /** The page and step of the notice, where the closing screen's Back returns to. */
  const atNotice = (): Screen => {
    const step = Math.max(0, steps.findIndex((each) => each.question.id === notice?.id));

    return { kind: "answering", page: steps[step]?.pageIndex ?? 0, step };
  };
  const languageSwitch = survey.languages.length > 1 && (
    <LanguageMenu label={t("language")} languages={survey.languages} value={language} onChange={setLanguage} className="run-language" />
  );

  /** Only answered questions go to the server; empty values are left out. */
  const pageAnswers = (pageIndex: number): Answers =>
    Object.fromEntries(
      shownOn(pageIndex).flatMap((question) => {
        const value = values[question.id];
        return value === undefined || !isAnswered(value) ? [] : [[question.id, clean(question, value)]];
      }),
    );

  const errorText = (question: Question, code: string) => messageFor(t, question, code);

  const showErrors = (problems: Record<string, readonly string[]>) => {
    setErrors(Object.fromEntries(Object.entries(problems).map(([questionId, codes]) => [questionId, codes[0] ?? "required"])));
  };

  /** Shows problems with answers, on the first page that has one (one at a time: at its question). */
  function showProblems(problems: Record<string, readonly string[]>, pageIndex: number) {
    const firstPage = way.findIndex((routed) => routed.questions.some((question) => problems[question.id] !== undefined));
    showErrors(problems);

    if (firstPage >= 0 && firstPage !== pageIndex) {
      setScreen({ kind: "answering", page: firstPage, step: steps.findIndex((step) => problems[step.question.id] !== undefined) });
    } else if (oneAtATime) {
      setScreen({ kind: "answering", page: pageIndex, step: steps.findIndex((step) => problems[step.question.id] !== undefined) });
    }
  }

  /** Saves a page; on the last page also completes. Returns whether it went through. */
  async function savePage(pageIndex: number): Promise<boolean> {
    // A page known to be incomplete is not sent (AWK-100); the page says what is missing.
    const known = pageProblems(shownOn(pageIndex), values);

    if (notice !== undefined && known[notice.id] === "privacy-required") {
      setErrors({});
      go({ kind: "declined" });

      return false;
    }

    if (Object.keys(known).length > 0) {
      showProblems(Object.fromEntries(Object.entries(known).map(([questionId, code]) => [questionId, [code]])), pageIndex);

      return false;
    }

    setBusy(true);

    try {
      // A known-incomplete page never gets here, so a must-agree notice is agreed to by now (AWK-101).
      await startOnce();

      await client.savePage(surveyId, pages[pageIndex]!.id, pageAnswers(pageIndex));
      setErrors({});
      setSavedNote(Date.now());

      if (pageIndex === pages.length - 1) {
        await client.complete(surveyId);
        go({ kind: "done" });
      }

      return true;
    } catch (error) {
      if (error instanceof ApiError && error.status === 400 && error.problem.errors) {
        showProblems(error.problem.errors, pageIndex);
      } else if (!refused(error)) {
        failed(error, () => setScreen({ kind: "answering", page: pageIndex, step: steps.findIndex((step) => step.pageIndex === pageIndex) }));
      }

      return false;
    } finally {
      setBusy(false);
    }
  }

  /** The survey closed meanwhile, or this browser has answered already (W24): the matching page instead of an error. */
  function refused(error: unknown): boolean {
    const code = error instanceof ApiError && error.status === 409 ? error.problem.code : undefined;

    if (code === "closed") {
      setScreen({ kind: "closed" });
    } else if (code === "already-answered") {
      setScreen({ kind: "already" });
    }

    return code === "closed" || code === "already-answered";
  }

  async function start() {
    // Back from the first page (W46, AWK-72) returned to the welcome page; Start goes on with the same response.
    if (backToWelcome.current) {
      backToWelcome.current = false;
      go({ kind: "answering", page: 0, step: 0 });

      return;
    }

    // A must-agree survey goes to its notice first; the response starts once it is agreed to (AWK-101).
    if (agreementNeeded && !started.current) {
      go(atNotice());

      return;
    }

    try {
      const response = await client.start(surveyId, language);
      started.current = true;
      const first = Math.max(0, pages.findIndex((page) => page.id === response.pageId));
      go({ kind: "answering", page: first, step: steps.findIndex((step) => step.pageIndex === first) });
    } catch (error) {
      if (!refused(error)) {
        failed(error, () => setScreen({ kind: "welcome" }));
      }
    }
  }

  /** More than one response per browser (W24 C4): a new, empty response from the first page. */
  function answerAgain() {
    // A must-agree survey starts the new response at its notice, once it is agreed to (AWK-101).
    if (agreementNeeded) {
      started.current = false;
    }

    setValues({});
    setErrors({});
    void start();
  }

  /** Withdrawing the agreement (AWK-101): the response and its answers are deleted, and the closing screen follows. */
  async function withdraw() {
    setBusy(true);

    try {
      await client.withdraw(surveyId);
    } catch (error) {
      // No response (404) means nothing to delete.
      if (!(error instanceof ApiError && error.status === 404)) {
        setWithdrawing(false);
        failed(error, () => setScreen(atNotice()));

        return;
      }
    } finally {
      setBusy(false);
    }

    started.current = false;
    setWithdrawing(false);
    setValues({});
    setErrors({});
    go({ kind: "declined" });
  }

  /** Switching a must-agree notice off once a response exists asks first; any other change is taken as it is. */
  const taken = (question: Question, value: AnswerValue | undefined): boolean => {
    if (agreementNeeded && question.id === notice?.id && value === undefined && started.current) {
      setWithdrawing(true);

      return false;
    }

    if (question.id === notice?.id) {
      setWithdrawing(false);
    }

    return true;
  };

  /** The question whether to withdraw, under the notice's switch (AWK-101). */
  const withdrawQuestion = (question: Question) =>
    withdrawing &&
    question.id === notice?.id && (
      <div className="run-withdraw" role="alertdialog" aria-labelledby="run-withdraw-ask">
        <p id="run-withdraw-ask">{t("withdrawAsk")}</p>
        <div className="run-withdraw__buttons">
          <button type="button" className="run-button run-button--primary" disabled={busy} onClick={() => void withdraw()}>
            {t("withdraw")}
          </button>
          {/* The safe choice takes the focus. */}
          <button type="button" className="run-button" autoFocus onClick={() => setWithdrawing(false)}>
            {t("keep")}
          </button>
        </div>
      </div>
    );

  const setValue = (questionId: string, value: AnswerValue | undefined) =>
    setValues((current) => {
      const next = { ...current };

      if (value === undefined) {
        delete next[questionId];
      } else {
        next[questionId] = value;
      }

      return next;
    });

  switch (screen.kind) {
    case "not-found":
      return (
        <Frame organisation={organisation} t={t}>
          <Message title={t("notFoundTitle")} text={t("notFoundText")} />
        </Frame>
      );
    case "closed":
      return (
        <Frame organisation={organisation} t={t} languageSwitch={languageSwitch}>
          <Message title={t("closedTitle")} text={t("closedText")} detail={screen.closedAt === undefined ? undefined : t("closedOn", { date: longDate(screen.closedAt, uiLanguage, timeZone) })} />
        </Frame>
      );
    case "already":
      return (
        <Frame organisation={organisation} t={t}>
          <Message title={t("alreadyTitle")} text={t("alreadyText")} />
        </Frame>
      );
    case "failed":
      return (
        <Frame organisation={organisation} t={t}>
          <Failure t={t} traceId={screen.traceId} onRetry={screen.retry} />
        </Frame>
      );
    case "declined":
      return (
        <Frame organisation={organisation} t={t} languageSwitch={languageSwitch}>
          <div className="run-message">
            <h1>{t("declinedTitle")}</h1>
            <p className="run-lead">{t("declinedText")}</p>
            <div>
              <button type="button" className="run-button" onClick={() => go(atNotice(), true)}>
                {t("declinedBack")}
              </button>
            </div>
          </div>
        </Frame>
      );
    case "done":
      return (
        <Frame organisation={organisation} t={t} screen="end">
          <div className="run-message run-end">
            <ThankYou />
            <EndText text={textOf(survey.endPage?.text, language, survey) || t("endDefault")} />
            <p className="run-muted">{t("endClose")}</p>
            {info?.oneResponsePerPerson === false && (
              <button type="button" className="run-button" onClick={answerAgain}>
                {t("answerAgain")}
              </button>
            )}
          </div>
        </Frame>
      );
    case "welcome": {
      // One count everywhere (AWK-100): every question of the survey, without text blocks and pictures.
      const count = surveyQuestions(survey).length;
      const minutes = surveyMinutes(count);
      // Contact questions not shown yet (AWK-101) still ask who the respondent is, of those who agree.
      const contact = new Set(notice?.privacy?.mode === "contact" ? contactQuestionIds(survey, notice) : []);
      const asked = [...answerable.map((step) => step.question), ...surveyQuestions(survey).filter((question) => contact.has(question.id))];
      const asksWhoTheyAre = asked.some((question) => question.format === "email" || question.format === "phone");
      const style = look?.welcomeStyle ?? "card";

      return (
        <Frame organisation={organisation} t={t} languageSwitch={languageSwitch} screen="welcome">
          <Welcome
            t={t}
            survey={survey}
            language={language}
            surveyId={surveyId}
            style={style}
            photo={look?.photo}
            count={count}
            minutes={minutes}
            anonymous={(info?.anonymous === true || !personal) && !asksWhoTheyAre}
            onStart={() => void start()}
          />
        </Frame>
      );
    }
    case "welcome-back":
      return (
        <Frame organisation={organisation} t={t} languageSwitch={languageSwitch}>
          <div className="run-message">
            <h1>{t("welcomeBackTitle")}</h1>
            <p className="run-lead">{t("welcomeBackText")}</p>
            <div>
              <button
                type="button"
                className="run-button run-button--primary run-button--wide"
                onClick={() => {
                  const page = Math.max(0, pages.findIndex((each) => each.id === screen.response.pageId));
                  go({ kind: "answering", page, step: steps.findIndex((step) => step.pageIndex === page) });
                }}
              >
                {t("continue")}
              </button>
            </div>
          </div>
        </Frame>
      );
    case "answering":
      break;
  }

  const errorSummary = Object.keys(errors).length > 0 && (
    <div ref={summary} className="run-summary" role="alert" tabIndex={-1}>
      <b>{summaryTitle(t, errors)}</b>
      {steps
        .filter((step) => errors[step.question.id] !== undefined)
        .map((step) => (
          <a
            key={step.question.id}
            href={`#q-${step.question.id}`}
            onClick={(event) => {
              event.preventDefault();
              document.getElementById(`q-${step.question.id}`)?.focus();
            }}
          >
            {textOf(step.question.text, language, survey)}
          </a>
        ))}
    </div>
  );

  if (!oneAtATime) {
    // A changed answer can shorten the way; the respondent then stays on its last page.
    const pageIndex = Math.min(screen.page, pages.length - 1);
    const page = pages[pageIndex]!;
    const last = pageIndex === pages.length - 1;
    const pageTitle = textOf(page.title, language, survey);
    const shown = shownOn(pageIndex);
    const answerableHere = shown.filter(isQuestion);
    // The question in focus (W56): the one last touched or nearest the middle, else the first one not yet answered.
    const inFocus = answerableHere.find((question) => question.id === focused) ?? answerableHere.find((question) => !isAnswered(values[question.id])) ?? answerableHere[0];
    const progressLabel = `${t("pageOf", { page: pageIndex + 1, pages: pages.length })}${pageTitle ? ` · ${pageTitle}` : ""}`;

    /** After one choice the next question comes into focus and to the middle (W56), within the survey's own scrolling. */
    const moveOn = (questionId: string) => {
      const next = answerableHere[answerableHere.findIndex((question) => question.id === questionId) + 1];
      clearTimeout(advance.current);

      if (next === undefined) {
        return;
      }

      advance.current = setTimeout(
        () => {
          setFocused(next.id);
          const element = document.getElementById(`q-${next.id}`);

          if (element !== null && motion.moveOn) {
            scrollToMiddle(element, motion);
          }
        },
        motion.pageChange === "off" && !motion.smoothScroll ? 0 : 380 * speedFactor(motion),
      );
    };

    const answer = (question: Question, value: AnswerValue | undefined) => {
      if (!taken(question, value)) {
        return;
      }

      setValue(question.id, value);
      setFocused(question.id);

      if (choosesOnce(question) && isAnswered(value) && value?.option !== question.other?.code) {
        moveOn(question.id);
      }
    };

    keys.current = (event) => {
      const target = event.target as HTMLElement;

      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || inFocus === undefined || !(target === document.body || target === document.documentElement)) {
        return;
      }

      const value = answerForKey(inFocus, event.key, language, values[inFocus.id]);

      if (value !== undefined) {
        event.preventDefault();
        answer(inFocus, value.options?.length === 0 ? undefined : value);
      } else if (event.key === "Enter") {
        event.preventDefault();
        document.querySelector<HTMLFormElement>("form.run-page")?.requestSubmit();
      }
    };

    return (
      <Frame
        organisation={organisation}
        t={t}
        languageSwitch={languageSwitch}
        screen="questions"
        savedNow={savedNote !== 0}
        quote={textOf(survey.welcome?.quote, language, survey)}
        progress={{ share: (pageIndex + 1) / (pages.length + 1), step: pageIndex + 1, steps: pages.length, label: t("ofPages", { page: pageIndex + 1, pages: pages.length }) }}
        overTitle={{ title: surveyTitle, sub: progressLabel }}
      >
        <form
          className="run-page"
          noValidate
          data-focus={inFocus === undefined ? undefined : "on"}
          // Numbers go on from the pages before (W56): the badge of the first question here is one more.
          style={{ "--q-start": answerable.findIndex((step) => step.pageIndex === pageIndex) } as CSSProperties}
          onKeyDown={(event) => {
            const target = event.target as HTMLElement;

            // Enter goes on (W56), except where Enter means something else: a text area, a button, a list being chosen from.
            if (event.key === "Enter" && !event.defaultPrevented && !event.shiftKey && !["TEXTAREA", "BUTTON", "A"].includes(target.tagName) && target.getAttribute("role") !== "combobox" && target.closest("[role=listbox]") === null) {
              event.preventDefault();
              event.currentTarget.requestSubmit();
            }
          }}
          onPointerDown={(event) => {
            const question = (event.target as HTMLElement).closest<HTMLElement>("fieldset.run-q");

            if (question !== null) {
              setFocused(question.id.slice(2));
            }
          }}
          onSubmit={(event) => {
            event.preventDefault();
            void savePage(pageIndex).then((saved) => {
              if (saved && !last) {
                go({ kind: "answering", page: pageIndex + 1, step: 0 });
                window.scrollTo?.(0, 0);
              }
            });
          }}
        >
          <h1 className="run-visually-hidden">{surveyTitle}</h1>
          <Progress label={progressLabel} share={(pageIndex + 1) / (pages.length + 1)} step={pageIndex + 1} steps={pages.length} inHeader />
          <div className="run-pagehead" aria-hidden={pageTitle ? undefined : "true"}>
            {/* Drawn from the attribute: the status above already says it to screen readers, with the page's title. */}
            <p className="run-eyebrow run-eyebrow--page" aria-hidden="true" data-label={look?.pageLabel?.[language]?.replace("{page}", String(pageIndex + 1)).replace("{pages}", String(pages.length)) ?? t("pageOf", { page: pageIndex + 1, pages: pages.length })} />
            {pageTitle && <h2 className="run-ptitle">{pageTitle}</h2>}
          </div>
          {errorSummary}
          {shown.map((question, order) => (
            <QuestionField
              transfer={transfer}
              key={question.id}
              t={t}
              definition={survey}
              language={language}
              question={question}
              value={values[question.id]}
              focus={question.id === inFocus?.id}
              order={order}
              error={errors[question.id] ? errorText(question, errors[question.id]!) : undefined}
              onChange={(value) => answer(question, value)}
            >
              {withdrawQuestion(question)}
            </QuestionField>
          ))}
          <div className="run-nav">
            {pageIndex > 0 ? (
              <button type="button" className="run-button run-button--back" onClick={() => go({ kind: "answering", page: pageIndex - 1, step: 0 }, true)}>
                <span aria-hidden="true">← </span>
                {t("back")}
              </button>
            ) : survey.welcome?.enabled !== false ? (
              // The first page goes back to the welcome page when there is one (W46, AWK-72).
              <button type="button" className="run-button run-button--back" onClick={() => ((backToWelcome.current = true), go({ kind: "welcome" }, true))}>
                <span aria-hidden="true">← </span>
                {t("back")}
              </button>
            ) : (
              <span />
            )}
            <span className="run-hint" aria-hidden="true">
              <kbd>Enter</kbd> {t("enterHint")}
            </span>
            <button type="submit" className="run-button run-button--primary" disabled={busy}>
              {last ? t("send") : t("next")}
              <span className="run-arrow" aria-hidden="true">
                {" "}
                →
              </span>
            </button>
          </div>
        </form>
      </Frame>
    );
  }

  // One at a time: a step per question; the page is saved when its last question is done.
  const stepIndex = Math.max(0, screen.step);
  const current = steps[stepIndex]!;
  const answeredNumber = answerable.findIndex((step) => step.question.id === current.question.id) + 1;

  async function next(from = stepIndex) {
    const step = steps[from]!;

    // OK at a must-agree notice without agreement ends on the closing screen (AWK-101).
    if (agreementNeeded && step.question.id === notice?.id && values[notice.id]?.option !== privacyAgreedCode) {
      setErrors({});
      go({ kind: "declined" });

      return;
    }

    const lastOfPage = from === steps.length - 1 || steps[from + 1]!.pageIndex !== step.pageIndex;

    if (lastOfPage) {
      const saved = await savePage(step.pageIndex);

      if (!saved || step.pageIndex === pages.length - 1) {
        return;
      }
    }

    go({ kind: "answering", page: steps[from + 1]!.pageIndex, step: from + 1 });
  }

  const previous = () => stepIndex > 0 && go({ kind: "answering", page: steps[stepIndex - 1]!.pageIndex, step: stepIndex - 1 }, true);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Enter" || (event.target as HTMLElement).tagName === "TEXTAREA" && !event.ctrlKey) {
      return;
    }

    event.preventDefault();

    if (event.shiftKey) {
      previous();
    } else {
      void next();
    }
  };

  return (
    <Frame
      organisation={organisation}
      t={t}
      languageSwitch={languageSwitch}
      wide={!chat}
      screen="questions"
      savedNow={savedNote !== 0}
      // A conversation keeps its place in the header bar, as a chat app does (AWK-143).
      {...(chat ? { progress: { share: stepIndex / steps.length, step: Math.max(1, answeredNumber), steps: answerable.length, label: t("questionOf", { number: Math.max(1, answeredNumber), total: answerable.length }) } } : {})}
      overTitle={{ title: surveyTitle, sub: t("questionOf", { number: Math.max(1, answeredNumber), total: answerable.length }) }}
    >
      <div className="run-page run-page--one">
        <h1 className="run-visually-hidden">{surveyTitle}</h1>
        <Progress label={t("questionOf", { number: Math.max(1, answeredNumber), total: answerable.length })} share={stepIndex / steps.length} step={Math.max(1, answeredNumber)} steps={answerable.length} inHeader={chat} />
        {chat && (
          <Suspense fallback={null}>
            <ChatThread
              t={t}
              survey={survey}
              language={language}
              title={surveyTitle}
              earlier={steps.slice(0, stepIndex).map((step) => step.question)}
              values={values}
              onChange={(index) => go({ kind: "answering", page: steps[index]!.pageIndex, step: index }, true)}
            />
            <span className="run-chat__typing" aria-hidden="true" key={current.question.id}>
              <i />
              <i />
              <i />
            </span>
          </Suspense>
        )}
        {errorSummary}
        <QuestionField
              transfer={transfer}
          key={current.question.id}
          t={t}
          definition={survey}
          language={language}
          question={current.question}
          value={values[current.question.id]}
          error={errors[current.question.id] ? errorText(current.question, errors[current.question.id]!) : undefined}
          onChange={(value) => taken(current.question, value) && setValue(current.question.id, value)}
          onKeyDown={onKeyDown}
          big={!chat}
        >
          {withdrawQuestion(current.question)}
        </QuestionField>
        <div className="run-nav run-nav--one">
          <button type="button" className="run-button run-button--primary" disabled={busy} onClick={() => void next()}>
            {t("ok")} <kbd aria-hidden="true">↵</kbd>
          </button>
        </div>
        <div className="run-keys">
          <button type="button" className="run-link" disabled={stepIndex === 0} onClick={previous}>
            ↑ {t("previous")}
          </button>
          <span aria-hidden="true">
            <kbd>Shift</kbd>+<kbd>↵</kbd> {t("keysBack")} · <kbd>↵</kbd> {t("keysNext")}
          </span>
        </div>
      </div>
    </Frame>
  );
}

/** "2 answers missing" while answers are only missing; "2 answers need fixing" once one is there but wrong (AWK-100). */
function summaryTitle(t: ReturnType<typeof createTranslator<keyof typeof runnerMessages.en>>, errors: Errors): string {
  const codes = Object.values(errors);
  const count = codes.length;

  if (codes.every((code) => missingCodes.includes(code))) {
    return count === 1 ? t("missingOne") : t("missing", { count });
  }

  return count === 1 ? t("fixOne") : t("fix", { count });
}

/** Keeps only what the type uses; the "Other" text only while "Other" is chosen. */
function clean(question: Question, value: AnswerValue): AnswerValue {
  if (value.dontKnow) {
    return { dontKnow: true };
  }

  const otherChosen = question.other !== undefined && (value.option === question.other.code || value.options?.includes(question.other.code) === true);
  const { other, ...rest } = value;

  return otherChosen ? { ...rest, other: other ?? "" } : rest;
}

function messageFor(t: ReturnType<typeof createTranslator<keyof typeof runnerMessages.en>>, question: Question, code: string): string {
  const min = question.type === "nps" ? 0 : (question.scale?.min ?? (question.type === "slider" ? 0 : 1));
  const max = question.type === "nps" ? 10 : (question.scale?.max ?? (question.type === "slider" ? 100 : 5));

  switch (code) {
    case "required":
      if (["rating", "nps", "slider"].includes(question.type)) {
        return t("errorChooseValue", { min, max });
      }

      if (question.type === "yes-no") {
        return t("errorChooseYesNo");
      }

      // A file upload (AWK-102) asks to choose a file, like a choice asks to choose an answer.
      return ["single", "multiple", "dropdown", "ranking", "file"].includes(question.type) ? t("errorChoose") : question.type === "matrix" ? t("errorRows") : t("errorEnter");
    case "number-out-of-range":
      return t("errorChooseValue", { min, max });
    case "number-not-whole":
      return t("errorWhole");
    case "number-off-step":
      return t("errorStep", { step: question.scale?.step ?? 1 });
    case "other-text-missing":
      return t("errorOther");
    case "format-email":
      return t("errorEmail");
    case "format-phone":
      return t("errorPhone");
    case "format-url":
      return t("errorUrl");
    case "date-invalid":
      return t("errorDate");
    case "date-too-early":
      return t("errorEarly");
    case "date-too-late":
      return t("errorLate");
    case "rows-missing":
      return t("errorRows");
    case "order-invalid":
      return t("errorOrder");
    case "text-too-long":
      return t("errorLong");
    default:
      return t("errorCheck");
  }
}

function Frame({
  organisation,
  t,
  languageSwitch,
  wide = false,
  overTitle,
  screen = "message",
  progress,
  savedNow = false,
  quote = "",
  children,
}: {
  organisation: string;
  t: (key: "language" | "previewBanner" | "savedNote" | "testAs" | "testBanner" | "testClose") => string;
  languageSwitch?: ReactNode;
  wide?: boolean;
  /** Question pages: the survey's title and where the respondent is, shown over the picture when the look says so (W28). */
  overTitle?: { title: string; sub: string };
  /** Which kind of screen (W55): the welcome styles and the question-page strips follow it. */
  screen?: "welcome" | "questions" | "end" | "message";
  /** Classic question pages (W56): the progress in the header bar. */
  progress?: { share: number; step: number; steps: number; label: string };
  /** "Saved" in the header bar for a moment after a page is saved (W56). */
  savedNow?: boolean;
  /** Split question pages (W55): the welcome quote on the picture strip. */
  quote?: string;
  children: ReactNode;
}) {
  const preview = useContext(PreviewMode);
  const look = useContext(LookContext);
  const prefersDark = usePrefersDark();
  const fromAddress = useContext(HostStyle);
  const saved = useContext(SavedHostLook);
  const host = fromAddress === null ? null : hostStyleOf({ ...saved, ...fromAddress });
  const dark = host === null && look?.dark !== undefined && (look.dark.always || prefersDark);
  const motion = useContext(Motion);
  const playing = useContext(Playing);
  const speed = { "--fx-speed": speedFactor(motion) } as CSSProperties;
  // Which page this is (AWK-143): a photo look shows its pictures in turn.
  const page = Math.max(0, (progress?.step ?? 1) - 1);
  // The title over the picture: inside a widescreen or masthead picture itself (AWK-143), else below it.
  const framed = look?.hero !== undefined && (look.data["data-photo-frame"] === "widescreen" || look.data["data-photo-frame"] === "masthead");
  const overTitleNode = overTitle !== undefined && look?.data["data-title"] === "over-picture" && (
    // The same words are in the page for screen readers; this is the picture's caption.
    <div className="run-overtitle" aria-hidden="true">
      <p className="run-overtitle__title">{overTitle.title}</p>
      <p className="run-overtitle__sub">{overTitle.sub}</p>
    </div>
  );

  return (
    <div className={`run${wide ? " run--one" : ""}`} style={{ ...(dark ? { ...look.style, ...look.dark!.style } : look?.style), ...host, ...speed }} {...look?.data} data-mode={dark ? "dark" : undefined} data-screen={screen} {...effectAttributes(motion, playing)}>
      <header className="run-top">
        {preview === true && (
          <p role="note" className="run-preview">
            {t("previewBanner")}
          </p>
        )}
        {typeof preview === "object" && (
          <p role="note" className="run-preview run-preview--test">
            <b>
              {t("testAs")} {preview.testAs}
            </b>
            <span> · {t("testBanner")} · </span>
            <button type="button" onClick={() => window.close()}>
              {t("testClose")}
            </button>
          </p>
        )}
        <div className="run-head">
          <span className="run-org">
            {look?.logo !== undefined ? (
              <img className="run-logo" src={look.logo} alt={organisation} />
            ) : (
              <>
                {organisation && <i aria-hidden="true">{initials(organisation)}</i>}
                {organisation}
              </>
            )}
          </span>
          {progress !== undefined && look?.data["data-progress-position"] !== "bottom" && look?.progress !== "none" && <HeaderProgress {...progress} />}
          <span className={savedNow ? "run-saved-note run-saved-note--on" : "run-saved-note"} role="status">
            {savedNow && (
              <>
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M5 12l5 5 9-10" />
                </svg>
                {t("savedNote")}
              </>
            )}
          </span>
          {languageSwitch}
        </div>
      </header>
      {screen === "questions" && look?.photo !== undefined && (look.welcomeStyle === "split" || look.welcomeStyle === "cover") && (
        // The welcome's picture as a strip beside (split) or above (cover) the question pages (W55); decorative.
        <aside className={`run-strip run-strip--${look.welcomeStyle}`} aria-hidden="true">
          <img src={look.photo.src} srcSet={look.photo.srcSet} sizes={look.welcomeStyle === "split" ? "170vh" : "100vw"} alt="" style={{ objectPosition: look.photo.position }} />
          {look.welcomeStyle === "split" && quote && <p className="run-strip__quote">{quote}</p>}
        </aside>
      )}
      {look?.backdrop !== undefined && (
        <div className="run-backdrop" aria-hidden="true">
          <Photos pictures={[look.backdrop, ...look.pictures]} page={page} />
          <i className="run-photo-veil" />
        </div>
      )}
      {look?.hero !== undefined &&
        (look.data["data-photo-frame"] === "prints" ? (
          // Up to three prints pinned on the page (AWK-143), with their lines.
          <div className="run-prints" aria-hidden="true">
            {[look.hero, ...look.pictures].slice(0, 3).map((picture, index) => (
              <figure key={index} className="run-print">
                <img src={picture.src} srcSet={picture.srcSet} sizes="30vw" alt="" style={{ objectPosition: picture.position }} />
                {picture.caption !== undefined && <figcaption>{heroAlt(picture.caption)}</figcaption>}
              </figure>
            ))}
          </div>
        ) : (
          <div className="run-hero">
            <Photos pictures={[look.hero, ...look.pictures]} page={page} />
            {look.data["data-photo-frame"] === undefined && caption(look.hero, look.pictures, page)}
            {framed && overTitleNode}
          </div>
        ))}
      {look?.hero === undefined && look !== null && look.pattern !== "none" && look.pattern !== "mountains" && <div className={`run-pattern run-pattern--${look.pattern}`} aria-hidden="true" />}
      {!framed && overTitleNode}
      <main className="run-main">{children}</main>
      <span hidden>{t("language")}</span>
    </div>
  );
}

/** Up to two initials of the organisation for its mark (W56): "Helping Hands Foundation" is HH. */
export function initials(organisation: string): string {
  const words = organisation.split(/\s+/).filter((word) => /^\p{Lu}/u.test(word));

  return (words.length >= 2 ? `${words[0]![0]}${words[1]![0]}` : organisation.slice(0, 1)).toUpperCase();
}

/** The progress (W26): the ruler, a bar, real steps (one per page or question), or the label only. */
function ProgressMark({ share, step, steps }: { share: number; step: number; steps: number }) {
  const look = useContext(LookContext);

  return look?.progress === "steps" && steps <= 24 ? (
    <div className="run-steps" aria-hidden="true">
      {Array.from({ length: steps }, (_, index) => (
        <i key={index} className={index < step ? "run-steps__on" : undefined} />
      ))}
    </div>
  ) : (
    look?.progress !== "none" && (
      <div className="run-ruler" aria-hidden="true">
        <i style={{ "--share": Math.min(1, share) } as CSSProperties} />
      </div>
    )
  );
}

/**
 * Where the respondent is: a status for screen readers with the page and its title, and the mark itself. Classic pages
 * show the mark in the header bar (W56) unless the look puts the progress below the questions.
 */
function Progress({ label, share, step, steps, inHeader = false }: { label: string; share: number; step: number; steps: number; inHeader?: boolean }) {
  const look = useContext(LookContext);
  const markHere = !inHeader || look?.data["data-progress-position"] === "bottom";

  return (
    <div className={inHeader ? "run-progress run-progress--header" : "run-progress"}>
      <span className="run-progress__label" role="status">
        {label}
      </span>
      {markHere && <ProgressMark share={share} step={step} steps={steps} />}
    </div>
  );
}

/** The progress in the header bar (W56): the mark and "1 of 3". */
function HeaderProgress({ share, step, steps, label }: { share: number; step: number; steps: number; label: string }) {
  return (
    <div className="run-head__progress" aria-hidden="true">
      <ProgressMark share={share} step={step} steps={steps} />
      <span>{label}</span>
    </div>
  );
}

/** The thank-you text (W56): its first sentence as the title, the rest below it. */
function EndText({ text }: { text: string }) {
  const [, title = text, rest = ""] = /^(.+?[.!?])\s+(.+)$/su.exec(text) ?? [];

  return (
    <>
      <h1>{title}</h1>
      {rest && <p className="run-lead">{rest}</p>}
    </>
  );
}

/** The end page's check ring that draws itself, and a small burst in the look's colours (W56). */
function ThankYou() {
  return (
    <>
      <span className="run-burst" aria-hidden="true">
        {Array.from({ length: 24 }, (_, index) => {
          const angle = (index / 24) * Math.PI * 2;
          const reach = 120 + ((index * 37) % 90);

          return <i key={index} style={{ "--x": `${Math.round(Math.cos(angle) * reach)}px`, "--y": `${Math.round(Math.sin(angle) * reach + 60)}px`, "--r": `${((index * 97) % 540) - 270}deg` } as CSSProperties} />;
        })}
      </span>
      <svg className="run-ring" viewBox="0 0 100 100" aria-hidden="true">
        <circle cx="50" cy="50" r="46" />
        <path d="M30 52l14 14 27-30" />
      </svg>
    </>
  );
}

function Message({ title, text, detail }: { title: string; text: string; detail?: string | undefined }) {
  return (
    <div className="run-message">
      <h1>{title}</h1>
      {detail !== undefined && <p className="run-lead">{detail}</p>}
      <p className="run-lead">{text}</p>
    </div>
  );
}

/** A day in words in the respondent's language, as it was in the organisation's time zone (W24): "1. November 2026". */
function longDate(at: string, language: "de" | "en", timeZone: string | undefined): string {
  return new Intl.DateTimeFormat(language === "de" ? "de" : "en-GB", { dateStyle: "long", timeZone }).format(new Date(at));
}

function Failure({ t, traceId, onRetry }: { t: ReturnType<typeof createTranslator<keyof typeof runnerMessages.en>>; traceId: string | undefined; onRetry: () => void }) {
  return (
    <div className="run-message">
      <h1>{t("errorTitle")}</h1>
      <p className="run-lead">{t("errorText")}</p>
      {traceId && <p className="run-muted run-mono">{t("reference", { traceId })}</p>}
      <div>
        <button type="button" className="run-button run-button--primary" onClick={onRetry}>
          {t("tryAgain")}
        </button>
      </div>
    </div>
  );
}

/** The alt text of the survey's own header image in the page's language; a theme's header image is decorative. */
/**
 * A look's pictures (AWK-143), one for this page and the others faded out, so the next fades in when the page changes;
 * the first describes the picture, the others are decoration. Grain, light leak and duotone lie over them.
 */
function Photos({ pictures, page }: { pictures: readonly LookPicture[]; page: number }) {
  const shown = page % pictures.length;
  // Only the photo on screen and the next one load (AWK-143): the others are files nobody sees yet. One that has
  // loaded keeps its file, so going back does not fetch it again.
  const wanted = useRef(new Set<number>());
  wanted.current.add(shown);
  wanted.current.add((shown + 1) % pictures.length);

  return (
    <>
      {pictures.map((picture, index) => (
        <img
          key={index}
          className={index === shown ? "run-photo run-photo--on" : "run-photo"}
          {...(wanted.current.has(index) ? { src: picture.src, srcSet: picture.srcSet } : {})}
          sizes="100vw"
          alt={index === 0 ? heroAlt(picture.alt) : ""}
          {...(index === shown ? { fetchPriority: "high" as const } : {})}
          style={{ objectPosition: picture.position }}
        />
      ))}
      <i className="run-photo-fx" aria-hidden="true" />
    </>
  );
}

/** The caption of this page's picture (AWK-143), such as the place a photo shows. */
function caption(hero: LookPicture, more: readonly LookPicture[], page: number): ReactNode {
  const all = [hero, ...more];
  const words = all[page % all.length]?.caption;

  // A caption on the picture, as the picture is: outside the page's landmarks, so it is part of the decoration.
  return words === undefined ? null : (
    <p className="run-hero__caption" aria-hidden="true">
      {heroAlt(words)}
    </p>
  );
}

function heroAlt(alt: TranslatedText | undefined): string {
  if (alt === undefined) {
    return "";
  }

  const language = document.documentElement.lang;

  return alt[language] ?? Object.values(alt)[0] ?? "";
}

/** The question and value of an answer from the email, when it fits: a number on the scale, or one of the codes. */
function answerFromEmail(survey: SurveyDefinition, answer: { questionId: string; value: string }): { question: Question; value: AnswerValue } | undefined {
  const question = survey.pages.flatMap((page) => page.questions).find((each) => each.id === answer.questionId);

  if (question === undefined) {
    return undefined;
  }

  const number = Number(answer.value);

  switch (question.type) {
    case "rating":
      return Number.isInteger(number) && number >= (question.scale?.min ?? 1) && number <= (question.scale?.max ?? 5) ? { question, value: { number } } : undefined;
    case "nps":
      return Number.isInteger(number) && number >= 0 && number <= 10 ? { question, value: { number } } : undefined;
    case "yes-no":
      return [question.yes?.code ?? "1", question.no?.code ?? "0"].includes(answer.value) ? { question, value: { option: answer.value } } : undefined;
    case "single":
      return question.options?.some((option) => option.code === answer.value) ? { question, value: { option: answer.value } } : undefined;
    default:
      return undefined;
  }
}

/** The saved host look as the runner takes it: only the values that are set. */
function hostLookOf(saved: { accent?: string | null; background?: string | null; font?: string | null; radius?: number | null } | null | undefined): HostLook | null {
  if (saved == null) {
    return null;
  }

  const look: HostLook = {};
  saved.accent != null && (look.accent = saved.accent);
  saved.background != null && (look.background = saved.background);
  saved.font != null && (look.font = saved.font);
  saved.radius != null && (look.radius = saved.radius);

  return look;
}

/** The style of the host look on the runner's page: its variables, and its background instead of the survey's. */
function hostStyleOf(look: HostLook): Record<string, string> {
  return { ...hostLookVariables(look, "run"), ...(look.background === undefined ? {} : { background: look.background, backgroundImage: "none" }) };
}

/**
 * The welcome styles of W55 (split, cover, ticket, letter; figures, goal, signature) are a stylesheet of their own,
 * loaded only for a survey that uses them, so the first page of every other survey stays small (runner budget, AWK-93).
 * The editor's preview loads it always: the look can change to any style there.
 */
const fancyWelcome = (survey: SurveyDefinition, theme: ThemeTokens | undefined, preview: boolean): boolean => {
  const welcome = survey.welcome;

  return preview || (theme?.pages?.welcome?.style ?? "card") !== "card" || (welcome?.figures?.length ?? 0) > 0 || welcome?.goal !== undefined || welcome?.signature !== undefined;
};

function welcomeStylesFor(survey: SurveyDefinition, theme: ThemeTokens | undefined, preview: boolean): Promise<unknown> {
  // A stylesheet that fails to load leaves the page plain, not broken.
  return Promise.all([
    fancyWelcome(survey, theme, preview) ? import("./runner-welcome.css").catch(() => undefined) : undefined,
    // The finishing touches and part styles of AWK-143: after the first page for every look, as each rule waits for its setting.
    theme !== undefined || preview ? import("./runner-finish.css").catch(() => undefined) : undefined,
  ]);
}

/**
 * Play (W58): the preview goes where an effect shows and runs it once. Page change goes from the welcome to the first
 * page; answer feedback and moving on choose the first answer; the focus glow lands on the second question.
 */
function playEffect(effect: PlayableEffect, survey: SurveyDefinition, setScreen: (screen: Screen) => void, motion: () => ReturnType<typeof motionFor>): void {
  const firstPage: Screen = { kind: "answering", page: 0, step: 0 };
  const later = (run: () => void) => setTimeout(run, 900);

  switch (effect) {
    case "living":
    case "countUp":
      setScreen({ kind: "welcome" });
      return;
    case "burst":
      setScreen({ kind: "done" });
      return;
    case "pageChange":
      setScreen({ kind: "welcome" });
      later(() => survey.pages.length > 0 && changePage(motion(), false, () => setScreen(firstPage)));
      return;
    case "rise":
      setScreen(firstPage);
      return;
    case "glow":
      setScreen(firstPage);
      later(() => {
        const questions = document.querySelectorAll<HTMLElement>(".run-page fieldset.run-q");
        (questions[1] ?? questions[0])?.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      });
      return;
    case "feedback":
    case "moveOn":
      setScreen(firstPage);
      later(() => document.querySelector<HTMLElement>(".run-page .run-choice")?.click());
      return;
  }
}

