const mongoose = require("mongoose");

const enquirySchema = new mongoose.Schema(
  {
    organizationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Organization",
      required: true,
      index: true,
    },
    name: { type: String, required: true, trim: true },
    email: { type: String, lowercase: true, trim: true, default: "" },
    company: { type: String, trim: true, default: "" },
    serviceInterest: {
      type: String,
      trim: true,
      default: "General Inquiry",
    },
    phone: { type: String, trim: true, default: "" },
    message: { type: String, trim: true, default: "" },
    customFields: {
      type: Map,
      of: String,
      default: {},
    },
    status: {
      type: String,
      enum: [
        "NEW",
        "CONTACTED",
        "RESOLVED",
        "CLOSED",
        "new",
        "contacted",
        "qualified",
        "closed",
      ],
      default: "NEW",
    },
  },
  { timestamps: true },
);

module.exports = mongoose.model("Enquiry", enquirySchema);
