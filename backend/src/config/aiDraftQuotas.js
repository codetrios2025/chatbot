const AI_DRAFT_QUOTAS = {
  trial: 5,
  monthly: 10,
  quarterly: 20,
  "half-yearly": 30,
  annual: 50,
};

function normalizeBillingCycle(subscription = {}) {
  const plan = String(subscription?.plan || "")
    .toLowerCase()
    .trim();
  const cycle = String(subscription?.billingCycle || "")
    .toLowerCase()
    .trim();

  if (plan === "trial" || cycle === "trial") return "trial";
  if (["annual", "yearly", "365"].includes(cycle)) return "annual";
  if (["half-yearly", "half_yearly", "semi-annual", "180"].includes(cycle)) {
    return "half-yearly";
  }
  if (["quarterly", "90"].includes(cycle)) return "quarterly";
  if (["monthly", "30"].includes(cycle)) return "monthly";

  const days = Number(subscription?.durationDays || 0);
  if (days >= 360) return "annual";
  if (days >= 175) return "half-yearly";
  if (days >= 85) return "quarterly";
  if (days >= 25) return "monthly";
  return "trial";
}

function getAiDraftLimit(subscription = {}) {
  const cycle = normalizeBillingCycle(subscription);
  return AI_DRAFT_QUOTAS[cycle] ?? 5;
}

module.exports = {
  AI_DRAFT_QUOTAS,
  normalizeBillingCycle,
  getAiDraftLimit,
};
