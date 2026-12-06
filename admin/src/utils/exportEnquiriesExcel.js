import { DEFAULT_LEAD_FORM } from "../components/LeadFormBuilder";

function escapeXmlHtml(val) {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function exportEnquiriesToExcel(org, enquiries = [], showToast = null) {
  if (!enquiries || enquiries.length === 0) {
    if (showToast) showToast("error", "No enquiries available to export.");
    else alert("No enquiries available to export.");
    return;
  }

  const activeFields =
    org?.leadForm?.fields && org.leadForm.fields.length > 0
      ? org.leadForm.fields
      : DEFAULT_LEAD_FORM.fields;

  // Collect any extra historical custom keys not in current schema
  const configuredLabels = new Set(activeFields.map((f) => f.label));
  const configuredNames = new Set(activeFields.map((f) => f.name));
  const extraKeys = new Set();

  enquiries.forEach((enq) => {
    if (enq.customFields && typeof enq.customFields === "object") {
      Object.keys(enq.customFields).forEach((k) => {
        if (!configuredLabels.has(k) && !configuredNames.has(k)) {
          extraKeys.add(k);
        }
      });
    }
  });

  const headers = [
    "S.No",
    "Submitted Date",
    "Status",
    ...activeFields.map((f) => f.label),
    ...Array.from(extraKeys),
  ];

  const rowsHtml = enquiries
    .map((enq, index) => {
      const customObj =
        enq.customFields && typeof enq.customFields === "object"
          ? enq.customFields
          : {};

      const dynamicCells = activeFields.map((field) => {
        let val = "";
        if (
          [
            "name",
            "email",
            "phone",
            "company",
            "serviceInterest",
            "message",
          ].includes(field.name)
        ) {
          val = enq[field.name] || "";
        }
        if (!val && customObj[field.label] !== undefined) {
          val = customObj[field.label];
        } else if (!val && customObj[field.name] !== undefined) {
          val = customObj[field.name];
        }
        return `<td>${escapeXmlHtml(val)}</td>`;
      });

      const extraCells = Array.from(extraKeys).map(
        (k) => `<td>${escapeXmlHtml(customObj[k] || "")}</td>`,
      );

      const formattedDate = enq.createdAt
        ? new Date(enq.createdAt).toLocaleString("en-GB")
        : "";

      return `
        <tr>
          <td>${index + 1}</td>
          <td>${escapeXmlHtml(formattedDate)}</td>
          <td>${escapeXmlHtml((enq.status || "NEW").toUpperCase())}</td>
          ${dynamicCells.join("")}
          ${extraCells.join("")}
        </tr>
      `;
    })
    .join("");

  const htmlTable = `
    <html xmlns:o="urn:schemas-microsoft-com:office:office"
          xmlns:x="urn:schemas-microsoft-com:office:excel"
          xmlns="http://www.w3.org/TR/REC-html40">
      <head>
        <meta charset="utf-8" />
        <!--[if gte mso 9]>
        <xml>
          <x:ExcelWorkbook>
            <x:ExcelWorksheets>
              <x:ExcelWorksheet>
                <x:Name>Enquiries</x:Name>
                <x:WorksheetOptions>
                  <x:DisplayGridlines/>
                </x:WorksheetOptions>
              </x:ExcelWorksheet>
            </x:ExcelWorksheets>
          </x:ExcelWorkbook>
        </xml>
        <![endif]-->
        <style>
          table { border-collapse: collapse; font-family: Calibri, Arial, sans-serif; font-size: 11pt; }
          th { background-color: #1e293b; color: #ffffff; font-weight: bold; border: 1px solid #cbd5e1; padding: 8px 12px; text-align: left; }
          td { border: 1px solid #cbd5e1; padding: 7px 12px; vertical-align: top; }
        </style>
      </head>
      <body>
        <table>
          <thead>
            <tr>${headers.map((h) => `<th>${escapeXmlHtml(h)}</th>`).join("")}</tr>
          </thead>
          <tbody>
            ${rowsHtml}
          </tbody>
        </table>
      </body>
    </html>
  `;

  const blob = new Blob(["\ufeff", htmlTable], {
    type: "application/vnd.ms-excel;charset=utf-8",
  });

  const safeOrgName = (org?.name || "Organisation").replace(
    /[^a-zA-Z0-9_-]/g,
    "_",
  );
  const dateStamp = new Date().toISOString().split("T")[0];
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${safeOrgName}_Enquiries_${dateStamp}.xls`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);

  if (showToast) {
    showToast("success", `Exported ${enquiries.length} enquiries to Excel!`);
  }
}
