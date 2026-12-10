import { randomUUID } from "node:crypto";
import { BRAND_CONFIG, BVODAC_PALETTE, TYPOGRAPHY } from "@xjobs/config";
import { type DbHandle, createDb, emailOutbox, users } from "@xjobs/db";
import nodemailer from "nodemailer";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  SandboxEmailAdapter,
  SmtpEmailAdapter,
  accountDeletionConfirmationEmail,
  applicationStatusChangedEmail,
  applicationSubmittedEmail,
  careerOrderConfirmationEmail,
  createEmailAdapter,
  employerVerificationEmail,
  enquiryConfirmationEmail,
  escapeHtml,
  formatMoney,
  mfaSetupEmail,
  paymentReceiptEmail,
  renderBrandLayout,
  sanitizeHttpUrl,
  sanitizeSubject,
  welcomeEmail,
} from "../index.js";

let handle: DbHandle;

beforeAll(async () => {
  handle = await createDb({ mode: "pglite" });
  await handle.migrate();
});

afterAll(async () => {
  await handle.close();
});

describe("@xjobs/email SandboxEmailAdapter & PGlite email_outbox", () => {
  it("records sent emails in memory and clears cleanly", async () => {
    const adapter = new SandboxEmailAdapter();
    expect(adapter.provider).toBe("sandbox");

    const rendered = welcomeEmail({
      fullName: "Adaeze Okafor",
      role: "CANDIDATE",
      dashboardUrl: `${BRAND_CONFIG.domains.web}/candidate`,
    });

    const result = await adapter.send({
      to: "adaeze@example.ng",
      ...rendered,
      templateName: "welcome",
    });

    expect(result.provider).toBe("sandbox");
    expect(result.status).toBe("sent");
    expect(result.messageId).toMatch(/^sandbox-/);

    const sent = adapter.getSentEmails();
    expect(sent).toHaveLength(1);
    expect(sent[0]?.message.to).toBe("adaeze@example.ng");
    expect(sent[0]?.message.templateName).toBe("welcome");
    expect(sent[0]?.result.messageId).toBe(result.messageId);
    expect(sent[0]?.sentAt).toBeInstanceOf(Date);

    adapter.clear();
    expect(adapter.getSentEmails()).toHaveLength(0);
  });

  it("sanitizes subject CRLF and rejects invalid or header-injected recipients", async () => {
    const adapter = new SandboxEmailAdapter();
    const res = await adapter.send({
      to: "user@example.ng",
      subject: "Hello\r\nBcc: attacker@evil.test",
      html: "<p>Hi</p>",
      text: "Hi",
    });
    expect(res.status).toBe("sent");
    expect(adapter.getSentEmails()[0]?.message.subject).toBe("Hello Bcc: attacker@evil.test");

    await expect(
      adapter.send({
        to: "user@example.ng\r\nBcc: attacker@evil.test",
        subject: "Test",
        html: "<p>Hi</p>",
        text: "Hi",
      }),
    ).rejects.toThrow(/CR or LF/);

    await expect(
      adapter.send({
        to: "not-an-email",
        subject: "Test",
        html: "<p>Hi</p>",
        text: "Hi",
      }),
    ).rejects.toThrow(/valid email/);
  });

  it("persists emails to @xjobs/db email_outbox with null or real userId FK and safe clamping", async () => {
    const adapter = new SandboxEmailAdapter(handle.db);
    const rendered = enquiryConfirmationEmail({
      fullName: "Chidi Nwosu",
      domain: "ACADEMY",
      submissionType: "BOOKING",
      referenceId: "ENQ-2026-01",
    });

    const first = await adapter.send({
      to: "chidi@example.ng",
      ...rendered,
      templateName: "enquiry_confirmation",
      metadata: { userId: "not-a-valid-uuid" },
    });

    const outboxAfterFirst = await handle.db.select().from(emailOutbox);
    const row1 = outboxAfterFirst.find((r) => r.providerMessageId === first.messageId);

    expect(row1).toBeDefined();
    expect(row1?.userId).toBeNull();
    expect(row1?.recipientEmail).toBe("chidi@example.ng");
    expect(row1?.templateKey).toBe("enquiry_confirmation");
    expect(row1?.provider).toBe("sandbox");
    expect(row1?.status).toBe("SENT");
    expect(row1?.bodyHtml).toBe(rendered.html);
    expect(row1?.bodyText).toBe(rendered.text);
    expect(row1?.sentAt).toBeInstanceOf(Date);

    const [insertedUser] = await handle.db
      .insert(users)
      .values({
        email: "tunde.outbox@example.ng",
        passwordHash: "scrypt$00112233$44556677",
        fullName: "Tunde Bakare",
        role: "CANDIDATE",
      })
      .returning();

    const longTemplateName = "t".repeat(120);
    const second = await adapter.send({
      to: insertedUser!.email,
      subject: "Long template test",
      html: "<p>Body</p>",
      text: "Body",
      templateName: longTemplateName,
      metadata: { userId: insertedUser!.id },
    });

    const outboxAfterSecond = await handle.db.select().from(emailOutbox);
    const row2 = outboxAfterSecond.find((r) => r.providerMessageId === second.messageId);

    expect(row2?.userId).toBe(insertedUser!.id);
    expect(row2?.templateKey).toHaveLength(80);
  });
});

describe("@xjobs/email SmtpEmailAdapter & createEmailAdapter", () => {
  it("throws clear validation errors for missing SMTP host, from, or required auth", () => {
    expect(() => new SmtpEmailAdapter({ host: "smtp.example.test" })).toThrow(/'from'/);
    expect(() => new SmtpEmailAdapter({ from: "no-reply@example.test" })).toThrow(/host/);
    expect(
      () =>
        new SmtpEmailAdapter({
          host: "smtp.example.test",
          from: "no-reply@example.test",
          port: 0,
        }),
    ).toThrow(/port/);
    expect(
      () =>
        new SmtpEmailAdapter({
          host: "smtp.example.test",
          from: "no-reply@example.test",
          user: "only-user",
        }),
    ).toThrow(/both SMTP user and pass/);
    expect(
      () =>
        new SmtpEmailAdapter({
          host: "smtp.example.test",
          from: "no-reply@example.test",
          requireAuth: true,
        }),
    ).toThrow(/authentication is required/);
  });

  it("delegates to nodemailer jsonTransport offline without live network calls", async () => {
    const jsonTransporter = nodemailer.createTransport({ jsonTransport: true });
    const sendMailSpy = vi.spyOn(jsonTransporter, "sendMail");

    const adapter = new SmtpEmailAdapter({
      from: "no-reply@xjobs.bvodac.com",
      transporter: jsonTransporter,
    });
    expect(adapter.provider).toBe("smtp");

    const receipt = paymentReceiptEmail({
      customerName: "Ngozi Eze",
      invoiceNumber: "INV-2026-0042",
      reference: "PAY-REF-0042",
      amountMinor: 2500000,
      currency: "NGN",
      provider: "paystack",
      description: "ATS CV Rewrite",
    });

    const result = await adapter.send({
      to: "ngozi@example.ng",
      ...receipt,
      templateName: "payment_receipt",
    });

    expect(result.provider).toBe("smtp");
    expect(result.status).toBe("sent");
    expect(result.messageId.length).toBeGreaterThan(0);
    expect(sendMailSpy).toHaveBeenCalledTimes(1);
    expect(sendMailSpy).toHaveBeenCalledWith({
      from: "no-reply@xjobs.bvodac.com",
      to: "ngozi@example.ng",
      subject: receipt.subject,
      text: receipt.text,
      html: receipt.html,
    });
  });

  it("records FAILED status in email_outbox when SMTP transporter rejects", async () => {
    const failingTransporter = {
      sendMail: vi.fn().mockRejectedValue(new Error("SMTP connection refused")),
    };
    const adapter = new SmtpEmailAdapter(
      {
        from: "no-reply@xjobs.bvodac.com",
        transporter: failingTransporter,
      },
      handle.db,
    );

    await expect(
      adapter.send({
        to: "failed.smtp@example.ng",
        subject: "Failure Test",
        html: "<p>Test</p>",
        text: "Test",
        templateName: "mfa_setup",
      }),
    ).rejects.toThrow("SMTP connection refused");

    const allRows = await handle.db.select().from(emailOutbox);
    const rows = allRows.filter((r) => r.recipientEmail === "failed.smtp@example.ng");

    expect(rows).toHaveLength(1);
    expect(rows[0]?.provider).toBe("smtp");
    expect(rows[0]?.status).toBe("FAILED");
    expect(rows[0]?.errorMessage).toBe("SMTP connection refused");
  });

  it("selects adapter via createEmailAdapter for AppEnv-shaped and camelCase configs", () => {
    const defaultAdapter = createEmailAdapter(undefined, handle.db);
    expect(defaultAdapter).toBeInstanceOf(SandboxEmailAdapter);

    const sandboxEnvAdapter = createEmailAdapter({ EMAIL_PROVIDER: "sandbox" });
    expect(sandboxEnvAdapter).toBeInstanceOf(SandboxEmailAdapter);

    const smtpEnvAdapter = createEmailAdapter({
      EMAIL_PROVIDER: "smtp",
      SMTP_HOST: "smtp.example.test",
      SMTP_PORT: 587,
      SMTP_SECURE: false,
      SMTP_FROM: "no-reply@xjobs.bvodac.com",
    });
    expect(smtpEnvAdapter).toBeInstanceOf(SmtpEmailAdapter);

    const smtpCamelAdapter = createEmailAdapter({
      provider: "smtp",
      smtp: {
        host: "smtp.example.test",
        port: 465,
        secure: true,
        from: "no-reply@xjobs.bvodac.com",
      },
    });
    expect(smtpCamelAdapter).toBeInstanceOf(SmtpEmailAdapter);

    expect(() =>
      createEmailAdapter({
        NODE_ENV: "production",
        EMAIL_PROVIDER: "smtp",
        SMTP_HOST: "smtp.example.test",
        SMTP_FROM: "no-reply@xjobs.bvodac.com",
      }),
    ).toThrow(/authentication is required/);
  });
});

describe("@xjobs/email BVODAC templates, escaping & security", () => {
  it("renders all 9 templates with centralized brand tokens, BVODAC palette, and zero green/teal", () => {
    const renderedList = [
      welcomeEmail({
        fullName: "Kemi Adeyemi",
        role: "EMPLOYER",
        dashboardUrl: `${BRAND_CONFIG.domains.web}/employer`,
      }),
      mfaSetupEmail({
        fullName: "Musa Ibrahim",
        role: "FINANCE_ADMIN",
        action: "ENABLED",
        setupAt: "2026-11-27T07:00:00Z",
        securityUrl: `${BRAND_CONFIG.domains.admin}/security`,
      }),
      applicationSubmittedEmail({
        candidateName: "Bola Tinubu",
        jobTitle: "Senior Backend Engineer",
        companyName: "Lagos FinTech Ltd",
        location: "Lagos",
        applicationId: "APP-101",
        appliedAt: "2026-11-27T07:00:00Z",
        applicationsUrl: `${BRAND_CONFIG.domains.web}/candidate/applications`,
      }),
      applicationStatusChangedEmail({
        candidateName: "Bola Tinubu",
        jobTitle: "Senior Backend Engineer",
        companyName: "Lagos FinTech Ltd",
        newStatus: "SHORTLISTED",
        notes: "Interview slot sent for Friday.",
        applicationsUrl: `${BRAND_CONFIG.domains.web}/candidate/applications`,
      }),
      careerOrderConfirmationEmail({
        customerName: "Sadiq Umar",
        orderNumber: "ORD-2026-009",
        serviceTitle: "ATS-Friendly CV Optimization",
        amountMinor: 1500000,
        currency: "NGN",
        paymentStatus: "PAID",
        deliveryStatus: "IN_PROGRESS",
        turnaroundDays: 3,
        orderUrl: `${BRAND_CONFIG.domains.web}/careers/orders/ORD-2026-009`,
      }),
      employerVerificationEmail({
        companyName: "Abuja Energy Group",
        contactName: "Hauwa Bello",
        status: "VERIFIED",
        notes: "CAC RC document verified.",
        portalUrl: `${BRAND_CONFIG.domains.web}/employer`,
      }),
      paymentReceiptEmail({
        customerName: "Sadiq Umar",
        invoiceNumber: "INV-2026-0009",
        reference: "PAY-2026-0009",
        amountMinor: 1500000,
        currency: "NGN",
        provider: "flutterwave",
        lineItems: [
          {
            description: "ATS-Friendly CV Optimization",
            quantity: 1,
            totalMinor: 1500000,
          },
        ],
        issuedAt: "2026-11-27T07:00:00Z",
        invoiceUrl: `${BRAND_CONFIG.domains.web}/invoices/INV-2026-0009`,
      }),
      enquiryConfirmationEmail({
        fullName: "Amaka Obi",
        domain: "HR_SOLUTIONS",
        submissionType: "BOOKING",
        referenceId: "ENQ-55",
        subjectOrTopic: "SME HR Handbook Setup",
        preferredDate: "2026-12-02",
        deliveryMode: "VIRTUAL",
      }),
      accountDeletionConfirmationEmail({
        fullName: "Chinedu Okafor",
        deletionReceiptId: "DEL-2026-888",
        erasedAt: "2026-11-27T07:05:00Z",
        anonymizedInvoicesCount: 2,
      }),
    ];

    expect(renderedList).toHaveLength(9);

    for (const email of renderedList) {
      expect(email.subject.trim().length).toBeGreaterThan(0);
      expect(email.subject).toContain(BRAND_CONFIG.productName);
      expect(email.subject).not.toMatch(/bvodac/i);
      expect(email.html).toContain(BRAND_CONFIG.productName);
      expect(email.html).toContain(escapeHtml(BRAND_CONFIG.attribution));
      expect(email.html).toContain(BRAND_CONFIG.supportEmail);
      expect(email.html).not.toMatch(/bvodac/i);
      expect(email.html).toContain(BVODAC_PALETTE.navy);
      expect(email.html).toContain(BVODAC_PALETTE.crimson);
      expect(email.html).toContain(TYPOGRAPHY.headingFont);
      expect(email.html).toContain(TYPOGRAPHY.bodyFont);
      expect(email.html.toLowerCase()).not.toMatch(
        /green|teal|emerald|cyan|lime|aqua|chartreuse|olive/,
      );

      expect(email.text.trim().length).toBeGreaterThan(0);
      expect(email.text).toContain(BRAND_CONFIG.productName);
      expect(email.text).toContain(BRAND_CONFIG.attribution);
      expect(email.text).not.toMatch(/bvodac/i);
      expect(email.text).not.toMatch(/<\/?[a-z][\s\S]*>/i);
    }
  });

  it("escapes HTML/XSS payloads, sanitizes javascript: URLs, strips CRLF from subjects, and formats currencies", () => {
    expect(escapeHtml('<script>alert("xss")</script> & \'quote\'')).toBe(
      "&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt; &amp; &#39;quote&#39;",
    );
    expect(sanitizeHttpUrl("javascript:alert(1)")).toBeNull();
    expect(sanitizeHttpUrl("data:text/html,<script>alert(1)</script>")).toBeNull();
    expect(sanitizeHttpUrl("https://xjobs.ng/jobs")).toBe("https://xjobs.ng/jobs");
    expect(sanitizeSubject("Line 1\r\nBcc: evil@example.test\nLine 2")).toBe(
      "Line 1 Bcc: evil@example.test Line 2",
    );

    expect(formatMoney(1500000, "NGN")).toBe("₦15,000.00");
    expect(formatMoney(12550, "USD")).toBe("$125.50");
    expect(formatMoney(5000, "GBP")).toBe("£50.00");

    const xssEmail = applicationStatusChangedEmail({
      candidateName: '<img src=x onerror="alert(1)">',
      jobTitle: "Engineer\r\nInjected: Header",
      companyName: "<script>evil()</script>",
      newStatus: "REJECTED",
      notes: 'Details with "quotes" & <tags>',
      applicationsUrl: "javascript:alert(document.cookie)",
    });

    expect(xssEmail.subject).not.toMatch(/[\r\n]/);
    expect(xssEmail.html).not.toContain("<script>");
    expect(xssEmail.html).not.toContain("<img ");
    expect(xssEmail.html).not.toContain("javascript:");
    expect(xssEmail.html).toContain("&lt;script&gt;evil()&lt;/script&gt;");
    expect(xssEmail.html).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");

    const layoutNoCta = renderBrandLayout({
      title: "<b>Title</b>",
      preheader: "Preheader & <tag>",
      bodyHtml: "<p>Safe body</p>",
      ctaLabel: "Click",
      ctaUrl: "javascript:void(0)",
    });
    expect(layoutNoCta).toContain("&lt;b&gt;Title&lt;/b&gt;");
    expect(layoutNoCta).not.toContain("javascript:");
  });

  it("renders valid unbroken style attributes without double-quote truncation from TYPOGRAPHY font stacks", () => {
    const html = welcomeEmail({
      fullName: "Adaeze Okafor",
      role: "CANDIDATE",
      dashboardUrl: `${BRAND_CONFIG.domains.web}/candidate`,
    }).html;

    expect(html).not.toMatch(/style="[^"]*font-family:"/);
    expect(html).toContain(`font-family:'${TYPOGRAPHY.headingFont}'`);
    expect(html).toContain(`font-family:'${TYPOGRAPHY.bodyFont}'`);

    const styleMatches = [...html.matchAll(/style="([^"]*)"/g)];
    expect(styleMatches.length).toBeGreaterThanOrEqual(7);
    for (const match of styleMatches) {
      expect(match[1]).not.toContain('"');
    }
  });

  it("escapes untyped runtime quantity in paymentReceiptEmail and formats negative/non-finite amounts safely", () => {
    const receipt = paymentReceiptEmail({
      customerName: "Sadiq Umar",
      invoiceNumber: "INV-2026-0099",
      reference: "PAY-2026-0099",
      amountMinor: -50000,
      currency: "NGN",
      lineItems: [
        {
          description: "Refund Adjustment",
          quantity: '<img src=x onerror="alert(1)">' as unknown as number,
          totalMinor: -50000,
        },
      ],
    });

    expect(receipt.html).not.toContain("<img ");
    expect(receipt.html).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
    expect(receipt.html).toContain("-₦500.00");

    expect(formatMoney(-50000, "NGN")).toBe("-₦500.00");
    expect(formatMoney(-1250, "USD")).toBe("-$12.50");
    expect(formatMoney(-0, "NGN")).toBe("₦0.00");
    expect(() => formatMoney(Number.NaN, "NGN")).toThrow(RangeError);
    expect(() => formatMoney(Number.POSITIVE_INFINITY, "NGN")).toThrow(RangeError);
    expect(() => formatMoney(Number.NEGATIVE_INFINITY, "USD")).toThrow(RangeError);
  });
});

describe("@xjobs/email Iteration 2 security & resilience regressions", () => {
  it("rejects multi-recipient, malformed, whitespace, and NUL-byte recipients in both adapters", async () => {
    const sandbox = new SandboxEmailAdapter();
    const smtp = new SmtpEmailAdapter({
      from: "no-reply@xjobs.bvodac.com",
      transporter: nodemailer.createTransport({ jsonTransport: true }),
    });

    const invalidRecipients = [
      "victim@example.ng, attacker@evil.test",
      "victim@example.ng; attacker@evil.test",
      "@",
      "user@",
      "@example.com",
      "bad user@example.ng",
      "user@example.ng\u0000",
      "user@example.ng\u0000Bcc: evil@attacker.test",
      "Ada <ada@example.ng>",
    ];

    for (const badRecipient of invalidRecipients) {
      await expect(
        sandbox.send({
          to: badRecipient,
          subject: "Test",
          html: "<p>Test</p>",
          text: "Test",
        }),
      ).rejects.toThrow();

      await expect(
        smtp.send({
          to: badRecipient,
          subject: "Test",
          html: "<p>Test</p>",
          text: "Test",
        }),
      ).rejects.toThrow();
    }

    expect(() =>
      new SmtpEmailAdapter({
        from: "victim@example.ng, attacker@evil.test",
        transporter: nodemailer.createTransport({ jsonTransport: true }),
      }),
    ).toThrow();
  });

  it("strips NUL bytes and control characters before PGlite outbox persistence", async () => {
    const adapter = new SandboxEmailAdapter(handle.db);
    const result = await adapter.send({
      to: "nul.strip@example.ng",
      subject: "Header\u0000Inject\u0007Test",
      html: "<p>Hello\u0000World</p>",
      text: "Hello\u0000World",
      templateName: "custom\u0000tpl",
    });

    expect(adapter.getSentEmails().at(-1)?.message.subject).toBe("Header Inject Test");

    const rows = await handle.db.select().from(emailOutbox);
    const row = rows.find((r) => r.providerMessageId === result.messageId);
    expect(row).toBeDefined();
    expect(row?.subject).toBe("Header Inject Test");
    expect(row?.bodyHtml).toBe("<p>HelloWorld</p>");
    expect(row?.bodyText).toBe("HelloWorld");
    expect(row?.templateKey).toBe("custom tpl");
  });

  it("falls back to userId=null on nonexistent metadata.userId FK (23503) and links valid UUIDv7 users", async () => {
    const sandbox = new SandboxEmailAdapter(handle.db);
    const missingUserId = randomUUID();

    const fallbackRes = await sandbox.send({
      to: "stale.user@example.ng",
      subject: "Account Deletion Receipt",
      html: "<p>Erased</p>",
      text: "Erased",
      templateName: "account_deletion_confirmation",
      metadata: { userId: missingUserId },
    });

    const outboxAfterFallback = await handle.db.select().from(emailOutbox);
    const fallbackRow = outboxAfterFallback.find(
      (r) => r.providerMessageId === fallbackRes.messageId,
    );
    expect(fallbackRow).toBeDefined();
    expect(fallbackRow?.userId).toBeNull();

    const jsonTransporter = nodemailer.createTransport({ jsonTransport: true });
    const smtp = new SmtpEmailAdapter(
      {
        from: "no-reply@xjobs.bvodac.com",
        transporter: jsonTransporter,
      },
      handle.db,
    );

    const smtpFallbackRes = await smtp.send({
      to: "stale.smtp@example.ng",
      subject: "SMTP Stale User",
      html: "<p>OK</p>",
      text: "OK",
      metadata: { userId: randomUUID() },
    });
    const outboxAfterSmtpFallback = await handle.db.select().from(emailOutbox);
    const smtpFallbackRow = outboxAfterSmtpFallback.find(
      (r) => r.providerMessageId === smtpFallbackRes.messageId,
    );
    expect(smtpFallbackRow?.status).toBe("SENT");
    expect(smtpFallbackRow?.userId).toBeNull();

    const uuidv7Id = "01936c7a-1234-7abc-8def-0123456789ab";
    const [v7User] = await handle.db
      .insert(users)
      .values({
        id: uuidv7Id,
        email: "uuidv7.user@example.ng",
        passwordHash: "scrypt$00112233$44556677",
        fullName: "Nkechi Eze",
        role: "CANDIDATE",
      })
      .returning();

    const v7Res = await sandbox.send({
      to: v7User!.email,
      subject: "UUIDv7 User Link",
      html: "<p>Linked</p>",
      text: "Linked",
      metadata: { userId: uuidv7Id },
    });

    const outboxAfterV7 = await handle.db.select().from(emailOutbox);
    const v7Row = outboxAfterV7.find((r) => r.providerMessageId === v7Res.messageId);
    expect(v7Row?.userId).toBe(uuidv7Id);
  });

  it("does not log FAILED in email_outbox when SMTP sendMail succeeds and post-send DB outbox write fails", async () => {
    const sendMailSpy = vi.fn().mockResolvedValue({ messageId: "<delivered-123@example.test>" });
    const failingInsertDb = {
      insert: vi.fn().mockReturnValue({
        values: vi.fn().mockRejectedValue(new Error("Simulated post-send DB disconnect")),
      }),
    } as unknown as Parameters<typeof createEmailAdapter>[1];

    const adapter = new SmtpEmailAdapter(
      {
        from: "no-reply@xjobs.bvodac.com",
        transporter: { sendMail: sendMailSpy },
      },
      failingInsertDb,
    );

    await expect(
      adapter.send({
        to: "delivered@example.ng",
        subject: "Delivered Before DB Error",
        html: "<p>Delivered</p>",
        text: "Delivered",
      }),
    ).rejects.toThrow("Simulated post-send DB disconnect");

    expect(sendMailSpy).toHaveBeenCalledTimes(1);
    const insertCalls = (failingInsertDb as unknown as { insert: ReturnType<typeof vi.fn> }).insert
      .mock.results;
    expect(insertCalls).toHaveLength(1);
    const valuesMock = (
      insertCalls[0]?.value as { values: ReturnType<typeof vi.fn> } | undefined
    )?.values;
    expect(valuesMock).toHaveBeenCalledTimes(1);
    expect(valuesMock?.mock.calls[0]?.[0]).toMatchObject({ status: "SENT" });
  });

  it("returns deep-cloned records from SandboxEmailAdapter.getSentEmails() so caller mutations cannot alter internal state", async () => {
    const adapter = new SandboxEmailAdapter();
    await adapter.send({
      to: "clone.check@example.ng",
      subject: "Clone Isolation",
      html: "<p>Clone</p>",
      text: "Clone",
      metadata: { nested: { flag: true }, onNonCloneable: () => "ignored" },
    });

    const snapshot = adapter.getSentEmails();
    expect(snapshot).toHaveLength(1);
    const first = snapshot[0]!;
    first.message.to = "mutated@evil.test";
    first.message.subject = "Mutated Subject";
    (first.message.metadata as { nested: { flag: boolean } }).nested.flag = false;
    first.result.messageId = "mutated-id";
    first.sentAt.setFullYear(1999);
    snapshot.push(first);

    const freshSnapshot = adapter.getSentEmails();
    expect(freshSnapshot).toHaveLength(1);
    expect(freshSnapshot[0]?.message.to).toBe("clone.check@example.ng");
    expect(freshSnapshot[0]?.message.subject).toBe("Clone Isolation");
    expect(
      (freshSnapshot[0]?.message.metadata as { nested: { flag: boolean } }).nested.flag,
    ).toBe(true);
    expect(freshSnapshot[0]?.result.messageId).toMatch(/^sandbox-/);
    expect(freshSnapshot[0]?.sentAt.getFullYear()).not.toBe(1999);
  });

  it("handles circular objects/arrays, Date/RegExp, and Map/Set containing functions or symbols without stack overflow", async () => {
    const adapter = new SandboxEmailAdapter();

    const createdAt = new Date("2026-11-27T07:00:00Z");
    const pattern = /job-[0-9]+/gi;
    const circularWithFn: Record<string, unknown> = {
      a: 1,
      fn: () => "boom",
      sym: Symbol("secret"),
      createdAt,
      pattern,
    };
    circularWithFn.self = circularWithFn;

    const circularRes = await adapter.send({
      to: "circular@example.ng",
      subject: "Circular Object Metadata",
      html: "<p>Circular</p>",
      text: "Circular",
      metadata: circularWithFn,
    });
    expect(circularRes.status).toBe("sent");

    const circularArr: unknown[] = [() => "boom"];
    circularArr.push(circularArr);

    const arrRes = await adapter.send({
      to: "circular.arr@example.ng",
      subject: "Circular Array Metadata",
      html: "<p>Array</p>",
      text: "Array",
      metadata: { arr: circularArr },
    });
    expect(arrRes.status).toBe("sent");

    const mapVal = new Map<unknown, unknown>([
      ["ok", 123],
      ["fn", () => "nope"],
    ]);
    const setVal = new Set<unknown>(["ok", () => "nope"]);

    const collectionsRes = await adapter.send({
      to: "collections@example.ng",
      subject: "Map and Set Metadata",
      html: "<p>Collections</p>",
      text: "Collections",
      metadata: { m: mapVal, s: setVal },
    });
    expect(collectionsRes.status).toBe("sent");

    const sent = adapter.getSentEmails();
    expect(sent).toHaveLength(3);

    const clonedObj = sent[0]?.message.metadata as Record<string, unknown>;
    expect(clonedObj).toBeDefined();
    expect(clonedObj.a).toBe(1);
    expect(clonedObj.self).toBe(clonedObj);
    expect("fn" in clonedObj).toBe(false);
    expect("sym" in clonedObj).toBe(false);
    expect(clonedObj.createdAt).toBeInstanceOf(Date);
    expect(clonedObj.createdAt).not.toBe(createdAt);
    expect((clonedObj.createdAt as Date).getTime()).toBe(createdAt.getTime());
    expect(clonedObj.pattern).toBeInstanceOf(RegExp);
    expect(clonedObj.pattern).not.toBe(pattern);
    expect((clonedObj.pattern as RegExp).source).toBe(pattern.source);
    expect((clonedObj.pattern as RegExp).flags).toBe(pattern.flags);

    const clonedArrWrapper = sent[1]?.message.metadata as { arr: unknown[] };
    expect(Array.isArray(clonedArrWrapper.arr)).toBe(true);
    expect(clonedArrWrapper.arr).toHaveLength(2);
    expect(clonedArrWrapper.arr[0]).toBeUndefined();
    expect(clonedArrWrapper.arr[1]).toBe(clonedArrWrapper.arr);

    const clonedCollections = sent[2]?.message.metadata as {
      m: Map<unknown, unknown>;
      s: Set<unknown>;
    };
    expect(clonedCollections.m).toBeInstanceOf(Map);
    expect(clonedCollections.m).not.toBe(mapVal);
    expect(clonedCollections.m.get("ok")).toBe(123);
    expect(clonedCollections.m.has("fn")).toBe(false);

    expect(clonedCollections.s).toBeInstanceOf(Set);
    expect(clonedCollections.s).not.toBe(setVal);
    expect(clonedCollections.s.has("ok")).toBe(true);
    expect(clonedCollections.s.size).toBe(1);
  });
});
