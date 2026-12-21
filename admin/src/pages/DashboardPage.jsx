import React, { useState } from "react";
import {
  Building2,
  CheckCircle2,
  AlertTriangle,
  AlertCircle,
  X,
} from "lucide-react";
import { useOrganizations } from "../hooks/useOrganizations";
import Navbar from "../components/Navbar";
import StatsCard from "../components/StatsCard";
import OrgTable from "../components/OrgTable";
import CreateOrgModal from "../components/CreateOrgModal";
import EditOrgModal from "../components/EditOrgModal";
import EmbedCodeModal from "../components/EmbedCodeModal";
import PaymentModal from "../components/PaymentModal";
import PlanModal from "../components/PlanModal";
import OrgEnquiriesModal from "../components/OrgEnquiriesModal";

export default function DashboardPage() {
  const {
    organizations,
    loading,
    error,
    toggleStatus,
    addOrganization,
    updateOrgInState,
    reload,
  } = useOrganizations();

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [editingOrg, setEditingOrg] = useState(null);
  const [paymentOrg, setPaymentOrg] = useState(null);
  const [planOrg, setPlanOrg] = useState(null);
  const [enquiriesOrg, setEnquiriesOrg] = useState(null);
  const [embedModalSnippet, setEmbedModalSnippet] = useState(null);
  const [toast, setToast] = useState(null);

  const showToast = (type, message) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 3500);
  };

  const activeCount = organizations.filter(
    (o) => o.subscription?.isActive,
  ).length;
  const inactiveCount = organizations.length - activeCount;

  const handleCreated = (newOrg, snippet) => {
    addOrganization(newOrg);
    setShowCreateModal(false);
    setEmbedModalSnippet(snippet);
    showToast(
      "success",
      `${newOrg.name || "Organisation"} created successfully!`,
    );
  };

  const handleUpdated = (updatedOrg) => {
    if (updateOrgInState) updateOrgInState(updatedOrg);
    setEditingOrg(null);
    reload();
    showToast(
      "success",
      `${updatedOrg.name || "Organisation"} details updated!`,
    );
  };

  const handleToggleStatus = async (orgId, currentStatus) => {
    try {
      await toggleStatus(orgId, currentStatus);
      showToast(
        "success",
        `Organisation chatbot ${currentStatus ? "deactivated" : "activated"} successfully.`,
      );
    } catch (err) {
      showToast("error", err.message || "Failed to toggle status.");
    }
  };

  const handleSavePlan = async (orgId, payload) => {
    const token = localStorage.getItem("adminToken");
    const API_BASE =
      (typeof import.meta !== "undefined" && import.meta.env?.VITE_API_URL) ||
      "http://localhost:5000/api/v1";
    const res = await fetch(`${API_BASE}/admin/organizations/${orgId}/plan`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.message || "Failed to update subscription plan.");
    }
    reload();
    showToast("success", data.message || "Subscription plan updated!");
  };

  const handleOpenSnippet = (org) => {
    const origin = window.location.origin
      .replace(":5174", ":5000")
      .replace(":5173", ":5000")
      .replace(":3000", ":5000");
    setEmbedModalSnippet(
      `<script src="${origin}/widget.js" data-api-key="${org.apiKey}" async></script>`,
    );
  };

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

      <Navbar onOpenCreate={() => setShowCreateModal(true)} />

      <main className="w-full max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-6 space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <StatsCard
            label="Total Tenants"
            value={organizations.length}
            subtext="Active & inactive"
            icon={Building2}
            color="blue"
          />
          <StatsCard
            label="Active Chatbots"
            value={activeCount}
            subtext="Serving end visitors"
            icon={CheckCircle2}
            color="emerald"
          />
          <StatsCard
            label="Deactivated"
            value={inactiveCount}
            subtext="Subscription past due"
            icon={AlertTriangle}
            color="amber"
          />
        </div>

        {error && (
          <div className="bg-rose-50 border border-rose-200 text-rose-700 text-xs p-3.5 rounded-xl">
            <strong>Connection Warning:</strong> {error}
          </div>
        )}

        {loading ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center text-slate-400 text-sm">
            Fetching organizations...
          </div>
        ) : (
          <OrgTable
            organizations={organizations}
            onToggleStatus={handleToggleStatus}
            onGetCode={handleOpenSnippet}
            onEditOrg={(org) => setEditingOrg(org)}
            onOpenPlan={(org) => setPlanOrg(org)}
            onOpenPayment={(org) => setPaymentOrg(org)}
            onSavePlan={handleSavePlan}
            onOpenEnquiries={(org) => setEnquiriesOrg(org)}
            onReload={reload}
            showToast={showToast}
          />
        )}
      </main>

      {showCreateModal && (
        <CreateOrgModal
          onClose={() => setShowCreateModal(false)}
          onCreated={handleCreated}
        />
      )}
      {editingOrg && (
        <EditOrgModal
          org={editingOrg}
          onClose={() => setEditingOrg(null)}
          onUpdated={handleUpdated}
        />
      )}
      {planOrg && (
        <PlanModal
          isOpen={Boolean(planOrg)}
          onClose={() => setPlanOrg(null)}
          organization={planOrg}
          onSavePlan={handleSavePlan}
        />
      )}
      {paymentOrg && (
        <PaymentModal
          org={paymentOrg}
          onClose={() => setPaymentOrg(null)}
          onPaymentSuccess={() => {
            reload();
            showToast("success", "Subscription renewed successfully!");
          }}
        />
      )}
      {enquiriesOrg && (
        <OrgEnquiriesModal
          org={enquiriesOrg}
          onClose={() => setEnquiriesOrg(null)}
          showToast={showToast}
        />
      )}
      {embedModalSnippet && (
        <EmbedCodeModal
          snippet={embedModalSnippet}
          onClose={() => setEmbedModalSnippet(null)}
          onCopied={() => showToast("success", "Script copied to clipboard!")}
        />
      )}
    </div>
  );
}
