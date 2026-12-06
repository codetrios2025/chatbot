const mongoose = require("mongoose");
const WebsiteScraper = require("../services/scraperService");
const { generateFaqsFromText } = require("../services/llmService");
const Organization = require("../models/Organization");
const FAQ = require("../models/FAQ");
const crypto = require("crypto");
const transporter = require("../config/mailer");
const Enquiry = require("../models/Enquiry");

const crawlJobs = new Map();

// ==========================================
// FAQ DEDUPLICATION & SIMILARITY HELPERS
// ==========================================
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
      const existingTokens = tokenizedQuestions[i];
      const similarity = getJaccardSimilarity(currentTokens, existingTokens);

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

/**
 * @desc    Fetch all registered organisations for the admin dashboard
 * @route   GET /api/v1/admin/organizations
 */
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
    return res.status(500).json({
      success: false,
      message: "Failed to fetch organizations.",
      error: process.env.NODE_ENV === "development" ? error.message : undefined,
    });
  }
};

/**
 * @desc    Create a new organisation, generate unique API key, and return embed script
 * @route   POST /api/v1/admin/organizations
 */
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

    const apiKey = "org_" + crypto.randomBytes(16).toString("hex");
    const initialTempPassword = crypto.randomBytes(6).toString("hex") + "A1!";

    const selectedPlan = subscription?.plan
      ? subscription.plan.toUpperCase()
      : "TRIAL";
    const durationDays =
      Number(subscription?.durationDays) || (selectedPlan === "TRIAL" ? 7 : 30);

    const now = new Date();
    const expiresAt = new Date(
      now.getTime() + durationDays * 24 * 60 * 60 * 1000,
    );

    const orgPayload = {
      name: name.trim(),
      adminEmail: adminEmail.toLowerCase().trim(),
      password: initialTempPassword,
      apiKey,
      allowedDomains: Array.isArray(allowedDomains) ? allowedDomains : [],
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
        isActive: true,
        trialStartedAt: now,
        expiresAt: expiresAt,
        warningEmailSent: false,
      },
    };

    const sanitizedForm = sanitizeLeadForm(leadForm);
    if (sanitizedForm) {
      orgPayload.leadForm = sanitizedForm;
    }

    const organization = await Organization.create(orgPayload);

    return res.status(201).json({
      success: true,
      message: "Organization created successfully.",
      data: organization,
    });
  } catch (error) {
    console.error("Error creating organization:", error);
    return res.status(500).json({
      success: false,
      message: error.message || "Failed to create organization.",
    });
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

    const updateFields = {};

    if (name) updateFields.name = name.trim();
    if (adminEmail) updateFields.adminEmail = adminEmail.trim().toLowerCase();
    if (Array.isArray(allowedDomains))
      updateFields.allowedDomains = allowedDomains;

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
      if (branding.botName !== undefined)
        updateFields["branding.botName"] = branding.botName;
      if (branding.welcomeMessage !== undefined)
        updateFields["branding.welcomeMessage"] = branding.welcomeMessage;
      if (branding.themeColor !== undefined)
        updateFields["branding.themeColor"] = branding.themeColor;
      if (branding.logoUrl !== undefined)
        updateFields["branding.logoUrl"] = branding.logoUrl;
      if (branding.position !== undefined)
        updateFields["branding.position"] = branding.position;
    }

    const sanitizedForm = sanitizeLeadForm(leadForm);
    if (sanitizedForm) {
      updateFields.leadForm = sanitizedForm;
    }

    if (subscription) {
      if (subscription.plan) {
        updateFields["subscription.plan"] = subscription.plan.toUpperCase();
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

    if (!updated) {
      return res
        .status(404)
        .json({ success: false, message: "Organization not found" });
    }

    return res.status(200).json({
      success: true,
      message: "Organization updated successfully",
      data: updated,
    });
  } catch (err) {
    console.error("[updateOrganization Error]:", err);
    return res.status(500).json({ success: false, message: err.message });
  }
};

exports.updateSubscriptionStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const { isActive, expiresAt, plan } = req.body;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid Organization ID format.",
      });
    }

    const updateFields = {};

    if (typeof isActive === "boolean") {
      updateFields["subscription.isActive"] = isActive;
    }

    if (expiresAt) {
      const parsedDate = new Date(expiresAt);
      if (isNaN(parsedDate.getTime())) {
        return res.status(400).json({
          success: false,
          message: "Invalid expiration date format.",
        });
      }
      updateFields["subscription.expiresAt"] = parsedDate;
    }

    if (
      plan &&
      ["trial", "pro", "enterprise", "TRIAL", "PREMIUM"].includes(plan)
    ) {
      updateFields["subscription.plan"] = plan.toUpperCase();
    }

    if (Object.keys(updateFields).length === 0) {
      return res.status(400).json({
        success: false,
        message: "No valid subscription fields provided for update.",
      });
    }

    const updatedOrg = await Organization.findByIdAndUpdate(
      id,
      { $set: updateFields },
      { new: true, runValidators: true },
    );

    if (!updatedOrg) {
      return res.status(404).json({
        success: false,
        message: "Organization not found.",
      });
    }

    return res.status(200).json({
      success: true,
      message: `Organization subscription updated. Status is now ${updatedOrg.subscription.isActive ? "Active" : "Inactive"}.`,
      data: updatedOrg,
    });
  } catch (error) {
    console.error("Error updating subscription:", error);
    return res.status(500).json({
      success: false,
      message: "Internal server error while updating subscription.",
      error: process.env.NODE_ENV === "development" ? error.message : undefined,
    });
  }
};

exports.getOrganizationFAQs = async (req, res) => {
  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res
        .status(400)
        .json({ success: false, message: "Invalid Organization ID." });
    }

    const faqs = await FAQ.find({ organizationId: id }).sort({ createdAt: -1 });

    return res.status(200).json({
      success: true,
      count: faqs.length,
      data: faqs,
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

exports.addOrganizationFAQ = async (req, res) => {
  try {
    const { id } = req.params;
    const { question, answer, keywords } = req.body;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res
        .status(400)
        .json({ success: false, message: "Invalid Organization ID." });
    }

    if (!question || !answer) {
      return res.status(400).json({
        success: false,
        message: "Question and answer are required.",
      });
    }

    const faq = await FAQ.create({
      organizationId: id,
      question: question.trim(),
      answer: answer.trim(),
      keywords: Array.isArray(keywords)
        ? keywords.map((k) => k.toLowerCase().trim())
        : [],
    });

    return res.status(201).json({
      success: true,
      message: "FAQ item added successfully.",
      data: faq,
    });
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
      stage: "Discovering & rendering website pages...",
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

        if (scraper.extractedArticles.length === 0) {
          const detail = scraper.errors?.[0] ? ` (${scraper.errors[0]})` : "";
          crawlJobs.set(jobId, {
            status: "failed",
            message: `Could not extract content from the website.${detail}`,
          });
          return;
        }

        const job = crawlJobs.get(jobId);
        if (job) {
          job.stage = `Generating FAQs with AI from ${scraper.extractedArticles.length} pages...`;
        }

        const rawFaqs = [];
        for (let i = 0; i < scraper.extractedArticles.length; i += 3) {
          const slice = scraper.extractedArticles.slice(i, i + 3);
          const results = await Promise.allSettled(
            slice.map((article) => {
              let text = article.sections?.length
                ? article.sections
                    .map((s) => `${s.heading}:\n${s.content}`)
                    .join("\n\n")
                : "";
              if (text.length < 150 && article.fallbackText)
                text = article.fallbackText;
              return text.trim().length > 50
                ? generateFaqsFromText(article.title, text)
                : Promise.resolve([]);
            }),
          );

          for (const r of results) {
            if (r.status === "fulfilled" && Array.isArray(r.value)) {
              rawFaqs.push(...r.value);
            }
          }
        }

        const uniqueAcrossCrawl = deduplicateFaqs(rawFaqs, 0.65);
        const existingFaqs = await FAQ.find({ organizationId: org._id })
          .select("question")
          .lean();
        const existingTokenSets = existingFaqs.map((f) => tokenize(f.question));

        const finalDocsToInsert = [];
        for (const item of uniqueAcrossCrawl) {
          const itemTokens = tokenize(item.question);
          const existsInDb = existingTokenSets.some(
            (dbTokens) => getJaccardSimilarity(itemTokens, dbTokens) >= 0.65,
          );
          if (!existsInDb) {
            finalDocsToInsert.push({
              organizationId: org._id,
              question: item.question.trim(),
              answer: item.answer.trim(),
              keywords: (item.keywords || []).map((k) =>
                k.toLowerCase().trim(),
              ),
            });
          }
        }

        const inserted = finalDocsToInsert.length
          ? await FAQ.insertMany(finalDocsToInsert)
          : [];

        crawlJobs.set(jobId, {
          status: "completed",
          pagesCrawled: scraper.extractedArticles.length,
          savedCount: inserted.length,
          message: `Completed! Crawled ${scraper.extractedArticles.length} pages and saved ${inserted.length} unique FAQs.`,
        });
      } catch (err) {
        crawlJobs.set(jobId, {
          status: "failed",
          message: err.message || "Background crawl failed.",
        });
      } finally {
        setTimeout(() => crawlJobs.delete(jobId), 15 * 60 * 1000);
      }
    })();
  } catch (error) {
    console.error("[Scrape Controller Error]:", error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

exports.getScrapeJobStatus = async (req, res) => {
  const { jobId } = req.params;
  const job = crawlJobs.get(jobId);

  if (!job) {
    return res
      .status(404)
      .json({ success: false, message: "Crawl job not found or expired." });
  }

  return res.status(200).json({ success: true, job });
};

exports.deleteOrganizationFAQ = async (req, res) => {
  try {
    const { id, faqId } = req.params;
    await FAQ.findOneAndDelete({ _id: faqId, organizationId: id });
    return res
      .status(200)
      .json({ success: true, message: "FAQ deleted successfully" });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

exports.updateOrganizationFAQ = async (req, res) => {
  try {
    const { id, faqId } = req.params;
    const { question, answer, keywords } = req.body;

    if (!question || !answer) {
      return res.status(400).json({
        success: false,
        message: "Question and answer are required.",
      });
    }

    const updatedFaq = await FAQ.findOneAndUpdate(
      { _id: faqId, organizationId: id },
      {
        question: question.trim(),
        answer: answer.trim(),
        keywords: Array.isArray(keywords)
          ? keywords.map((k) => k.toLowerCase().trim())
          : [],
      },
      { new: true },
    );

    if (!updatedFaq) {
      return res
        .status(404)
        .json({ success: false, message: "FAQ not found." });
    }

    return res.status(200).json({
      success: true,
      message: "FAQ updated successfully.",
      data: updatedFaq,
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

exports.toggleDefaultChip = async (req, res) => {
  try {
    const { id, faqId } = req.params;
    const faq = await FAQ.findOne({ _id: faqId, organizationId: id });

    if (!faq) {
      return res.status(404).json({ success: false, message: "FAQ not found" });
    }

    faq.isDefaultChip = !faq.isDefaultChip;
    await faq.save();

    return res.status(200).json({
      success: true,
      message: `FAQ ${faq.isDefaultChip ? "pinned to" : "removed from"} default widget chips.`,
      data: faq,
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

exports.sendOrganizationCredentials = async (req, res) => {
  try {
    const { id } = req.params;
    const org = await Organization.findById(id);

    if (!org) {
      return res
        .status(404)
        .json({ success: false, message: "Organization not found." });
    }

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
      subject: `Your Chatbot Portal Credentials & Setup Script - ${org.name}`,
      html: `
        <h2>Welcome to your Chatbot Platform, ${org.name}!</h2>
        <p>Here are your access details to configure your AI Knowledge Base, theme, and logo.</p>
        
        <div style="background:#f8fafc;padding:16px;border-radius:10px;border:1px solid #e2e8f0;margin:16px 0;">
          <p><strong>Login Portal:</strong> <a href="${portalLoginUrl}">${portalLoginUrl}</a></p>
          <p><strong>Login Email:</strong> ${org.adminEmail}</p>
          <p><strong>Temporary Password:</strong> <code style="background:#e2e8f0;padding:2px 6px;border-radius:4px;">${tempPassword}</code></p>
        </div>

        <h3>Your Website Embed Script</h3>
        <p>Paste this script right before the closing <code>&lt;/body&gt;</code> tag of your website:</p>
        <pre style="background:#0f172a;color:#f8fafc;padding:14px;border-radius:8px;font-size:12px;overflow-x:auto;">${embedScript.replace(/</g, "&lt;").replace(/>/g, "&gt;")}</pre>
        
        <p>Best regards,<br/>The Platform Team</p>
      `,
    });

    return res.status(200).json({
      success: true,
      message: `Credentials and setup instructions sent to ${org.adminEmail}`,
    });
  } catch (error) {
    console.error("Error sending credentials:", error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

exports.recordSubscriptionPayment = async (req, res) => {
  try {
    const { id } = req.params;
    const {
      amount,
      currency,
      transactionId,
      paymentMethod,
      durationDays,
      notes,
    } = req.body;

    if (!amount || !transactionId || !durationDays) {
      return res.status(400).json({
        success: false,
        message: "Amount, transaction ID, and duration in days are required.",
      });
    }

    const org = await Organization.findById(id);
    if (!org) {
      return res
        .status(404)
        .json({ success: false, message: "Organization not found." });
    }

    const parsedDays = Number(durationDays);
    const now = new Date();

    const baseDate =
      org.subscription?.expiresAt && new Date(org.subscription.expiresAt) > now
        ? new Date(org.subscription.expiresAt)
        : now;

    const newExpiryDate = new Date(
      baseDate.getTime() + parsedDays * 24 * 60 * 60 * 1000,
    );

    const paymentEntry = {
      amount: Number(amount),
      currency: currency || "INR",
      transactionId: transactionId.trim(),
      paymentMethod: paymentMethod || "UPI",
      durationDays: parsedDays,
      notes: notes ? notes.trim() : "",
      recordedBy: req.user?._id || req.user?.id,
      paidAt: now,
    };

    org.subscription.plan = "PREMIUM";
    org.subscription.isActive = true;
    org.subscription.expiresAt = newExpiryDate;
    org.subscription.paymentHistory.push(paymentEntry);

    await org.save();

    return res.status(200).json({
      success: true,
      message: `Subscription successfully renewed for ${parsedDays} days until ${newExpiryDate.toDateString()}.`,
      data: org.subscription,
    });
  } catch (error) {
    console.error("Payment Record Error:", error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

exports.toggleOrganizationStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const org = await Organization.findById(id);
    if (!org) {
      return res
        .status(404)
        .json({ success: false, message: "Organization not found." });
    }

    org.subscription.isActive = !org.subscription.isActive;
    await org.save();

    return res.status(200).json({
      success: true,
      message: `Organization has been ${org.subscription.isActive ? "activated" : "deactivated"}.`,
      isActive: org.subscription.isActive,
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

exports.getOrganizationEnquiries = async (req, res) => {
  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res
        .status(400)
        .json({ success: false, message: "Invalid Organization ID" });
    }

    const enquiries = await Enquiry.find({ organizationId: id })
      .sort({ createdAt: -1 })
      .lean();

    return res.status(200).json({
      success: true,
      count: enquiries.length,
      data: enquiries,
    });
  } catch (error) {
    console.error("Error fetching enquiries:", error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

exports.getWidgetConfig = async (req, res) => {
  try {
    const { apiKey } = req.query;
    const org = await Organization.findOne({ apiKey }).select(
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
