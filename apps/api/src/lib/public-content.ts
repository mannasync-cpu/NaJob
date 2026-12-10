import { randomUUID } from "node:crypto";
import { copyFile, mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { BRAND_CONFIG } from "@xjobs/config";
import { PublicContentDtoSchema, type PublicContentDto } from "@xjobs/contracts";

const TRANSIENT_FS_ERROR_CODES = new Set(["EPERM", "EBUSY", "EACCES"]);

async function delayMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function atomicReplaceFile(tmpPath: string, targetPath: string): Promise<void> {
  const retryDelays = [15, 30, 60, 100, 150];
  for (let attempt = 0; attempt <= retryDelays.length; attempt += 1) {
    try {
      await rename(tmpPath, targetPath);
      return;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException | null)?.code;
      if (code && TRANSIENT_FS_ERROR_CODES.has(code)) {
        if (attempt < retryDelays.length) {
          await delayMs(retryDelays[attempt]!);
          continue;
        }
        await copyFile(tmpPath, targetPath);
        await unlink(tmpPath).catch(() => undefined);
        return;
      }
      throw err;
    }
  }
}

export function createDefaultPublicContent(): PublicContentDto {
  const product = BRAND_CONFIG.productName;
  const entity = BRAND_CONFIG.legalEntity;

  return {
    pricing: [
      {
        tier: "SME Free",
        segment: "SME",
        priceLabel: "₦0 / month",
        features: [
          "Verified company profile",
          "Up to 2 active job postings",
          "Candidate application inbox",
        ],
      },
      {
        tier: "SME Growth",
        segment: "SME",
        priceLabel: "₦25,000 / month",
        features: [
          "Unlimited active job postings",
          "Talent Network search access",
          "Priority moderation & shortlisting tools",
        ],
      },
      {
        tier: "Enterprise Pro",
        segment: "ENTERPRISE",
        priceLabel: "₦150,000 / month",
        features: [
          "Dedicated bulk & project recruitment support",
          "Multi-location hiring across all 36 states & Abuja (FCT)",
          "Custom HR advisory & Academy cohort rates",
        ],
      },
    ],
    faq: [
      {
        question: `How does ${product} verify employers in Nigeria?`,
        answer: `${entity} reviews CAC registration and TIN details before granting the verified employer badge and publishing job listings.`,
      },
      {
        question: `How is personal data protected under NDPA 2023 on ${product}?`,
        answer:
          "Candidates and employers have unbundled consent controls, encrypted MFA protection for privileged accounts, and self-service account erasure.",
      },
      {
        question: `What career services are available on ${product}?`,
        answer:
          "Professionals can order CV writing and optimization, ATS-ready CVs, cover letters, LinkedIn optimization, interview coaching, and career counselling.",
      },
    ],
    aboutBvodac: {
      headline: `${product} — ${BRAND_CONFIG.attribution}`,
      summary: BRAND_CONFIG.tagline,
      mission: `Connect Nigerian SMEs, large enterprises, and global remote teams with vetted professionals while building career readiness through ${entity}.`,
      ownershipStatement: `${product} is operated by ${entity}. Support: ${BRAND_CONFIG.supportEmail}. Privacy: ${BRAND_CONFIG.privacyEmail}.`,
    },
    terms: {
      version: "1.0.0",
      updatedAt: "2026-01-01T00:00:00.000Z",
      summary: `Use of ${product} is governed by ${entity} terms of service, verified recruitment guidelines, and the Nigeria Data Protection Act (NDPA) 2023.`,
    },
  };
}

export class PublicContentStore {
  private readonly filePath: string;
  private writeChain: Promise<void> = Promise.resolve();

  constructor(filePath: string) {
    this.filePath = path.resolve(filePath);
  }

  async read(): Promise<PublicContentDto> {
    try {
      const raw = await readFile(this.filePath, "utf8");
      const parsedJson: unknown = JSON.parse(raw);
      const parsed = PublicContentDtoSchema.safeParse(parsedJson);
      if (parsed.success) {
        return parsed.data;
      }
    } catch (err) {
      const code = (err as NodeJS.ErrnoException | null)?.code;
      if (code !== "ENOENT") {
        // Fall through to seed default on corrupt JSON
      }
    }

    const defaults = createDefaultPublicContent();
    await this.write(defaults);
    return defaults;
  }

  async write(content: PublicContentDto): Promise<PublicContentDto> {
    const validated = PublicContentDtoSchema.parse(content);
    const next = this.writeChain.then(async () => {
      await mkdir(path.dirname(this.filePath), { recursive: true });
      const tmpPath = `${this.filePath}.tmp.${process.pid}.${randomUUID()}`;
      try {
        await writeFile(tmpPath, JSON.stringify(validated, null, 2), "utf8");
        await atomicReplaceFile(tmpPath, this.filePath);
      } finally {
        await unlink(tmpPath).catch(() => undefined);
      }
    });
    this.writeChain = next.catch(() => undefined);
    await next;
    return validated;
  }
}
