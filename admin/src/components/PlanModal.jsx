import React, { useState, useEffect } from "react";
import { X, ShieldCheck, Globe, Calendar, Loader2 } from "lucide-react";

const PLAN_OPTIONS = [
  {
    id: "TRIAL",
    name: "Free Trial",
    priceLabel: "₹0 / 7 Days",
    maxDomains: 1,
    aiDrafts: 5,
    description: "7-day evaluation on 1 domain",
  },
  {
    id: "STARTER",
    name: "Starter",
    priceLabel: "₹999 / mo",
    maxDomains: 1,
    aiDrafts: 10,
    description: "Single website, manual FAQs & custom lead form",
  },
  {
    id: "GROWTH",
    name: "Growth",
    priceLabel: "₹1,999 / mo",
    maxDomains: 3,
    aiDrafts: 20,
    description: "Up to 3 websites + WhatsApp handoff & gap tracker",
  },
  {
    id: "PRO",
    name: "Pro Enterprise",
    priceLabel: "₹3,999 / mo",
    maxDomains: 10,
    aiDrafts: 50,
    description: "Up to 10 websites / multi-branch deployment",
  },
];

const BILLING_CYCLES = [
  { id: "monthly", label: "Monthly (30 Days — 10 AI drafts)" },
  { id: "quarterly", label: "Quarterly (90 Days — 20 AI drafts)" },
  { id: "half-yearly", label: "Half-Yearly (180 Days — 30 AI drafts)" },
  { id: "annual", label: "Annual (365 Days — 50 AI drafts)" },
];

export default function PlanModal({
  isOpen,
  onClose,
  organization,
  onSavePlan,
}) {
  const [selectedPlan, setSelectedPlan] = useState("TRIAL");
  const [billingCycle, setBillingCycle] = useState("monthly");
  const [isActive, setIsActive] = useState(true);
  const [customDate, setCustomDate] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!organization) return;
    const rawPlan = String(
      organization.subscription?.plan || "TRIAL",
    ).toUpperCase();
    setSelectedPlan(
      PLAN_OPTIONS.some((p) => p.id === rawPlan) ? rawPlan : "TRIAL",
    );
    setBillingCycle(
      organization.subscription?.billingCycle &&
        organization.subscription.billingCycle !== "trial"
        ? organization.subscription.billingCycle
        : "monthly",
    );
    setIsActive(organization.subscription?.isActive ?? true);
    setCustomDate("");
    setError("");
  }, [organization]);

  if (!isOpen || !organization) return null;

  const activeTier =
    PLAN_OPTIONS.find((p) => p.id === selectedPlan) || PLAN_OPTIONS[0];

  const domainList = Array.isArray(organization.allowedDomains)
    ? organization.allowedDomains
    : [];
  const uniqueSitesCount = new Set(
    domainList.map((d) =>
      String(d)
        .toLowerCase()
        .trim()
        .replace(/^www\./, ""),
    ),
  ).size;

  const exceedsQuota = uniqueSitesCount > activeTier.maxDomains;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (exceedsQuota) {
      setError(
        `This organisation has ${uniqueSitesCount} domain(s), but ${activeTier.name} allows ${activeTier.maxDomains}.`,
      );
      return;
    }

    setSaving(true);
    setError("");
    try {
      await onSavePlan(organization._id, {
        plan: selectedPlan,
        billingCycle: selectedPlan === "TRIAL" ? "trial" : billingCycle,
        isActive,
        customExpiresAt: customDate || undefined,
      });
      onClose();
    } catch (err) {
      setError(
        err?.response?.data?.message ||
          err?.message ||
          "Failed to update subscription plan.",
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
      <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-lg shadow-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <ShieldCheck size={16} className="text-blue-600" />
              <span>Manage Subscription — {organization.name}</span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Current expiry:{" "}
              {organization.subscription?.expiresAt
                ? new Date(
                    organization.subscription.expiresAt,
                  ).toLocaleDateString("en-GB")
                : "Not set"}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg"
          >
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {PLAN_OPTIONS.map((tier) => {
              const isSelected = selectedPlan === tier.id;
              return (
                <button
                  key={tier.id}
                  type="button"
                  onClick={() => setSelectedPlan(tier.id)}
                  className={`text-left p-3 rounded-xl border transition ${
                    isSelected
                      ? "border-blue-600 bg-blue-50/50 ring-1 ring-blue-600"
                      : "border-slate-200 hover:border-slate-300 bg-white"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-900">
                      {tier.name}
                    </span>
                    <span className="text-[11px] font-semibold text-blue-600">
                      {tier.priceLabel}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1">
                    {tier.description}
                  </p>
                  <p className="text-[10px] font-semibold text-slate-600 mt-1.5 flex items-center gap-1">
                    <Globe size={11} className="text-slate-400" />
                    <span>Up to {tier.maxDomains} domain(s)</span>
                  </p>
                </button>
              );
            })}
          </div>

          <div
            className={`text-xs px-3 py-2 rounded-lg border flex items-center justify-between ${
              exceedsQuota
                ? "bg-rose-50 border-rose-200 text-rose-700"
                : "bg-slate-50 border-slate-200 text-slate-600"
            }`}
          >
            <span>Allowed Domains Used:</span>
            <span className="font-bold">
              {uniqueSitesCount} / {activeTier.maxDomains} site(s)
            </span>
          </div>

          {selectedPlan !== "TRIAL" && (
            <div>
              <label className="text-xs font-semibold text-slate-700 block mb-1">
                Billing Duration
              </label>
              <select
                value={billingCycle}
                onChange={(e) => setBillingCycle(e.target.value)}
                className="w-full text-xs border border-slate-200 rounded-lg p-2.5 bg-white outline-none focus:border-blue-500"
              >
                {BILLING_CYCLES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="text-xs font-semibold text-slate-700 flex items-center gap-1 mb-1">
              <Calendar size={12} className="text-slate-400" />
              <span>Custom Expiry Date (Optional override)</span>
            </label>
            <input
              type="date"
              value={customDate}
              onChange={(e) => setCustomDate(e.target.value)}
              className="w-full text-xs border border-slate-200 rounded-lg p-2 outline-none focus:border-blue-500"
            />
          </div>

          <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
              className="rounded border-slate-300 text-blue-600"
            />
            <span>Activate chatbot immediately</span>
          </label>

          {error && (
            <div className="text-xs text-rose-600 bg-rose-50 border border-rose-200 rounded-lg p-2.5">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || exceedsQuota}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-lg disabled:opacity-50"
            >
              {saving && <Loader2 size={13} className="animate-spin" />}
              <span>Save Subscription</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
