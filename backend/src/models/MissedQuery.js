const mongoose = require("mongoose");

const missedQuerySchema = new mongoose.Schema(
  {
    organizationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Organization",
      required: true,
      index: true,
    },
    question: { type: String, required: true, trim: true },
    normalizedQuestion: { type: String, required: true, index: true },
    askCount: { type: Number, default: 1 },
    status: {
      type: String,
      enum: ["PENDING", "RESOLVED"],
      default: "PENDING",
    },
    lastAskedAt: { type: Date, default: Date.now },
  },
  { timestamps: true },
);

missedQuerySchema.index(
  { organizationId: 1, normalizedQuestion: 1 },
  { unique: true },
);

module.exports = mongoose.model("MissedQuery", missedQuerySchema);
