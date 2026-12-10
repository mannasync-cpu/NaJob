import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createDefaultPublicContent, PublicContentStore } from "../lib/public-content.js";

describe("PublicContentStore rapid and concurrent writes", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs) {
      rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    }
    tempDirs.length = 0;
  });

  it("serializes rapid concurrent and back-to-back writes without transient file errors", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "xjobs-public-content-"));
    tempDirs.push(dir);
    const store = new PublicContentStore(path.join(dir, "content", "public-content.json"));

    const baseline = createDefaultPublicContent();
    await store.write(baseline);

    const updates = Array.from({ length: 8 }, (_, idx) => ({
      ...baseline,
      terms: { ...baseline.terms, version: `1.0.${idx + 1}` },
    }));

    await Promise.all(updates.map((payload) => store.write(payload)));
    const backToBack = {
      ...baseline,
      terms: { ...baseline.terms, version: "2.0.0" },
    };
    await store.write(backToBack);

    const finalRead = await store.read();
    expect(finalRead.terms.version).toBe("2.0.0");
  });
});
