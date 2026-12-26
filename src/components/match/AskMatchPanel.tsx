"use client";

import React, { useEffect, useRef, useState } from "react";
import { Bot, Loader2, Mic, MicOff, Send } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";

interface AskMatchPanelProps {
  matchId: string;
}

interface QaTurn {
  id: string;
  question: string;
  answer: string | null;
  groundedBy: string | null;
  createdAt: string;
  error?: string;
}

interface SpeechRecognitionAlternative {
  transcript: string;
}

interface SpeechRecognitionResult {
  isFinal: boolean;
  0: SpeechRecognitionAlternative;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResult>;
}

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

const SUGGESTED_QUESTIONS = [
  "Who is the top scorer?",
  "What is the current run rate?",
  "How many wickets have fallen?",
  "What happened in the last over?",
];

export function AskMatchPanel({ matchId }: AskMatchPanelProps) {
  const { token } = useAuth();
  const [question, setQuestion] = useState("");
  const [turns, setTurns] = useState<QaTurn[]>([]);
  const [loading, setLoading] = useState(false);
  const [listening, setListening] = useState(false);
  const [interimText, setInterimText] = useState("");
  const [voiceSupported, setVoiceSupported] = useState(false);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const threadRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionInstance;
      webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
    };
    setVoiceSupported(Boolean(win.SpeechRecognition || win.webkitSpeechRecognition));
  }, []);

  useEffect(() => {
    const el = threadRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [turns]);

  const submitQuestion = async (q: string) => {
    const trimmed = q.trim();
    if (!trimmed) return;

    const turnId = `qa-${Date.now()}`;
    const timestamp = new Date().toISOString();

    setTurns((prev) => [
      ...prev,
      { id: turnId, question: trimmed, answer: null, groundedBy: null, createdAt: timestamp },
    ]);
    setQuestion("");
    setInterimText("");
    setLoading(true);

    try {
      const res = await fetch(
        `/api/matches/${encodeURIComponent(matchId)}/ask`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          credentials: "include",
          body: JSON.stringify({ question: trimmed }),
        }
      );
      const data = (await res.json().catch(() => ({}))) as {
        answer?: string;
        groundedBy?: string;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || "Failed to get answer");
      }
      setTurns((prev) =>
        prev.map((t) =>
          t.id === turnId
            ? {
                ...t,
                answer: data.answer ?? "No answer returned.",
                groundedBy: data.groundedBy ?? "deterministic",
              }
            : t
        )
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not answer question";
      setTurns((prev) =>
        prev.map((t) => (t.id === turnId ? { ...t, error: msg } : t))
      );
    } finally {
      setLoading(false);
    }
  };

  const toggleVoiceInput = () => {
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      setInterimText("");
      return;
    }

    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionInstance;
      webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRec) return;

    const rec = new SpeechRec();
    rec.lang = "en-US";
    rec.interimResults = true;
    rec.maxAlternatives = 1;

    rec.onresult = (event) => {
      let combined = "";
      let isFinal = false;
      for (let i = 0; i < event.results.length; i++) {
        const res = event.results[i];
        if (!res) continue;
        combined += res[0]?.transcript ?? "";
        if (res.isFinal) isFinal = true;
      }
      const cleaned = combined.trim();
      setInterimText(cleaned);
      setQuestion(cleaned);
      if (isFinal && cleaned) {
        setListening(false);
        void submitQuestion(cleaned);
      }
    };
    rec.onerror = () => {
      setListening(false);
      setInterimText("");
    };
    rec.onend = () => {
      setListening(false);
    };

    recognitionRef.current = rec;
    setInterimText("");
    setListening(true);
    rec.start();
  };

  return (
    <section
      aria-label="Ask the Match AI"
      className="flex flex-col rounded-2xl border border-slate-800 bg-slate-900/90 p-4 sm:p-5"
    >
      <div className="mb-2 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Bot className="h-4 w-4 text-emerald-400" aria-hidden="true" />
          <h2 className="text-base font-bold text-white">Ask the Match</h2>
        </div>
        <span className="text-xs text-slate-400">
          {voiceSupported ? "Voice + Text · DB-Grounded" : "DB-Grounded"}
        </span>
      </div>

      {/* Sent & Received Q&A Message Thread */}
      <div
        ref={threadRef}
        className="h-52 space-y-2.5 overflow-y-auto rounded-xl border border-slate-800 bg-slate-950/60 p-3"
      >
        {turns.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-400">
            <p>Ask any question grounded in live recorded deliveries.</p>
            <p className="mt-1 text-slate-500">
              Your questions (sent) and verified AI answers (received) appear here.
            </p>
          </div>
        ) : (
          turns.map((turn) => (
            <div key={turn.id} className="space-y-2">
              <div className="flex justify-end">
                <div className="max-w-[85%] rounded-2xl rounded-br-sm border border-emerald-500/30 bg-emerald-500/15 px-3.5 py-2 text-sm text-emerald-50">
                  <div className="flex items-center justify-between gap-3 text-[11px]">
                    <span className="font-semibold text-emerald-300">You (Sent)</span>
                    <time suppressHydrationWarning className="text-slate-400">
                      {new Date(turn.createdAt).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </time>
                  </div>
                  <p className="mt-0.5">{turn.question}</p>
                </div>
              </div>

              <div className="flex justify-start">
                <div className="max-w-[90%] rounded-2xl rounded-bl-sm border border-slate-800 bg-slate-900 px-3.5 py-2 text-sm text-slate-200">
                  <div className="flex items-center justify-between gap-3 text-[11px]">
                    <span className="font-semibold text-emerald-400">
                      Krikbuzz AI (Received)
                    </span>
                    {turn.groundedBy && (
                      <span className="text-[10px] uppercase tracking-wider text-slate-400">
                        {turn.groundedBy === "gemini" ? "Gemini + DB" : "Match DB"}
                      </span>
                    )}
                  </div>
                  {turn.error ? (
                    <p className="mt-1 text-xs text-rose-300">{turn.error}</p>
                  ) : turn.answer ? (
                    <p className="mt-1 leading-snug">{turn.answer}</p>
                  ) : (
                    <p className="mt-1 flex items-center gap-1.5 text-xs text-slate-400">
                      <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                      Checking match database...
                    </p>
                  )}
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Live Mic Listening Waveform Pill */}
      {listening && (
        <div
          role="status"
          aria-live="polite"
          className="mt-2.5 flex items-center justify-between gap-3 rounded-xl border border-rose-500/40 bg-rose-950/50 px-3 py-2 text-xs text-rose-200"
        >
          <div className="flex items-center gap-2.5">
            <span className="relative flex h-3 w-3">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-rose-400 opacity-75" />
              <span className="relative inline-flex h-3 w-3 rounded-full bg-rose-500" />
            </span>
            <div className="flex items-end gap-0.5 h-3.5" aria-hidden="true">
              <span className="w-0.5 h-2 animate-bounce rounded-full bg-rose-400" />
              <span className="w-0.5 h-3.5 animate-bounce rounded-full bg-rose-300 [animation-delay:120ms]" />
              <span className="w-0.5 h-2.5 animate-bounce rounded-full bg-rose-400 [animation-delay:240ms]" />
              <span className="w-0.5 h-3 animate-bounce rounded-full bg-rose-300 [animation-delay:360ms]" />
            </div>
            <span className="font-medium">
              {interimText ? `Hearing: "${interimText}"` : "Listening... speak your question"}
            </span>
          </div>
          <button
            type="button"
            onClick={toggleVoiceInput}
            className="rounded bg-rose-500/20 px-2 py-0.5 text-[11px] font-semibold text-rose-200 hover:bg-rose-500/35"
          >
            Stop
          </button>
        </div>
      )}

      <div className="mt-2.5 flex flex-wrap gap-1.5">
        {SUGGESTED_QUESTIONS.map((q) => (
          <button
            key={q}
            type="button"
            disabled={loading}
            onClick={() => void submitQuestion(q)}
            className="rounded-full border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs text-slate-300 transition hover:border-emerald-400 hover:text-white disabled:opacity-60"
          >
            {q}
          </button>
        ))}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submitQuestion(question);
        }}
        className="mt-3 flex gap-2"
      >
        <label htmlFor="ask-match-input" className="sr-only">
          Ask a question about this match
        </label>
        <input
          id="ask-match-input"
          type="text"
          value={question}
          maxLength={300}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder={
            listening ? "Listening for your cricket question..." : "Ask about scores, batters, overs..."
          }
          className="min-w-0 flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-emerald-400 focus:outline-none"
        />
        {voiceSupported && (
          <button
            type="button"
            disabled={loading}
            onClick={toggleVoiceInput}
            aria-label={listening ? "Stop voice input" : "Ask by voice"}
            title={listening ? "Stop listening" : "Voice Ask the Match"}
            className={`relative inline-flex items-center justify-center rounded-xl border px-3 py-2 text-sm font-semibold transition ${
              listening
                ? "border-rose-500 bg-rose-500/25 text-rose-200 ring-2 ring-rose-500/40"
                : "border-slate-700 bg-slate-950 text-slate-300 hover:border-emerald-400 hover:text-white"
            }`}
          >
            {listening ? (
              <MicOff className="h-4 w-4 animate-pulse" aria-hidden="true" />
            ) : (
              <Mic className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        )}
        <button
          type="submit"
          disabled={loading || !question.trim()}
          aria-label="Submit match question"
          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {loading ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Send className="h-4 w-4" aria-hidden="true" />
          )}
        </button>
      </form>
    </section>
  );
}
