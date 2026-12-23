// SPDX-License-Identifier: AGPL-3.0-only
import type { AnswerValue } from "@askwerk/app-client";
import type { Question, SurveyDefinition, Translate } from "@askwerk/schema";
import type { RunnerMessageKey } from "./messages";
import { isAnswered, textOf } from "./QuestionField";

export type ChatThreadProps = {
  t: Translate<RunnerMessageKey>;
  survey: SurveyDefinition;
  language: string;
  /** The survey's title, the first message. */
  title: string;
  /** The questions before the current one, in order. */
  earlier: readonly Question[];
  values: Readonly<Record<string, AnswerValue | undefined>>;
  /** Goes back to the nth earlier question, to change its answer. */
  onChange: (index: number) => void;
};

/**
 * The conversation so far (AWK-143, Conversation look): each earlier question as a message, its answer as the respondent's
 * own reply. A reply is a button that goes back to change it. Loaded only for a look whose questions flow as a conversation.
 */
export default function ChatThread({ t, survey, language, title, earlier, values, onChange }: ChatThreadProps) {
  return (
    <ol className="run-chat" aria-label={t("chatEarlier")}>
      <li className="run-chat__in">{title}</li>
      {earlier.map((question, index) => {
        const reply = replyText(t, survey, language, question, values[question.id]);
        const text = textOf(question.text, language, survey);

        return (
          <li key={question.id} className="run-chat__pair">
            {text && <p className="run-chat__in">{text}</p>}
            {question.type !== "text-block" && question.type !== "image" && (
              <button type="button" className={isAnswered(values[question.id]) ? "run-chat__me" : "run-chat__me run-chat__me--skipped"} aria-label={`${t("chatChange")}: ${reply}`} onClick={() => onChange(index)}>
                {reply}
              </button>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** An answer in a few words, as the respondent's reply. */
export function replyText(t: Translate<RunnerMessageKey>, survey: SurveyDefinition, language: string, question: Question, value: AnswerValue | undefined): string {
  if (value === undefined || !isAnswered(value)) {
    return t("chatSkipped");
  }

  if (value.dontKnow === true) {
    return t("dontKnow");
  }

  const label = (code: string): string => {
    if (code === question.other?.code) {
      return value.other?.trim() || textOf(question.other.label, language, survey);
    }

    const option = question.options?.find((each) => each.code === code);

    return option === undefined ? code : textOf(option.label, language, survey);
  };

  switch (question.type) {
    case "yes-no":
      return value.option === (question.yes?.code ?? "1")
        ? textOf(question.yes?.label, language, survey) || t("yes")
        : textOf(question.no?.label, language, survey) || t("no");
    case "privacy":
      return "✓";
    case "rating":
      return question.display === "stars" && value.number !== undefined ? "★".repeat(Math.max(0, Math.round(value.number))) : String(value.number ?? "");
    case "matrix":
      return Object.entries(value.rows ?? {})
        .map(([row, code]) => `${textOf(question.rows?.find((each) => each.code === row)?.label, language, survey)}: ${label(code)}`)
        .join(" · ");
    case "ranking":
      return (value.order ?? []).map(label).join(" › ");
    case "file":
      return (value.files ?? []).map((file) => file.name).join(", ");
    case "date":
      return value.date === undefined ? "" : new Date(`${value.date}T12:00:00`).toLocaleDateString(language, { day: "numeric", month: "long", year: "numeric" });
    default:
      break;
  }

  if (value.options !== undefined) {
    return value.options.map(label).join(", ");
  }

  if (value.option !== undefined) {
    return label(value.option);
  }

  if (value.number !== undefined) {
    return String(value.number);
  }

  return value.text?.trim() ?? "";
}
