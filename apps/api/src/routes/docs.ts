import { BRAND_CONFIG, BVODAC_PALETTE, SEMANTIC_COLORS, TYPOGRAPHY } from "@xjobs/config";
import type { FastifyInstance } from "fastify";

interface OpenApiRouteDef {
  method: "get" | "post" | "put" | "patch" | "delete";
  path: string;
  tag: string;
  summary: string;
  auth?: boolean;
  responses: Record<string, { description: string }>;
}

const API_ROUTES: readonly OpenApiRouteDef[] = [
  { method: "get", path: "/health", tag: "System", summary: "Health probe", responses: { "200": { description: "Service healthy" } } },
  { method: "get", path: "/api/v1/openapi.json", tag: "System", summary: "OpenAPI 3.1.0 specification", responses: { "200": { description: "OpenAPI JSON" } } },
  { method: "get", path: "/docs", tag: "System", summary: "Interactive HTML API reference", responses: { "200": { description: "HTML documentation" } } },
  { method: "post", path: "/api/v1/auth/register", tag: "Auth & NDPA", summary: "Register candidate or employer with NDPA consent", responses: { "201": { description: "Registered" }, "400": { description: "Validation error" }, "409": { description: "Duplicate email" } } },
  { method: "post", path: "/api/v1/auth/login", tag: "Auth & NDPA", summary: "Authenticate with email and password", responses: { "200": { description: "Authenticated or MFA challenge" }, "401": { description: "Invalid credentials" }, "429": { description: "Rate limited" } } },
  { method: "post", path: "/api/v1/auth/logout", tag: "Auth & NDPA", summary: "Revoke current session", auth: true, responses: { "200": { description: "Logged out" } } },
  { method: "post", path: "/api/v1/auth/mfa/setup", tag: "Auth & NDPA", summary: "Generate TOTP MFA secret and backup codes", auth: true, responses: { "200": { description: "MFA setup details" }, "409": { description: "Already enrolled" } } },
  { method: "post", path: "/api/v1/auth/mfa/verify", tag: "Auth & NDPA", summary: "Verify TOTP or backup code", auth: true, responses: { "200": { description: "MFA verified" }, "401": { description: "Invalid code" } } },
  { method: "get", path: "/api/v1/auth/me", tag: "Auth & NDPA", summary: "Get authenticated user and RBAC permissions", auth: true, responses: { "200": { description: "User profile & permissions" } } },
  { method: "get", path: "/api/v1/ndpa/privacy-notice", tag: "Auth & NDPA", summary: "Get versioned NDPA 2023 privacy notice", responses: { "200": { description: "Privacy notice" } } },
  { method: "get", path: "/api/v1/ndpa/consents", tag: "Auth & NDPA", summary: "Get user consent records", auth: true, responses: { "200": { description: "User consents" } } },
  { method: "put", path: "/api/v1/ndpa/consents", tag: "Auth & NDPA", summary: "Update optional NDPA consents", auth: true, responses: { "200": { description: "Updated consents" } } },
  { method: "post", path: "/api/v1/account/delete", tag: "Auth & NDPA", summary: "NDPA self-service account deletion and PII erasure", auth: true, responses: { "200": { description: "Account erased" } } },
  { method: "get", path: "/api/v1/jobs", tag: "Jobs & Candidates", summary: "Search approved jobs", responses: { "200": { description: "Paginated jobs" } } },
  { method: "get", path: "/api/v1/jobs/{id}", tag: "Jobs & Candidates", summary: "Get approved job details", responses: { "200": { description: "Job details" }, "404": { description: "Not found" } } },
  { method: "post", path: "/api/v1/jobs/{id}/apply", tag: "Jobs & Candidates", summary: "Apply to a job", auth: true, responses: { "201": { description: "Application submitted" } } },
  { method: "get", path: "/api/v1/candidate/profile", tag: "Jobs & Candidates", summary: "Get candidate profile", auth: true, responses: { "200": { description: "Candidate profile" } } },
  { method: "put", path: "/api/v1/candidate/profile", tag: "Jobs & Candidates", summary: "Update candidate profile", auth: true, responses: { "200": { description: "Updated profile" } } },
  { method: "post", path: "/api/v1/candidate/cv", tag: "Jobs & Candidates", summary: "Upload CV (PDF/DOCX, max 5MB, magic-byte validated)", auth: true, responses: { "201": { description: "CV uploaded" } } },
  { method: "get", path: "/api/v1/candidate/cv/{id}", tag: "Jobs & Candidates", summary: "Download CV file", auth: true, responses: { "200": { description: "Binary CV file" } } },
  { method: "get", path: "/api/v1/candidate/saved-jobs", tag: "Jobs & Candidates", summary: "List saved jobs", auth: true, responses: { "200": { description: "Saved jobs" } } },
  { method: "post", path: "/api/v1/candidate/saved-jobs/{jobId}", tag: "Jobs & Candidates", summary: "Save a job", auth: true, responses: { "201": { description: "Saved" } } },
  { method: "delete", path: "/api/v1/candidate/saved-jobs/{jobId}", tag: "Jobs & Candidates", summary: "Remove saved job", auth: true, responses: { "200": { description: "Removed" } } },
  { method: "get", path: "/api/v1/candidate/alerts", tag: "Jobs & Candidates", summary: "List job alerts", auth: true, responses: { "200": { description: "Job alerts" } } },
  { method: "post", path: "/api/v1/candidate/alerts", tag: "Jobs & Candidates", summary: "Create job alert", auth: true, responses: { "201": { description: "Created" } } },
  { method: "delete", path: "/api/v1/candidate/alerts/{id}", tag: "Jobs & Candidates", summary: "Delete job alert", auth: true, responses: { "200": { description: "Deleted" } } },
  { method: "get", path: "/api/v1/candidate/applications", tag: "Jobs & Candidates", summary: "List candidate applications", auth: true, responses: { "200": { description: "Applications" } } },
  { method: "get", path: "/api/v1/career-services", tag: "Career Services", summary: "List career services catalogue", responses: { "200": { description: "Catalogue" } } },
  { method: "post", path: "/api/v1/career-services/ats-score", tag: "Career Services", summary: "Score CV ATS compatibility and generate interview prep", responses: { "200": { description: "ATS assessment" } } },
  { method: "post", path: "/api/v1/career-services/orders", tag: "Career Services", summary: "Create career service order", auth: true, responses: { "201": { description: "Order created" } } },
  { method: "get", path: "/api/v1/career-services/orders", tag: "Career Services", summary: "List user career orders", auth: true, responses: { "200": { description: "Orders" } } },
  { method: "get", path: "/api/v1/career-services/orders/{id}", tag: "Career Services", summary: "Get career order details", auth: true, responses: { "200": { description: "Order" } } },
  { method: "get", path: "/api/v1/employer/profile", tag: "Employers", summary: "Get employer profile", auth: true, responses: { "200": { description: "Profile" } } },
  { method: "put", path: "/api/v1/employer/profile", tag: "Employers", summary: "Update employer profile", auth: true, responses: { "200": { description: "Updated profile" } } },
  { method: "post", path: "/api/v1/employer/verification", tag: "Employers", summary: "Submit KYB verification", auth: true, responses: { "200": { description: "Submitted" } } },
  { method: "get", path: "/api/v1/employer/jobs", tag: "Employers", summary: "List employer jobs", auth: true, responses: { "200": { description: "Jobs" } } },
  { method: "post", path: "/api/v1/employer/jobs", tag: "Employers", summary: "Post a job (requires verified employer)", auth: true, responses: { "201": { description: "Job created" } } },
  { method: "patch", path: "/api/v1/employer/jobs/{id}", tag: "Employers", summary: "Update employer job", auth: true, responses: { "200": { description: "Job updated" } } },
  { method: "get", path: "/api/v1/employer/jobs/{id}/applications", tag: "Employers", summary: "List applications for employer job", auth: true, responses: { "200": { description: "Applications" } } },
  { method: "patch", path: "/api/v1/employer/applications/{appId}", tag: "Employers", summary: "Shortlist or update application status", auth: true, responses: { "200": { description: "Updated" } } },
  { method: "post", path: "/api/v1/employer/applications/{appId}/onboard-hris", tag: "Employers", summary: "Push hired candidate into Frappe HR onboarding", auth: true, responses: { "200": { description: "Onboarding queued or synced" } } },
  { method: "post", path: "/api/v1/employer/bulk-recruitment", tag: "Employers", summary: "Request bulk/project recruitment", auth: true, responses: { "201": { description: "Submitted" } } },
  { method: "get", path: "/api/v1/employer/billing", tag: "Employers", summary: "Get employer billing and invoices", auth: true, responses: { "200": { description: "Billing summary" } } },
  { method: "get", path: "/api/v1/talent-network", tag: "Talent & Community", summary: "Browse opt-in talent network", responses: { "200": { description: "Talent profiles" } } },
  { method: "put", path: "/api/v1/talent-network/profile", tag: "Talent & Community", summary: "Update talent network profile", auth: true, responses: { "200": { description: "Updated" } } },
  { method: "get", path: "/api/v1/community/posts", tag: "Talent & Community", summary: "List published community posts", responses: { "200": { description: "Posts" } } },
  { method: "post", path: "/api/v1/community/posts", tag: "Talent & Community", summary: "Create community post", auth: true, responses: { "201": { description: "Created" } } },
  { method: "post", path: "/api/v1/community/posts/{id}/comments", tag: "Talent & Community", summary: "Comment on community post", auth: true, responses: { "201": { description: "Created" } } },
  { method: "post", path: "/api/v1/enquiries/contact", tag: "Talent & Community", summary: "Submit contact enquiry", responses: { "201": { description: "Submitted" } } },
  { method: "get", path: "/api/v1/content/public", tag: "Talent & Community", summary: "Get public pricing, FAQ, About, Terms", responses: { "200": { description: "Public content" } } },
  { method: "get", path: "/api/v1/academy/programs", tag: "Future Activation", summary: "List Academy programs", responses: { "200": { description: "Programs" } } },
  { method: "post", path: "/api/v1/academy/enquiries", tag: "Future Activation", summary: "Submit Academy enquiry", responses: { "201": { description: "Submitted" } } },
  { method: "post", path: "/api/v1/academy/bookings", tag: "Future Activation", summary: "Submit Academy booking", responses: { "201": { description: "Booked" } } },
  { method: "post", path: "/api/v1/academy/certificates/issue", tag: "Future Activation", summary: "Issue verifiable Academy completion certificate", responses: { "201": { description: "Certificate issued" } } },
  { method: "get", path: "/api/v1/academy/certificates/{code}", tag: "Future Activation", summary: "Verify Academy completion certificate by code", responses: { "200": { description: "Certificate details" }, "404": { description: "Not found" } } },
  { method: "get", path: "/api/v1/hr-solutions/packages", tag: "Future Activation", summary: "List HR Solutions packages", responses: { "200": { description: "Packages" } } },
  { method: "post", path: "/api/v1/hr-solutions/enquiries", tag: "Future Activation", summary: "Submit HR Solutions enquiry", responses: { "201": { description: "Submitted" } } },
  { method: "post", path: "/api/v1/hr-solutions/bookings", tag: "Future Activation", summary: "Submit HR Solutions booking", responses: { "201": { description: "Booked" } } },
  { method: "get", path: "/api/v1/partnerships/tiers", tag: "Future Activation", summary: "List Partnership tiers", responses: { "200": { description: "Tiers" } } },
  { method: "post", path: "/api/v1/partnerships/enquiries", tag: "Future Activation", summary: "Submit Partnership enquiry", responses: { "201": { description: "Submitted" } } },
  { method: "post", path: "/api/v1/partnerships/bookings", tag: "Future Activation", summary: "Submit Partnership booking", responses: { "201": { description: "Booked" } } },
  { method: "post", path: "/api/v1/payments/checkout", tag: "Payments & Invoices", summary: "Initialize payment checkout", auth: true, responses: { "201": { description: "Checkout initialized" } } },
  { method: "get", path: "/api/v1/payments/verify/{reference}", tag: "Payments & Invoices", summary: "Verify and settle payment", auth: true, responses: { "200": { description: "Verification result" } } },
  { method: "post", path: "/api/v1/payments/webhooks/{provider}", tag: "Payments & Invoices", summary: "Raw-body payment webhook receiver", responses: { "200": { description: "Processed" }, "401": { description: "Invalid signature" } } },
  { method: "get", path: "/api/v1/invoices", tag: "Payments & Invoices", summary: "List user invoices", auth: true, responses: { "200": { description: "Invoices" } } },
  { method: "get", path: "/api/v1/invoices/{id}", tag: "Payments & Invoices", summary: "Get invoice by ID", auth: true, responses: { "200": { description: "Invoice" } } },
  { method: "get", path: "/api/v1/admin/employers/pending", tag: "Admin Console", summary: "List pending KYB employers", auth: true, responses: { "200": { description: "Pending employers" } } },
  { method: "patch", path: "/api/v1/admin/employers/{id}/verify", tag: "Admin Console", summary: "Verify or reject employer", auth: true, responses: { "200": { description: "Updated" } } },
  { method: "get", path: "/api/v1/admin/jobs/pending", tag: "Admin Console", summary: "List pending jobs", auth: true, responses: { "200": { description: "Pending jobs" } } },
  { method: "patch", path: "/api/v1/admin/jobs/{id}/moderate", tag: "Admin Console", summary: "Approve, reject, or archive job", auth: true, responses: { "200": { description: "Moderated" } } },
  { method: "get", path: "/api/v1/admin/career-orders", tag: "Admin Console", summary: "List career orders", auth: true, responses: { "200": { description: "Orders" } } },
  { method: "patch", path: "/api/v1/admin/career-orders/{id}", tag: "Admin Console", summary: "Update career order delivery", auth: true, responses: { "200": { description: "Updated" } } },
  { method: "patch", path: "/api/v1/admin/community/posts/{id}", tag: "Admin Console", summary: "Moderate community post", auth: true, responses: { "200": { description: "Updated" } } },
  { method: "put", path: "/api/v1/admin/content/public", tag: "Admin Console", summary: "Update public site content", auth: true, responses: { "200": { description: "Updated" } } },
  { method: "get", path: "/api/v1/admin/users", tag: "Admin Console", summary: "List users", auth: true, responses: { "200": { description: "Users" } } },
  { method: "patch", path: "/api/v1/admin/users/{id}", tag: "Admin Console", summary: "Update user status or role", auth: true, responses: { "200": { description: "Updated" } } },
  { method: "get", path: "/api/v1/admin/enquiries", tag: "Admin Console", summary: "List enquiries and bookings", auth: true, responses: { "200": { description: "Enquiries" } } },
  { method: "patch", path: "/api/v1/admin/enquiries/{id}", tag: "Admin Console", summary: "Update enquiry status or bulk quote", auth: true, responses: { "200": { description: "Updated" } } },
  { method: "get", path: "/api/v1/admin/payments", tag: "Admin Console", summary: "Finance payments & refund logs", auth: true, responses: { "200": { description: "Transactions and refunds" }, "403": { description: "Finance role required" } } },
  { method: "post", path: "/api/v1/admin/refunds", tag: "Admin Console", summary: "Issue audited payment refund", auth: true, responses: { "200": { description: "Refund issued" }, "403": { description: "Finance role required" } } },
  { method: "get", path: "/api/v1/admin/analytics", tag: "Admin Console", summary: "Owner analytics dashboard metrics", auth: true, responses: { "200": { description: "Analytics" }, "403": { description: "Super Admin required" } } },
];

export function buildOpenApiDocument(): Record<string, unknown> {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const route of API_ROUTES) {
    const pathEntry = paths[route.path] ?? {};
    pathEntry[route.method] = {
      tags: [route.tag],
      summary: route.summary,
      ...(route.auth ? { security: [{ bearerAuth: [] }] } : {}),
      responses: route.responses,
    };
    paths[route.path] = pathEntry;
  }

  return {
    openapi: "3.1.0",
    info: {
      title: `${BRAND_CONFIG.productName} REST API`,
      version: "0.1.0",
      description: `${BRAND_CONFIG.tagline} — ${BRAND_CONFIG.attribution}.`,
      contact: {
        name: BRAND_CONFIG.legalEntity,
        email: BRAND_CONFIG.supportEmail,
        url: BRAND_CONFIG.domains.web,
      },
    },
    servers: [
      { url: BRAND_CONFIG.domains.api, description: "Production API" },
      { url: "http://localhost:4000", description: "Local development API" },
    ],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: "http",
          scheme: "bearer",
          bearerFormat: "JWT",
        },
      },
    },
    paths,
  };
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function slugifyTag(tag: string): string {
  return tag
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

function getMethodBadgeStyle(method: OpenApiRouteDef["method"]): string {
  switch (method) {
    case "get":
      return `background-color:${SEMANTIC_COLORS.infoBg};color:${SEMANTIC_COLORS.infoText};border:1px solid rgba(30,58,138,0.22);`;
    case "post":
      return `background-color:${BVODAC_PALETTE.navy};color:${BVODAC_PALETTE.white};border:1px solid ${BVODAC_PALETTE.navy};`;
    case "put":
    case "patch":
      return `background-color:${SEMANTIC_COLORS.warningBg};color:${SEMANTIC_COLORS.warningText};border:1px solid rgba(180,83,9,0.25);`;
    case "delete":
      return `background-color:${SEMANTIC_COLORS.dangerBg};color:${SEMANTIC_COLORS.dangerText};border:1px solid rgba(213,45,58,0.25);`;
  }
}

function renderDocsHtml(): string {
  const headingFont = TYPOGRAPHY.headingFontStack.replace(/"/g, "'");
  const bodyFont = TYPOGRAPHY.bodyFontStack.replace(/"/g, "'");

  const groups = new Map<string, OpenApiRouteDef[]>();
  for (const route of API_ROUTES) {
    const bucket = groups.get(route.tag) ?? [];
    bucket.push(route);
    groups.set(route.tag, bucket);
  }

  const totalEndpoints = API_ROUTES.length;
  const protectedCount = API_ROUTES.filter((r) => Boolean(r.auth)).length;
  const publicCount = totalEndpoints - protectedCount;
  const domainCount = groups.size;

  const sidebarLinks = Array.from(groups.entries())
    .map(([tag, items]) => {
      const slug = slugifyTag(tag);
      return `<a class="toc-link" href="#domain-${escapeHtml(slug)}"><span>${escapeHtml(tag)}</span><span class="toc-count">${items.length}</span></a>`;
    })
    .join("");

  const domainSections = Array.from(groups.entries())
    .map(([tag, items]) => {
      const slug = slugifyTag(tag);
      const rows = items
        .map((r) => {
          const authBadge = r.auth
            ? `<span class="pill pill-auth">Bearer JWT</span>`
            : `<span class="pill pill-public">Public</span>`;
          const statusCodes = Object.keys(r.responses)
            .map((code) => `<span class="status-code">${escapeHtml(code)}</span>`)
            .join("");

          return `
            <tr>
              <td data-label="Method"><span class="method-pill" style="${getMethodBadgeStyle(r.method)}">${escapeHtml(r.method)}</span></td>
              <td data-label="Endpoint"><code class="endpoint-path">${escapeHtml(r.path)}</code></td>
              <td data-label="Auth">${authBadge}</td>
              <td data-label="Responses"><div class="status-list">${statusCodes}</div></td>
              <td data-label="Summary" class="summary-cell">${escapeHtml(r.summary)}</td>
            </tr>`;
        })
        .join("");

      return `
        <section id="domain-${escapeHtml(slug)}" class="domain-section">
          <details open class="domain-card">
            <summary class="domain-summary">
              <span class="domain-name">${escapeHtml(tag)}</span>
              <span class="domain-meta">${items.length} endpoint${items.length === 1 ? "" : "s"}</span>
            </summary>
            <div class="table-wrap">
              <table class="endpoint-table">
                <thead>
                  <tr>
                    <th scope="col">Method</th>
                    <th scope="col">Endpoint</th>
                    <th scope="col">Access</th>
                    <th scope="col">Status</th>
                    <th scope="col">Summary</th>
                  </tr>
                </thead>
                <tbody>
                  ${rows}
                </tbody>
              </table>
            </div>
          </details>
        </section>`;
    })
    .join("");

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="theme-color" content="${BVODAC_PALETTE.navy}" />
  <title>${escapeHtml(BRAND_CONFIG.productName)} API Reference</title>
  <style>
    :root {
      --navy: ${BVODAC_PALETTE.navy};
      --navy-hover: ${SEMANTIC_COLORS.primaryHover};
      --navy-tint: ${SEMANTIC_COLORS.successBg};
      --royal: ${SEMANTIC_COLORS.infoText};
      --crimson: ${BVODAC_PALETTE.crimson};
      --crimson-hover: ${SEMANTIC_COLORS.accentHover};
      --white: ${BVODAC_PALETTE.white};
      --muted: ${BVODAC_PALETTE.surfaceMuted};
      --slate: ${BVODAC_PALETTE.slate};
      --ink: ${BVODAC_PALETTE.ink};
      --border: ${SEMANTIC_COLORS.border};
    }
    *, *::before, *::after { box-sizing: border-box; }
    body {
      margin: 0;
      background-color: var(--muted);
      color: var(--ink);
      font-family: ${bodyFont};
      line-height: 1.5;
      -webkit-font-smoothing: antialiased;
    }
    .skip-link {
      position: absolute;
      left: -9999px;
      top: 0;
      z-index: 100;
      background: var(--white);
      color: var(--navy);
      padding: 10px 16px;
      border-radius: 8px;
      font-weight: 700;
      text-decoration: none;
      border: 2px solid var(--crimson);
    }
    .skip-link:focus { left: 16px; top: 16px; }
    .hero {
      background: linear-gradient(135deg, var(--navy-hover) 0%, var(--navy) 55%, var(--royal) 100%);
      color: var(--white);
      border-bottom: 4px solid var(--crimson);
      padding: 32px 24px;
    }
    .container { max-width: 1240px; margin: 0 auto; }
    .hero-top {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
    }
    .brand-row { display: flex; align-items: center; gap: 12px; }
    .brand-mark {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 42px;
      height: 42px;
      border-radius: 10px;
      background-color: var(--crimson);
      color: var(--white);
      font-weight: 800;
      font-size: 14px;
      letter-spacing: 0.04em;
    }
    .kicker {
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: rgba(255,255,255,0.8);
    }
    h1 {
      margin: 8px 0 6px 0;
      font-family: ${headingFont};
      font-size: clamp(24px, 3vw, 32px);
      line-height: 1.15;
      color: var(--white);
    }
    .subtitle { margin: 0; font-size: 14px; color: rgba(255,255,255,0.88); max-width: 720px; }
    .hero-actions { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 18px; }
    .btn {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 9px 15px;
      border-radius: 8px;
      font-size: 13px;
      font-weight: 600;
      text-decoration: none;
      transition: background-color 150ms ease, transform 150ms ease;
    }
    .btn-primary { background: var(--crimson); color: var(--white); }
    .btn-primary:hover { background: var(--crimson-hover); }
    .btn-outline { background: rgba(255,255,255,0.12); color: var(--white); border: 1px solid rgba(255,255,255,0.3); }
    .btn-outline:hover { background: rgba(255,255,255,0.2); }
    .stats-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
      gap: 12px;
      margin-top: 22px;
    }
    .stat-card {
      background: rgba(255,255,255,0.1);
      border: 1px solid rgba(255,255,255,0.18);
      border-radius: 12px;
      padding: 12px 14px;
    }
    .stat-label { font-size: 11px; text-transform: uppercase; letter-spacing: 0.06em; color: rgba(255,255,255,0.75); }
    .stat-value { font-family: ${headingFont}; font-size: 22px; font-weight: 700; color: var(--white); font-variant-numeric: tabular-nums; }
    .layout {
      max-width: 1240px;
      margin: 28px auto;
      padding: 0 24px 48px 24px;
      display: grid;
      grid-template-columns: 260px minmax(0, 1fr);
      gap: 24px;
      align-items: start;
    }
    .sidebar {
      position: sticky;
      top: 20px;
      background: var(--white);
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 16px;
      box-shadow: 0 2px 10px rgba(20,39,78,0.05);
    }
    .sidebar-title {
      margin: 0 0 10px 0;
      font-family: ${headingFont};
      font-size: 12px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--slate);
    }
    .toc-nav { display: flex; flex-direction: column; gap: 4px; }
    .toc-link {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 8px 10px;
      border-radius: 8px;
      text-decoration: none;
      font-size: 13px;
      font-weight: 500;
      color: var(--ink);
    }
    .toc-link:hover { background: var(--muted); color: var(--navy); }
    .toc-count {
      font-size: 11px;
      font-weight: 700;
      padding: 2px 8px;
      border-radius: 999px;
      background: var(--navy-tint);
      color: var(--navy);
      font-variant-numeric: tabular-nums;
    }
    .content { display: flex; flex-direction: column; gap: 18px; min-width: 0; }
    .section-heading {
      margin: 0 0 4px 0;
      font-family: ${headingFont};
      font-size: 18px;
      color: var(--navy);
    }
    .domain-card {
      background: var(--white);
      border: 1px solid var(--border);
      border-radius: 14px;
      overflow: hidden;
      box-shadow: 0 2px 10px rgba(20,39,78,0.05);
    }
    .domain-summary {
      list-style: none;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 14px 18px;
      background: var(--navy);
      color: var(--white);
      font-family: ${headingFont};
      font-weight: 600;
      font-size: 15px;
    }
    .domain-summary::-webkit-details-marker { display: none; }
    .domain-meta {
      font-size: 12px;
      font-weight: 600;
      padding: 3px 10px;
      border-radius: 999px;
      background: rgba(255,255,255,0.16);
      color: var(--white);
      font-variant-numeric: tabular-nums;
    }
    .table-wrap { overflow-x: auto; }
    .endpoint-table { width: 100%; border-collapse: collapse; }
    .endpoint-table th {
      text-align: left;
      padding: 10px 14px;
      font-family: ${headingFont};
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--slate);
      background: var(--muted);
      border-bottom: 1px solid var(--border);
    }
    .endpoint-table td {
      padding: 12px 14px;
      border-bottom: 1px solid var(--border);
      font-size: 13px;
      vertical-align: middle;
    }
    .endpoint-table tr:last-child td { border-bottom: none; }
    .endpoint-table tr:hover td { background: rgba(243,245,248,0.65); }
    .method-pill {
      display: inline-block;
      min-width: 62px;
      text-align: center;
      padding: 3px 8px;
      border-radius: 6px;
      font-size: 11px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }
    .endpoint-path {
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 12.5px;
      font-weight: 600;
      color: var(--navy);
      word-break: break-word;
    }
    .pill {
      display: inline-block;
      padding: 2px 9px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 600;
      white-space: nowrap;
    }
    .pill-auth { background: ${SEMANTIC_COLORS.dangerBg}; color: ${SEMANTIC_COLORS.dangerText}; }
    .pill-public { background: var(--navy-tint); color: var(--navy); }
    .status-list { display: flex; flex-wrap: wrap; gap: 4px; }
    .status-code {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 11px;
      font-weight: 600;
      padding: 2px 6px;
      border-radius: 4px;
      background: var(--muted);
      color: var(--ink);
      border: 1px solid var(--border);
    }
    .summary-cell { color: var(--ink); }
    .docs-footer {
      max-width: 1240px;
      margin: 0 auto;
      padding: 16px 24px 36px 24px;
      font-size: 12px;
      color: var(--slate);
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      gap: 8px;
      border-top: 1px solid var(--border);
    }
    a:focus-visible, summary:focus-visible {
      outline: 2px solid var(--crimson);
      outline-offset: 2px;
    }
    @media (max-width: 920px) {
      .layout { grid-template-columns: 1fr; padding: 0 16px 36px 16px; }
      .sidebar { position: static; }
      .toc-nav { flex-direction: row; flex-wrap: wrap; gap: 6px; }
      .toc-link { border: 1px solid var(--border); }
    }
    @media (prefers-reduced-motion: reduce) {
      * { transition-duration: 0.01ms !important; }
    }
  </style>
</head>
<body>
  <a class="skip-link" href="#api-endpoints">Skip to API endpoints</a>
  <header class="hero">
    <div class="container">
      <div class="hero-top">
        <div class="brand-row">
          <span class="brand-mark" aria-hidden="true">${escapeHtml(BRAND_CONFIG.shortCode)}</span>
          <div>
            <div class="kicker">${escapeHtml(BRAND_CONFIG.attribution)}</div>
            <div class="kicker">${escapeHtml(BRAND_CONFIG.logoTagline)}</div>
          </div>
        </div>
        <span class="pill" style="background:rgba(255,255,255,0.16);color:${BVODAC_PALETTE.white};">OpenAPI 3.1.0</span>
      </div>
      <h1>${escapeHtml(BRAND_CONFIG.productName)} Developer API Portal</h1>
      <p class="subtitle">${escapeHtml(BRAND_CONFIG.tagline)} Zero-JS, CSP-hardened reference covering authentication, NDPA privacy, jobs, career services, employers, payments, and RBAC administration.</p>
      <div class="hero-actions">
        <a class="btn btn-primary" href="/api/v1/openapi.json">Download OpenAPI 3.1 JSON</a>
        <a class="btn btn-outline" href="/health">Live Health Probe (/health)</a>
        <a class="btn btn-outline" href="${escapeHtml(BRAND_CONFIG.domains.web)}">Web Marketplace</a>
      </div>
      <div class="stats-grid">
        <div class="stat-card">
          <div class="stat-label">Total Endpoints</div>
          <div class="stat-value">${totalEndpoints}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">API Domains</div>
          <div class="stat-value">${domainCount}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">Bearer JWT Protected</div>
          <div class="stat-value">${protectedCount}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">Public Endpoints</div>
          <div class="stat-value">${publicCount}</div>
        </div>
      </div>
    </div>
  </header>

  <div class="layout">
    <aside class="sidebar">
      <h2 class="sidebar-title">API Domains</h2>
      <nav aria-label="API Domains" class="toc-nav">
        ${sidebarLinks}
      </nav>
    </aside>

    <main id="api-endpoints" tabindex="-1" class="content">
      <h2 class="section-heading">Endpoint Explorer</h2>
      ${domainSections}
    </main>
  </div>

  <footer class="docs-footer">
    <span>${escapeHtml(BRAND_CONFIG.legalEntity)} &middot; ${escapeHtml(BRAND_CONFIG.attribution)}</span>
    <span>Support: ${escapeHtml(BRAND_CONFIG.supportEmail)}</span>
  </footer>
</body>
</html>`;
}

export function registerDocsRoutes(app: FastifyInstance): void {
  const openApiDoc = buildOpenApiDocument();
  const docsHtml = renderDocsHtml();

  app.get("/", async (req, reply) => {
    const accept = typeof req.headers.accept === "string" ? req.headers.accept.toLowerCase() : "";
    if (accept.includes("text/html")) {
      return reply.redirect("/docs", 302);
    }
    return reply.code(200).send({
      status: "ok",
      productName: BRAND_CONFIG.productName,
      version: "0.1.0",
      docs: "/docs",
      openapi: "/api/v1/openapi.json",
      health: "/health",
    });
  });

  app.get("/api/v1/openapi.json", async (_req, reply) => {
    return reply.code(200).send(openApiDoc);
  });

  app.get("/docs", async (_req, reply) => {
    return reply
      .code(200)
      .header("content-type", "text/html; charset=utf-8")
      .header(
        "content-security-policy",
        "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
      )
      .send(docsHtml);
  });
}
