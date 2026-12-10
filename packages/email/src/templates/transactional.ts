import {
  BRAND_CONFIG,
  BVODAC_PALETTE,
  type Currency,
  SEMANTIC_COLORS,
} from "@xjobs/config";
import type { RenderedEmail } from "../types.js";
import {
  escapeHtml,
  formatMoney,
  renderBrandLayout,
  sanitizeHttpUrl,
  sanitizeSubject,
} from "./layout.js";

function renderDetailTable(rows: ReadonlyArray<{ label: string; value: string }>): string {
  const items = rows
    .map(
      (row) =>
        `<tr>
          <td style="padding:8px 12px;border-bottom:1px solid ${SEMANTIC_COLORS.border};font-size:13px;font-weight:600;color:${BVODAC_PALETTE.slate};width:38%;vertical-align:top;">${escapeHtml(row.label)}</td>
          <td style="padding:8px 12px;border-bottom:1px solid ${SEMANTIC_COLORS.border};font-size:13px;color:${BVODAC_PALETTE.ink};vertical-align:top;">${escapeHtml(row.value)}</td>
        </tr>`,
    )
    .join("");

  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:16px 0;background-color:${BVODAC_PALETTE.surfaceMuted};border:1px solid ${SEMANTIC_COLORS.border};border-radius:6px;border-collapse:collapse;">
    ${items}
  </table>`;
}

function renderStatusBadge(label: string, tone: "positive" | "warning" | "danger" | "info" | "neutral"): string {
  const paletteMap = {
    positive: { bg: SEMANTIC_COLORS.successBg, fg: SEMANTIC_COLORS.successText },
    warning: { bg: SEMANTIC_COLORS.warningBg, fg: SEMANTIC_COLORS.warningText },
    danger: { bg: SEMANTIC_COLORS.dangerBg, fg: SEMANTIC_COLORS.dangerText },
    info: { bg: SEMANTIC_COLORS.infoBg, fg: SEMANTIC_COLORS.infoText },
    neutral: { bg: BVODAC_PALETTE.surfaceMuted, fg: BVODAC_PALETTE.slate },
  } as const;

  const colors = paletteMap[tone];
  return `<span style="display:inline-block;padding:4px 10px;border-radius:999px;font-size:12px;font-weight:700;letter-spacing:0.02em;background-color:${colors.bg};color:${colors.fg};">${escapeHtml(label)}</span>`;
}

function formatTextFooter(extraUrl?: string | null): string {
  const lines = [
    "",
    "---",
    `${BRAND_CONFIG.productName} — ${BRAND_CONFIG.attribution}`,
    `Support: ${BRAND_CONFIG.supportEmail}`,
    `Privacy (NDPA): ${BRAND_CONFIG.privacyEmail}`,
    `Website: ${BRAND_CONFIG.domains.web}`,
  ];
  if (extraUrl) {
    lines.splice(1, 0, `Link: ${extraUrl}`);
  }
  return lines.join("\n");
}

function resolveAmountText(
  amountFormatted?: string,
  amountMinor?: number,
  currency?: Currency | string,
): string {
  if (amountFormatted && amountFormatted.trim().length > 0) {
    return amountFormatted.trim();
  }
  if (typeof amountMinor === "number") {
    return formatMoney(amountMinor, currency ?? BRAND_CONFIG.defaultCurrency);
  }
  return formatMoney(0, currency ?? BRAND_CONFIG.defaultCurrency);
}

export interface WelcomeEmailInput {
  fullName: string;
  role: string;
  dashboardUrl?: string;
}

export function welcomeEmail(input: WelcomeEmailInput): RenderedEmail {
  const roleNormalized = input.role.trim().toUpperCase();
  const roleSummary =
    roleNormalized === "EMPLOYER"
      ? "Complete your company profile, submit CAC/KYB verification, and start publishing roles."
      : roleNormalized === "CANDIDATE"
        ? "Complete your candidate profile, upload your CV, set job alerts, and apply to verified roles across Nigeria and international teams."
        : `Your ${roleNormalized} account is ready. Sign in to access your workspace.`;

  const ctaUrl = sanitizeHttpUrl(input.dashboardUrl) ?? BRAND_CONFIG.domains.web;
  const subject = sanitizeSubject(`Welcome to ${BRAND_CONFIG.productName}`);
  const title = `Welcome to ${BRAND_CONFIG.productName}`;

  const bodyHtml = `
    <p style="margin:0 0 12px 0;">Hello ${escapeHtml(input.fullName)},</p>
    <p style="margin:0 0 12px 0;">Thank you for joining <strong>${escapeHtml(BRAND_CONFIG.productName)}</strong>, ${escapeHtml(BRAND_CONFIG.tagline)}.</p>
    ${renderDetailTable([
      { label: "Account Role", value: roleNormalized },
      { label: "Next Step", value: roleSummary },
    ])}
    <p style="margin:12px 0 0 0;">If you did not create this account, please contact <a href="mailto:${escapeHtml(BRAND_CONFIG.supportEmail)}" style="color:${BVODAC_PALETTE.navy};">${escapeHtml(BRAND_CONFIG.supportEmail)}</a>.</p>
  `;

  const html = renderBrandLayout({
    title,
    preheader: `Your ${BRAND_CONFIG.productName} account is ready.`,
    bodyHtml,
    ctaLabel: "Open Your Dashboard",
    ctaUrl,
    ctaVariant: "primary",
  });

  const text = [
    `Hello ${input.fullName},`,
    "",
    `Welcome to ${BRAND_CONFIG.productName} (${BRAND_CONFIG.attribution}).`,
    `Account Role: ${roleNormalized}`,
    roleSummary,
    formatTextFooter(ctaUrl),
  ].join("\n");

  return { subject, html, text };
}

export interface MfaSetupEmailInput {
  fullName: string;
  role?: string;
  action?: "ENABLED" | "VERIFIED" | "SETUP_REQUIRED" | string;
  setupAt?: string;
  supportEmail?: string;
  securityUrl?: string;
}

export function mfaSetupEmail(input: MfaSetupEmailInput): RenderedEmail {
  const action = (input.action ?? "ENABLED").trim().toUpperCase();
  const supportEmail = input.supportEmail?.trim() || BRAND_CONFIG.supportEmail;
  const setupAt = input.setupAt?.trim() || new Date().toISOString();
  const safeSecurityUrl = sanitizeHttpUrl(input.securityUrl);

  const actionDescription =
    action === "VERIFIED"
      ? "Multi-factor authentication (TOTP) was verified on your account."
      : action === "SETUP_REQUIRED"
        ? "Multi-factor authentication setup is required before accessing privileged admin workflows."
        : "Multi-factor authentication (TOTP) has been enabled on your account.";

  const subject = sanitizeSubject(`${BRAND_CONFIG.productName} Security Notice: MFA ${action}`);
  const title = "Multi-Factor Authentication Security Notice";

  const details: Array<{ label: string; value: string }> = [
    { label: "Status", value: action },
    { label: "Timestamp", value: setupAt },
  ];
  if (input.role) {
    details.push({ label: "Role", value: input.role.trim().toUpperCase() });
  }

  const bodyHtml = `
    <p style="margin:0 0 12px 0;">Hello ${escapeHtml(input.fullName)},</p>
    <p style="margin:0 0 12px 0;">${escapeHtml(actionDescription)}</p>
    ${renderDetailTable(details)}
    <div style="margin:16px 0;padding:12px 14px;background-color:${SEMANTIC_COLORS.dangerBg};border-left:4px solid ${BVODAC_PALETTE.crimson};border-radius:4px;font-size:13px;color:${SEMANTIC_COLORS.dangerText};">
      <strong>Did not authorize this change?</strong> Contact <a href="mailto:${escapeHtml(supportEmail)}" style="color:${SEMANTIC_COLORS.dangerText};font-weight:700;">${escapeHtml(supportEmail)}</a> immediately so our security team can lock and review your account.
    </div>
  `;

  const html = renderBrandLayout({
    title,
    preheader: `Security notice regarding MFA on your ${BRAND_CONFIG.productName} account.`,
    bodyHtml,
    ...(safeSecurityUrl ? { ctaLabel: "Review Security Settings", ctaUrl: safeSecurityUrl, ctaVariant: "accent" as const } : {}),
  });

  const text = [
    `Hello ${input.fullName},`,
    "",
    actionDescription,
    `Status: ${action}`,
    ...(input.role ? [`Role: ${input.role.trim().toUpperCase()}`] : []),
    `Timestamp: ${setupAt}`,
    "",
    `If you did not authorize this activity, contact ${supportEmail} immediately.`,
    formatTextFooter(safeSecurityUrl),
  ].join("\n");

  return { subject, html, text };
}

export interface ApplicationSubmittedEmailInput {
  candidateName: string;
  jobTitle: string;
  companyName: string;
  location?: string;
  applicationId?: string;
  appliedAt?: string;
  applicationsUrl?: string;
}

export function applicationSubmittedEmail(
  input: ApplicationSubmittedEmailInput,
): RenderedEmail {
  const safeApplicationsUrl = sanitizeHttpUrl(input.applicationsUrl);
  const subject = sanitizeSubject(
    `Application Received: ${input.jobTitle} at ${input.companyName} | ${BRAND_CONFIG.productName}`,
  );
  const title = "Application Submitted";

  const details: Array<{ label: string; value: string }> = [
    { label: "Role", value: input.jobTitle },
    { label: "Employer", value: input.companyName },
  ];
  if (input.location) {
    details.push({ label: "Location", value: input.location });
  }
  if (input.applicationId) {
    details.push({ label: "Application Ref", value: input.applicationId });
  }
  if (input.appliedAt) {
    details.push({ label: "Submitted At", value: input.appliedAt });
  }

  const bodyHtml = `
    <p style="margin:0 0 12px 0;">Hello ${escapeHtml(input.candidateName)},</p>
    <p style="margin:0 0 12px 0;">Your application for <strong>${escapeHtml(input.jobTitle)}</strong> at <strong>${escapeHtml(input.companyName)}</strong> has been submitted on ${escapeHtml(BRAND_CONFIG.productName)}.</p>
    ${renderDetailTable(details)}
    <p style="margin:12px 0 0 0;">You can track status updates directly from your candidate applications dashboard.</p>
  `;

  const html = renderBrandLayout({
    title,
    preheader: `Application submitted for ${input.jobTitle} at ${input.companyName}.`,
    bodyHtml,
    ...(safeApplicationsUrl
      ? { ctaLabel: "Track Application", ctaUrl: safeApplicationsUrl, ctaVariant: "primary" as const }
      : {}),
  });

  const text = [
    `Hello ${input.candidateName},`,
    "",
    `Your application for ${input.jobTitle} at ${input.companyName} has been submitted on ${BRAND_CONFIG.productName}.`,
    ...details.map((row) => `${row.label}: ${row.value}`),
    formatTextFooter(safeApplicationsUrl),
  ].join("\n");

  return { subject, html, text };
}

export interface ApplicationStatusChangedEmailInput {
  candidateName: string;
  jobTitle: string;
  companyName: string;
  newStatus: string;
  notes?: string;
  applicationsUrl?: string;
}

export function applicationStatusChangedEmail(
  input: ApplicationStatusChangedEmailInput,
): RenderedEmail {
  const normalizedStatus = input.newStatus.trim().toUpperCase();
  const safeApplicationsUrl = sanitizeHttpUrl(input.applicationsUrl);

  const badgeTone =
    normalizedStatus === "SHORTLISTED" || normalizedStatus === "OFFERED"
      ? "positive"
      : normalizedStatus === "INTERVIEW"
        ? "warning"
        : normalizedStatus === "REJECTED"
          ? "danger"
          : normalizedStatus === "SUBMITTED"
            ? "info"
            : "neutral";

  const subject = sanitizeSubject(
    `Application Update (${normalizedStatus}): ${input.jobTitle} | ${BRAND_CONFIG.productName}`,
  );
  const title = "Application Status Updated";

  const details: Array<{ label: string; value: string }> = [
    { label: "Role", value: input.jobTitle },
    { label: "Employer", value: input.companyName },
    { label: "New Status", value: normalizedStatus },
  ];
  if (input.notes?.trim()) {
    details.push({ label: "Employer Notes", value: input.notes.trim() });
  }

  const bodyHtml = `
    <p style="margin:0 0 12px 0;">Hello ${escapeHtml(input.candidateName)},</p>
    <p style="margin:0 0 12px 0;">The status of your application for <strong>${escapeHtml(input.jobTitle)}</strong> at <strong>${escapeHtml(input.companyName)}</strong> has changed:</p>
    <p style="margin:0 0 16px 0;">${renderStatusBadge(normalizedStatus, badgeTone)}</p>
    ${renderDetailTable(details)}
  `;

  const html = renderBrandLayout({
    title,
    preheader: `Your application status for ${input.jobTitle} is now ${normalizedStatus}.`,
    bodyHtml,
    ...(safeApplicationsUrl
      ? { ctaLabel: "View Application", ctaUrl: safeApplicationsUrl, ctaVariant: "primary" as const }
      : {}),
  });

  const text = [
    `Hello ${input.candidateName},`,
    "",
    `Your application for ${input.jobTitle} at ${input.companyName} has been updated to: ${normalizedStatus}.`,
    ...(input.notes?.trim() ? [`Employer Notes: ${input.notes.trim()}`] : []),
    formatTextFooter(safeApplicationsUrl),
  ].join("\n");

  return { subject, html, text };
}

export interface CareerOrderConfirmationEmailInput {
  customerName: string;
  orderNumber: string;
  serviceTitle: string;
  amountFormatted?: string;
  amountMinor?: number;
  currency?: Currency | string;
  paymentStatus?: string;
  deliveryStatus?: string;
  turnaroundDays?: number;
  orderUrl?: string;
}

export function careerOrderConfirmationEmail(
  input: CareerOrderConfirmationEmailInput,
): RenderedEmail {
  const amount = resolveAmountText(input.amountFormatted, input.amountMinor, input.currency);
  const safeOrderUrl = sanitizeHttpUrl(input.orderUrl);
  const subject = sanitizeSubject(
    `Career Service Order ${input.orderNumber} Confirmed | ${BRAND_CONFIG.productName}`,
  );
  const title = "Career Service Order Confirmation";

  const details: Array<{ label: string; value: string }> = [
    { label: "Order Number", value: input.orderNumber },
    { label: "Service", value: input.serviceTitle },
    { label: "Amount", value: amount },
  ];
  if (input.paymentStatus) {
    details.push({ label: "Payment Status", value: input.paymentStatus.trim().toUpperCase() });
  }
  if (input.deliveryStatus) {
    details.push({ label: "Delivery Status", value: input.deliveryStatus.trim().toUpperCase() });
  }
  if (typeof input.turnaroundDays === "number" && input.turnaroundDays > 0) {
    details.push({
      label: "Estimated Turnaround",
      value: `${input.turnaroundDays} business day${input.turnaroundDays === 1 ? "" : "s"}`,
    });
  }

  const bodyHtml = `
    <p style="margin:0 0 12px 0;">Hello ${escapeHtml(input.customerName)},</p>
    <p style="margin:0 0 12px 0;">Thank you for your career service request on ${escapeHtml(BRAND_CONFIG.productName)}. Here are your order details:</p>
    ${renderDetailTable(details)}
  `;

  const html = renderBrandLayout({
    title,
    preheader: `Order ${input.orderNumber} for ${input.serviceTitle} (${amount}).`,
    bodyHtml,
    ...(safeOrderUrl
      ? { ctaLabel: "View Career Order", ctaUrl: safeOrderUrl, ctaVariant: "primary" as const }
      : {}),
  });

  const text = [
    `Hello ${input.customerName},`,
    "",
    `Your ${BRAND_CONFIG.productName} Career Service order is confirmed.`,
    ...details.map((row) => `${row.label}: ${row.value}`),
    formatTextFooter(safeOrderUrl),
  ].join("\n");

  return { subject, html, text };
}

export interface EmployerVerificationEmailInput {
  companyName: string;
  contactName?: string;
  status: string;
  notes?: string;
  portalUrl?: string;
}

export function employerVerificationEmail(
  input: EmployerVerificationEmailInput,
): RenderedEmail {
  const status = input.status.trim().toUpperCase();
  const safePortalUrl = sanitizeHttpUrl(input.portalUrl);
  const greetingName = input.contactName?.trim() || `${input.companyName} Team`;

  const badgeTone =
    status === "VERIFIED"
      ? "positive"
      : status === "PENDING"
        ? "warning"
        : status === "REJECTED"
          ? "danger"
          : "neutral";

  const statusGuidance =
    status === "VERIFIED"
      ? "Your employer profile is now verified. Approved job postings will display the verified employer badge."
      : status === "REJECTED"
        ? "Your verification submission requires attention. Please review the reviewer notes and resubmit your CAC/KYB details."
        : "Your employer verification submission is under review by our moderation team.";

  const subject = sanitizeSubject(
    `Employer Verification (${status}): ${input.companyName} | ${BRAND_CONFIG.productName}`,
  );
  const title = "Employer KYB Verification Update";

  const details: Array<{ label: string; value: string }> = [
    { label: "Company", value: input.companyName },
    { label: "Verification Status", value: status },
  ];
  if (input.notes?.trim()) {
    details.push({ label: "Reviewer Notes", value: input.notes.trim() });
  }

  const bodyHtml = `
    <p style="margin:0 0 12px 0;">Hello ${escapeHtml(greetingName)},</p>
    <p style="margin:0 0 12px 0;">${escapeHtml(statusGuidance)}</p>
    <p style="margin:0 0 16px 0;">${renderStatusBadge(status, badgeTone)}</p>
    ${renderDetailTable(details)}
  `;

  const html = renderBrandLayout({
    title,
    preheader: `KYB verification status for ${input.companyName}: ${status}.`,
    bodyHtml,
    ...(safePortalUrl
      ? {
          ctaLabel: "Open Employer Portal",
          ctaUrl: safePortalUrl,
          ctaVariant: status === "REJECTED" ? ("accent" as const) : ("primary" as const),
        }
      : {}),
  });

  const text = [
    `Hello ${greetingName},`,
    "",
    statusGuidance,
    `Company: ${input.companyName}`,
    `Verification Status: ${status}`,
    ...(input.notes?.trim() ? [`Reviewer Notes: ${input.notes.trim()}`] : []),
    formatTextFooter(safePortalUrl),
  ].join("\n");

  return { subject, html, text };
}

export interface PaymentReceiptLineItem {
  description: string;
  quantity: number;
  totalMinor: number;
}

export interface PaymentReceiptEmailInput {
  customerName: string;
  invoiceNumber: string;
  reference: string;
  amountFormatted?: string;
  amountMinor?: number;
  currency?: Currency | string;
  provider?: string;
  description?: string;
  lineItems?: ReadonlyArray<PaymentReceiptLineItem>;
  issuedAt?: string;
  invoiceUrl?: string;
}

export function paymentReceiptEmail(input: PaymentReceiptEmailInput): RenderedEmail {
  const currency = input.currency ?? BRAND_CONFIG.defaultCurrency;
  const amount = resolveAmountText(input.amountFormatted, input.amountMinor, currency);
  const safeInvoiceUrl = sanitizeHttpUrl(input.invoiceUrl);
  const issuedAt = input.issuedAt?.trim() || new Date().toISOString();

  const subject = sanitizeSubject(
    `Payment Receipt ${input.invoiceNumber} (${amount}) | ${BRAND_CONFIG.productName}`,
  );
  const title = "Official Payment Receipt";

  const details: Array<{ label: string; value: string }> = [
    { label: "Invoice Number", value: input.invoiceNumber },
    { label: "Payment Reference", value: input.reference },
    { label: "Amount Paid", value: amount },
    { label: "Issued At", value: issuedAt },
    { label: "Issuer", value: BRAND_CONFIG.legalEntity },
  ];
  if (input.provider?.trim()) {
    details.push({ label: "Payment Provider", value: input.provider.trim().toUpperCase() });
  }
  if (input.description?.trim()) {
    details.push({ label: "Description", value: input.description.trim() });
  }

  const lineItemsHtml =
    input.lineItems && input.lineItems.length > 0
      ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:16px 0;border:1px solid ${SEMANTIC_COLORS.border};border-radius:6px;border-collapse:collapse;">
          <tr style="background-color:${BVODAC_PALETTE.navy};color:${BVODAC_PALETTE.white};">
            <th align="left" style="padding:8px 12px;font-size:12px;">Item</th>
            <th align="right" style="padding:8px 12px;font-size:12px;">Qty</th>
            <th align="right" style="padding:8px 12px;font-size:12px;">Total</th>
          </tr>
          ${input.lineItems
            .map(
              (item) =>
                `<tr>
                  <td style="padding:8px 12px;border-top:1px solid ${SEMANTIC_COLORS.border};font-size:13px;color:${BVODAC_PALETTE.ink};">${escapeHtml(item.description)}</td>
                  <td align="right" style="padding:8px 12px;border-top:1px solid ${SEMANTIC_COLORS.border};font-size:13px;color:${BVODAC_PALETTE.ink};">${escapeHtml(String(item.quantity))}</td>
                  <td align="right" style="padding:8px 12px;border-top:1px solid ${SEMANTIC_COLORS.border};font-size:13px;color:${BVODAC_PALETTE.ink};">${escapeHtml(formatMoney(item.totalMinor, currency))}</td>
                </tr>`,
            )
            .join("")}
        </table>`
      : "";

  const bodyHtml = `
    <p style="margin:0 0 12px 0;">Hello ${escapeHtml(input.customerName)},</p>
    <p style="margin:0 0 12px 0;">Thank you for your payment to <strong>${escapeHtml(BRAND_CONFIG.productName)}</strong>. Your receipt details are below:</p>
    ${renderDetailTable(details)}
    ${lineItemsHtml}
  `;

  const html = renderBrandLayout({
    title,
    preheader: `Payment receipt ${input.invoiceNumber} for ${amount}.`,
    bodyHtml,
    ...(safeInvoiceUrl
      ? { ctaLabel: "View Invoice", ctaUrl: safeInvoiceUrl, ctaVariant: "primary" as const }
      : {}),
  });

  const itemLines =
    input.lineItems && input.lineItems.length > 0
      ? [
          "",
          "Line Items:",
          ...input.lineItems.map(
            (item) =>
              `- ${item.description} x${item.quantity}: ${formatMoney(item.totalMinor, currency)}`,
          ),
        ]
      : [];

  const text = [
    `Hello ${input.customerName},`,
    "",
    `Thank you for your payment to ${BRAND_CONFIG.productName}.`,
    ...details.map((row) => `${row.label}: ${row.value}`),
    ...itemLines,
    formatTextFooter(safeInvoiceUrl),
  ].join("\n");

  return { subject, html, text };
}

export interface EnquiryConfirmationEmailInput {
  fullName: string;
  domain: string;
  submissionType?: string;
  referenceId?: string;
  subjectOrTopic?: string;
  preferredDate?: string;
  deliveryMode?: string;
}

export function enquiryConfirmationEmail(input: EnquiryConfirmationEmailInput): RenderedEmail {
  const domainNormalized = input.domain.trim().toUpperCase();
  const submissionType = (input.submissionType ?? "ENQUIRY").trim().toUpperCase();
  const subject = sanitizeSubject(
    `${domainNormalized} ${submissionType} Received | ${BRAND_CONFIG.productName}`,
  );
  const title = "Enquiry & Booking Confirmation";

  const details: Array<{ label: string; value: string }> = [
    { label: "Area", value: domainNormalized },
    { label: "Submission Type", value: submissionType },
  ];
  if (input.referenceId?.trim()) {
    details.push({ label: "Reference ID", value: input.referenceId.trim() });
  }
  if (input.subjectOrTopic?.trim()) {
    details.push({ label: "Topic", value: input.subjectOrTopic.trim() });
  }
  if (input.preferredDate?.trim()) {
    details.push({ label: "Preferred Date", value: input.preferredDate.trim() });
  }
  if (input.deliveryMode?.trim()) {
    details.push({ label: "Delivery Mode", value: input.deliveryMode.trim() });
  }

  const bodyHtml = `
    <p style="margin:0 0 12px 0;">Hello ${escapeHtml(input.fullName)},</p>
    <p style="margin:0 0 12px 0;">We have received your ${escapeHtml(submissionType.toLowerCase())} for <strong>${escapeHtml(BRAND_CONFIG.productName)}</strong> (${escapeHtml(domainNormalized)}). Our team will review your request and respond shortly.</p>
    ${renderDetailTable(details)}
  `;

  const html = renderBrandLayout({
    title,
    preheader: `We received your ${domainNormalized} ${submissionType.toLowerCase()}.`,
    bodyHtml,
  });

  const text = [
    `Hello ${input.fullName},`,
    "",
    `We have received your ${submissionType.toLowerCase()} for ${BRAND_CONFIG.productName} (${domainNormalized}).`,
    ...details.map((row) => `${row.label}: ${row.value}`),
    formatTextFooter(),
  ].join("\n");

  return { subject, html, text };
}

export interface AccountDeletionConfirmationEmailInput {
  fullName?: string;
  recipientName?: string;
  deletionReceiptId: string;
  erasedAt: string;
  anonymizedInvoicesCount?: number;
}

export function accountDeletionConfirmationEmail(
  input: AccountDeletionConfirmationEmailInput,
): RenderedEmail {
  const displayName = input.fullName?.trim() || input.recipientName?.trim() || "Account Holder";
  const subject = sanitizeSubject(
    `Account Erasure Confirmation (${input.deletionReceiptId}) | ${BRAND_CONFIG.productName}`,
  );
  const title = "NDPA Account Erasure Confirmation";

  const details: Array<{ label: string; value: string }> = [
    { label: "Deletion Receipt ID", value: input.deletionReceiptId },
    { label: "Erased At", value: input.erasedAt },
    { label: "Data Controller", value: BRAND_CONFIG.legalEntity },
  ];
  if (typeof input.anonymizedInvoicesCount === "number") {
    details.push({
      label: "Statutory Invoices Anonymized",
      value: String(input.anonymizedInvoicesCount),
    });
  }

  const bodyHtml = `
    <p style="margin:0 0 12px 0;">Hello ${escapeHtml(displayName)},</p>
    <p style="margin:0 0 12px 0;">In accordance with the Nigeria Data Protection Act (NDPA) 2023, your ${escapeHtml(BRAND_CONFIG.productName)} account and personal profile records (including CVs, job alerts, and active sessions) have been permanently erased.</p>
    ${renderDetailTable(details)}
    <p style="margin:12px 0 0 0;">Any statutory tax/invoice records required by law have been stripped of personal identifiers. For NDPA privacy inquiries, contact <a href="mailto:${escapeHtml(BRAND_CONFIG.privacyEmail)}" style="color:${BVODAC_PALETTE.navy};">${escapeHtml(BRAND_CONFIG.privacyEmail)}</a>.</p>
  `;

  const html = renderBrandLayout({
    title,
    preheader: `Your ${BRAND_CONFIG.productName} account erasure receipt: ${input.deletionReceiptId}.`,
    bodyHtml,
  });

  const text = [
    `Hello ${displayName},`,
    "",
    `In accordance with NDPA 2023, your ${BRAND_CONFIG.productName} account and personal profile data have been permanently erased.`,
    ...details.map((row) => `${row.label}: ${row.value}`),
    "",
    `Statutory invoice records required by law have been anonymized. For NDPA queries, contact ${BRAND_CONFIG.privacyEmail}.`,
    formatTextFooter(),
  ].join("\n");

  return { subject, html, text };
}
