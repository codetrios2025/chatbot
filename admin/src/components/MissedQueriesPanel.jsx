import React, { useState } from "react";
import { HelpCircle, Check, Trash2, Loader2, Sparkles } from "lucide-react";

export default function MissedQueriesPanel({
  missedQueries = [],
  onConvertToFaq,
  onDismiss,
}) {
  const [activeId, setActiveId] = useState(null);
  const [answerText, setAnswerText] = useState("");
  const [keywordsText, setKeywordsText] = useState("");
  const [savingId, setSavingId] = useState(null);

  const startConvert = (item) => {
    setActiveId(item._id);
    setAnswerText("");
    setKeywordsText("");
  };

  const handleSave = async (e, item) => {
    e.preventDefault();
    if (!answerText.trim()) return;
    setSavingId(item._id);
    try {
      await onConvertToFaq(item._id, {
        question: item.question,
        answer: answerText.trim(),
        keywords: keywordsText
          .split(",")
          .map((k) => k.trim())
          .filter(Boolean),
      });
      setActiveId(null);
      setAnswerText("");
      setKeywordsText("");
    } finally {
      setSavingId(null);
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs space-y-4">
      <div className="flex items-center justify-between border-b border-slate-100 pb-3">
        <div>
          <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
            <Sparkles size={15} className="text-amber-500" />
            <span>Unanswered Visitor Questions ({missedQueries.length})</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Questions visitors asked when no FAQ matched. Add an answer to train
            your bot instantly.
          </p>
        </div>
      </div>

      {missedQueries.length === 0 ? (
        <div className="py-8 text-center text-xs text-slate-400">
          <HelpCircle size={26} className="mx-auto mb-2 opacity-30" />
          <p>No pending unanswered questions right now.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {missedQueries.map((item) => {
            const isOpen = activeId === item._id;
            return (
              <div
                key={item._id}
                className="border border-slate-200/90 bg-slate-50/50 rounded-xl p-3.5 space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold text-slate-900">
                      "{item.question}"
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Asked <strong>{item.askCount || 1}</strong> time(s) •
                      Last:{" "}
                      {new Date(
                        item.lastAskedAt || item.createdAt,
                      ).toLocaleDateString("en-GB")}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        isOpen ? setActiveId(null) : startConvert(item)
                      }
                      className="px-2.5 py-1 bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-semibold rounded-lg transition"
                    >
                      {isOpen ? "Close" : "Add Answer"}
                    </button>
                    <button
                      type="button"
                      onClick={() => onDismiss(item._id)}
                      className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg transition"
                      title="Dismiss"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>

                {isOpen && (
                  <form
                    onSubmit={(e) => handleSave(e, item)}
                    className="bg-white border border-slate-200 rounded-xl p-3 space-y-2.5"
                  >
                    <textarea
                      required
                      rows={3}
                      placeholder="Write the official answer for this question..."
                      value={answerText}
                      onChange={(e) => setAnswerText(e.target.value)}
                      className="w-full text-xs border border-slate-200 rounded-lg p-2 outline-none focus:border-blue-500"
                    />
                    <input
                      type="text"
                      placeholder="Optional tags (comma-separated)"
                      value={keywordsText}
                      onChange={(e) => setKeywordsText(e.target.value)}
                      className="w-full text-xs border border-slate-200 rounded-lg p-2 outline-none focus:border-blue-500"
                    />
                    <div className="flex justify-end">
                      <button
                        type="submit"
                        disabled={savingId === item._id}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-lg disabled:opacity-50"
                      >
                        {savingId === item._id ? (
                          <Loader2 size={13} className="animate-spin" />
                        ) : (
                          <Check size={13} />
                        )}
                        <span>Save to Knowledge Base</span>
                      </button>
                    </div>
                  </form>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
