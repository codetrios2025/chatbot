const Organization = require("../models/Organization");
const FAQ = require("../models/FAQ");
const Enquiry = require("../models/Enquiry");
const MissedQuery = require("../models/MissedQuery");
const { GoogleGenerativeAI } = require("@google/generative-ai");

const INTENT_REGEX =
  /\b(quote|pricing|price|cost|fee|fees|admission|enroll|enrol|hire|estimate|budget|demo|appointment|book|callback|contact)\b/i;

const STOPWORDS = new Set([
  "the",
  "is",
  "are",
  "was",
  "were",
  "a",
  "an",
  "and",
  "or",
  "of",
  "to",
  "in",
  "on",
  "at",
  "for",
  "with",
  "by",
  "from",
  "what",
  "which",
  "who",
  "whom",
  "how",
  "when",
  "where",
  "why",
  "do",
  "does",
  "did",
  "can",
  "could",
  "would",
  "should",
  "i",
  "me",
  "my",
  "we",
  "our",
  "you",
  "your",
  "it",
  "this",
  "that",
  "these",
  "those",
  "about",
  "tell",
  "know",
  "please",
  "based",
  "company",
]);

function getOrgNameTokens(orgName = "") {
  return new Set(
    String(orgName)
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .map((w) => w.trim())
      .filter((w) => w.length > 1),
  );
}

function normalizeTopicTokens(text = "", orgNameTokens = new Set()) {
  return String(text)
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length > 1 && !STOPWORDS.has(w) && !orgNameTokens.has(w));
}

function levenshteinDistance(a, b) {
  const dp = Array.from({ length: a.length + 1 }, () =>
    Array(b.length + 1).fill(0),
  );
  for (let i = 0; i <= a.length; i++) dp[i][0] = i;
  for (let j = 0; j <= b.length; j++) dp[0][j] = j;

  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost,
      );
    }
  }
  return dp[a.length][b.length];
}

function isTopicWordMatch(queryWord, candidateWord) {
  if (!queryWord || !candidateWord) return false;
  if (queryWord === candidateWord) return true;

  const minPrefix = Math.min(queryWord.length, candidateWord.length);
  if (
    minPrefix >= 4 &&
    (candidateWord.startsWith(queryWord.slice(0, minPrefix)) ||
      queryWord.startsWith(candidateWord.slice(0, minPrefix)))
  ) {
    return true;
  }

  if (Math.abs(queryWord.length - candidateWord.length) <= 2) {
    const dist = levenshteinDistance(queryWord, candidateWord);
    const maxAllowed =
      Math.max(queryWord.length, candidateWord.length) <= 5 ? 1 : 2;
    return dist <= maxAllowed;
  }

  return false;
}

function scoreFaqOnTopic(faq, topicTokens, rawQueryLower, orgNameTokens) {
  if (!topicTokens.length) return { score: 0, matchedCount: 0 };

  const faqQuestionTopicTokens = normalizeTopicTokens(
    faq.question || "",
    orgNameTokens,
  );
  const faqKeywords = Array.isArray(faq.keywords)
    ? faq.keywords.map((k) => String(k).toLowerCase().trim()).filter(Boolean)
    : [];

  let matchedCount = 0;

  for (const qToken of topicTokens) {
    const inQuestion = faqQuestionTopicTokens.some((fToken) =>
      isTopicWordMatch(qToken, fToken),
    );
    const inKeywords = faqKeywords.some(
      (kw) =>
        kw === qToken ||
        isTopicWordMatch(qToken, kw) ||
        (kw.length >= 4 && rawQueryLower.includes(kw)),
    );

    if (inQuestion || inKeywords) {
      matchedCount += 1;
    }
  }

  return {
    score: matchedCount / topicTokens.length,
    matchedCount,
  };
}

async function generateGroundedAnswer(orgName, faqs, history = [], query = "") {
  if (!process.env.GEMINI_API_KEY || !faqs || faqs.length === 0) {
    return null;
  }

  const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
  const model = genAI.getGenerativeModel({ model: "gemini-2.5-flash" });

  const faqContext = faqs
    .slice(0, 10)
    .map((f, i) => `Q${i + 1}: ${f.question}\nA${i + 1}: ${f.answer}`)
    .join("\n\n");

  const recentTurns = Array.isArray(history)
    ? history
        .slice(-4)
        .map(
          (m) => `${m.sender === "user" ? "Visitor" : "Assistant"}: ${m.text}`,
        )
        .join("\n")
    : "";

  const prompt = `You are the AI assistant for "${orgName}".
Answer ONLY if the Knowledge Base directly answers the visitor's specific question (such as team size, product vs service model, pricing, or policies).
Do NOT give a generic company overview if the specific question is not directly answered in the Knowledge Base.
If the specific answer is missing, reply with exactly:
INSUFFICIENT_CONTEXT

Knowledge Base:
${faqContext}

Recent Conversation:
${recentTurns || "None"}

Visitor Question:
${query}`;

  const result = await model.generateContent(prompt);
  const text = result?.response?.text()?.trim();
  if (!text || text === "INSUFFICIENT_CONTEXT") {
    return null;
  }
  return text;
}

exports.initWidget = async (req, res) => {
  try {
    const { apiKey } = req.query;

    if (!apiKey) {
      return res.status(400).json({ active: false, error: "Missing API key" });
    }

    const org = await Organization.findOne({ apiKey });
    if (!org || !org.isSubscriptionValid()) {
      return res.status(403).json({
        active: false,
        reply:
          "This chatbot service is currently inactive. Please contact the site administrator.",
      });
    }

    const isActive = Boolean(org.subscription?.isActive);
    const expiresAt = org.subscription?.expiresAt
      ? new Date(org.subscription.expiresAt)
      : null;
    const isNotExpired = expiresAt ? new Date() <= expiresAt : true;

    if (!isActive || !isNotExpired) {
      return res.status(200).json({
        active: false,
        message: "Chatbot service inactive or subscription expired.",
      });
    }

    const origin = req.get("origin") || req.get("referer");
    if (
      org.allowedDomains &&
      org.allowedDomains.length > 0 &&
      origin &&
      origin !== "null"
    ) {
      try {
        if (origin.startsWith("http")) {
          const urlHost = new URL(origin).hostname;
          const isAllowed = org.allowedDomains.some(
            (d) =>
              d === "*" ||
              urlHost === d ||
              urlHost.endsWith(`.${d}`) ||
              urlHost === "localhost",
          );
          if (!isAllowed) {
            return res
              .status(403)
              .json({ active: false, message: "Unauthorized domain" });
          }
        }
      } catch (err) {
        console.warn("Origin parse skipped:", err.message);
      }
    }

    let faqs = [];
    try {
      faqs = await FAQ.find({ organizationId: org._id })
        .select("question answer isDefaultChip")
        .sort({ isDefaultChip: -1, createdAt: -1 })
        .limit(20)
        .lean();
    } catch (faqErr) {
      console.warn(
        "Could not load FAQs, returning empty list:",
        faqErr.message,
      );
    }

    return res.status(200).json({
      active: true,
      branding: {
        themeColor: org.branding?.themeColor || "#2563EB",
        botName: org.branding?.botName || "Support Bot",
        welcomeMessage:
          org.branding?.welcomeMessage || "Hello! How can we help you?",
        logoUrl: org.branding?.logoUrl || "",
        position: org.branding?.position || "bottom-right",
      },
      contactDetails: {
        phone: org.contactDetails?.phone || "",
        email: org.contactDetails?.email || org.adminEmail || "",
        address: org.contactDetails?.address || "",
        mapUrl: org.contactDetails?.mapUrl || "",
      },
      leadForm: org.leadForm || null,
      organizationName: org.name,
      faqs: faqs || [],
    });
  } catch (error) {
    console.error("CRITICAL WIDGET INIT ERROR:", error);
    return res.status(500).json({ active: false, error: error.message });
  }
};

exports.askQuestion = async (req, res) => {
  try {
    const { apiKey, query, history = [] } = req.body;

    if (
      !apiKey ||
      typeof apiKey !== "string" ||
      !query ||
      typeof query !== "string"
    ) {
      return res.status(400).json({ error: "API key and query are required." });
    }

    const cleanQuery = query.trim().slice(0, 500);
    const org = await Organization.findOne({ apiKey: apiKey.trim() });

    if (!org || !org.isChatbotEnabled()) {
      return res.status(403).json({ error: "Chatbot unavailable" });
    }

    const openLeadForm = INTENT_REGEX.test(cleanQuery);
    const rawQueryLower = cleanQuery.toLowerCase();
    const orgNameTokens = getOrgNameTokens(org.name);
    const topicTokens = normalizeTopicTokens(cleanQuery, orgNameTokens);

    const orgFaqs = await FAQ.find({ organizationId: org._id })
      .select("question answer keywords")
      .lean();

    const ranked = orgFaqs
      .map((faq) => {
        const { score, matchedCount } = scoreFaqOnTopic(
          faq,
          topicTokens,
          rawQueryLower,
          orgNameTokens,
        );
        return { faq, score, matchedCount };
      })
      .sort((a, b) => b.score - a.score || b.matchedCount - a.matchedCount);

    const topMatch = ranked[0];

    console.log("[askQuestion Debug]", {
      org: org.name,
      query: cleanQuery,
      topicTokens,
      topFaq: topMatch?.faq?.question || null,
      matchedCount: topMatch?.matchedCount || 0,
      score: topMatch ? Number(topMatch.score.toFixed(2)) : 0,
    });

    if (topMatch && topMatch.matchedCount >= 1 && topMatch.score >= 0.6) {
      return res.json({
        answer: topMatch.faq.answer,
        openLeadForm,
        matchedFromKb: true,
      });
    }

    const relevantFaqs = ranked
      .filter((r) => r.matchedCount >= 1 && r.score >= 0.34)
      .slice(0, 3)
      .map((r) => r.faq);

    const aiAnswer = await generateGroundedAnswer(
      org.name,
      relevantFaqs,
      history,
      cleanQuery,
    );

    if (aiAnswer) {
      return res.json({
        answer: aiAnswer,
        openLeadForm,
        matchedFromKb: true,
      });
    }

    await MissedQuery.findOneAndUpdate(
      {
        organizationId: org._id,
        normalizedQuestion: rawQueryLower,
      },
      {
        $setOnInsert: {
          organizationId: org._id,
          question: cleanQuery,
          normalizedQuestion: rawQueryLower,
          status: "PENDING",
        },
        $inc: { askCount: 1 },
        $set: { lastAskedAt: new Date() },
      },
      { upsert: true, new: true },
    );

    return res.json({
      answer:
        "I don't have that exact information in my knowledge base yet. You can submit an enquiry below and our team will get back to you.",
      openLeadForm: true,
      matchedFromKb: false,
    });
  } catch (error) {
    console.error("askQuestion error:", error);
    res.status(500).json({ error: "Failed to process question" });
  }
};

exports.submitEnquiry = async (req, res) => {
  try {
    const {
      apiKey,
      name,
      email,
      phone,
      company,
      serviceInterest,
      message,
      customFields,
    } = req.body;

    if (!apiKey || typeof apiKey !== "string" || !apiKey.trim()) {
      return res
        .status(400)
        .json({ success: false, message: "API key is required." });
    }

    const org = await Organization.findOne({ apiKey: apiKey.trim() });
    if (!org || !org.isSubscriptionValid()) {
      return res
        .status(403)
        .json({ success: false, message: "Service inactive or invalid key." });
    }

    const normalizedCustomFields = {};
    if (
      customFields &&
      typeof customFields === "object" &&
      !Array.isArray(customFields)
    ) {
      for (const [rawKey, rawVal] of Object.entries(customFields)) {
        if (rawVal === undefined || rawVal === null) continue;
        const key = String(rawKey).trim();
        const val =
          typeof rawVal === "object"
            ? JSON.stringify(rawVal)
            : String(rawVal).trim();
        if (key && val !== "") {
          normalizedCustomFields[key] = val;
        }
      }
    }

    const safeName =
      (name && String(name).trim()) ||
      Object.values(normalizedCustomFields)[0] ||
      "Website Visitor";

    const enquiry = await Enquiry.create({
      organizationId: org._id,
      name: safeName,
      email: email ? String(email).trim().toLowerCase() : "",
      phone: phone ? String(phone).trim() : "",
      company: company ? String(company).trim() : "",
      serviceInterest: serviceInterest
        ? String(serviceInterest).trim()
        : "General Inquiry",
      message: message ? String(message).trim() : "",
      customFields: normalizedCustomFields,
    });

    return res.status(201).json({
      success: true,
      message: "Enquiry submitted successfully.",
      data: enquiry,
    });
  } catch (error) {
    console.error("Enquiry submission error:", error);
    return res.status(500).json({
      success: false,
      message: error.message || "Failed to submit enquiry.",
    });
  }
};
