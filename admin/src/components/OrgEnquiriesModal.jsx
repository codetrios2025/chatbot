import React, { useState, useEffect, useMemo } from "react";
import {
  X,
  Search,
  Loader2,
  MessageSquare,
  Calendar,
  RefreshCw,
  FileSpreadsheet,
} from "lucide-react";
import { DEFAULT_LEAD_FORM } from "./LeadFormBuilder";
import { exportEnquiriesToExcel } from "../utils/exportEnquiriesExcel";

export default function OrgEnquiriesModal({ org, onClose, showToast }) {
  const [enquiries, setEnquiries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");

  const API_BASE =
    (typeof import.meta !== "undefined" && import.meta.env?.VITE_API_URL) ||
    "http://localhost:5000/api/v1";
  const token = localStorage.getItem("adminToken");

  const fetchOrgEnquiries = async () => {
    try {
      setLoading(true);
      const res = await fetch(
        `${API_BASE}/admin/organizations/${org._id}/enquiries`,
        {
          headers: { Authorization: `Bearer ${token}` },
        },
      );
      const data = await res.json();
      if (data.success) {
        setEnquiries(data.data || []);
      } else if (showToast) {
        showToast("error", data.message || "Failed to load enquiries.");
      }
    } catch {
      if (showToast) showToast("error", "Network error loading enquiries.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (org?._id) fetchOrgEnquiries();
  }, [org?._id]);

  const getOrderedEnquiryFields = (enq) => {
    const activeFormFields =
      org?.leadForm?.fields && org.leadForm.fields.length > 0
        ? org.leadForm.fields
        : DEFAULT_LEAD_FORM.fields;

    const customObj =
      enq.customFields && typeof enq.customFields === "object"
        ? enq.customFields
        : {};

    const usedStandardKeys = new Set();
    const usedCustomKeys = new Set();
    const mapped = [];

    activeFormFields.forEach((field) => {
      let val = "";
      if (
        [
          "name",
          "email",
          "phone",
          "company",
          "serviceInterest",
          "message",
        ].includes(field.name)
      ) {
        val = enq[field.name] || "";
        if (val) usedStandardKeys.add(field.name);
      }

      if (!val && customObj[field.label] !== undefined) {
        val = customObj[field.label];
        usedCustomKeys.add(field.label);
      } else if (!val && customObj[field.name] !== undefined) {
        val = customObj[field.name];
        usedCustomKeys.add(field.name);
      }

      if (val && String(val).trim() !== "") {
        mapped.push({
          key: field.name || field.label,
          label: field.label,
          type: field.type,
          value: String(val).trim(),
        });
      }
    });

    const legacyLabels = {
      name: "Full Name",
      email: "Email",
      phone: "Phone",
      company: "Company / Organisation",
      serviceInterest: "Service Interest",
      message: "Message / Requirements",
    };

    Object.entries(legacyLabels).forEach(([stdKey, fallbackLabel]) => {
      if (!usedStandardKeys.has(stdKey) && enq[stdKey]) {
        const val = String(enq[stdKey]).trim();
        if (val) {
          mapped.push({
            key: stdKey,
            label: fallbackLabel,
            type:
              stdKey === "email"
                ? "email"
                : stdKey === "phone"
                  ? "tel"
                  : stdKey === "message"
                    ? "textarea"
                    : "text",
            value: val,
          });
        }
      }
    });

    Object.entries(customObj).forEach(([k, v]) => {
      if (!usedCustomKeys.has(k) && v && String(v).trim() !== "") {
        mapped.push({
          key: k,
          label: k,
          type: "text",
          value: String(v).trim(),
        });
      }
    });

    return mapped;
  };

  const filteredEnquiries = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return enquiries;

    return enquiries.filter((e) => {
      const customVals = e.customFields
        ? Object.values(e.customFields).join(" ").toLowerCase()
        : "";
      return (
        e.name?.toLowerCase().includes(q) ||
        e.email?.toLowerCase().includes(q) ||
        e.company?.toLowerCase().includes(q) ||
        e.phone?.includes(q) ||
        e.serviceInterest?.toLowerCase().includes(q) ||
        e.message?.toLowerCase().includes(q) ||
        customVals.includes(q)
      );
    });
  }, [enquiries, searchQuery]);

  return (
    <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 z-50">
      <div className="bg-white rounded-2xl max-w-4xl w-full max-h-[90vh] flex flex-col shadow-2xl overflow-hidden">
        {/* Modal Header */}
        <div className="px-5 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3 bg-slate-50/60">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              {org.name} — Customer Enquiries ({filteredEnquiries.length})
            </h2>
            <p className="text-xs text-slate-500">
              Form Type:{" "}
              <strong>
                {org.leadForm?.formTitle || "Request a Project Quote"}
              </strong>
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() =>
                exportEnquiriesToExcel(org, filteredEnquiries, showToast)
              }
              disabled={filteredEnquiries.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-xl text-xs font-semibold transition disabled:opacity-40"
            >
              <FileSpreadsheet size={14} />
              <span>Export Excel</span>
            </button>

            <button
              onClick={fetchOrgEnquiries}
              className="p-2 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 text-slate-600 transition"
              title="Refresh"
            >
              <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
            </button>

            <button
              onClick={onClose}
              className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Search Bar */}
        <div className="px-5 py-3 border-b border-slate-100 bg-white">
          <div className="relative">
            <Search
              size={15}
              className="absolute left-3 top-2.5 text-slate-400"
            />
            <input
              type="text"
              placeholder="Search leads by name, phone, class, service, or message..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full text-xs bg-slate-50 border border-slate-200 rounded-xl pl-9 pr-3 py-2 outline-none focus:bg-white focus:border-blue-500"
            />
          </div>
        </div>

        {/* Read-Only Enquiries Body */}
        <div className="p-5 overflow-y-auto flex-1 space-y-3 bg-slate-50/40">
          {loading ? (
            <div className="py-12 text-center text-xs text-slate-400 flex items-center justify-center gap-2">
              <Loader2 size={18} className="animate-spin text-blue-600" />
              <span>Fetching organisation leads...</span>
            </div>
          ) : filteredEnquiries.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-xs text-slate-400">
              <MessageSquare
                size={30}
                className="mx-auto mb-2 text-slate-300"
              />
              <p className="font-semibold text-slate-700">No enquiries found</p>
              <p className="mt-1">
                Leads submitted through {org.name}'s chatbot widget will appear
                here.
              </p>
            </div>
          ) : (
            filteredEnquiries.map((enq) => {
              const orderedFields = getOrderedEnquiryFields(enq);
              const primaryField = orderedFields[0];
              const detailFields = orderedFields.filter(
                (f, i) => i !== 0 && f.type !== "textarea",
              );
              const longTextFields = orderedFields.filter(
                (f) => f.type === "textarea",
              );

              return (
                <div
                  key={enq._id}
                  className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-sm text-slate-900">
                        {primaryField ? primaryField.value : enq.name}
                      </span>
                      {primaryField && primaryField.label !== "Full Name" && (
                        <span className="text-[10px] font-medium text-slate-600 bg-slate-100 px-2 py-0.5 rounded-md">
                          {primaryField.label}
                        </span>
                      )}
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-md uppercase ${
                          enq.status?.toUpperCase() === "RESOLVED"
                            ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                            : enq.status?.toUpperCase() === "CONTACTED"
                              ? "bg-purple-50 text-purple-700 border border-purple-200"
                              : enq.status?.toUpperCase() === "CLOSED"
                                ? "bg-slate-100 text-slate-600 border border-slate-200"
                                : "bg-amber-50 text-amber-700 border border-amber-200"
                        }`}
                      >
                        {enq.status || "NEW"}
                      </span>
                    </div>

                    <span className="text-[11px] text-slate-400 flex items-center gap-1">
                      <Calendar size={12} />
                      {new Date(enq.createdAt).toLocaleString("en-GB")}
                    </span>
                  </div>

                  {detailFields.length > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                      {detailFields.map((item) => (
                        <div
                          key={item.key}
                          className="bg-slate-50 border border-slate-100 rounded-xl px-3 py-2"
                        >
                          <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                            {item.label}
                          </p>
                          {item.type === "email" ? (
                            <a
                              href={`mailto:${item.value}`}
                              className="text-xs font-medium text-blue-600 hover:underline break-all"
                            >
                              {item.value}
                            </a>
                          ) : item.type === "tel" ? (
                            <a
                              href={`tel:${item.value}`}
                              className="text-xs font-medium text-slate-800 hover:text-blue-600"
                            >
                              {item.value}
                            </a>
                          ) : (
                            <p className="text-xs font-medium text-slate-800 break-words">
                              {item.value}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {longTextFields.map((item) => (
                    <div
                      key={item.key}
                      className="bg-slate-50 border border-slate-100 rounded-xl p-3 space-y-1"
                    >
                      <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                        {item.label}
                      </p>
                      <p className="text-xs text-slate-700 whitespace-pre-wrap break-words leading-relaxed">
                        {item.value}
                      </p>
                    </div>
                  ))}

                  <div className="pt-1 text-[11px] text-slate-400">
                    <span>ID: {enq._id}</span>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
