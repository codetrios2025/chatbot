import React, { useState, useEffect } from "react";
import { X, Plus, HelpCircle, Globe, Loader2, Sparkles } from "lucide-react";
import { adminApi } from "../api/client";

export default function FAQModal({ org, onClose }) {
  const [faqs, setFaqs] = useState([]);
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [keywords, setKeywords] = useState("");
  const [loading, setLoading] = useState(false);
  const [generatingAi, setGeneratingAi] = useState(false);

  const [scrapeUrl, setScrapeUrl] = useState("");
  const [isScraping, setIsScraping] = useState(false);

  const API_BASE =
    (typeof import.meta !== "undefined" && import.meta.env?.VITE_API_URL) ||
    "http://localhost:5000/api/v1";

  const fetchOrgFAQs = async () => {
    try {
      const res = await adminApi.fetchFAQs(org._id);
      if (res.success) setFaqs(res.data || []);
    } catch (err) {
      console.error("Error fetching FAQs:", err);
    }
  };

  useEffect(() => {
    fetchOrgFAQs();
  }, [org._id]);

  const handleGenerateAiAnswer = async () => {
    if (!question.trim()) {
      alert("Enter a question first.");
      return;
    }
    setGeneratingAi(true);
    try {
      const token = localStorage.getItem("adminToken");
      const res = await fetch(
        `${API_BASE}/admin/organizations/${org._id}/faqs/generate-answer`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ question: question.trim() }),
        },
      ).then((r) => r.json());

      if (res.success) {
        if (res.answer) setAnswer(res.answer);
        if (Array.isArray(res.tags) && res.tags.length && !keywords.trim()) {
          setKeywords(res.tags.join(", "));
        }
      } else {
        alert(res.message || "Failed to generate AI answer.");
      }
    } catch {
      alert("Network error while generating AI answer.");
    } finally {
      setGeneratingAi(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!question || !answer) return;

    setLoading(true);
    const keywordArray = keywords
      .split(",")
      .map((k) => k.trim())
      .filter(Boolean);

    try {
      const res = await adminApi.createFAQ(org._id, {
        question,
        answer,
        keywords: keywordArray,
      });
      if (res.success) {
        setFaqs((prev) => [...prev, res.data]);
        setQuestion("");
        setAnswer("");
        setKeywords("");
      }
    } catch (err) {
      alert(err.message || "Failed to add FAQ");
    } finally {
      setLoading(false);
    }
  };

  const handleScrapeWebsite = async (e) => {
    e.preventDefault();
    if (!scrapeUrl) return;

    setIsScraping(true);
    try {
      const token = localStorage.getItem("adminToken");
      const res = await fetch(
        `${API_BASE}/admin/organizations/${org._id}/scrape`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ websiteUrl: scrapeUrl, maxPages: 5 }),
        },
      ).then((r) => r.json());

      if (res.success) {
        alert(res.message || "Website indexed successfully!");
        setScrapeUrl("");
        fetchOrgFAQs();
      } else {
        alert(res.message || "Scraping failed");
      }
    } catch {
      alert("Network error while running website scraper.");
    } finally {
      setIsScraping(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 z-50">
      <div className="bg-white rounded-2xl max-w-2xl w-full max-h-[90vh] p-3 sm:p-6 shadow-2xl flex flex-col">
        <div className="flex justify-between items-center pb-3 border-b border-slate-100">
          <div>
            <h3 className="text-base font-bold text-slate-800">
              Knowledge Base
            </h3>
            <p className="text-xs text-slate-500">
              Configuring automatic Q&A for {org.name}
            </p>
          </div>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600"
          >
            <X size={18} />
          </button>
        </div>

        <form
          onSubmit={handleScrapeWebsite}
          className="bg-blue-50/70 border border-blue-200 rounded-xl p-2.5 mt-3 flex flex-wrap sm:flex-nowrap items-center gap-2"
        >
          <Globe size={18} className="text-blue-600 shrink-0" />
          <input
            type="url"
            required
            placeholder="https://example.com (Auto-crawl & build FAQs)"
            value={scrapeUrl}
            onChange={(e) => setScrapeUrl(e.target.value)}
            className="min-w-0 flex-1 bg-white border border-blue-200 rounded-lg px-3 py-2 text-xs outline-none focus:border-blue-500"
          />
          <button
            type="submit"
            disabled={isScraping}
            className="min-h-10 w-full sm:w-auto justify-center bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold px-3 py-1.5 rounded-lg shrink-0 flex items-center gap-1.5 disabled:opacity-50"
          >
            {isScraping && <Loader2 size={13} className="animate-spin" />}
            {isScraping ? "Crawling..." : "Auto-Train"}
          </button>
        </form>

        <div className="flex-1 overflow-y-auto py-3 space-y-2.5">
          {faqs.length === 0 ? (
            <div className="text-center py-8 text-slate-400 text-xs">
              <HelpCircle size={28} className="mx-auto mb-1.5 opacity-40" />
              No questions entered yet for this organisation.
            </div>
          ) : (
            faqs.map((item) => (
              <div
                key={item._id}
                className="p-3 border border-slate-200/80 rounded-xl bg-slate-50/60 text-xs"
              >
                <p className="font-semibold text-slate-900">
                  Q: {item.question}
                </p>
                <p className="text-slate-600 mt-1">A: {item.answer}</p>
              </div>
            ))
          )}
        </div>

        <form
          onSubmit={handleSubmit}
          className="border-t border-slate-100 pt-3 space-y-2.5"
        >
          <div className="flex items-center gap-2">
            <input
              type="text"
              required
              placeholder="User Query (e.g. What is your return window?)"
              className="flex-1 text-xs border border-slate-200 rounded-lg p-2.5 outline-none focus:ring-1 focus:ring-blue-500"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
            />
            <button
              type="button"
              onClick={handleGenerateAiAnswer}
              disabled={generatingAi}
              className="inline-flex items-center gap-1 px-3 py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shrink-0 disabled:opacity-50"
            >
              {generatingAi ? (
                <Loader2 size={13} className="animate-spin" />
              ) : (
                <Sparkles size={13} />
              )}
              <span>{generatingAi ? "Drafting..." : "AI Answer"}</span>
            </button>
          </div>
          <textarea
            required
            rows={2}
            placeholder="Bot Response"
            className="w-full text-xs border border-slate-200 rounded-lg p-2.5 outline-none focus:ring-1 focus:ring-blue-500"
            value={answer}
            onChange={(e) => setAnswer(e.target.value)}
          />
          <input
            type="text"
            placeholder="Keywords (comma-separated, e.g. returns, refund, policy)"
            className="w-full text-xs border border-slate-200 rounded-lg p-2 outline-none focus:ring-1 focus:ring-blue-500"
            value={keywords}
            onChange={(e) => setKeywords(e.target.value)}
          />
          <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="min-h-10 w-full sm:w-auto px-3.5 py-1.5 text-xs text-slate-600 hover:bg-slate-100 rounded-lg"
            >
              Done
            </button>
            <button
              type="submit"
              disabled={loading}
              className="min-h-10 w-full sm:w-auto justify-center px-4 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-lg shadow-xs disabled:opacity-50 inline-flex items-center gap-1"
            >
              <Plus size={14} />
              {loading ? "Saving..." : "Add Q&A"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
