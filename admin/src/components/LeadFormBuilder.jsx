import React from "react";
import { Plus, Trash2, Sparkles } from "lucide-react";

export const DEFAULT_LEAD_FORM = {
  formTitle: "Request a Project Quote",
  chipLabel: "Get a quote",
  submitButtonText: "Submit Request",
  fields: [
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
};

const PRESETS = {
  school: {
    formTitle: "Admission & Fee Enquiry",
    chipLabel: "Admission Enquiry",
    submitButtonText: "Submit Enquiry",
    fields: [
      {
        name: "name",
        label: "Student Full Name",
        type: "text",
        placeholder: "Student Full Name *",
        required: true,
        options: [],
      },
      {
        name: "parentName",
        label: "Parent / Guardian Name",
        type: "text",
        placeholder: "Parent / Guardian Name *",
        required: true,
        options: [],
      },
      {
        name: "phone",
        label: "Parent Mobile Number",
        type: "tel",
        placeholder: "Parent Mobile Number *",
        required: true,
        options: [],
      },
      {
        name: "email",
        label: "Parent Email",
        type: "email",
        placeholder: "Parent Email (Optional)",
        required: false,
        options: [],
      },
      {
        name: "studentClass",
        label: "Class Seeking Admission",
        type: "select",
        placeholder: "",
        required: true,
        options: [
          "Nursery / LKG / UKG",
          "Class 1 to 5",
          "Class 6 to 8",
          "Class 9 & 10",
          "Class 11 & 12 (Science)",
          "Class 11 & 12 (Commerce / Arts)",
        ],
      },
      {
        name: "message",
        label: "Admission Query",
        type: "textarea",
        placeholder: "Any questions regarding fees, transport, or documents? *",
        required: true,
        options: [],
      },
    ],
  },
  agency: DEFAULT_LEAD_FORM,
  clinic: {
    formTitle: "Book an Appointment",
    chipLabel: "Book Appointment",
    submitButtonText: "Request Appointment",
    fields: [
      {
        name: "name",
        label: "Patient Name",
        type: "text",
        placeholder: "Patient Full Name *",
        required: true,
        options: [],
      },
      {
        name: "phone",
        label: "Mobile Number",
        type: "tel",
        placeholder: "Mobile Number *",
        required: true,
        options: [],
      },
      {
        name: "department",
        label: "Department / Specialty",
        type: "select",
        placeholder: "",
        required: true,
        options: [
          "General Consultation",
          "Dental",
          "Orthopedics",
          "Pediatrics",
          "Diagnostics / Lab",
        ],
      },
      {
        name: "message",
        label: "Symptoms / Preferred Date",
        type: "textarea",
        placeholder: "Preferred date or brief symptoms... *",
        required: true,
        options: [],
      },
    ],
  },
};

export default function LeadFormBuilder({ leadForm, onChange }) {
  const current =
    leadForm && Array.isArray(leadForm.fields) ? leadForm : DEFAULT_LEAD_FORM;

  const updateMeta = (key, val) => {
    onChange({ ...current, [key]: val });
  };

  const updateField = (index, key, val) => {
    const updated = [...current.fields];
    updated[index] = { ...updated[index], [key]: val };
    if (
      key === "label" &&
      ![
        "name",
        "email",
        "phone",
        "company",
        "serviceInterest",
        "message",
      ].includes(updated[index].name)
    ) {
      updated[index].name =
        val.toLowerCase().replace(/[^a-z0-9]/g, "_") || `field_${index}`;
    }
    onChange({ ...current, fields: updated });
  };

  const addField = () => {
    const nextIdx = current.fields.length + 1;
    onChange({
      ...current,
      fields: [
        ...current.fields,
        {
          name: `custom_field_${nextIdx}`,
          label: "New Field",
          type: "text",
          placeholder: "Enter details...",
          required: false,
          options: [],
        },
      ],
    });
  };

  const removeField = (index) => {
    onChange({
      ...current,
      fields: current.fields.filter((_, i) => i !== index),
    });
  };

  return (
    <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-3.5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-xs font-bold text-slate-800">
            Custom Lead / Quote Form Builder
          </h3>
          <p className="text-[11px] text-slate-500">
            Customize form fields per industry (e.g. Class dropdown for
            Schools).
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          <span className="text-[10px] font-semibold text-slate-400 flex items-center gap-1">
            <Sparkles size={11} className="text-blue-600" /> Presets:
          </span>
          <button
            type="button"
            onClick={() => onChange(PRESETS.school)}
            className="px-2 py-1 text-[10px] font-semibold bg-white border border-slate-200 hover:border-blue-500 hover:text-blue-600 rounded-md transition"
          >
            School
          </button>
          <button
            type="button"
            onClick={() => onChange(PRESETS.agency)}
            className="px-2 py-1 text-[10px] font-semibold bg-white border border-slate-200 hover:border-blue-500 hover:text-blue-600 rounded-md transition"
          >
            IT / Agency
          </button>
          <button
            type="button"
            onClick={() => onChange(PRESETS.clinic)}
            className="px-2 py-1 text-[10px] font-semibold bg-white border border-slate-200 hover:border-blue-500 hover:text-blue-600 rounded-md transition"
          >
            Clinic
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        <div>
          <label className="text-[10px] font-semibold text-slate-600 block mb-1">
            Chat Chip Button Text
          </label>
          <input
            type="text"
            value={current.chipLabel || ""}
            onChange={(e) => updateMeta("chipLabel", e.target.value)}
            placeholder="e.g. Admission Enquiry"
            className="w-full text-xs border border-slate-200 rounded-lg p-2 bg-white outline-none focus:border-blue-500"
          />
        </div>
        <div>
          <label className="text-[10px] font-semibold text-slate-600 block mb-1">
            Form Heading
          </label>
          <input
            type="text"
            value={current.formTitle || ""}
            onChange={(e) => updateMeta("formTitle", e.target.value)}
            placeholder="e.g. Admission & Fee Enquiry"
            className="w-full text-xs border border-slate-200 rounded-lg p-2 bg-white outline-none focus:border-blue-500"
          />
        </div>
        <div>
          <label className="text-[10px] font-semibold text-slate-600 block mb-1">
            Submit Button Text
          </label>
          <input
            type="text"
            value={current.submitButtonText || ""}
            onChange={(e) => updateMeta("submitButtonText", e.target.value)}
            placeholder="e.g. Submit Enquiry"
            className="w-full text-xs border border-slate-200 rounded-lg p-2 bg-white outline-none focus:border-blue-500"
          />
        </div>
      </div>

      <div className="space-y-2">
        {current.fields.map((field, idx) => (
          <div
            key={idx}
            className="bg-white border border-slate-200 rounded-lg p-2.5 space-y-2"
          >
            <div className="grid grid-cols-12 gap-2 items-center">
              <div className="col-span-5">
                <input
                  type="text"
                  value={field.label}
                  onChange={(e) => updateField(idx, "label", e.target.value)}
                  placeholder="Field Label"
                  className="w-full text-xs border border-slate-200 rounded-md p-1.5 outline-none focus:border-blue-500"
                />
              </div>

              <div className="col-span-3">
                <select
                  value={field.type}
                  onChange={(e) => updateField(idx, "type", e.target.value)}
                  className="w-full text-xs border border-slate-200 rounded-md p-1.5 bg-white outline-none focus:border-blue-500"
                >
                  <option value="text">Text</option>
                  <option value="email">Email</option>
                  <option value="tel">Phone</option>
                  <option value="select">Dropdown</option>
                  <option value="textarea">Long Text</option>
                </select>
              </div>

              <div className="col-span-3 flex items-center justify-center">
                <label className="inline-flex items-center gap-1 text-[11px] text-slate-600 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(field.required)}
                    onChange={(e) =>
                      updateField(idx, "required", e.target.checked)
                    }
                    className="rounded border-slate-300 text-blue-600"
                  />
                  Required
                </label>
              </div>

              <div className="col-span-1 flex justify-end">
                <button
                  type="button"
                  onClick={() => removeField(idx)}
                  className="text-slate-400 hover:text-rose-600 p-1"
                  title="Remove Field"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </div>

            {field.type === "select" ? (
              <input
                type="text"
                value={(field.options || []).join(", ")}
                onChange={(e) =>
                  updateField(
                    idx,
                    "options",
                    e.target.value
                      .split(",")
                      .map((s) => s.trim())
                      .filter(Boolean),
                  )
                }
                placeholder="Dropdown options (comma separated): Nursery, Class 1, Class 2..."
                className="w-full text-[11px] border border-blue-200 bg-blue-50/40 rounded-md p-1.5 outline-none focus:border-blue-500"
              />
            ) : (
              <input
                type="text"
                value={field.placeholder || ""}
                onChange={(e) =>
                  updateField(idx, "placeholder", e.target.value)
                }
                placeholder="Input placeholder text..."
                className="w-full text-[11px] border border-slate-100 bg-slate-50 rounded-md p-1.5 outline-none focus:border-blue-500"
              />
            )}
          </div>
        ))}
      </div>

      <button
        type="button"
        onClick={addField}
        className="w-full py-2 border border-dashed border-slate-300 hover:border-blue-500 hover:text-blue-600 text-slate-600 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition bg-white"
      >
        <Plus size={14} />
        <span>Add Custom Field</span>
      </button>
    </div>
  );
}
