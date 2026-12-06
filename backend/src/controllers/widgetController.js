const Organization = require("../models/Organization");
const FAQ = require("../models/FAQ");
const Enquiry = require("../models/Enquiry");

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
    const { apiKey, query } = req.body;
    const org = await Organization.findOne({ apiKey });

    if (!org || !org.isChatbotEnabled()) {
      return res.status(403).json({ error: "Chatbot unavailable" });
    }

    let match = await FAQ.findOne(
      { organizationId: org._id, $text: { $search: query } },
      { score: { $meta: "textScore" } },
    ).sort({ score: { $meta: "textScore" } });

    if (!match) {
      match = await FAQ.findOne({
        organizationId: org._id,
        $or: [
          { question: { $regex: query, $options: "i" } },
          { keywords: { $in: [query.toLowerCase().trim()] } },
        ],
      });
    }

    if (match) {
      return res.json({ answer: match.answer });
    }

    return res.json({
      answer:
        "I'm sorry, I don't have the answer to that. Feel free to submit your enquiry below, and our team will get back to you directly!",
    });
  } catch (error) {
    res.status(500).json({ error: "Failed to process question" });
  }
};

exports.submitEnquiryold = async (req, res) => {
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

    if (!apiKey) {
      return res
        .status(400)
        .json({ success: false, message: "API key is required." });
    }

    const org = await Organization.findOne({ apiKey });
    if (!org || !org.isSubscriptionValid()) {
      return res
        .status(403)
        .json({ success: false, message: "Service inactive or invalid key." });
    }

    const safeName =
      (name && name.trim()) ||
      (customFields && Object.values(customFields)[0]) ||
      "Website Visitor";

    const enquiry = await Enquiry.create({
      organizationId: org._id,
      name: String(safeName).trim(),
      email: email ? String(email).trim().toLowerCase() : "",
      phone: phone ? String(phone).trim() : "",
      company: company ? String(company).trim() : "",
      serviceInterest: serviceInterest
        ? String(serviceInterest).trim()
        : "General Inquiry",
      message: message ? String(message).trim() : "",
      customFields:
        customFields && typeof customFields === "object" ? customFields : {},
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

    // Normalize customFields into a clean plain object (e.g., { Budget: "$10,000" })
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
