const mongoose = require("mongoose");
const crypto = require("crypto");
const bcrypt = require("bcryptjs");

const AI_DRAFT_LIMIT_BY_CYCLE = {
  trial: 5,
  monthly: 10,
  quarterly: 20,
  "half-yearly": 30,
  annual: 50,
};

const paymentHistorySchema = new mongoose.Schema({
  amount: { type: Number, required: true },
  currency: { type: String, default: "INR" },
  transactionId: { type: String, required: true, trim: true },
  paymentMethod: {
    type: String,
    enum: ["Bank Transfer", "UPI", "Stripe", "Cash", "Other"],
    default: "UPI",
  },
  durationDays: { type: Number, required: true },
  notes: { type: String, default: "" },
  recordedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  paidAt: { type: Date, default: Date.now },
});

const formFieldSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    label: { type: String, required: true, trim: true },
    type: {
      type: String,
      enum: ["text", "email", "tel", "select", "textarea"],
      default: "text",
    },
    placeholder: { type: String, default: "" },
    required: { type: Boolean, default: false },
    options: [{ type: String, trim: true }],
  },
  { _id: false },
);

const aiDraftUsageSchema = new mongoose.Schema(
  {
    used: { type: Number, default: 0, min: 0 },
    limit: { type: Number, default: 5, min: 0 },
    cycleKey: {
      type: String,
      enum: ["trial", "monthly", "quarterly", "half-yearly", "annual"],
      default: "trial",
    },
    updatedAt: { type: Date, default: Date.now },
  },
  { _id: false },
);

const organizationSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    adminEmail: { type: String, required: true, lowercase: true, trim: true },
    password: { type: String, required: true },
    apiKey: {
      type: String,
      unique: true,
      default: () => "org_key_" + crypto.randomBytes(16).toString("hex"),
    },
    allowedDomains: [{ type: String, trim: true }],
    branding: {
      themeColor: { type: String, default: "#2563EB" },
      botName: { type: String, default: "Support Bot" },
      welcomeMessage: {
        type: String,
        default: "Hi there! How can we help you today?",
      },
      logoUrl: { type: String, default: "" },
      position: {
        type: String,
        enum: ["bottom-right", "bottom-left"],
        default: "bottom-right",
      },
    },
    contactDetails: {
      phone: { type: String, default: "", trim: true },
      email: { type: String, default: "", trim: true, lowercase: true },
      address: { type: String, default: "", trim: true },
      mapUrl: { type: String, default: "", trim: true },
    },
    leadForm: {
      formTitle: {
        type: String,
        default: "Request a Project Quote",
        trim: true,
      },
      chipLabel: { type: String, default: "Get a quote", trim: true },
      submitButtonText: { type: String, default: "Submit Request", trim: true },
      fields: {
        type: [formFieldSchema],
        default: () => [
          {
            name: "name",
            label: "Full Name",
            type: "text",
            placeholder: "Full Name *",
            required: true,
            options: [],
          },
          {
            name: "email",
            label: "Business Email",
            type: "email",
            placeholder: "Business Email *",
            required: true,
            options: [],
          },
          {
            name: "phone",
            label: "Phone Number",
            type: "tel",
            placeholder: "Phone Number (Optional)",
            required: false,
            options: [],
          },
          {
            name: "company",
            label: "Company / Organisation",
            type: "text",
            placeholder: "Company / Organisation (Optional)",
            required: false,
            options: [],
          },
          {
            name: "serviceInterest",
            label: "Service Interest",
            type: "select",
            placeholder: "",
            required: false,
            options: [
              "Custom Enterprise Software",
              "Cloud & DevOps Solutions",
              "IoT & Embedded Systems",
              "General / Pricing Inquiry",
            ],
          },
          {
            name: "message",
            label: "Requirements",
            type: "textarea",
            placeholder: "Tell us about your requirements... *",
            required: true,
            options: [],
          },
        ],
      },
    },
    subscription: {
      plan: {
        type: String,
        enum: [
          "TRIAL",
          "STARTER",
          "GROWTH",
          "PRO",
          "PREMIUM",
          "ENTERPRISE",
          "trial",
          "starter",
          "growth",
          "pro",
          "premium",
          "enterprise",
        ],
        default: "TRIAL",
        uppercase: true,
      },
      billingCycle: {
        type: String,
        enum: ["trial", "monthly", "quarterly", "half-yearly", "annual"],
        default: "trial",
      },
      isActive: { type: Boolean, default: true },
      trialStartedAt: { type: Date, default: Date.now },
      expiresAt: {
        type: Date,
        default: () => new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      },
      warningEmailSent: { type: Boolean, default: false },
      aiDraftUsage: {
        type: aiDraftUsageSchema,
        default: () => ({
          used: 0,
          limit: 5,
          cycleKey: "trial",
          updatedAt: new Date(),
        }),
      },
      paymentHistory: [paymentHistorySchema],
    },
    resetPasswordToken: String,
    resetPasswordExpire: Date,
  },
  { timestamps: true },
);

organizationSchema.pre("save", async function () {
  if (this.isModified("password")) {
    const salt = await bcrypt.genSalt(10);
    this.password = await bcrypt.hash(this.password, salt);
  }

  if (this.subscription) {
    const cycleKey = this.subscription.billingCycle || "trial";
    const expectedLimit = AI_DRAFT_LIMIT_BY_CYCLE[cycleKey] ?? 5;

    if (!this.subscription.aiDraftUsage) {
      this.subscription.aiDraftUsage = {
        used: 0,
        limit: expectedLimit,
        cycleKey,
        updatedAt: new Date(),
      };
    } else if (this.isModified("subscription.billingCycle")) {
      this.subscription.aiDraftUsage.cycleKey = cycleKey;
      this.subscription.aiDraftUsage.limit = expectedLimit;
      this.subscription.aiDraftUsage.used = 0;
      this.subscription.aiDraftUsage.updatedAt = new Date();
    } else if (!this.subscription.aiDraftUsage.limit) {
      this.subscription.aiDraftUsage.limit = expectedLimit;
    }
  }
});

organizationSchema.methods.comparePassword = async function (enteredPassword) {
  return bcrypt.compare(enteredPassword, this.password);
};

organizationSchema.methods.isSubscriptionValid = function () {
  if (!this.subscription || !this.subscription.isActive) {
    return false;
  }
  if (!this.subscription.expiresAt) {
    return false;
  }
  return new Date() <= new Date(this.subscription.expiresAt);
};

organizationSchema.methods.isChatbotEnabled = function () {
  return this.isSubscriptionValid();
};

organizationSchema.methods.getResetPasswordToken = function () {
  const resetToken = crypto.randomBytes(20).toString("hex");
  this.resetPasswordToken = crypto
    .createHash("sha256")
    .update(resetToken)
    .digest("hex");
  this.resetPasswordExpire = Date.now() + 60 * 60 * 1000;
  return resetToken;
};

module.exports = mongoose.model("Organization", organizationSchema);
