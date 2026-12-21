import React, { useState, useEffect, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import {
  HelpCircle,
  LogOut,
  Check,
  Loader2,
  Star,
  Pencil,
  Trash2,
  Plus,
  Search,
  ChevronLeft,
  ChevronRight,
  X,
  Lock,
  MessageSquare,
  Calendar,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  FileSpreadsheet,
  Sparkles,
} from "lucide-react";
import WidgetPreview from "../components/WidgetPreview";
import ChangePasswordModal from "../components/ChangePasswordModal";
import LeadFormBuilder, {
  DEFAULT_LEAD_FORM,
} from "../components/LeadFormBuilder";
import { exportEnquiriesToExcel } from "../utils/exportEnquiriesExcel";

export default function TenantDashboard() {
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState("settings");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [toast, setToast] = useState(null);
  const showToast = (type, message) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 3500);
  };

  const [org, setOrg] = useState(null);
  const [faqs, setFaqs] = useState([]);

  const [enquiries, setEnquiries] = useState([]);
  const [loadingEnquiries, setLoadingEnquiries] = useState(false);
  const [enquirySearch, setEnquirySearch] = useState("");

  const [searchQuery, setSearchQuery] = useState("");
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 5;

  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [keywords, setKeywords] = useState("");
  const [submittingFaq, setSubmittingFaq] = useState(false);
  const [generatingAi, setGeneratingAi] = useState(false);

  const [editingFaq, setEditingFaq] = useState(null);
  const [editQuestion, setEditQuestion] = useState("");
  const [editAnswer, setEditAnswer] = useState("");
  const [editKeywords, setEditKeywords] = useState("");
  const [isUpdating, setIsUpdating] = useState(false);
  const [showPassModal, setShowPassModal] = useState(false);

  const [adminEmail, setAdminEmail] = useState("");
  const [branding, setBranding] = useState({
    botName: "",
    welcomeMessage: "",
    themeColor: "#2563EB",
    logoUrl: "",
    position: "bottom-right",
  });
  const [contactDetails, setContactDetails] = useState({
    phone: "",
    email: "",
    address: "",
    mapUrl: "",
  });
  const [leadForm, setLeadForm] = useState(DEFAULT_LEAD_FORM);

  const updateContact = (field, val) => {
    setContactDetails((prev) => ({ ...prev, [field]: val }));
  };

  const API_BASE =
    (typeof import.meta !== "undefined" && import.meta.env?.VITE_API_URL) ||
    "http://localhost:5000/api/v1";
  const token = localStorage.getItem("tenantToken");

  const authHeaders = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${token}`,
  };

  const aiUsage = org?.subscription?.aiDraftUsage || { used: 0, limit: 5 };
  const aiRemaining = Math.max(0, (aiUsage.limit ?? 5) - (aiUsage.used ?? 0));

  const loadEnquiries = async () => {
    try {
      setLoadingEnquiries(true);
      const res = await fetch(`${API_BASE}/tenant/enquiries`, {
        headers: authHeaders,
      }).then((r) => r.json());
      if (res.success) setEnquiries(res.data || []);
    } catch {
      showToast("error", "Failed to load enquiries list.");
    } finally {
      setLoadingEnquiries(false);
    }
  };

  const loadData = async () => {
    try {
      setLoading(true);
      const [profileRes, faqsRes, enquiriesRes] = await Promise.all([
        fetch(`${API_BASE}/tenant/profile`, { headers: authHeaders }).then(
          (r) => r.json(),
        ),
        fetch(`${API_BASE}/tenant/faqs`, { headers: authHeaders }).then((r) =>
          r.json(),
        ),
        fetch(`${API_BASE}/tenant/enquiries`, { headers: authHeaders })
          .then((r) => r.json())
          .catch(() => ({ success: false, data: [] })),
      ]);

      if (profileRes.success) {
        const data = profileRes.data;
        setOrg(data);
        setAdminEmail(data.adminEmail || "");
        setBranding(
          data.branding || {
            botName: "Support Assistant",
            welcomeMessage: "Hello! How can we help you today?",
            themeColor: "#2563EB",
            logoUrl: "",
            position: "bottom-right",
          },
        );
        setContactDetails({
          phone: data.contactDetails?.phone || "",
          email: data.contactDetails?.email || "",
          address: data.contactDetails?.address || "",
          mapUrl: data.contactDetails?.mapUrl || "",
        });
        if (data.leadForm?.fields?.length > 0) setLeadForm(data.leadForm);
      }
      if (faqsRes.success) setFaqs(faqsRes.data || []);
      if (enquiriesRes.success) setEnquiries(enquiriesRes.data || []);
    } catch {
      showToast("error", "Error connecting to the server.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!token) {
      navigate("/login");
      return;
    }
    loadData();
  }, []);

  const handleLogout = () => {
    localStorage.removeItem("tenantToken");
    localStorage.removeItem("tenantOrg");
    navigate("/login");
  };

  const handleGenerateAiAnswer = async () => {
    if (!question.trim()) {
      showToast("error", "Enter a customer question first.");
      return;
    }
    if (aiRemaining <= 0) {
      showToast(
        "error",
        "AI answer quota reached for your current plan duration.",
      );
      return;
    }
    setGeneratingAi(true);
    try {
      const res = await fetch(`${API_BASE}/tenant/faqs/generate-answer`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ question: question.trim() }),
      }).then((r) => r.json());

      if (res.success) {
        if (res.answer) setAnswer(res.answer);
        if (Array.isArray(res.tags) && res.tags.length && !keywords.trim()) {
          setKeywords(res.tags.join(", "));
        }
        if (res.usage) {
          setOrg((prev) =>
            prev
              ? {
                  ...prev,
                  subscription: {
                    ...prev.subscription,
                    aiDraftUsage: {
                      ...(prev.subscription?.aiDraftUsage || {}),
                      used: res.usage.used,
                      limit: res.usage.limit,
                      cycleKey: res.usage.cycleKey,
                    },
                  },
                }
              : prev,
          );
        }
        showToast("success", "AI draft generated.");
      } else {
        if (res.usage) {
          setOrg((prev) =>
            prev
              ? {
                  ...prev,
                  subscription: {
                    ...prev.subscription,
                    aiDraftUsage: {
                      ...(prev.subscription?.aiDraftUsage || {}),
                      used: res.usage.used,
                      limit: res.usage.limit,
                      cycleKey: res.usage.cycleKey,
                    },
                  },
                }
              : prev,
          );
        }
        showToast("error", res.message || "Failed to generate AI answer.");
      }
    } catch {
      showToast("error", "Network error while generating AI answer.");
    } finally {
      setGeneratingAi(false);
    }
  };

  const handleUpdateStatus = async (id, newStatus) => {
    try {
      const res = await fetch(`${API_BASE}/tenant/enquiries/${id}/status`, {
        method: "PATCH",
        headers: authHeaders,
        body: JSON.stringify({ status: newStatus }),
      }).then((r) => r.json());

      if (res.success) {
        setEnquiries((prev) =>
          prev.map((e) => (e._id === id ? { ...e, status: newStatus } : e)),
        );
        showToast("success", `Enquiry marked as ${newStatus}.`);
      }
    } catch {
      showToast("error", "Error updating enquiry status.");
    }
  };

  const handleAddFaq = async (e) => {
    e.preventDefault();
    if (!question.trim() || !answer.trim()) return;
    setSubmittingFaq(true);
    try {
      const res = await fetch(`${API_BASE}/tenant/faqs`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          question: question.trim(),
          answer: answer.trim(),
          keywords: keywords
            .split(",")
            .map((k) => k.trim())
            .filter(Boolean),
        }),
      }).then((r) => r.json());

      if (res.success) {
        setFaqs([res.data, ...faqs]);
        setQuestion("");
        setAnswer("");
        setKeywords("");
        setCurrentPage(1);
        showToast("success", "FAQ added to knowledge base successfully!");
      }
    } catch {
      showToast("error", "Error saving question.");
    } finally {
      setSubmittingFaq(false);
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
      const res = await fetch(`${API_BASE}/tenant/faqs/${editingFaq._id}`, {
        method: "PUT",
        headers: authHeaders,
        body: JSON.stringify({
          question: editQuestion.trim(),
          answer: editAnswer.trim(),
          keywords: editKeywords
            .split(",")
            .map((k) => k.trim())
            .filter(Boolean),
        }),
      }).then((r) => r.json());
      if (res.success) {
        setFaqs(faqs.map((f) => (f._id === editingFaq._id ? res.data : f)));
        setEditingFaq(null);
        showToast("success", "FAQ updated successfully!");
      }
    } finally {
      setIsUpdating(false);
    }
  };

  const handleToggleChip = async (faqId) => {
    const res = await fetch(`${API_BASE}/tenant/faqs/${faqId}/toggle-chip`, {
      method: "PATCH",
      headers: authHeaders,
    }).then((r) => r.json());
    if (res.success) {
      setFaqs(
        faqs.map((f) =>
          f._id === faqId ? { ...f, isDefaultChip: !f.isDefaultChip } : f,
        ),
      );
      showToast("success", "Default chip status updated.");
    }
  };

  const handleDeleteFaq = async (faqId) => {
    if (!window.confirm("Delete this question from knowledge base?")) return;
    await fetch(`${API_BASE}/tenant/faqs/${faqId}`, {
      method: "DELETE",
      headers: authHeaders,
    });
    setFaqs(faqs.filter((f) => f._id !== faqId));
    showToast("success", "FAQ deleted successfully.");
  };

  const handleSaveSettings = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch(`${API_BASE}/tenant/profile`, {
        method: "PUT",
        headers: authHeaders,
        body: JSON.stringify({
          adminEmail,
          branding,
          contactDetails,
          leadForm,
        }),
      }).then((r) => r.json());
      if (res.success && res.data) {
        setOrg(res.data);
        showToast("success", "Settings saved successfully!");
      }
    } finally {
      setSaving(false);
    }
  };

  const getOrderedEnquiryFields = (enq) => {
    const activeFormFields =
      leadForm?.fields?.length > 0 ? leadForm.fields : DEFAULT_LEAD_FORM.fields;
    const customObj = enq.customFields || {};
    const mapped = [];
    activeFormFields.forEach((field) => {
      const val =
        enq[field.name] ||
        customObj[field.label] ||
        customObj[field.name] ||
        "";
      if (String(val).trim()) {
        mapped.push({
          key: field.name || field.label,
          label: field.label,
          type: field.type,
          value: String(val).trim(),
        });
      }
    });
    return mapped;
  };

  const filteredFaqs = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return faqs;
    return faqs.filter(
      (f) =>
        f.question.toLowerCase().includes(q) ||
        f.answer.toLowerCase().includes(q) ||
        f.keywords?.some((k) => k.toLowerCase().includes(q)),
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

  const filteredEnquiries = useMemo(() => {
    const q = enquirySearch.toLowerCase().trim();
    if (!q) return enquiries;
    return enquiries.filter((e) =>
      [e.name, e.email, e.company, e.phone, e.serviceInterest, e.message]
        .filter(Boolean)
        .some((v) => v.toLowerCase().includes(q)),
    );
  }, [enquiries, enquirySearch]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-xs text-slate-500">
        <Loader2 className="animate-spin text-blue-600 mr-2" size={20} />
        Loading portal...
      </div>
    );
  }

  const scriptOrigin = API_BASE.replace("/api/v1", "");
  const embedCode = `<script src="${scriptOrigin}/widget.js" data-api-key="${org?.apiKey}" async></script>`;
  const hexColorValue = /^#[0-9a-fA-F]{6}$/.test(branding.themeColor || "")
    ? branding.themeColor
    : "#2563EB";

  return (
    <div className="min-h-screen overflow-x-hidden bg-slate-50 flex flex-col font-sans relative">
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

      <header className="bg-white border-b border-slate-200 sticky top-0 z-20">
        <div className="w-full max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-3 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="flex items-center gap-3">
            {branding.logoUrl ? (
              <img
                src={branding.logoUrl}
                alt="Logo"
                className="w-8 h-8 rounded-full border border-slate-200 object-cover"
                onError={(e) => {
                  e.currentTarget.style.display = "none";
                }}
              />
            ) : (
              <div
                className="w-8 h-8 rounded-xl flex items-center justify-center font-bold text-white"
                style={{ backgroundColor: hexColorValue }}
              >
                {org?.name?.charAt(0) || "O"}
              </div>
            )}
            <div>
              <h1 className="text-sm font-bold text-slate-900">
                {org?.name} Portal
              </h1>
              <p className="text-[11px] text-slate-400">Tenant Control Panel</p>
            </div>
          </div>

          <div className="flex items-center gap-1 overflow-x-auto whitespace-nowrap pb-1">
            <button
              onClick={() => setActiveTab("enquiry")}
              className={`min-h-10 px-3 py-1.5 rounded-lg text-xs font-semibold ${activeTab === "enquiry" ? "bg-blue-50 text-blue-600" : "text-slate-600 hover:bg-slate-100"}`}
            >
              Enquiries ({enquiries.length})
            </button>
            <button
              onClick={() => setActiveTab("faqs")}
              className={`min-h-10 px-3 py-1.5 rounded-lg text-xs font-semibold ${activeTab === "faqs" ? "bg-blue-50 text-blue-600" : "text-slate-600 hover:bg-slate-100"}`}
            >
              FAQ Training
            </button>
            <button
              onClick={() => setActiveTab("settings")}
              className={`min-h-10 px-3 py-1.5 rounded-lg text-xs font-semibold ${activeTab === "settings" ? "bg-blue-50 text-blue-600" : "text-slate-600 hover:bg-slate-100"}`}
            >
              Branding & Form
            </button>
            <button
              onClick={() => setActiveTab("script")}
              className={`min-h-10 px-3 py-1.5 rounded-lg text-xs font-semibold ${activeTab === "script" ? "bg-blue-50 text-blue-600" : "text-slate-600 hover:bg-slate-100"}`}
            >
              Embed Script
            </button>
            <button
              onClick={() => setShowPassModal(true)}
              className="min-h-10 px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-100 inline-flex items-center gap-1.5"
            >
              <Lock size={13} /> Password
            </button>
            <button
              onClick={handleLogout}
              className="min-h-10 min-w-10 p-2 text-slate-400 hover:text-rose-600 rounded-lg"
            >
              <LogOut size={16} />
            </button>
          </div>
        </div>
      </header>

      <main className="w-full max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-6 flex-1">
        {activeTab === "enquiry" && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-sm font-bold text-slate-900">
                {leadForm?.formTitle || "Customer Enquiries"} (
                {filteredEnquiries.length})
              </h2>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  placeholder="Search leads..."
                  value={enquirySearch}
                  onChange={(e) => setEnquirySearch(e.target.value)}
                  className="text-xs bg-white border border-slate-200 rounded-xl px-3 py-2"
                />
                <button
                  onClick={() =>
                    exportEnquiriesToExcel(
                      { ...org, leadForm },
                      filteredEnquiries,
                      showToast,
                    )
                  }
                  disabled={filteredEnquiries.length === 0}
                  className="inline-flex items-center gap-1.5 px-3 py-2 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-xl text-xs font-semibold"
                >
                  <FileSpreadsheet size={15} /> Export Excel
                </button>
                <button
                  onClick={loadEnquiries}
                  className="p-2 bg-white border border-slate-200 rounded-xl"
                >
                  <RefreshCw
                    size={14}
                    className={loadingEnquiries ? "animate-spin" : ""}
                  />
                </button>
              </div>
            </div>

            {filteredEnquiries.map((enq) => (
              <div
                key={enq._id}
                className="bg-white border border-slate-200 rounded-2xl p-4 space-y-2"
              >
                <div className="flex items-center justify-between">
                  <span className="font-bold text-sm text-slate-900">
                    {enq.name}
                  </span>
                  <span className="text-[11px] text-slate-400 flex items-center gap-1">
                    <Calendar size={12} />{" "}
                    {new Date(enq.createdAt).toLocaleString("en-GB")}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {getOrderedEnquiryFields(enq).map((f) => (
                    <div
                      key={f.key}
                      className="bg-slate-50 rounded-xl px-3 py-2"
                    >
                      <p className="text-[10px] font-semibold text-slate-400">
                        {f.label}
                      </p>
                      <p className="text-xs text-slate-800">{f.value}</p>
                    </div>
                  ))}
                </div>
                <div className="flex justify-end">
                  <select
                    value={(enq.status || "NEW").toUpperCase()}
                    onChange={(e) =>
                      handleUpdateStatus(enq._id, e.target.value)
                    }
                    className="text-xs border border-slate-200 rounded-lg px-2 py-1"
                  >
                    <option value="NEW">NEW</option>
                    <option value="CONTACTED">CONTACTED</option>
                    <option value="RESOLVED">RESOLVED</option>
                    <option value="CLOSED">CLOSED</option>
                  </select>
                </div>
              </div>
            ))}
          </div>
        )}

        {activeTab === "faqs" && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-5 shadow-xs">
              <div className="flex items-center justify-between gap-2 mb-3">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">
                    Train New FAQ
                  </h2>
                  <p className="text-xs text-slate-500">
                    Manual Q&A with plan-based AI drafting.
                  </p>
                </div>
                <span className="text-[10px] font-bold px-2.5 py-1 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
                  AI: {aiUsage.used ?? 0}/{aiUsage.limit ?? 5}
                </span>
              </div>

              <form onSubmit={handleAddFaq} className="space-y-3.5">
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="text-[11px] font-semibold text-slate-600">
                      Customer Question
                    </label>
                    <button
                      type="button"
                      onClick={handleGenerateAiAnswer}
                      disabled={generatingAi || aiRemaining <= 0}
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
                    placeholder="e.g. What are your business hours?"
                    value={question}
                    onChange={(e) => setQuestion(e.target.value)}
                    className="w-full text-xs border border-slate-200 rounded-xl p-2.5 outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-slate-600 block mb-1">
                    Answer
                  </label>
                  <textarea
                    required
                    rows={4}
                    placeholder="Write your answer or click AI Answer..."
                    value={answer}
                    onChange={(e) => setAnswer(e.target.value)}
                    className="w-full text-xs border border-slate-200 rounded-xl p-2.5 outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-slate-600 block mb-1">
                    Tags (comma-separated)
                  </label>
                  <input
                    type="text"
                    placeholder="hours, timing, schedule"
                    value={keywords}
                    onChange={(e) => setKeywords(e.target.value)}
                    className="w-full text-xs border border-slate-200 rounded-xl p-2.5 outline-none focus:border-blue-500"
                  />
                </div>
                <button
                  type="submit"
                  disabled={submittingFaq}
                  className="w-full bg-slate-900 text-white font-semibold text-xs py-2.5 rounded-xl flex items-center justify-center gap-1.5"
                >
                  {submittingFaq ? (
                    <Loader2 size={13} className="animate-spin" />
                  ) : (
                    <Plus size={14} />
                  )}
                  <span>{submittingFaq ? "Saving..." : "Save Question"}</span>
                </button>
              </form>
            </div>

            <div className="lg:col-span-7 space-y-3">
              <div className="bg-white border border-slate-200 rounded-2xl p-2.5 flex items-center gap-2">
                <Search size={16} className="text-slate-400 ml-1.5" />
                <input
                  type="text"
                  placeholder="Search questions, answers, or tags..."
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="w-full text-xs outline-none bg-transparent"
                />
              </div>

              {paginatedFaqs.map((item) => (
                <div
                  key={item._id}
                  className="bg-white border border-slate-200 rounded-2xl p-4 flex items-start justify-between gap-3"
                >
                  <div className="space-y-1 flex-1">
                    <p className="text-xs font-bold text-slate-900">
                      Q: {item.question}
                    </p>
                    <p className="text-xs text-slate-600">A: {item.answer}</p>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => handleToggleChip(item._id)}
                      className={`p-1.5 rounded-lg ${item.isDefaultChip ? "text-amber-500 bg-amber-50" : "text-slate-300"}`}
                    >
                      <Star
                        size={15}
                        fill={item.isDefaultChip ? "currentColor" : "none"}
                      />
                    </button>
                    <button
                      onClick={() => handleOpenEdit(item)}
                      className="p-1.5 text-slate-400 hover:text-blue-600 rounded-lg"
                    >
                      <Pencil size={15} />
                    </button>
                    <button
                      onClick={() => handleDeleteFaq(item._id)}
                      className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>
              ))}

              {totalPages > 1 && (
                <div className="bg-white border border-slate-200 rounded-2xl px-4 py-2.5 flex items-center justify-between text-xs">
                  <span>
                    Page {currentPage} of {totalPages}
                  </span>
                  <div className="flex gap-1">
                    <button
                      disabled={currentPage === 1}
                      onClick={() => setCurrentPage((p) => Math.max(p - 1, 1))}
                      className="p-1.5 border rounded-lg disabled:opacity-30"
                    >
                      <ChevronLeft size={15} />
                    </button>
                    <button
                      disabled={currentPage === totalPages}
                      onClick={() =>
                        setCurrentPage((p) => Math.min(p + 1, totalPages))
                      }
                      className="p-1.5 border rounded-lg disabled:opacity-30"
                    >
                      <ChevronRight size={15} />
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === "settings" && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            <form
              onSubmit={handleSaveSettings}
              className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-6 shadow-xs space-y-5"
            >
              <div className="space-y-4">
                <h2 className="text-sm font-bold text-slate-900 pb-2 border-b border-slate-100">
                  Theme & Identity Settings
                </h2>

                <div>
                  <label className="text-xs font-semibold text-slate-600">
                    Admin Notification Email
                  </label>
                  <input
                    type="email"
                    required
                    value={adminEmail}
                    onChange={(e) => setAdminEmail(e.target.value)}
                    className="w-full text-xs border border-slate-200 rounded-xl p-2.5 mt-1 outline-none focus:border-blue-500"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                  <div>
                    <label className="text-xs font-semibold text-slate-600">
                      Bot Name
                    </label>
                    <input
                      type="text"
                      value={branding.botName}
                      onChange={(e) =>
                        setBranding({ ...branding, botName: e.target.value })
                      }
                      className="w-full text-xs border border-slate-200 rounded-xl p-2.5 mt-1 outline-none focus:border-blue-500"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-slate-600">
                      Theme Color
                    </label>
                    <div className="flex items-center gap-2 mt-1">
                      <input
                        type="color"
                        aria-label="Theme color picker"
                        value={hexColorValue}
                        onChange={(e) =>
                          setBranding({
                            ...branding,
                            themeColor: e.target.value,
                          })
                        }
                        className="w-9 h-9 p-0.5 border border-slate-200 rounded-lg cursor-pointer bg-white shrink-0"
                      />
                      <input
                        type="text"
                        value={branding.themeColor}
                        onChange={(e) =>
                          setBranding({
                            ...branding,
                            themeColor: e.target.value,
                          })
                        }
                        className="w-full text-xs border border-slate-200 rounded-xl p-2.5 outline-none focus:border-blue-500"
                      />
                    </div>
                  </div>
                </div>

                <div>
                  <label className="text-xs font-semibold text-slate-600">
                    Logo Image URL
                  </label>
                  <input
                    type="url"
                    placeholder="https://yourdomain.com/logo.png"
                    value={branding.logoUrl}
                    onChange={(e) =>
                      setBranding({ ...branding, logoUrl: e.target.value })
                    }
                    className="w-full text-xs border border-slate-200 rounded-xl p-2.5 mt-1 outline-none focus:border-blue-500"
                  />
                </div>

                <div>
                  <label className="text-xs font-semibold text-slate-600">
                    Welcome Message
                  </label>
                  <input
                    type="text"
                    value={branding.welcomeMessage}
                    onChange={(e) =>
                      setBranding({
                        ...branding,
                        welcomeMessage: e.target.value,
                      })
                    }
                    className="w-full text-xs border border-slate-200 rounded-xl p-2.5 mt-1 outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-4 space-y-3.5">
                <div>
                  <h3 className="text-xs font-bold text-slate-800">
                    Organisation Contact Details (for Chatbot)
                  </h3>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Shown when visitors click &ldquo;Contact Us&rdquo; in your
                    AI chatbot widget.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-[11px] font-semibold text-slate-600 block mb-1">
                      Phone Number (Clickable Call)
                    </label>
                    <input
                      type="text"
                      placeholder="+91 96 5050 3679"
                      value={contactDetails.phone}
                      onChange={(e) => updateContact("phone", e.target.value)}
                      className="w-full text-xs border border-slate-200 rounded-lg p-2 outline-none bg-white focus:border-blue-500"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-slate-600 block mb-1">
                      Public Contact Email (Clickable Email)
                    </label>
                    <input
                      type="email"
                      placeholder="enquiry@company.com"
                      value={contactDetails.email}
                      onChange={(e) => updateContact("email", e.target.value)}
                      className="w-full text-xs border border-slate-200 rounded-lg p-2 outline-none bg-white focus:border-blue-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-[11px] font-semibold text-slate-600 block mb-1">
                    Company Office Address
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. 123 Tech Park, Okhla Phase 3, New Delhi, India"
                    value={contactDetails.address}
                    onChange={(e) => updateContact("address", e.target.value)}
                    className="w-full text-xs border border-slate-200 rounded-lg p-2 outline-none bg-white focus:border-blue-500"
                  />
                </div>

                <div>
                  <label className="text-[11px] font-semibold text-slate-600 block mb-1">
                    Google Maps URL
                  </label>
                  <input
                    type="url"
                    placeholder="https://maps.google.com/?q=..."
                    value={contactDetails.mapUrl}
                    onChange={(e) => updateContact("mapUrl", e.target.value)}
                    className="w-full text-xs border border-slate-200 rounded-lg p-2 outline-none bg-white focus:border-blue-500"
                  />
                </div>
              </div>

              <LeadFormBuilder leadForm={leadForm} onChange={setLeadForm} />

              <button
                type="submit"
                disabled={saving}
                className="w-full bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs py-2.5 rounded-xl flex items-center justify-center gap-1.5"
              >
                {saving ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <Check size={14} />
                )}{" "}
                Save Settings
              </button>
            </form>

            <div className="lg:col-span-5 flex flex-col items-center">
              <p className="text-[11px] font-bold text-slate-400 uppercase tracking-widest mb-3">
                Live Widget Preview
              </p>
              <WidgetPreview branding={branding} />
            </div>
          </div>
        )}

        {activeTab === "script" && (
          <div className="bg-white border border-slate-200 rounded-2xl p-6 max-w-2xl mx-auto space-y-4">
            <pre className="bg-slate-900 text-slate-100 p-4 rounded-xl text-xs overflow-x-auto">
              {embedCode}
            </pre>
            <button
              onClick={() => {
                navigator.clipboard.writeText(embedCode);
                showToast("success", "Copied!");
              }}
              className="px-4 py-2 bg-blue-600 text-white rounded-xl text-xs font-semibold"
            >
              Copy Script
            </button>
          </div>
        )}
      </main>

      {editingFaq && (
        <div className="fixed inset-0 bg-slate-900/60 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl w-full max-w-xl p-6 space-y-4">
            <div className="flex justify-between items-center">
              <h3 className="text-sm font-bold">Edit Q&A</h3>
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
                className="w-full text-xs border border-slate-200 rounded-xl p-2.5"
              />
              <textarea
                required
                rows={5}
                value={editAnswer}
                onChange={(e) => setEditAnswer(e.target.value)}
                className="w-full text-xs border border-slate-200 rounded-xl p-2.5"
              />
              <input
                type="text"
                value={editKeywords}
                onChange={(e) => setEditKeywords(e.target.value)}
                className="w-full text-xs border border-slate-200 rounded-xl p-2.5"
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
                  className="px-5 py-2 bg-blue-600 text-white rounded-xl text-xs font-semibold"
                >
                  Save Changes
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showPassModal && (
        <ChangePasswordModal
          isTenant={true}
          onClose={() => setShowPassModal(false)}
        />
      )}
    </div>
  );
}
