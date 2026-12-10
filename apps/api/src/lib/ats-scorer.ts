import type { AtsScoreRequest, AtsScoreResponse } from "@xjobs/contracts";

const STOPWORDS = new Set([
  "the", "and", "for", "with", "that", "this", "from", "your", "you", "are", "have", "has",
  "will", "into", "over", "across", "using", "work", "team", "experience", "skills", "role",
  "years", "ability", "strong", "including", "ensure", "manage", "support", "business", "company",
  "nigeria", "nigerian", "lagos", "abuja", "remote", "hybrid", "based", "required", "preferred",
]);

const ACTION_VERBS = [
  "led", "built", "designed", "managed", "delivered", "increased", "reduced", "automated",
  "launched", "implemented", "optimized", "optimised", "coordinated", "achieved", "scaled",
  "negotiated", "developed", "spearheaded", "trained", "audited", "reconciled",
];

function extractKeywords(text: string, limit = 18): string[] {
  const counts = new Map<string, number>();
  const tokens = text
    .toLowerCase()
    .replace(/[^a-z0-9+#.\s-]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 3 && !STOPWORDS.has(t));

  for (const token of tokens) {
    counts.set(token, (counts.get(token) ?? 0) + 1);
  }

  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([word]) => word);
}

export function scoreAtsDeterministically(input: AtsScoreRequest): AtsScoreResponse {
  const resumeLower = input.resumeText.toLowerCase();
  const referenceSource = `${input.targetRole} ${input.jobDescription ?? ""}`.trim();
  const targetKeywords = extractKeywords(referenceSource, 16);

  const matchedKeywords = targetKeywords.filter((kw) => resumeLower.includes(kw));
  const missingKeywords = targetKeywords.filter((kw) => !resumeLower.includes(kw));

  const keywordMatch =
    targetKeywords.length > 0
      ? Math.min(100, Math.round((matchedKeywords.length / targetKeywords.length) * 100))
      : 72;

  const sectionSignals = [
    /\b(summary|profile|objective)\b/i.test(input.resumeText),
    /\b(experience|employment|career history|work history)\b/i.test(input.resumeText),
    /\b(skills|competencies|technologies|tools)\b/i.test(input.resumeText),
    /\b(education|degree|b\.?sc|hnd|mba|certification|nysc)\b/i.test(input.resumeText),
    /@/.test(input.resumeText),
  ];
  const presentSections = sectionSignals.filter(Boolean).length;
  const wordCount = input.resumeText.trim().split(/\s+/).length;
  const lengthScore = wordCount >= 180 && wordCount <= 1100 ? 30 : wordCount >= 100 ? 20 : 10;
  const formattingStructure = Math.min(100, presentSections * 14 + lengthScore);

  const metricMatches = input.resumeText.match(/(\d+%|\₦[\d,.]+|\$[\d,.]+|\b\d{2,}\+?\b)/g) ?? [];
  const verbHits = ACTION_VERBS.filter((verb) => resumeLower.includes(verb)).length;
  const impactMetrics = Math.min(
    100,
    Math.round(Math.min(6, metricMatches.length) * 10 + Math.min(8, verbHits) * 5),
  );

  const roleWords = extractKeywords(input.targetRole, 5);
  const roleMatches = roleWords.filter((w) => resumeLower.includes(w)).length;
  const roleReadiness = Math.min(
    100,
    Math.round(
      (roleWords.length > 0 ? (roleMatches / roleWords.length) * 60 : 40) +
        (presentSections >= 4 ? 25 : presentSections * 5) +
        (verbHits >= 4 ? 15 : verbHits * 3),
    ),
  );

  const overallScore = Math.round(
    keywordMatch * 0.35 +
      formattingStructure * 0.25 +
      impactMetrics * 0.25 +
      roleReadiness * 0.15,
  );

  const readinessTier: AtsScoreResponse["readinessTier"] =
    overallScore >= 75 ? "ATS_READY" : overallScore >= 52 ? "COMPETITIVE" : "NEEDS_WORK";

  const recommendations: string[] = [];
  if (missingKeywords.length > 0) {
    recommendations.push(
      `Incorporate missing role keywords naturally into your summary and experience bullets: ${missingKeywords.slice(0, 6).join(", ")}.`,
    );
  }
  if (metricMatches.length < 3) {
    recommendations.push(
      "Quantify at least 3 achievements with percentages, NGN/USD value saved or generated, SLA uptime, or team size.",
    );
  }
  if (presentSections < 4) {
    recommendations.push(
      "Include clear standard headings (Professional Summary, Core Skills, Work Experience, Education/NYSC) so enterprise ATS parsers extract fields accurately.",
    );
  }
  if (verbHits < 3) {
    recommendations.push(
      "Start experience bullet points with strong action verbs such as Led, Delivered, Automated, Reconciled, or Scaled.",
    );
  }
  if (recommendations.length === 0) {
    recommendations.push(
      "Your CV has strong ATS alignment. Tailor the top 3 summary bullets directly to the hiring manager's priority KPIs before applying.",
    );
  }

  const roleTitle = input.targetRole.trim();
  const interviewPrepQuestions = [
    `Walk me through your highest-impact achievement relevant to ${roleTitle}, including measurable metrics and constraints.`,
    `Describe a high-pressure deadline or compliance challenge you navigated in a Nigerian or remote distributed team and how you resolved it.`,
    `How would your top 3 skills (${matchedKeywords.slice(0, 3).join(", ") || roleTitle}) drive measurable value in your first 90 days?`,
  ];

  const coverLetterAngles = [
    `Opening hook connecting your direct track record in ${matchedKeywords.slice(0, 2).join(" and ") || roleTitle} to the employer's immediate growth goals.`,
    `Proof paragraph quantifying measurable delivery outcomes, process rigor, and cross-functional stakeholder alignment.`,
  ];

  return {
    overallScore,
    readinessTier,
    breakdown: {
      keywordMatch,
      formattingStructure,
      impactMetrics,
      roleReadiness,
    },
    matchedKeywords,
    missingKeywords: missingKeywords.slice(0, 10),
    recommendations,
    interviewPrepQuestions,
    coverLetterAngles,
    engine: "deterministic",
  };
}

export async function evaluateAtsResume(
  input: AtsScoreRequest,
  geminiApiKey?: string,
  fetchImpl: typeof fetch = fetch,
): Promise<AtsScoreResponse> {
  const baseline = scoreAtsDeterministically(input);

  if (!geminiApiKey || geminiApiKey.trim().length === 0) {
    return baseline;
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const prompt = [
      "You are an expert Nigerian and global ATS career coach.",
      `Target role: ${input.targetRole}`,
      input.jobDescription ? `Job description excerpt: ${input.jobDescription.slice(0, 1800)}` : "",
      `Resume excerpt: ${input.resumeText.slice(0, 2500)}`,
      'Return strict JSON with keys: "recommendations" (array of 3 concise actionable bullets), "interviewPrepQuestions" (array of 3 realistic interview questions), and "coverLetterAngles" (array of 2 concise angles).',
    ]
      .filter(Boolean)
      .join("\n");

    const res = await fetchImpl(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(geminiApiKey)}`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            responseMimeType: "application/json",
            temperature: 0.3,
          },
        }),
      },
    );
    clearTimeout(timer);

    if (!res.ok) {
      return baseline;
    }

    const payload = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const rawText = payload.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawText) {
      return baseline;
    }

    const parsed = JSON.parse(rawText) as Partial<{
      recommendations: string[];
      interviewPrepQuestions: string[];
      coverLetterAngles: string[];
    }>;

    return {
      ...baseline,
      recommendations:
        Array.isArray(parsed.recommendations) && parsed.recommendations.length > 0
          ? parsed.recommendations.slice(0, 5).map(String)
          : baseline.recommendations,
      interviewPrepQuestions:
        Array.isArray(parsed.interviewPrepQuestions) && parsed.interviewPrepQuestions.length > 0
          ? parsed.interviewPrepQuestions.slice(0, 4).map(String)
          : baseline.interviewPrepQuestions,
      coverLetterAngles:
        Array.isArray(parsed.coverLetterAngles) && parsed.coverLetterAngles.length > 0
          ? parsed.coverLetterAngles.slice(0, 3).map(String)
          : baseline.coverLetterAngles,
      engine: "gemini",
    };
  } catch {
    return baseline;
  }
}
