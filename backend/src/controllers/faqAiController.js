const mongoose = require("mongoose");
const { GoogleGenerativeAI } = require("@google/generative-ai");
const Organization = require("../models/Organization");
const FAQ = require("../models/FAQ");
const {
  normalizeBillingCycle,
  getAiDraftLimit,
} = require("../config/aiDraftQuotas");

const MODEL_CANDIDATES = [
  process.env.GEMINI_FAQ_MODEL,
  process.env.GEMINI_MODEL,
  "gemini-3.6-flash",
  "gemini-3.8-flash",
  "gemini-3.1-flash-lite",
].filter(Boolean);

async function generateDraftWithGeminiold(
  orgName,
  question,
  existingFaqs = [],
) {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error("GEMINI_API_KEY is not configured.");
  }

  const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
  const model = genAI.getGenerativeModel({ model: "gemini-2.5-flash" });

  const context = existingFaqs
    .slice(0, 8)
    .map((f) => `Q: ${f.question}\nA: ${f.answer}`)
    .join("\n\n");

  const prompt = `You are drafting a concise, accurate FAQ response for "${orgName}".
Write a clear, helpful answer (2-4 sentences) for the question below.
Do not invent specific pricing, legal promises, or phone numbers not supported by the existing FAQs; if specifics are unknown, leave a clear placeholder like [confirm with team].
Also return 3-5 short comma-separated tags.

Existing FAQs for tone/context:
${context || "None"}

Question: ${question}

Respond strictly as JSON:
{"answer":"...","tags":["tag1","tag2"]}`;

  const result = await model.generateContent(prompt);
  const raw = result?.response?.text()?.trim() || "";
  const cleaned = raw
    .replace(/^```json\s*/i, "")
    .replace(/```$/i, "")
    .trim();

  try {
    const parsed = JSON.parse(cleaned);
    return {
      answer: String(parsed.answer || "").trim(),
      tags: Array.isArray(parsed.tags)
        ? parsed.tags.map((t) => String(t).toLowerCase().trim()).filter(Boolean)
        : [],
    };
  } catch {
    return { answer: cleaned, tags: [] };
  }
}

async function generateDraftWithGemini(orgName, question, existingFaqs = []) {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error("GEMINI_API_KEY is not configured.");
  }

  const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
  const context = existingFaqs
    .slice(0, 8)
    .map((f) => `Q: ${f.question}\nA: ${f.answer}`)
    .join("\n\n");

  const prompt = `You are drafting a concise, accurate FAQ response for "${orgName}".
Write a clear, helpful answer (2-4 sentences) for the question below.
Do not invent specific pricing, legal promises, or phone numbers not supported by the existing FAQs; if specifics are unknown, leave a clear placeholder like [confirm with team].
Also return 3-5 short comma-separated tags.

Existing FAQs for tone/context:
${context || "None"}

Question: ${question}

Respond strictly as JSON:
{"answer":"...","tags":["tag1","tag2"]}`;

  let lastError;
  for (const modelName of [...new Set(MODEL_CANDIDATES)]) {
    try {
      const model = genAI.getGenerativeModel({ model: modelName });
      const result = await model.generateContent(prompt);
      const raw = result?.response?.text()?.trim() || "";
      const cleaned = raw
        .replace(/^```json\s*/i, "")
        .replace(/```$/i, "")
        .trim();

      try {
        const parsed = JSON.parse(cleaned);
        return {
          answer: String(parsed.answer || "").trim(),
          tags: Array.isArray(parsed.tags)
            ? parsed.tags
                .map((t) => String(t).toLowerCase().trim())
                .filter(Boolean)
            : [],
        };
      } catch {
        return { answer: cleaned, tags: [] };
      }
    } catch (err) {
      lastError = err;
      const msg = String(err?.message || "");
      const isModelMissing =
        msg.includes("404") ||
        msg.toLowerCase().includes("not found") ||
        msg.toLowerCase().includes("no longer available");
      if (!isModelMissing) throw err;
    }
  }

  throw lastError || new Error("No available Gemini model for FAQ generation.");
}

exports.generateFaqAnswerold = async (req, res) => {
  try {
    const role = String(req.user?.role || "").toLowerCase();
    const isSuperAdmin = role === "superadmin" || role === "super_admin";
    const isTenant = role === "tenant";

    const orgId = isSuperAdmin
      ? req.params.id
      : req.user?.organizationId ||
        (isTenant ? req.user?._id || req.user?.id : null);

    const { question } = req.body;

    if (!question || !String(question).trim()) {
      return res
        .status(400)
        .json({ success: false, message: "Question is required." });
    }

    if (!orgId || !mongoose.Types.ObjectId.isValid(orgId)) {
      return res.status(400).json({
        success: false,
        message: "Valid Organization ID is required.",
      });
    }

    const org = await Organization.findById(orgId);
    if (!org) {
      return res
        .status(404)
        .json({ success: false, message: "Organization not found." });
    }

    const subObj = org.subscription?.toObject
      ? org.subscription.toObject()
      : org.subscription || {};
    const cycleKey = normalizeBillingCycle(subObj);
    const limit = getAiDraftLimit({
      ...subObj,
      billingCycle: cycleKey,
    });

    let used = Number(org.subscription?.aiDraftUsage?.used || 0);

    if (org.subscription?.aiDraftUsage?.cycleKey !== cycleKey) {
      used = 0;
      org.subscription.aiDraftUsage = {
        used: 0,
        limit,
        cycleKey,
        updatedAt: new Date(),
      };
      await org.save();
    }

    if (!isSuperAdmin && used >= limit) {
      return res.status(403).json({
        success: false,
        code: "AI_DRAFT_QUOTA_EXCEEDED",
        message: `AI answer generation limit reached (${limit}/${limit} for ${cycleKey} plan). Upgrade plan duration for more credits.`,
        usage: { used, limit, cycleKey },
      });
    }

    if (!isSuperAdmin) {
      const reserved = await Organization.findOneAndUpdate(
        {
          _id: org._id,
          "subscription.aiDraftUsage.cycleKey": cycleKey,
          "subscription.aiDraftUsage.used": { $lt: limit },
        },
        {
          $inc: { "subscription.aiDraftUsage.used": 1 },
          $set: {
            "subscription.aiDraftUsage.limit": limit,
            "subscription.aiDraftUsage.updatedAt": new Date(),
          },
        },
        { new: true },
      );

      if (!reserved) {
        return res.status(403).json({
          success: false,
          code: "AI_DRAFT_QUOTA_EXCEEDED",
          message: `AI answer generation limit reached (${limit}/${limit} for ${cycleKey} plan).`,
          usage: { used: limit, limit, cycleKey },
        });
      }
      used = reserved.subscription.aiDraftUsage.used;
    }

    const existingFaqs = await FAQ.find({ organizationId: org._id })
      .select("question answer")
      .limit(8)
      .lean();

    const draft = await generateDraftWithGemini(
      org.name,
      String(question).trim(),
      existingFaqs,
    );

    return res.status(200).json({
      success: true,
      answer: draft.answer,
      tags: draft.tags,
      usage: {
        used,
        limit,
        remaining: isSuperAdmin ? null : Math.max(0, limit - used),
        cycleKey,
        unlimited: isSuperAdmin,
      },
    });
  } catch (err) {
    console.error("generateFaqAnswer error:", err);
    return res.status(500).json({
      success: false,
      message: err.message || "AI generation failed.",
    });
  }
};

exports.generateFaqAnswer = async (req, res) => {
  let reservedCycleKey = null;
  let reservedOrgId = null;

  try {
    const role = String(req.user?.role || "").toLowerCase();
    const isSuperAdmin = role === "superadmin" || role === "super_admin";

    const orgId = isSuperAdmin
      ? req.params.id
      : req.user?.orgId ||
        req.user?.organizationId ||
        req.params.id ||
        req.user?._id ||
        req.user?.id ||
        null;

    const { question } = req.body;

    if (!question || !String(question).trim()) {
      return res
        .status(400)
        .json({ success: false, message: "Question is required." });
    }

    if (!orgId || !mongoose.Types.ObjectId.isValid(orgId)) {
      return res.status(400).json({
        success: false,
        message: "Valid Organization ID is required.",
      });
    }

    const org = await Organization.findById(orgId);
    if (!org) {
      return res
        .status(404)
        .json({ success: false, message: "Organization not found." });
    }

    const subObj = org.subscription?.toObject
      ? org.subscription.toObject()
      : org.subscription || {};
    const cycleKey = normalizeBillingCycle(subObj);
    const limit = getAiDraftLimit({
      ...subObj,
      billingCycle: cycleKey,
    });

    let used = Number(org.subscription?.aiDraftUsage?.used || 0);

    if (org.subscription?.aiDraftUsage?.cycleKey !== cycleKey) {
      used = 0;
      org.subscription.aiDraftUsage = {
        used: 0,
        limit,
        cycleKey,
        updatedAt: new Date(),
      };
      await org.save();
    }

    if (!isSuperAdmin && used >= limit) {
      return res.status(403).json({
        success: false,
        code: "AI_DRAFT_QUOTA_EXCEEDED",
        message: `AI answer generation limit reached (${limit}/${limit} for ${cycleKey} plan). Upgrade plan duration for more credits.`,
        usage: { used, limit, cycleKey },
      });
    }

    if (!isSuperAdmin) {
      const reserved = await Organization.findOneAndUpdate(
        {
          _id: org._id,
          "subscription.aiDraftUsage.cycleKey": cycleKey,
          "subscription.aiDraftUsage.used": { $lt: limit },
        },
        {
          $inc: { "subscription.aiDraftUsage.used": 1 },
          $set: {
            "subscription.aiDraftUsage.limit": limit,
            "subscription.aiDraftUsage.updatedAt": new Date(),
          },
        },
        { new: true },
      );

      if (!reserved) {
        return res.status(403).json({
          success: false,
          code: "AI_DRAFT_QUOTA_EXCEEDED",
          message: `AI answer generation limit reached (${limit}/${limit} for ${cycleKey} plan).`,
          usage: { used: limit, limit, cycleKey },
        });
      }
      used = reserved.subscription.aiDraftUsage.used;
      reservedOrgId = org._id;
      reservedCycleKey = cycleKey;
    }

    const existingFaqs = await FAQ.find({ organizationId: org._id })
      .select("question answer")
      .limit(8)
      .lean();

    const draft = await generateDraftWithGemini(
      org.name,
      String(question).trim(),
      existingFaqs,
    );

    return res.status(200).json({
      success: true,
      answer: draft.answer,
      tags: draft.tags,
      usage: {
        used,
        limit,
        remaining: isSuperAdmin ? null : Math.max(0, limit - used),
        cycleKey,
        unlimited: isSuperAdmin,
      },
    });
  } catch (err) {
    if (reservedOrgId && reservedCycleKey) {
      await Organization.updateOne(
        {
          _id: reservedOrgId,
          "subscription.aiDraftUsage.cycleKey": reservedCycleKey,
          "subscription.aiDraftUsage.used": { $gt: 0 },
        },
        {
          $inc: { "subscription.aiDraftUsage.used": -1 },
          $set: { "subscription.aiDraftUsage.updatedAt": new Date() },
        },
      ).catch(() => {});
    }

    console.error("generateFaqAnswer error:", err);
    return res.status(500).json({
      success: false,
      message: err.message || "AI generation failed.",
    });
  }
};
