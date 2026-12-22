import { type KeyboardEvent, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { DayView, Proposal, TurnAction } from "./api";
import type { Feedback, Turn } from "./App";
import { todayIso, weekday } from "./dates";
import { Tag } from "./Tag";

type Props = {
  day: string;
  view: DayView | undefined;
  turn: Turn | null; // this day's turn in progress
  blocked: boolean; // any day's turn is in progress: there is one local model
  feedback: Feedback | undefined;
  onRun: (action: TurnAction, body?: object, sent?: string) => Promise<boolean>;
};

export function Chat({ day, view, turn, blocked, feedback, onRun }: Props) {
  // Kept per day, so looking at the calendar doesn't lose a half-written message.
  const draftKey = `draft:${day}`;
  const [draft, setDraft] = useState(() => sessionStorage.getItem(draftKey) ?? "");
  const input = useRef<HTMLTextAreaElement>(null);
  const end = useRef<HTMLDivElement>(null);

  const messages = view?.messages ?? [];
  const waiting = !!view?.proposals.length;
  const ready = !!view && !blocked && !view.busy && !waiting;
  const empty = !!view && messages.length === 0 && !turn;

  useEffect(() => sessionStorage.setItem(draftKey, draft), [draftKey, draft]);
  useLayoutEffect(() => {
    const box = input.current;
    if (!box) return;
    box.style.height = "auto";
    box.style.height = `${box.scrollHeight}px`;
  }, [draft, view?.read_only]);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [messages.length, turn?.reply, turn?.status, turn?.sent, feedback, view?.proposals.length]);
  useEffect(() => {
    if (ready) input.current?.focus({ preventScroll: true });
  }, [ready]);

  async function send(text: string) {
    if (!ready || !text.trim()) return;
    setDraft("");
    const shown = text.trim() === "/checkin" ? "Let's do a check-in." : text.trim();
    if (!(await onRun("messages", { text }, shown))) setDraft(text);
  }
  function onKey(e: KeyboardEvent) {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void send(draft);
    }
  }

  const greeting = day === todayIso() ? "Hi! How was your day?" : `How was ${weekday(day)}?`;
  const thinking = (turn && !turn.reply) || view?.busy;

  return (
    <main className="chat">
      <div className="thread">
        {empty && (
          <div className="greeting">
            <img src="/icon.svg" alt="" width="72" height="72" />
            <h2>{greeting}</h2>
            <button className="secondary" disabled={!ready} onClick={() => void send("/checkin")}>
              Start a guided check-in
            </button>
          </div>
        )}
        {messages.map((m, i) => (
          <p key={i} className={`message ${m.role}`}>
            {m.text}
          </p>
        ))}
        {turn?.sent && <p className="message user">{turn.sent}</p>}
        {turn?.reply && <p className="message assistant">{turn.reply}</p>}
        <div aria-live="polite">
          {thinking && (
            <p className="thinking">
              <span className="dots" aria-hidden="true">
                <i />
                <i />
                <i />
              </span>
              {turn?.status || (turn?.action === "save" ? "Saving…" : <span className="visually-hidden">Writing a reply</span>)}
            </p>
          )}
          {!turn && waiting && <Proposals key={day} items={view!.proposals} disabled={blocked} onAnswer={(answers) => void onRun("confirm", { answers })} />}
          {!turn && view?.status === "saved" && view.entry && (
            <section className="entry-card" aria-label="Saved entry">
              <p>{view.entry.summary}</p>
              {view.entry.tags.length > 0 && (
                <div className="tags">
                  {view.entry.tags.map((t) => (
                    <Tag key={t} name={t} />
                  ))}
                </div>
              )}
            </section>
          )}
          {!turn && feedback && <p className={`feedback ${feedback.tone}`}>{feedback.text}</p>}
          {!turn && view?.can_retry && (
            <p className="feedback">
              Your last message has no reply yet.{" "}
              <button className="link" disabled={blocked} onClick={() => void onRun("retry")}>
                Try again
              </button>
            </p>
          )}
        </div>
        <div ref={end} className="thread-end" />
      </div>
      {view?.read_only ? (
        <p className="composer-note">This day was saved before chats were kept, so it can only be read.</p>
      ) : (
        <form
          className="composer"
          onSubmit={(e) => {
            e.preventDefault();
            void send(draft);
          }}
        >
          <textarea
            ref={input}
            rows={1}
            maxLength={20000}
            value={draft}
            aria-label="Message"
            placeholder={waiting ? "Answer the question above first" : "Write about your day"}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={onKey}
          />
          <button className="send" disabled={!ready || !draft.trim()} aria-label="Send">
            <svg viewBox="0 0 20 20" aria-hidden="true">
              <path d="M10 16V4M5 9l5-5 5 5" />
            </svg>
          </button>
        </form>
      )}
    </main>
  );
}

function Proposals({ items, disabled, onAnswer }: { items: Proposal[]; disabled: boolean; onAnswer: (answers: boolean[]) => void }) {
  const [answers, setAnswers] = useState<boolean[]>([]);
  const item = items[answers.length];
  if (!item) return null;
  const answer = (yes: boolean) => {
    const next = [...answers, yes];
    if (next.length === items.length) {
      setAnswers([]); // if the app refuses, ask again
      onAnswer(next);
    } else setAnswers(next);
  };
  return (
    <section className="proposal">
      <h2>Remember this?</h2>
      <p>
        {item.replaces && <s>{item.replaces}</s>} {item.content}
      </p>
      <div className="proposal-actions">
        <button className="primary" disabled={disabled} onClick={() => answer(true)}>
          Remember
        </button>
        <button className="secondary" disabled={disabled} onClick={() => answer(false)}>
          Don't remember
        </button>
      </div>
    </section>
  );
}
