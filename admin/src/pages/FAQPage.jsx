import React, { useState, useEffect, useMemo, useRef } from "react";
import { useParams, useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  Search,
  Plus,
  Trash2,
  Globe,
  Loader2,
  ChevronLeft,
  ChevronRight,
  HelpCircle,
  Sparkles,
  Pencil,
  X,
  Check,
  Star,
  AlertCircle,
  CheckCircle2,
  FileDown,
} from "lucide-react";
import { adminApi } from "../api/client";

export default function FAQPage() {
  const { orgId } = useParams();
  const navigate = useNavigate();

  const [org, setOrg] = useState(null);
  const [faqs, setFaqs] = useState([]);
  const [loading, setLoading] = useState(true);

  const [toast, setToast] = useState(null);
  const showToast = (type, message) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 4000);
  };

  const [searchQuery, setSearchQuery] = useState("");
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 6;

  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [keywords, setKeywords] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [generatingAi, setGeneratingAi] = useState(false);

  const [scrapeUrl, setScrapeUrl] = useState("");
  const [isScraping, setIsScraping] = useState(false);
  const [crawlStage, setCrawlStage] = useState("");
  const pollIntervalRef = useRef(null);

  const [editingFaq, setEditingFaq] = useState(null);
  const [editQuestion, setEditQuestion] = useState("");
  const [editAnswer, setEditAnswer] = useState("");
  const [editKeywords, setEditKeywords] = useState("");
  const [isUpdating, setIsUpdating] = useState(false);

  const API_BASE =
    (typeof import.meta !== "undefined" && import.meta.env?.VITE_API_URL) ||
    "http://localhost:5000/api/v1";

  const fetchData = async () => {
    try {
      setLoading(true);
      const [orgsRes, faqsRes] = await Promise.all([
        adminApi.fetchOrganizations(),
        adminApi.fetchFAQs(orgId),
      ]);
      if (orgsRes.success) {
        const currentOrg = orgsRes.data.find((o) => o._id === orgId);
        setOrg(currentOrg || null);
        if (currentOrg?.allowedDomains?.[0] && !scrapeUrl) {
          setScrapeUrl(`https://${currentOrg.allowedDomains[0]}`);
        }
      }
      if (faqsRes.success) setFaqs(faqsRes.data || []);
    } catch {
      showToast("error", "Failed to load organization knowledge base.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
    return () => {
      if (pollIntervalRef.current) clearInterval(pollIntervalRef.current);
    };
  }, [orgId]);

  const handleGenerateAiAnswer = async () => {
    if (!question.trim()) {
      showToast("error", "Enter a client question first.");
      return;
    }
    setGeneratingAi(true);
    try {
      const token = localStorage.getItem("adminToken");
      const res = await fetch(
        `${API_BASE}/admin/organizations/${orgId}/faqs/generate-answer`,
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
        showToast("success", "AI draft generated.");
      } else {
        showToast("error", res.message || "Failed to generate AI answer.");
      }
    } catch {
      showToast("error", "Network error while generating AI answer.");
    } finally {
      setGeneratingAi(false);
    }
  };

  const handleOpenEdit = (faq) => {
    setEditingFaq(faq);
    setEditQuestion(faq.question);
    setEditAnswer(faq.answer);
    setEditKeywords((faq.keywords || []).join(", "));
  };

  const handleUpdateFaq = async (e) => {
    e.preventDefault();
    if (!editQuestion.trim() || !editAnswer.trim()) return;
    setIsUpdating(true);
    try {
      const res = await adminApi.updateFAQ(orgId, editingFaq._id, {
        question: editQuestion.trim(),
        answer: editAnswer.trim(),
        keywords: editKeywords
          .split(",")
          .map((k) => k.trim())
          .filter(Boolean),
      });
      if (res.success) {
        setFaqs((prev) =>
          prev.map((f) => (f._id === editingFaq._id ? res.data : f)),
        );
        setEditingFaq(null);
        showToast("success", "FAQ entry updated successfully!");
      }
    } finally {
      setIsUpdating(false);
    }
  };

  const handleAddFaq = async (e) => {
    e.preventDefault();
    if (!question.trim() || !answer.trim()) return;
    setSubmitting(true);
    try {
      const res = await adminApi.createFAQ(orgId, {
        question: question.trim(),
        answer: answer.trim(),
        keywords: keywords
          .split(",")
          .map((k) => k.trim())
          .filter(Boolean),
      });
      if (res.success) {
        setFaqs((prev) => [res.data, ...prev]);
        setQuestion("");
        setAnswer("");
        setKeywords("");
        setCurrentPage(1);
        showToast("success", "Custom Q&A added to knowledge base!");
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleScrape = async (e) => {
    e.preventDefault();
    if (!scrapeUrl.trim() || isScraping) return;
    setIsScraping(true);
    setCrawlStage("Starting full-site crawl...");
    if (pollIntervalRef.current) clearInterval(pollIntervalRef.current);

    try {
      const token = localStorage.getItem("adminToken");
      const res = await fetch(
        `${API_BASE}/admin/organizations/${orgId}/scrape`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ websiteUrl: scrapeUrl.trim(), maxPages: 15 }),
        },
      ).then((r) => r.json());

      if (!res.success || !res.jobId) {
        showToast("error", res.message || "Failed to start website crawl.");
        setIsScraping(false);
        return;
      }

      const jobId = res.jobId;
      pollIntervalRef.current = setInterval(async () => {
        const statusRes = await fetch(
          `${API_BASE}/admin/organizations/${orgId}/scrape-status/${jobId}`,
          { headers: { Authorization: `Bearer ${token}` } },
        ).then((r) => r.json());
        if (!statusRes.success || !statusRes.job) return;
        const { status, stage, message } = statusRes.job;
        if (status === "running") setCrawlStage(stage || "Crawling...");
        else if (status === "completed") {
          clearInterval(pollIntervalRef.current);
          setIsScraping(false);
          setCrawlStage("");
          showToast("success", message || "Website crawl completed!");
          await fetchData();
        } else if (status === "failed") {
          clearInterval(pollIntervalRef.current);
          setIsScraping(false);
          setCrawlStage("");
          showToast("error", message || "Website crawl failed.");
        }
      }, 3000);
    } catch {
      setIsScraping(false);
    }
  };

  const handleDelete = async (faqId) => {
    if (!window.confirm("Delete this FAQ from the knowledge base?")) return;
    const token = localStorage.getItem("adminToken");
    await fetch(`${API_BASE}/admin/organizations/${orgId}/faqs/${faqId}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
    });
    setFaqs((prev) => prev.filter((f) => f._id !== faqId));
    showToast("success", "FAQ deleted from knowledge base.");
  };

  const handleToggleChip = async (faqId) => {
    const token = localStorage.getItem("adminToken");
    const res = await fetch(
      `${API_BASE}/admin/organizations/${orgId}/faqs/${faqId}/toggle-chip`,
      {
        method: "PATCH",
        headers: { Authorization: `Bearer ${token}` },
      },
    ).then((r) => r.json());
    if (res.success) {
      setFaqs((prev) =>
        prev.map((f) =>
          f._id === faqId ? { ...f, isDefaultChip: !f.isDefaultChip } : f,
        ),
      );
    }
  };

  const exportFaqsToDoc = (orgName = "Organisation", faqList = []) => {
    if (!faqList.length) return;
    const itemsHtml = faqList
      .map(
        (item, idx) =>
          `<div><h3>${idx + 1}. ${item.question}</h3><p>${item.answer}</p></div>`,
      )
      .join("");
    const blob = new Blob(
      [`\ufeff<html><body><h1>${orgName} FAQs</h1>${itemsHtml}</body></html>`],
      {
        type: "application/msword;charset=utf-8",
      },
    );
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${orgName.replace(/[^a-zA-Z0-9_-]/g, "_")}_Knowledge_Base.doc`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const filteredFaqs = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return faqs;
    return faqs.filter(
      (f) =>
        f.question.toLowerCase().includes(q) ||
        f.answer.toLowerCase().includes(q),
    );
  }, [faqs, searchQuery]);

  const totalPages = Math.ceil(filteredFaqs.length / itemsPerPage) || 1;
  const paginatedFaqs = useMemo(
    () =>
      filteredFaqs.slice(
        (currentPage - 1) * itemsPerPage,
        currentPage * itemsPerPage,
      ),
    [filteredFaqs, currentPage],
  );

  return (
    <div className="min-h-screen overflow-x-hidden bg-slate-50 font-sans text-slate-900 pb-12 relative">
      {toast && (
        <div className="fixed top-3 right-3 left-3 sm:left-auto sm:top-5 sm:right-5 z-50">
          <div
            className={`flex items-center gap-2.5 px-4 py-3 rounded-xl shadow-lg border text-xs font-semibold ${toast.type === "success" ? "bg-emerald-50 border-emerald-200 text-emerald-800" : "bg-rose-50 border-rose-200 text-rose-800"}`}
          >
            {toast.type === "success" ? (
              <CheckCircle2 size={16} />
            ) : (
              <AlertCircle size={16} />
            )}
            <span>{toast.message}</span>
            <button onClick={() => setToast(null)}>
              <X size={14} />
            </button>
          </div>
        </div>
      )}

      <div className="bg-white border-b border-slate-200 sticky top-0 z-20">
        <div className="w-full max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 min-h-[4rem] py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              onClick={() => navigate("/")}
              className="p-2 hover:bg-slate-100 rounded-xl text-slate-500"
            >
              <ArrowLeft size={18} />
            </button>
            <div>
              <h1 className="text-base font-bold text-slate-900">
                Knowledge Base & Training
              </h1>
              <p className="text-xs text-slate-500">
                Organisation:{" "}
                <strong className="text-blue-600">
                  {org?.name || "Loading..."}
                </strong>
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <span>
              Total: <strong>{faqs.length}</strong>
            </span>
            <button
              onClick={() => exportFaqsToDoc(org?.name, faqs)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-blue-50 text-blue-700 rounded-lg border border-blue-200 font-semibold"
            >
              <FileDown size={14} /> Export Word
            </button>
          </div>
        </div>
      </div>

      <main className="w-full max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-6 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <div className="lg:col-span-5 space-y-6">
          <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs">
            <div className="flex items-center gap-2 mb-2 text-blue-600">
              <Sparkles size={18} />
              <h2 className="text-sm font-bold text-slate-900">
                AI Website Crawler
              </h2>
            </div>
            <form onSubmit={handleScrape} className="space-y-3">
              <div className="flex items-center gap-2 border border-slate-200 rounded-xl px-3 py-2 bg-slate-50">
                <Globe size={16} className="text-slate-400" />
                <input
                  type="url"
                  required
                  disabled={isScraping}
                  value={scrapeUrl}
                  onChange={(e) => setScrapeUrl(e.target.value)}
                  className="w-full text-xs bg-transparent outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={isScraping}
                className="w-full bg-blue-600 text-white font-semibold text-xs py-2.5 rounded-xl flex items-center justify-center gap-2"
              >
                {isScraping && <Loader2 size={14} className="animate-spin" />}
                <span>
                  {isScraping
                    ? crawlStage || "Crawling..."
                    : "Start Auto-Train"}
                </span>
              </button>
            </form>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs">
            <div className="flex items-center justify-between gap-2 mb-1">
              <h2 className="text-sm font-bold text-slate-900">
                Add Custom Q&A
              </h2>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
                AI: Unlimited
              </span>
            </div>
            <p className="text-xs text-slate-500 mb-4">
              Manually train exact policies or draft with AI.
            </p>
            <form onSubmit={handleAddFaq} className="space-y-3">
              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label className="text-[11px] font-semibold text-slate-600">
                    Client Question
                  </label>
                  <button
                    type="button"
                    onClick={handleGenerateAiAnswer}
                    disabled={generatingAi}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-semibold disabled:opacity-50"
                  >
                    {generatingAi ? (
                      <Loader2 size={12} className="animate-spin" />
                    ) : (
                      <Sparkles size={12} />
                    )}
                    <span>{generatingAi ? "Drafting..." : "AI Answer"}</span>
                  </button>
                </div>
                <input
                  type="text"
                  required
                  placeholder="e.g. What is your refund policy?"
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  className="w-full text-xs border border-slate-200 rounded-xl p-2.5 outline-none"
                />
              </div>
              <textarea
                required
                rows={4}
                placeholder="Bot Response"
                value={answer}
                onChange={(e) => setAnswer(e.target.value)}
                className="w-full text-xs border border-slate-200 rounded-xl p-2.5 outline-none"
              />
              <input
                type="text"
                placeholder="Keywords (comma separated)"
                value={keywords}
                onChange={(e) => setKeywords(e.target.value)}
                className="w-full text-xs border border-slate-200 rounded-xl p-2.5 outline-none"
              />
              <button
                type="submit"
                disabled={submitting}
                className="w-full bg-slate-900 text-white font-semibold text-xs py-2.5 rounded-xl flex items-center justify-center gap-1.5"
              >
                <Plus size={14} />{" "}
                {submitting ? "Saving..." : "Add to Knowledge Base"}
              </button>
            </form>
          </div>
        </div>

        <div className="lg:col-span-7 space-y-4">
          <div className="bg-white border border-slate-200 rounded-2xl p-3 flex items-center gap-2.5">
            <Search size={16} className="text-slate-400" />
            <input
              type="text"
              placeholder="Search FAQs..."
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setCurrentPage(1);
              }}
              className="w-full text-xs outline-none bg-transparent"
            />
          </div>

          {loading ? (
            <div className="bg-white border rounded-2xl p-12 text-center text-xs text-slate-400">
              Loading FAQs...
            </div>
          ) : filteredFaqs.length === 0 ? (
            <div className="bg-white border rounded-2xl p-12 text-center text-xs text-slate-400">
              <HelpCircle size={28} className="mx-auto mb-2 opacity-40" />
              No FAQs found.
            </div>
          ) : (
            <div className="space-y-3">
              {paginatedFaqs.map((item) => (
                <div
                  key={item._id}
                  className="bg-white border border-slate-200 rounded-2xl p-4 flex items-start justify-between gap-3"
                >
                  <div>
                    <h3 className="text-xs font-bold text-slate-900">
                      Q: {item.question}
                    </h3>
                    <p className="text-xs text-slate-600 mt-1">
                      A: {item.answer}
                    </p>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => handleToggleChip(item._id)}
                      className={`p-1.5 rounded-lg ${item.isDefaultChip ? "text-amber-500 bg-amber-50" : "text-slate-300"}`}
                    >
                      <Star
                        size={14}
                        fill={item.isDefaultChip ? "currentColor" : "none"}
                      />
                    </button>
                    <button
                      onClick={() => handleOpenEdit(item)}
                      className="p-1.5 text-slate-400 hover:text-blue-600 rounded-lg"
                    >
                      <Pencil size={14} />
                    </button>
                    <button
                      onClick={() => handleDelete(item._id)}
                      className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {totalPages > 1 && (
            <div className="bg-white border rounded-2xl px-4 py-3 flex items-center justify-between text-xs">
              <span>
                Page {currentPage} of {totalPages}
              </span>
              <div className="flex gap-1.5">
                <button
                  disabled={currentPage === 1}
                  onClick={() => setCurrentPage((p) => Math.max(p - 1, 1))}
                  className="p-1.5 border rounded-lg disabled:opacity-30"
                >
                  <ChevronLeft size={16} />
                </button>
                <button
                  disabled={currentPage === totalPages}
                  onClick={() =>
                    setCurrentPage((p) => Math.min(p + 1, totalPages))
                  }
                  className="p-1.5 border rounded-lg disabled:opacity-30"
                >
                  <ChevronRight size={16} />
                </button>
              </div>
            </div>
          )}
        </div>
      </main>

      {editingFaq && (
        <div className="fixed inset-0 bg-slate-900/60 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl max-w-xl w-full p-6 space-y-4">
            <div className="flex justify-between items-center">
              <h3 className="text-base font-bold">Edit Q&A Entry</h3>
              <button onClick={() => setEditingFaq(null)}>
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleUpdateFaq} className="space-y-3">
              <input
                type="text"
                required
                value={editQuestion}
                onChange={(e) => setEditQuestion(e.target.value)}
                className="w-full text-xs border rounded-xl p-2.5"
              />
              <textarea
                required
                rows={5}
                value={editAnswer}
                onChange={(e) => setEditAnswer(e.target.value)}
                className="w-full text-xs border rounded-xl p-2.5"
              />
              <input
                type="text"
                value={editKeywords}
                onChange={(e) => setEditKeywords(e.target.value)}
                className="w-full text-xs border rounded-xl p-2.5"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingFaq(null)}
                  className="px-4 py-2 border rounded-xl text-xs"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isUpdating}
                  className="px-5 py-2 bg-blue-600 text-white rounded-xl text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Check size={14} /> Save Changes
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
