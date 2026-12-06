(function () {
  const currentScript = document.currentScript;
  const apiKey = currentScript
    ? currentScript.getAttribute("data-api-key")
    : null;

  if (!apiKey) {
    console.error("Chatbot Widget: data-api-key attribute missing.");
    return;
  }

  // Deduce backend base URL
  const scriptUrl = new URL(currentScript.src);
  const BASE_URL = `${scriptUrl.protocol}//${scriptUrl.host}`;

  fetch(`${BASE_URL}/api/v1/widget/init?apiKey=${encodeURIComponent(apiKey)}`)
    .then((res) => {
      if (!res.ok) throw new Error("Service inactive or expired");
      return res.json();
    })
    .then((data) => {
      if (!data.active) return;
      initWidget(
        data.branding,
        data.organizationName,
        data.faqs || [],
        data.contactDetails || {},
        data.leadForm || null,
      );
    })
    .catch((err) => {
      console.warn("Chatbot disabled:", err.message);
    });

  function initWidget(branding, orgName, faqs, contactDetails, leadForm) {
    const themeColor = branding.themeColor || "#4f46e5";
    const botName = branding.botName || `${orgName} Assistant`;
    const welcomeMsg =
      branding.welcomeMessage ||
      `Hi! I'm the ${botName}. How can I help you today?`;
    const isRight = branding.position !== "bottom-left";
    const chatHistory = [];

    // 1. Create Isolated Shadow DOM
    const host = document.createElement("div");
    host.id = "modern-chatbot-root";
    document.body.appendChild(host);
    const shadow = host.attachShadow({ mode: "open" });

    // 2. CSS Styles
    const style = document.createElement("style");
    style.textContent = `
      *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; }
      
      /* Launcher Floating Button */
      .launcher {
        position: fixed; bottom: 24px; ${isRight ? "right: 24px;" : "left: 24px;"}
        width: 60px; height: 60px; border-radius: 50%;
        background-color: ${themeColor}; color: #ffffff;
        display: flex; align-items: center; justify-content: center;
        box-shadow: 0 8px 24px rgba(0, 0, 0, 0.16);
        cursor: pointer; z-index: 2147483647;
        transition: transform 0.2s cubic-bezier(0.34, 1.56, 0.64, 1);
      }
      .launcher:hover { transform: scale(1.06); }
      .launcher svg { width: 28px; height: 28px; fill: currentColor; }

      /* Main Window */
      .chat-window {
        position: fixed; bottom: 96px; ${isRight ? "right: 24px;" : "left: 24px;"}
        width: 380px; max-width: calc(100vw - 48px); height: 560px; max-height: calc(100vh - 120px);
        background: #ffffff; border-radius: 20px;
        box-shadow: 0 16px 40px rgba(0, 0, 0, 0.14), 0 0 1px rgba(0,0,0,0.1);
        display: none; flex-direction: column; overflow: hidden;
        z-index: 2147483647; border: 1px solid #f1f5f9;
        animation: slideUp 0.25s ease-out;
      }
      @keyframes slideUp {
        from { opacity: 0; transform: translateY(12px); }
        to { opacity: 1; transform: translateY(0); }
      }

      /* Header */
      .header {
        background-color: ${themeColor}; color: #ffffff;
        padding: 16px 18px; display: flex; align-items: center; justify-content: space-between;
      }
      .header-info { display: flex; align-items: center; gap: 12px; }
      .brand-logo {
        width: 36px; height: 36px; border-radius: 50%;
        object-fit: cover; background: #ffffff; padding: 2px;
        border: 1.5px solid rgba(255, 255, 255, 0.6); flex-shrink: 0;
      }
      .status-dot {
        width: 8px; height: 8px; background-color: #22c55e;
        border-radius: 50%; display: inline-block;
      }
      .header-titles h3 { font-size: 14.5px; font-weight: 700; line-height: 1.2; }
      .header-titles p { font-size: 11px; opacity: 0.85; margin-top: 2px; }
      .close-btn {
        background: none; border: none; color: #ffffff;
        cursor: pointer; opacity: 0.8; font-size: 18px; line-height: 1;
        padding: 4px; border-radius: 6px;
      }
      .close-btn:hover { opacity: 1; background: rgba(255,255,255,0.15); }

      /* Message Flow Body */
      .body {
        flex: 1; padding: 18px; overflow-y: auto;
        display: flex; flex-direction: column; gap: 12px;
        background-color: #ffffff;
      }
      .bubble {
        padding: 12px 16px; border-radius: 16px; font-size: 13.5px;
        line-height: 1.45; max-width: 84%; word-wrap: break-word;
      }
      .bubble.bot {
        background: #f8fafc; color: #1e293b;
        align-self: flex-start; border: 1px solid #e2e8f0;
        border-bottom-left-radius: 4px;
      }
      .bubble.user {
        background: ${themeColor}; color: #ffffff;
        align-self: flex-end; border-bottom-right-radius: 4px;
      }

      /* Quick-Action Chips */
      .chips-container {
        display: flex; flex-wrap: wrap; gap: 8px; margin-top: 4px;
      }
      .chip-btn {
        background: #ffffff; border: 1.5px solid ${themeColor};
        color: ${themeColor}; padding: 7px 14px; border-radius: 20px;
        font-size: 12px; font-weight: 600; cursor: pointer;
        transition: all 0.15s ease;
      }
      .chip-btn:hover {
        background: ${themeColor}; color: #ffffff;
      }

      /* Contact Card Display */
      .contact-card {
        background: #ffffff; border: 1.5px solid #e2e8f0;
        border-radius: 14px; padding: 14px 16px;
        display: flex; flex-direction: column; gap: 10px;
        max-width: 88%; box-shadow: 0 4px 12px rgba(0,0,0,0.03);
        align-self: flex-start;
      }
      .contact-card-title {
        font-size: 13px; font-weight: 700; color: #0f172a;
        border-bottom: 1px solid #f1f5f9; padding-bottom: 6px;
      }
      .contact-item {
        display: flex; align-items: flex-start; gap: 8px; font-size: 12.5px; color: #334155;
      }
      .contact-item svg { width: 14px; height: 14px; margin-top: 2px; flex-shrink: 0; fill: ${themeColor}; }
      .contact-item a {
        color: ${themeColor}; text-decoration: none; font-weight: 600; word-break: break-all;
      }
      .contact-item a:hover { text-decoration: underline; }
      .contact-map-link {
        display: inline-flex; align-items: center; gap: 4px; margin-top: 4px;
        font-size: 11.5px; font-weight: 600; color: ${themeColor}; text-decoration: none;
      }
      .contact-map-link:hover { text-decoration: underline; }

      /* Lead / Quote Card Form */
      .enquiry-card {
        background: #f8fafc; border: 1px solid #e2e8f0;
        border-radius: 14px; padding: 14px; display: flex;
        flex-direction: column; gap: 8px; margin-top: 4px;
        align-self: flex-start; max-width: 92%; width: 100%;
      }
      .enquiry-card-header {
        display: flex; align-items: center; justify-content: space-between;
        margin-bottom: 2px;
      }
      .enquiry-card-header h4 { font-size: 12.5px; color: #1e293b; font-weight: 700; }
      .enquiry-cancel-icon {
        background: none; border: none; font-size: 14px; color: #94a3b8;
        cursor: pointer; padding: 2px; line-height: 1;
      }
      .enquiry-cancel-icon:hover { color: #475569; }

      .field-group {
        display: flex; flex-direction: column; gap: 3px;
      }
      .field-label {
        font-size: 11px; font-weight: 600; color: #475569;
      }
      .enquiry-card input, .enquiry-card textarea, .enquiry-card select {
        width: 100%; padding: 8px 10px; font-size: 12px;
        border: 1px solid #cbd5e1; border-radius: 8px; outline: none;
        background: #ffffff; color: #1e293b;
      }
      .enquiry-card input:focus, .enquiry-card textarea:focus, .enquiry-card select:focus {
        border-color: ${themeColor};
      }
      
      .enquiry-card-actions {
        display: flex; gap: 8px; margin-top: 2px;
      }
      .submit-card-btn {
        flex: 1; background: ${themeColor}; color: #ffffff; border: none;
        padding: 8px 12px; border-radius: 8px; font-size: 12px;
        font-weight: 600; cursor: pointer; transition: opacity 0.15s;
      }
      .submit-card-btn:hover { opacity: 0.92; }
      .cancel-card-btn {
        background: #e2e8f0; color: #475569; border: none;
        padding: 8px 12px; border-radius: 8px; font-size: 12px;
        font-weight: 600; cursor: pointer; transition: background 0.15s;
      }
      .cancel-card-btn:hover { background: #cbd5e1; }

      /* Bottom Input Area */
      .footer-input-area {
        padding: 12px 14px 8px; border-top: 1px solid #f1f5f9;
        background: #ffffff;
      }
      .input-wrapper {
        display: flex; align-items: center; gap: 8px;
        background: #ffffff; border: 1.5px solid #cbd5e1;
        border-radius: 30px; padding: 4px 6px 4px 14px;
        transition: border-color 0.15s;
      }
      .input-wrapper:focus-within {
        border-color: ${themeColor};
      }
      .input-wrapper input {
        flex: 1; border: none; outline: none;
        font-size: 13px; color: #1e293b; background: transparent;
      }
      .input-wrapper input::placeholder { color: #94a3b8; }
      .send-btn {
        background-color: ${themeColor}; color: #ffffff;
        border: none; border-radius: 20px; padding: 7px 16px;
        font-size: 13px; font-weight: 600; cursor: pointer;
        display: flex; align-items: center; justify-content: center;
        transition: opacity 0.15s ease;
      }
      .send-btn:hover { opacity: 0.92; }

      /* Subtitle note */
      .footer-branding {
        text-align: center; font-size: 10.5px; color: #94a3b8;
        padding-bottom: 8px;
      }
    `;

    // 3. HTML Markup
    const widget = document.createElement("div");
    widget.innerHTML = `
      <div class="launcher" id="launcherBtn" title="Chat with us">
        <svg viewBox="0 0 24 24"><path d="M20 2H4c-1.1 0-2 .9-2 2v18l4-4h14c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2z"/></svg>
      </div>

      <div class="chat-window" id="chatWin">
        <div class="header">
          <div class="header-info">
            ${
              branding.logoUrl
                ? `<img src="${branding.logoUrl}" class="brand-logo" alt="Logo" onerror="this.style.display='none'" />`
                : `<div class="status-dot"></div>`
            }
            <div class="header-titles">
              <div style="display: flex; align-items: center; gap: 6px;">
                <h3>${botName}</h3>
                ${branding.logoUrl ? `<span class="status-dot"></span>` : ""}
              </div>
              <p>Typically replies instantly</p>
            </div>
          </div>
          <button class="close-btn" id="closeBtn">✕</button>
        </div>

        <div class="body" id="chatBody"></div>

        <div class="footer-input-area">
          <div class="input-wrapper">
            <input type="text" id="userInput" placeholder="Type your message..." />
            <button class="send-btn" id="sendBtn">Send</button>
          </div>
        </div>
        <div class="footer-branding">Automated assistant • ${orgName}</div>
      </div>
    `;

    shadow.appendChild(style);
    shadow.appendChild(widget);

    // 4. Element Selectors
    const chatWin = shadow.getElementById("chatWin");
    const launcherBtn = shadow.getElementById("launcherBtn");
    const closeBtn = shadow.getElementById("closeBtn");
    const chatBody = shadow.getElementById("chatBody");
    const userInput = shadow.getElementById("userInput");
    const sendBtn = shadow.getElementById("sendBtn");

    launcherBtn.onclick = () => {
      const isVisible = chatWin.style.display === "flex";
      chatWin.style.display = isVisible ? "none" : "flex";
      if (!isVisible) userInput.focus();
    };
    closeBtn.onclick = () => {
      chatWin.style.display = "none";
    };

    function appendBubble(sender, text) {
      const div = document.createElement("div");
      div.className = `bubble ${sender}`;
      div.innerText = text;
      chatBody.appendChild(div);
      chatBody.scrollTop = chatBody.scrollHeight;
      return div;
    }

    function escapeHtml(str) {
      return String(str || "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
    }

    function getWhatsAppUrl(summaryText = "") {
      const rawNumber = contactDetails.whatsapp || contactDetails.phone || "";
      const digitsOnly = String(rawNumber).replace(/[^0-9]/g, "");
      if (!digitsOnly) return "";
      const msg =
        summaryText ||
        `Hi ${orgName}, I visited your website and would like to connect.`;
      return `https://wa.me/${digitsOnly}?text=${encodeURIComponent(msg)}`;
    }

    // Render Contact Details Card
    function showContactCard() {
      const card = document.createElement("div");
      card.className = "contact-card";

      const phone = contactDetails.phone || "";
      const email = contactDetails.email || "";
      const address = contactDetails.address || "";
      const mapUrl = contactDetails.mapUrl || "";

      let itemsHtml = "";

      if (phone) {
        itemsHtml += `
          <div class="contact-item">
            <svg viewBox="0 0 24 24"><path d="M6.62 10.79a15.053 15.053 0 006.59 6.59l2.2-2.2c.27-.27.67-.36 1.02-.24 1.12.37 2.33.57 3.57.57.55 0 1 .45 1 1V20c0 .55-.45 1-1 1-9.39 0-17-7.61-17-17 0-.55.45-1 1-1h3.5c.55 0 1 .45 1 1 0 1.25.2 2.45.57 3.57.11.35.03.74-.25 1.02l-2.2 2.2z"/></svg>
            <div>
              <p style="font-size: 11px; color: #64748b;">Phone</p>
              <a href="tel:${escapeHtml(phone)}">${escapeHtml(phone)}</a>
            </div>
          </div>
        `;
      }

      if (email) {
        itemsHtml += `
          <div class="contact-item">
            <svg viewBox="0 0 24 24"><path d="M20 4H4c-1.1 0-1.99.9-1.99 2L2 18c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zm0 4l-8 5-8-5V6l8 5 8-5v2z"/></svg>
            <div>
              <p style="font-size: 11px; color: #64748b;">Email</p>
              <a href="mailto:${escapeHtml(email)}">${escapeHtml(email)}</a>
            </div>
          </div>
        `;
      }

      if (address) {
        itemsHtml += `
          <div class="contact-item">
            <svg viewBox="0 0 24 24"><path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5z"/></svg>
            <div>
              <p style="font-size: 11px; color: #64748b;">Office Location</p>
              <p style="font-size: 12px; line-height: 1.35;">${escapeHtml(address)}</p>
            </div>
          </div>
        `;
      }

      if (mapUrl) {
        itemsHtml += `
          <div style="border-top: 1px solid #f1f5f9; padding-top: 6px;">
            <a href="${escapeHtml(mapUrl)}" target="_blank" rel="noopener noreferrer" class="contact-map-link">
              <span>View on Google Maps</span>
              <svg style="width: 11px; height: 11px; fill: currentColor;" viewBox="0 0 24 24"><path d="M19 19H5V5h7V3H5a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7h-2v7zM14 3v2h3.59l-9.83 9.83 1.41 1.41L19 6.41V10h2V3h-7z"/></svg>
            </a>
          </div>
        `;
      }

      if (!itemsHtml) {
        itemsHtml = `<p style="font-size: 12px; color: #64748b;">No contact details currently configured.</p>`;
      }

      card.innerHTML = `
        <div class="contact-card-title">Get in Touch with ${escapeHtml(orgName)}</div>
        ${itemsHtml}
      `;

      chatBody.appendChild(card);
      chatBody.scrollTop = chatBody.scrollHeight;
    }

    // Render Dynamic Organisation Lead / Enquiry Form
    function showEnquiryForm(customTitle) {
      const existing = chatBody.querySelector(".enquiry-card");
      if (existing) {
        existing.scrollIntoView({ behavior: "smooth", block: "nearest" });
        chatBody.scrollTop = chatBody.scrollHeight;
        return;
      }

      const activeConfig =
        leadForm && Array.isArray(leadForm.fields) && leadForm.fields.length > 0
          ? leadForm
          : {
              formTitle: "Request a Project Quote",
              submitButtonText: "Submit Request",
              fields: [
                {
                  name: "name",
                  label: "Full Name",
                  type: "text",
                  placeholder: "Full Name *",
                  required: true,
                },
                {
                  name: "email",
                  label: "Business Email",
                  type: "email",
                  placeholder: "Business Email *",
                  required: true,
                },
                {
                  name: "phone",
                  label: "Phone Number",
                  type: "tel",
                  placeholder: "Phone Number (Optional)",
                  required: false,
                },
                {
                  name: "company",
                  label: "Company / Organisation",
                  type: "text",
                  placeholder: "Company / Organisation (Optional)",
                  required: false,
                },
                {
                  name: "serviceInterest",
                  label: "Service Interest",
                  type: "select",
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
                },
              ],
            };

      const title = customTitle || activeConfig.formTitle || "Request a Quote";
      const submitLabel = activeConfig.submitButtonText || "Submit Request";

      const fieldsHtml = activeConfig.fields
        .map((field, idx) => {
          const reqStar = field.required ? " *" : "";
          const safeLabel = escapeHtml(field.label);
          const safeName = escapeHtml(field.name || `field_${idx}`);
          const safePlaceholder = escapeHtml(
            field.placeholder || `${field.label}${reqStar}`,
          );

          if (field.type === "select") {
            const optionsHtml = (field.options || [])
              .map(
                (opt) =>
                  `<option value="${escapeHtml(opt)}">${escapeHtml(opt)}</option>`,
              )
              .join("");
            return `
              <div class="field-group">
                <label class="field-label">${safeLabel}${reqStar}</label>
                <select data-field-name="${safeName}" data-field-label="${safeLabel}" data-required="${Boolean(field.required)}">
                  ${optionsHtml}
                </select>
              </div>
            `;
          }

          if (field.type === "textarea") {
            return `
              <textarea
                rows="3"
                placeholder="${safePlaceholder}"
                data-field-name="${safeName}"
                data-field-label="${safeLabel}"
                data-required="${Boolean(field.required)}"
                maxlength="1500"
              ></textarea>
            `;
          }

          const inputType = ["email", "tel", "text"].includes(field.type)
            ? field.type
            : "text";

          return `
            <input
              type="${inputType}"
              placeholder="${safePlaceholder}"
              data-field-name="${safeName}"
              data-field-label="${safeLabel}"
              data-required="${Boolean(field.required)}"
              maxlength="150"
            />
          `;
        })
        .join("");

      const card = document.createElement("div");
      card.className = "enquiry-card";
      card.innerHTML = `
        <div class="enquiry-card-header">
          <h4>${escapeHtml(title)}</h4>
          <button type="button" class="enquiry-cancel-icon" title="Cancel">✕</button>
        </div>
        ${fieldsHtml}
        <div id="formErrorMsg" style="color: #ef4444; font-size: 11px; display: none; line-height: 1.3;"></div>
        <div class="enquiry-card-actions">
          <button type="button" class="cancel-card-btn" id="quoteCancelBtn">Cancel</button>
          <button type="button" class="submit-card-btn" id="quoteSubmitBtn">${escapeHtml(submitLabel)}</button>
        </div>
      `;

      chatBody.appendChild(card);
      chatBody.scrollTop = chatBody.scrollHeight;

      const submitBtn = card.querySelector("#quoteSubmitBtn");
      const cancelBtn = card.querySelector("#quoteCancelBtn");
      const closeIcon = card.querySelector(".enquiry-cancel-icon");
      const errorDiv = card.querySelector("#formErrorMsg");

      const cancelForm = () => {
        card.remove();
        appendBubble(
          "bot",
          "No problem! Let me know if you need anything else.",
        );
      };

      cancelBtn.onclick = cancelForm;
      closeIcon.onclick = cancelForm;

      const showError = (msg) => {
        errorDiv.textContent = msg;
        errorDiv.style.display = "block";
        chatBody.scrollTop = chatBody.scrollHeight;
      };

      submitBtn.onclick = async () => {
        errorDiv.textContent = "";
        errorDiv.style.display = "none";

        const standardKeys = [
          "name",
          "email",
          "phone",
          "company",
          "serviceInterest",
          "message",
        ];
        const payload = {
          apiKey: String(apiKey),
          customFields: {},
        };

        const inputs = card.querySelectorAll("[data-field-name]");
        for (const el of inputs) {
          const key = el.getAttribute("data-field-name");
          const label = el.getAttribute("data-field-label");
          const isReq = el.getAttribute("data-required") === "true";
          const val = el.value.trim();

          if (isReq && !val) {
            showError(`Please fill out ${label}.`);
            return;
          }

          if (el.type === "email" && val) {
            const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
            if (!emailRegex.test(val)) {
              showError("Please enter a valid email address.");
              return;
            }
          }

          if (el.type === "tel" && val) {
            const phoneRegex = /^[+0-9\s\-()]{7,20}$/;
            if (!phoneRegex.test(val)) {
              showError("Please enter a valid phone number.");
              return;
            }
          }

          if (standardKeys.includes(key)) {
            payload[key] = val;
          } else if (val) {
            payload.customFields[label] = val;
          }
        }

        if (!payload.name) {
          payload.name =
            Object.values(payload.customFields)[0] || "Website Visitor";
        }

        submitBtn.disabled = true;
        submitBtn.innerText = "Submitting...";

        try {
          const res = await fetch(`${BASE_URL}/api/v1/widget/enquiry`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          });

          const data = await res.json();

          if (res.ok && data.success) {
            card.remove();
            const thankYouMsg = `Thank you ${payload.name}! We have received your enquiry and our team will contact you shortly.`;
            appendBubble("bot", thankYouMsg);
            chatHistory.push({ sender: "bot", text: thankYouMsg });

            const customSummary = Object.entries(payload.customFields || {})
              .map(([k, v]) => `${k}: ${v}`)
              .join(", ");
            const waFollowUpUrl = getWhatsAppUrl(
              `Hi ${orgName}, I just submitted an enquiry. Name: ${payload.name}${
                payload.phone ? `, Phone: ${payload.phone}` : ""
              }${customSummary ? `, ${customSummary}` : ""}.`,
            );

            if (waFollowUpUrl) {
              const waWrap = document.createElement("div");
              waWrap.className = "chips-container";
              waWrap.innerHTML = `
                <a
                  href="${escapeHtml(waFollowUpUrl)}"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="chip-btn"
                  style="text-decoration:none;background:#22c55e;border-color:#22c55e;color:#ffffff;"
                >
                  Continue on WhatsApp
                </a>
              `;
              chatBody.appendChild(waWrap);
              chatBody.scrollTop = chatBody.scrollHeight;
            }
          } else {
            submitBtn.disabled = false;
            submitBtn.innerText = submitLabel;
            showError(
              data.error || data.message || "Failed to submit request.",
            );
          }
        } catch {
          submitBtn.disabled = false;
          submitBtn.innerText = submitLabel;
          showError("Connection lost. Please try again.");
        }
      };
    }

    // 5. Initial Welcome Flow + Action Chips
    appendBubble("bot", welcomeMsg);
    chatHistory.push({ sender: "bot", text: welcomeMsg });

    const chipsWrapper = document.createElement("div");
    chipsWrapper.className = "chips-container";

    const pinnedFaqs = faqs.filter((f) => f.isDefaultChip);
    const regularFaqs = faqs.filter((f) => !f.isDefaultChip);
    const selectedFaqChips = [...pinnedFaqs, ...regularFaqs].slice(0, 3);

    const actionChips = [];

    selectedFaqChips.forEach((faq) => {
      actionChips.push({
        label: faq.question,
        action: () => {
          appendBubble("user", faq.question);
          chatHistory.push({ sender: "user", text: faq.question });
          setTimeout(() => {
            appendBubble("bot", faq.answer);
            chatHistory.push({ sender: "bot", text: faq.answer });
          }, 250);
        },
      });
    });

    const leadChipLabel = leadForm?.chipLabel || "Get a quote";

    actionChips.push(
      {
        label: "Contact us",
        action: () => {
          appendBubble("user", "Contact Us");
          chatHistory.push({ sender: "user", text: "Contact Us" });
          setTimeout(() => showContactCard(), 250);
        },
      },
      {
        label: leadChipLabel,
        action: () => {
          appendBubble("user", leadChipLabel);
          chatHistory.push({ sender: "user", text: leadChipLabel });
          setTimeout(
            () => showEnquiryForm(leadForm?.formTitle || leadChipLabel),
            250,
          );
        },
      },
    );

    const waUrl = getWhatsAppUrl(
      `Hi ${orgName}, I have a question regarding your services.`,
    );
    if (waUrl) {
      actionChips.push({
        label: "WhatsApp",
        action: () => {
          appendBubble("user", "Chat on WhatsApp");
          chatHistory.push({ sender: "user", text: "Chat on WhatsApp" });
          window.open(waUrl, "_blank", "noopener,noreferrer");
        },
      });
    }

    actionChips.forEach((chip) => {
      const btn = document.createElement("button");
      btn.className = "chip-btn";
      btn.innerText = chip.label;
      btn.onclick = () => {
        chip.action();
      };
      chipsWrapper.appendChild(btn);
    });

    chatBody.appendChild(chipsWrapper);

    // 6. Handle User Input & Knowledge Base Matching
    const handleSend = async () => {
      const query = userInput.value.trim();
      if (!query) return;

      appendBubble("user", query);
      chatHistory.push({ sender: "user", text: query });
      userInput.value = "";

      const lower = query.toLowerCase();

      if (
        lower === "contact" ||
        lower.includes("contact us") ||
        lower.includes("phone number") ||
        lower.includes("call you") ||
        lower.includes("your address") ||
        lower.includes("office location")
      ) {
        setTimeout(() => showContactCard(), 300);
        return;
      }

      if (
        lower.includes("quote") ||
        lower.includes("pricing") ||
        lower.includes("hire") ||
        lower.includes("estimate") ||
        lower.includes("admission") ||
        lower.includes("enquir") ||
        lower.includes("appointment")
      ) {
        setTimeout(() => {
          const promptText = "Please share your details below:";
          appendBubble("bot", promptText);
          chatHistory.push({ sender: "bot", text: promptText });
          showEnquiryForm(leadForm?.formTitle || "Request a Quote");
        }, 300);
        return;
      }

      try {
        const res = await fetch(`${BASE_URL}/api/v1/widget/ask`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            apiKey,
            query,
            history: chatHistory.slice(-6),
          }),
        });
        const data = await res.json();
        const replyText =
          data.answer ||
          "I'm not sure about that. Would you like to submit an enquiry or contact our team directly?";

        appendBubble("bot", replyText);
        chatHistory.push({ sender: "bot", text: replyText });

        if (data.openLeadForm) {
          showEnquiryForm(leadForm?.formTitle || "Request a Quote");
        }
      } catch {
        const errText =
          "I'm having trouble connecting right now. Please feel free to check our contact information or submit an enquiry.";
        appendBubble("bot", errText);
        chatHistory.push({ sender: "bot", text: errText });
      }
    };

    sendBtn.onclick = handleSend;
    userInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") handleSend();
    });
  }
})();
