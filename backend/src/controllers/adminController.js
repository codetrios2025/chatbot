const mongoose = require("mongoose");
const WebsiteScraper = require("../services/scraperService");
const { generateFaqsFromText } = require("../services/llmService");
const Organization = require("../models/Organization");
const FAQ = require("../models/FAQ");
const crypto = require("crypto");
const transporter = require("../config/mailer");
const Enquiry = require("../models/Enquiry");
const { GoogleGenerativeAI } = require("@google/generative-ai");

const crawlJobs = new Map();

const PLAN_DOMAIN_LIMITS = {
  TRIAL: 1,
  STARTER: 1,
  GROWTH: 3,
  PRO: 10,
  PREMIUM: 10,
  ENTERPRISE: 25,
};

const AI_DRAFT_QUOTAS = {
  trial: 5,
  monthly: 10,
  quarterly: 20,
  "half-yearly": 30,
  annual: 50,
};

const BILLING_DAYS = {
  trial: 7,
  monthly: 30,
  quarterly: 90,
  "half-yearly": 180,
  annual: 365,
};

function normalizeBillingCycle(plan, billingCycle, durationDays) {
  const planUpper = String(plan || "TRIAL")
    .toUpperCase()
    .trim();
  const cycle = String(billingCycle || "")
    .toLowerCase()
    .trim();
  if (planUpper === "TRIAL" || cycle === "trial") return "trial";
  if (["annual", "yearly", "365"].includes(cycle)) return "annual";
  if (["half-yearly", "half_yearly", "semi-annual", "180"].includes(cycle)) {
    return "half-yearly";
  }
  if (["quarterly", "90"].includes(cycle)) return "quarterly";
  if (["monthly", "30"].includes(cycle)) return "monthly";

  const days = Number(durationDays || 0);
  if (days >= 360) return "annual";
  if (days >= 175) return "half-yearly";
  if (days >= 85) return "quarterly";
  if (days >= 25) return "monthly";
  return "trial";
}

function parseAndNormalizeDomains(input) {
  const rawList = Array.isArray(input)
    ? input
    : typeof input === "string"
      ? input.split(",")
      : [];
  const seen = new Set();
  const normalized = [];
  for (const item of rawList) {
    if (!item || typeof item !== "string") continue;
    let cleaned = item.trim().toLowerCase();
    if (!cleaned) continue;
    cleaned = cleaned
      .replace(/^https?:\/\//, "")
      .split(/[/?#]/)[0]
      .replace(/:\d+$/, "")
      .replace(/\.+$/, "");
    if (!cleaned || seen.has(cleaned)) continue;
    seen.add(cleaned);
    normalized.push(cleaned);
  }
  return normalized;
}

function countUniqueSites(domains = []) {
  return new Set(
    (Array.isArray(domains) ? domains : [])
      .map((d) => {
        const host = String(d || "")
          .toLowerCase()
          .trim();
        return host === "localhost" ? host : host.replace(/^www\./, "");
      })
      .filter(Boolean),
  ).size;
}

function validateDomainQuota(plan, domains) {
  const key = String(plan || "TRIAL")
    .toUpperCase()
    .trim();
  const maxDomains = PLAN_DOMAIN_LIMITS[key] ?? 1;
  const usedSites = countUniqueSites(domains);
  if (usedSites > maxDomains) {
    return {
      ok: false,
      message: `Plan "${key}" allows up to ${maxDomains} domain(s), but ${usedSites} unique domain(s) were provided.`,
    };
  }
  return { ok: true, maxDomains, usedSites };
}

function tokenize(text) {
  if (!text) return new Set();
  return new Set(
    text
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, "")
      .split(/\s+/)
      .filter((word) => word.length > 2),
  );
}

function getJaccardSimilarity(setA, setB) {
  if (!setA.size || !setB.size) return 0;
  let intersectionCount = 0;
  for (const token of setA) {
    if (setB.has(token)) intersectionCount++;
  }
  const unionCount = new Set([...setA, ...setB]).size;
  return intersectionCount / unionCount;
}

function deduplicateFaqs(faqs, similarityThreshold = 0.65) {
  const uniqueFaqs = [];
  const tokenizedQuestions = [];

  for (const item of faqs) {
    if (!item.question || !item.answer) continue;
    const currentTokens = tokenize(item.question);
    let isDuplicate = false;

    for (let i = 0; i < uniqueFaqs.length; i++) {
      const similarity = getJaccardSimilarity(
        currentTokens,
        tokenizedQuestions[i],
      );
      if (similarity >= similarityThreshold) {
        isDuplicate = true;
        if (item.answer.length > uniqueFaqs[i].answer.length) {
          uniqueFaqs[i] = item;
          tokenizedQuestions[i] = currentTokens;
        }
        break;
      }
    }

    if (!isDuplicate) {
      uniqueFaqs.push(item);
      tokenizedQuestions.push(currentTokens);
    }
  }
  return uniqueFaqs;
}

function sanitizeLeadForm(leadForm) {
  if (!leadForm || typeof leadForm !== "object") return undefined;
  return {
    formTitle: leadForm.formTitle?.trim() || "Request a Project Quote",
    chipLabel: leadForm.chipLabel?.trim() || "Get a quote",
    submitButtonText: leadForm.submitButtonText?.trim() || "Submit Request",
    fields: Array.isArray(leadForm.fields)
      ? leadForm.fields
          .filter((f) => f && f.label && f.label.trim())
          .map((f, idx) => ({
            name:
              f.name?.trim() ||
              f.label.toLowerCase().replace(/[^a-z0-9]/g, "_") ||
              `field_${idx}`,
            label: f.label.trim(),
            type: ["text", "email", "tel", "select", "textarea"].includes(
              f.type,
            )
              ? f.type
              : "text",
            placeholder: f.placeholder?.trim() || "",
            required: Boolean(f.required),
            options: Array.isArray(f.options)
              ? f.options.map((o) => String(o).trim()).filter(Boolean)
              : [],
          }))
      : [],
  };
}

exports.getAllOrganizations = async (req, res) => {
  try {
    const organizations = await Organization.find()
      .select("-__v")
      .sort({ createdAt: -1 })
      .lean();
    return res.status(200).json({
      success: true,
      count: organizations.length,
      data: organizations,
    });
  } catch (error) {
    console.error("Error fetching organizations:", error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

exports.createOrganization = async (req, res) => {
  try {
    const {
      name,
      adminEmail,
      allowedDomains,
      branding,
      subscription,
      contactDetails,
      leadForm,
    } = req.body;

    if (!name || !adminEmail) {
      return res.status(400).json({
        success: false,
        message: "Organization name and admin email are required.",
      });
    }

    const existingOrg = await Organization.findOne({
      adminEmail: adminEmail.toLowerCase().trim(),
    });
    if (existingOrg) {
      return res.status(400).json({
        success: false,
        message: "An organization with this admin email already exists.",
      });
    }

    const normalizedDomains = parseAndNormalizeDomains(allowedDomains);
    const selectedPlan = subscription?.plan
      ? String(subscription.plan).toUpperCase().trim()
      : "TRIAL";

    const quotaCheck = validateDomainQuota(selectedPlan, normalizedDomains);
    if (!quotaCheck.ok) {
      return res
        .status(400)
        .json({ success: false, message: quotaCheck.message });
    }

    const apiKey = "org_" + crypto.randomBytes(16).toString("hex");
    const initialTempPassword = crypto.randomBytes(6).toString("hex") + "A1!";
    const cycleKey = normalizeBillingCycle(
      selectedPlan,
      subscription?.billingCycle,
      subscription?.durationDays,
    );
    const durationDays =
      Number(subscription?.durationDays) || BILLING_DAYS[cycleKey] || 7;
    const aiDraftLimit = AI_DRAFT_QUOTAS[cycleKey] ?? 5;

    const now = new Date();
    const expiresAt = new Date(
      now.getTime() + durationDays * 24 * 60 * 60 * 1000,
    );

    const orgPayload = {
      name: name.trim(),
      adminEmail: adminEmail.toLowerCase().trim(),
      password: initialTempPassword,
      apiKey,
      allowedDomains: normalizedDomains,
      branding: {
        botName: branding?.botName?.trim() || "Support Assistant",
        welcomeMessage:
          branding?.welcomeMessage?.trim() ||
          "Hello! How can we help you today?",
        themeColor: branding?.themeColor || "#2563EB",
        logoUrl: branding?.logoUrl?.trim() || "",
        position: branding?.position || "bottom-right",
      },
      contactDetails: {
        phone: contactDetails?.phone?.trim() || "",
        email: contactDetails?.email?.trim() || adminEmail.toLowerCase().trim(),
        address: contactDetails?.address?.trim() || "",
        mapUrl: contactDetails?.mapUrl?.trim() || "",
      },
      subscription: {
        plan: selectedPlan,
        billingCycle: cycleKey,
        isActive: true,
        trialStartedAt: now,
        expiresAt,
        warningEmailSent: false,
        aiDraftUsage: {
          used: 0,
          limit: aiDraftLimit,
          cycleKey,
          updatedAt: now,
        },
      },
    };

    const sanitizedForm = sanitizeLeadForm(leadForm);
    if (sanitizedForm) orgPayload.leadForm = sanitizedForm;

    const organization = await Organization.create(orgPayload);
    return res.status(201).json({
      success: true,
      message: "Organization created successfully.",
      data: organization,
    });
  } catch (error) {
    console.error("Error creating organization:", error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

exports.updateOrganization = async (req, res) => {
  try {
    const {
      name,
      adminEmail,
      allowedDomains,
      branding,
      subscription,
      contactDetails,
      leadForm,
    } = req.body;
    const orgId = req.params.id;

    const existingOrg = await Organization.findById(orgId).lean();
    if (!existingOrg) {
      return res
        .status(404)
        .json({ success: false, message: "Organization not found" });
    }

    const nextDomains =
      allowedDomains !== undefined
        ? parseAndNormalizeDomains(allowedDomains)
        : existingOrg.allowedDomains || [];
    const nextPlan = subscription?.plan
      ? String(subscription.plan).toUpperCase().trim()
      : existingOrg.subscription?.plan || "TRIAL";

    const quotaCheck = validateDomainQuota(nextPlan, nextDomains);
    if (!quotaCheck.ok) {
      return res
        .status(400)
        .json({ success: false, message: quotaCheck.message });
    }

    const updateFields = {};
    if (name) updateFields.name = name.trim();
    if (adminEmail) updateFields.adminEmail = adminEmail.trim().toLowerCase();
    if (allowedDomains !== undefined) updateFields.allowedDomains = nextDomains;

    if (contactDetails) {
      if (contactDetails.phone !== undefined)
        updateFields["contactDetails.phone"] = contactDetails.phone.trim();
      if (contactDetails.email !== undefined)
        updateFields["contactDetails.email"] = contactDetails.email
          .trim()
          .toLowerCase();
      if (contactDetails.address !== undefined)
        updateFields["contactDetails.address"] = contactDetails.address.trim();
      if (contactDetails.mapUrl !== undefined)
        updateFields["contactDetails.mapUrl"] = contactDetails.mapUrl.trim();
    }

    if (branding) {
      for (const k of [
        "botName",
        "welcomeMessage",
        "themeColor",
        "logoUrl",
        "position",
      ]) {
        if (branding[k] !== undefined)
          updateFields[`branding.${k}`] = branding[k];
      }
    }

    const sanitizedForm = sanitizeLeadForm(leadForm);
    if (sanitizedForm) updateFields.leadForm = sanitizedForm;

    if (subscription) {
      if (subscription.plan) updateFields["subscription.plan"] = nextPlan;
      if (subscription.billingCycle) {
        const cycleKey = normalizeBillingCycle(
          nextPlan,
          subscription.billingCycle,
        );
        updateFields["subscription.billingCycle"] = cycleKey;
        updateFields["subscription.aiDraftUsage.cycleKey"] = cycleKey;
        updateFields["subscription.aiDraftUsage.limit"] =
          AI_DRAFT_QUOTAS[cycleKey] ?? 5;
      }
      if (typeof subscription.isActive === "boolean") {
        updateFields["subscription.isActive"] = subscription.isActive;
      }
      if (subscription.expiresAt) {
        updateFields["subscription.expiresAt"] = new Date(
          subscription.expiresAt,
        );
        updateFields["subscription.warningEmailSent"] = false;
      }
    }

    const updated = await Organization.findByIdAndUpdate(
      orgId,
      { $set: updateFields },
      { new: true, runValidators: true },
    ).select("-password");

    return res.status(200).json({
      success: true,
      message: "Organization updated successfully",
      data: updated,
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

exports.updateSubscriptionStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const { isActive, expiresAt, plan, billingCycle } = req.body;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res
        .status(400)
        .json({ success: false, message: "Invalid Organization ID." });
    }

    const updateFields = {};
    if (typeof isActive === "boolean")
      updateFields["subscription.isActive"] = isActive;
    if (expiresAt) {
      const parsedDate = new Date(expiresAt);
      if (isNaN(parsedDate.getTime())) {
        return res
          .status(400)
          .json({ success: false, message: "Invalid expiration date." });
      }
      updateFields["subscription.expiresAt"] = parsedDate;
    }
    if (plan)
      updateFields["subscription.plan"] = String(plan).toUpperCase().trim();
    if (billingCycle) {
      const cycleKey = normalizeBillingCycle(plan, billingCycle);
      updateFields["subscription.billingCycle"] = cycleKey;
      updateFields["subscription.aiDraftUsage.cycleKey"] = cycleKey;
      updateFields["subscription.aiDraftUsage.limit"] =
        AI_DRAFT_QUOTAS[cycleKey] ?? 5;
    }

    const updatedOrg = await Organization.findByIdAndUpdate(
      id,
      { $set: updateFields },
      { new: true, runValidators: true },
    );
    if (!updatedOrg) {
      return res
        .status(404)
        .json({ success: false, message: "Organization not found." });
    }

    return res.status(200).json({
      success: true,
      message: "Subscription updated.",
      data: updatedOrg,
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

exports.generateOrganizationFaqAnswer = async (req, res) => {
  try {
    const { id } = req.params;
    const { question } = req.body;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res
        .status(400)
        .json({ success: false, message: "Invalid Organization ID." });
    }
    if (!question || !String(question).trim()) {
      return res
        .status(400)
        .json({ success: false, message: "Question is required." });
    }

    const org = await Organization.findById(id).lean();
    if (!org) {
      return res
        .status(404)
        .json({ success: false, message: "Organization not found." });
    }

    if (!process.env.GEMINI_API_KEY) {
      return res
        .status(500)
        .json({ success: false, message: "GEMINI_API_KEY missing." });
    }

    const existingFaqs = await FAQ.find({ organizationId: org._id })
      .select("question answer")
      .limit(8)
      .lean();

    const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
    const model = genAI.getGenerativeModel({ model: "gemini-2.5-flash" });

    const context = existingFaqs
      .map((f) => `Q: ${f.question}\nA: ${f.answer}`)
      .join("\n\n");

    const prompt = `Draft a concise, helpful FAQ answer (2-4 sentences) for "${org.name}".
Use ONLY verifiable facts or placeholders like [confirm with team] for missing pricing/numbers.
Existing FAQs:\n${context || "None"}\n\nQuestion: ${String(question).trim()}
Return JSON only: {"answer":"...","tags":["tag1","tag2"]}`;

    const result = await model.generateContent(prompt);
    const raw = (result?.response?.text() || "")
      .replace(/^```json\s*/i, "")
      .replace(/```$/i, "")
      .trim();

    let parsed = { answer: raw, tags: [] };
    try {
      parsed = JSON.parse(raw);
    } catch {
      // keep raw text fallback
    }

    return res.status(200).json({
      success: true,
      answer: String(parsed.answer || "").trim(),
      tags: Array.isArray(parsed.tags) ? parsed.tags : [],
      usage: { unlimited: true },
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

exports.getOrganizationFAQs = async (req, res) => {
  try {
    const faqs = await FAQ.find({ organizationId: req.params.id }).sort({
      createdAt: -1,
    });
    return res
      .status(200)
      .json({ success: true, count: faqs.length, data: faqs });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

exports.addOrganizationFAQ = async (req, res) => {
  try {
    const { question, answer, keywords } = req.body;
    if (!question || !answer) {
      return res
        .status(400)
        .json({ success: false, message: "Question and answer required." });
    }
    const faq = await FAQ.create({
      organizationId: req.params.id,
      question: question.trim(),
      answer: answer.trim(),
      keywords: Array.isArray(keywords)
        ? keywords.map((k) => k.toLowerCase().trim())
        : [],
    });
    return res.status(201).json({ success: true, data: faq });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

exports.scrapeAndTrainFromWebsite = async (req, res) => {
  try {
    const { id } = req.params;
    const { websiteUrl, maxPages = 15 } = req.body;
    if (!websiteUrl) {
      return res
        .status(400)
        .json({ success: false, message: "Website URL is required" });
    }
    const org = await Organization.findById(id);
    if (!org) {
      return res
        .status(404)
        .json({ success: false, message: "Organization not found" });
    }

    const jobId = `crawl_${id}_${Date.now()}`;
    crawlJobs.set(jobId, {
      status: "running",
      stage: "Discovering pages...",
      pagesCrawled: 0,
      savedCount: 0,
      message: "",
    });
    res.status(202).json({
      success: true,
      jobId,
      message: "Full website crawl started in background.",
    });

    (async () => {
      try {
        const scraper = new WebsiteScraper(
          websiteUrl,
          maxPages,
          ({ visited }) => {
            const job = crawlJobs.get(jobId);
            if (job) {
              job.pagesCrawled = visited;
              job.stage = `Crawled ${visited} page(s)...`;
            }
          },
        );
        await scraper.crawl(websiteUrl);
        if (!scraper.extractedArticles.length) {
          crawlJobs.set(jobId, {
            status: "failed",
            message: "Could not extract content.",
          });
          return;
        }
        const rawFaqs = [];
        for (let i = 0; i < scraper.extractedArticles.length; i += 3) {
          const slice = scraper.extractedArticles.slice(i, i + 3);
          const results = await Promise.allSettled(
            slice.map((article) => {
              const text = article.sections?.length
                ? article.sections
                    .map((s) => `${s.heading}:\n${s.content}`)
                    .join("\n\n")
                : article.fallbackText || "";
              return text.trim().length > 50
                ? generateFaqsFromText(article.title, text)
                : Promise.resolve([]);
            }),
          );
          for (const r of results) {
            if (r.status === "fulfilled" && Array.isArray(r.value))
              rawFaqs.push(...r.value);
          }
        }
        const uniqueAcrossCrawl = deduplicateFaqs(rawFaqs, 0.65);
        const inserted = uniqueAcrossCrawl.length
          ? await FAQ.insertMany(
              uniqueAcrossCrawl.map((item) => ({
                organizationId: org._id,
                question: item.question.trim(),
                answer: item.answer.trim(),
                keywords: (item.keywords || []).map((k) =>
                  k.toLowerCase().trim(),
                ),
              })),
            )
          : [];
        crawlJobs.set(jobId, {
          status: "completed",
          pagesCrawled: scraper.extractedArticles.length,
          savedCount: inserted.length,
          message: `Completed! Saved ${inserted.length} unique FAQs.`,
        });
      } catch (err) {
        crawlJobs.set(jobId, { status: "failed", message: err.message });
      } finally {
        setTimeout(() => crawlJobs.delete(jobId), 15 * 60 * 1000);
      }
    })();
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

exports.getScrapeJobStatus = async (req, res) => {
  const job = crawlJobs.get(req.params.jobId);
  if (!job)
    return res.status(404).json({ success: false, message: "Job not found." });
  return res.status(200).json({ success: true, job });
};

exports.deleteOrganizationFAQ = async (req, res) => {
  try {
    await FAQ.findOneAndDelete({
      _id: req.params.faqId,
      organizationId: req.params.id,
    });
    return res
      .status(200)
      .json({ success: true, message: "FAQ deleted successfully" });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

exports.updateOrganizationFAQ = async (req, res) => {
  try {
    const { question, answer, keywords } = req.body;
    const updatedFaq = await FAQ.findOneAndUpdate(
      { _id: req.params.faqId, organizationId: req.params.id },
      {
        question: question.trim(),
        answer: answer.trim(),
        keywords: Array.isArray(keywords)
          ? keywords.map((k) => k.toLowerCase().trim())
          : [],
      },
      { new: true },
    );
    if (!updatedFaq)
      return res
        .status(404)
        .json({ success: false, message: "FAQ not found." });
    return res.status(200).json({ success: true, data: updatedFaq });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

exports.toggleDefaultChip = async (req, res) => {
  try {
    const faq = await FAQ.findOne({
      _id: req.params.faqId,
      organizationId: req.params.id,
    });
    if (!faq)
      return res.status(404).json({ success: false, message: "FAQ not found" });
    faq.isDefaultChip = !faq.isDefaultChip;
    await faq.save();
    return res.status(200).json({ success: true, data: faq });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

exports.sendOrganizationCredentials = async (req, res) => {
  try {
    const org = await Organization.findById(req.params.id);
    if (!org)
      return res
        .status(404)
        .json({ success: false, message: "Organization not found." });
    const tempPassword = crypto.randomBytes(4).toString("hex") + "A1!";
    org.password = tempPassword;
    await org.save();

    const portalLoginUrl =
      process.env.CLIENT_URL || "http://localhost:5173/login";
    const widgetOrigin = process.env.SERVER_URL || "http://localhost:5000";
    const embedScript = `<script src="${widgetOrigin}/widget.js" data-api-key="${org.apiKey}" async></script>`;
    const mailSender = process.env.MAIL_FROM || process.env.SMTP_USER;

    await transporter.sendMail({
      from: `"Platform Admin" <${mailSender}>`,
      to: org.adminEmail,
      subject: `Your Chatbot Portal Credentials - ${org.name}`,
      html: `<p>Portal: <a href="${portalLoginUrl}">${portalLoginUrl}</a></p><p>Password: <code>${tempPassword}</code></p><pre>${embedScript.replace(/</g, "&lt;")}</pre>`,
    });
    return res.status(200).json({
      success: true,
      message: `Credentials sent to ${org.adminEmail}`,
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

exports.recordSubscriptionPayment = async (req, res) => {
  try {
    const {
      amount,
      currency,
      transactionId,
      paymentMethod,
      durationDays,
      notes,
    } = req.body;
    const org = await Organization.findById(req.params.id);
    if (!org)
      return res
        .status(404)
        .json({ success: false, message: "Organization not found." });

    const parsedDays = Number(durationDays);
    const now = new Date();
    const baseDate =
      org.subscription?.expiresAt && new Date(org.subscription.expiresAt) > now
        ? new Date(org.subscription.expiresAt)
        : now;
    const newExpiryDate = new Date(
      baseDate.getTime() + parsedDays * 24 * 60 * 60 * 1000,
    );
    const cycleKey = normalizeBillingCycle("PREMIUM", null, parsedDays);

    org.subscription.plan = "PREMIUM";
    org.subscription.billingCycle = cycleKey;
    org.subscription.isActive = true;
    org.subscription.expiresAt = newExpiryDate;
    org.subscription.aiDraftUsage = {
      used: 0,
      limit: AI_DRAFT_QUOTAS[cycleKey] ?? 10,
      cycleKey,
      updatedAt: now,
    };
    org.subscription.paymentHistory.push({
      amount: Number(amount),
      currency: currency || "INR",
      transactionId: String(transactionId).trim(),
      paymentMethod: paymentMethod || "UPI",
      durationDays: parsedDays,
      notes: notes ? notes.trim() : "",
      recordedBy: req.user?._id || req.user?.id,
      paidAt: now,
    });
    await org.save();
    return res.status(200).json({ success: true, data: org.subscription });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

exports.toggleOrganizationStatus = async (req, res) => {
  try {
    const org = await Organization.findById(req.params.id);
    if (!org)
      return res
        .status(404)
        .json({ success: false, message: "Organization not found." });
    org.subscription.isActive = !org.subscription.isActive;
    await org.save();
    return res
      .status(200)
      .json({ success: true, isActive: org.subscription.isActive });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

exports.getOrganizationEnquiries = async (req, res) => {
  try {
    const enquiries = await Enquiry.find({ organizationId: req.params.id })
      .sort({ createdAt: -1 })
      .lean();
    return res
      .status(200)
      .json({ success: true, count: enquiries.length, data: enquiries });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

exports.getWidgetConfig = async (req, res) => {
  try {
    const org = await Organization.findOne({ apiKey: req.query.apiKey }).select(
      "name branding subscription contactDetails leadForm",
    );
    if (!org || !org.isSubscriptionValid()) {
      return res
        .status(403)
        .json({ success: false, message: "Widget inactive" });
    }
    return res.status(200).json({
      success: true,
      data: {
        name: org.name,
        branding: org.branding,
        contactDetails: org.contactDetails || {},
        leadForm: org.leadForm || null,
      },
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};
