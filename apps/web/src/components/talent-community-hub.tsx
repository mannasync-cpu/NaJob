"use client";

import {
  BRAND_CONFIG,
  EXPERIENCE_LEVELS,
  EXPERIENCE_LEVEL_LABELS,
  INDUSTRIES,
  LOCATION_NAMES,
  type ExperienceLevel,
} from "@xjobs/config";
import type {
  CandidateProfileDto,
  CommunityCommentDto,
  CommunityPostCategory,
  CommunityPostDto,
  ConsentRecordDto,
  TalentAvailability,
  TalentProfilePublicDto,
} from "@xjobs/contracts";
import { Globe, MessageSquare, Search, UserPlus } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useAuth } from "./auth-provider";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  Select,
  cn,
} from "./ui/client-ui";
import { ApiClientError, apiRequest } from "@/lib/api-client";
import { formatDate, formatEnumLabel, toSafeHttpUrl } from "@/lib/format";

interface TalentCommunityHubProps {
  initialTalent: TalentProfilePublicDto[];
  initialPosts: CommunityPostDto[];
}

export function TalentCommunityHub({
  initialTalent,
  initialPosts,
}: TalentCommunityHubProps) {
  const { user, token } = useAuth();
  const [activeTab, setActiveTab] = useState<"directory" | "community" | "my-profile">(
    "directory",
  );
  const [talent, setTalent] = useState<TalentProfilePublicDto[]>(initialTalent);
  const [posts, setPosts] = useState<CommunityPostDto[]>(initialPosts);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(
    null,
  );

  // Talent filter state
  const [q, setQ] = useState("");
  const [industry, setIndustry] = useState("");
  const [location, setLocation] = useState("");
  const [expLevel, setExpLevel] = useState("");
  const [filtering, setFiltering] = useState(false);

  // Candidate talent profile editor
  const [hasTalentConsent, setHasTalentConsent] = useState(false);
  const [headline, setHeadline] = useState("");
  const [bio, setBio] = useState("");
  const [skillsText, setSkillsText] = useState("");
  const [profIndustry, setProfIndustry] = useState<string>(INDUSTRIES[0]);
  const [profLocation, setProfLocation] = useState<string>("Lagos");
  const [profExp, setProfExp] = useState<ExperienceLevel>("MID");
  const [availability, setAvailability] = useState<TalentAvailability>("OPEN");
  const [portfolioUrl, setPortfolioUrl] = useState("");
  const [isVisible, setIsVisible] = useState(true);
  const [savingTalent, setSavingTalent] = useState(false);

  // Community post & comment state
  const [postTitle, setPostTitle] = useState("");
  const [postCategory, setPostCategory] = useState<CommunityPostCategory>("CAREER_ADVICE");
  const [postBody, setPostBody] = useState("");
  const [posting, setPosting] = useState(false);
  const [commentByPost, setCommentByPost] = useState<Record<string, string>>({});
  const talentRef = useRef(talent);
  talentRef.current = talent;
  const hydratedSessionKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!token || user?.role !== "CANDIDATE") {
      hydratedSessionKeyRef.current = null;
      return;
    }

    const sessionKey = `${user.id}:${token}`;
    if (hydratedSessionKeyRef.current === sessionKey) {
      return;
    }
    hydratedSessionKeyRef.current = sessionKey;

    const existing = talentRef.current.find((t) => t.userId === user.id);
    if (existing) {
      setHeadline(existing.headline);
      setBio(existing.bio ?? "");
      setSkillsText(existing.skills.join(", "));
      setProfIndustry(existing.industry);
      setProfLocation(existing.location);
      setProfExp(existing.experienceLevel);
      setAvailability(existing.availability);
      setPortfolioUrl(existing.portfolioUrl ?? "");
      setIsVisible(existing.isVisible);
    } else {
      void apiRequest<{ profile: CandidateProfileDto }>("/api/v1/candidate/profile", { token })
        .then((res) => {
          if (res.profile.headline) setHeadline(res.profile.headline);
          if (res.profile.skills.length > 0) setSkillsText(res.profile.skills.join(", "));
          if (res.profile.location) setProfLocation(res.profile.location);
          if (res.profile.preferredIndustries[0]) {
            setProfIndustry(res.profile.preferredIndustries[0]);
          }
        })
        .catch(() => {});
    }

    void apiRequest<{ consents: ConsentRecordDto[] }>("/api/v1/ndpa/consents", { token })
      .then((res) => {
        const record = res.consents.find((c) => c.consentType === "TALENT_NETWORK");
        setHasTalentConsent(Boolean(record?.granted));
      })
      .catch(() => {});
  }, [token, user?.id, user?.role]);

  const handleSearchTalent = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      setFiltering(true);
      setFeedback(null);
      try {
        const params = new URLSearchParams();
        if (q.trim()) params.set("q", q.trim());
        if (industry) params.set("industry", industry);
        if (location) params.set("location", location);
        if (expLevel) params.set("experienceLevel", expLevel);
        const res = await apiRequest<{ items: TalentProfilePublicDto[] }>(
          `/api/v1/talent-network?${params.toString()}`,
        );
        setTalent(res.items);
      } catch (err) {
        setFeedback({
          type: "error",
          text: err instanceof ApiClientError ? err.message : "Could not search talent network.",
        });
      } finally {
        setFiltering(false);
      }
    },
    [expLevel, industry, location, q],
  );

  async function handleSaveTalentProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token) return;
    setSavingTalent(true);
    setFeedback(null);
    try {
      if (isVisible && !hasTalentConsent) {
        await apiRequest("/api/v1/ndpa/consents", {
          method: "PUT",
          token,
          body: { talentNetwork: true },
        });
        setHasTalentConsent(true);
      }

      const skills = skillsText
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);

      const res = await apiRequest<{ profile: TalentProfilePublicDto }>(
        "/api/v1/talent-network/profile",
        {
          method: "PUT",
          token,
          body: {
            headline: headline.trim(),
            ...(bio.trim() ? { bio: bio.trim() } : {}),
            skills: skills.length > 0 ? skills : ["Professional Skills"],
            industry: profIndustry,
            location: profLocation,
            experienceLevel: profExp,
            availability,
            isVisible,
            portfolioUrl: portfolioUrl.trim(),
          },
        },
      );

      setTalent((prev) => {
        const filtered = prev.filter((item) => item.userId !== res.profile.userId);
        return res.profile.isVisible ? [res.profile, ...filtered] : filtered;
      });

      setFeedback({
        type: "success",
        text: "Your Talent Network profile has been saved.",
      });
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof ApiClientError ? err.message : "Could not save talent profile.",
      });
    } finally {
      setSavingTalent(false);
    }
  }

  async function handleCreatePost(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token) return;
    const trimmedTitle = postTitle.trim();
    const trimmedBody = postBody.trim();
    if (trimmedTitle.length < 5 || trimmedBody.length < 10) {
      setFeedback({
        type: "error",
        text: "Post title (min 5 characters) and discussion content (min 10 characters) are required and cannot be blank.",
      });
      return;
    }
    setPosting(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{ post: CommunityPostDto }>("/api/v1/community/posts", {
        method: "POST",
        token,
        body: {
          title: trimmedTitle,
          category: postCategory,
          body: trimmedBody,
        },
      });
      setPosts((prev) => [{ ...res.post, comments: [], commentsCount: 0 }, ...prev]);
      setPostTitle("");
      setPostBody("");
      setFeedback({ type: "success", text: "Community post published." });
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof ApiClientError ? err.message : "Could not publish post.",
      });
    } finally {
      setPosting(false);
    }
  }

  async function handleAddComment(postId: string) {
    if (!token) return;
    const text = commentByPost[postId]?.trim() ?? "";
    if (text.length < 2) {
      setFeedback({
        type: "error",
        text: "Comment cannot be blank and must be at least 2 characters.",
      });
      return;
    }
    try {
      const res = await apiRequest<{ comment: CommunityCommentDto }>(
        `/api/v1/community/posts/${postId}/comments`,
        {
          method: "POST",
          token,
          body: { body: text },
        },
      );
      setPosts((prev) =>
        prev.map((post) =>
          post.id === postId
            ? {
                ...post,
                comments: [...(post.comments ?? []), res.comment],
                commentsCount: (post.commentsCount ?? post.comments?.length ?? 0) + 1,
              }
            : post,
        ),
      );
      setCommentByPost((prev) => ({ ...prev, [postId]: "" }));
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof ApiClientError ? err.message : "Could not submit comment.",
      });
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-2 border-b border-border pb-3">
        <button
          type="button"
          onClick={() => setActiveTab("directory")}
          className={cn(
            "rounded-md px-4 py-2 text-sm font-medium",
            activeTab === "directory"
              ? "bg-navy text-white"
              : "bg-surface-muted text-ink hover:bg-navy-tint",
          )}
        >
          Opt-In Talent Directory ({talent.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("community")}
          className={cn(
            "rounded-md px-4 py-2 text-sm font-medium",
            activeTab === "community"
              ? "bg-navy text-white"
              : "bg-surface-muted text-ink hover:bg-navy-tint",
          )}
        >
          {BRAND_CONFIG.productName} Community ({posts.length})
        </button>
        {user?.role === "CANDIDATE" ? (
          <button
            type="button"
            onClick={() => setActiveTab("my-profile")}
            className={cn(
              "rounded-md px-4 py-2 text-sm font-medium",
              activeTab === "my-profile"
                ? "bg-navy text-white"
                : "bg-surface-muted text-ink hover:bg-navy-tint",
            )}
          >
            My Talent Profile
          </button>
        ) : null}
      </div>

      {feedback ? (
        <Alert
          variant={feedback.type === "success" ? "success" : "error"}
          onDismiss={() => setFeedback(null)}
        >
          {feedback.text}
        </Alert>
      ) : null}

      {activeTab === "directory" ? (
        <div className="space-y-6">
          <form
            onSubmit={(e) => void handleSearchTalent(e)}
            className="grid gap-3 rounded-xl border border-border bg-surface-muted p-4 sm:grid-cols-2 lg:grid-cols-5 lg:items-end"
          >
            <Input
              label="Search Talent"
              placeholder="Skills, headline, role"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
            <Select
              label="Industry"
              placeholder="All Industries"
              value={industry}
              onChange={(e) => setIndustry(e.target.value)}
              options={INDUSTRIES.map((i) => ({ value: i, label: i }))}
            />
            <Select
              label="Location"
              placeholder="All Locations"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              options={LOCATION_NAMES.map((l) => ({ value: l, label: l }))}
            />
            <Select
              label="Experience"
              placeholder="Any Level"
              value={expLevel}
              onChange={(e) => setExpLevel(e.target.value)}
              options={EXPERIENCE_LEVELS.map((lvl) => ({
                value: lvl,
                label: EXPERIENCE_LEVEL_LABELS[lvl],
              }))}
            />
            <Button type="submit" variant="primary" isLoading={filtering}>
              <Search className="h-4 w-4" />
              Filter Talent
            </Button>
          </form>

          {talent.length === 0 ? (
            <Card>
              <CardContent className="py-8 text-center text-sm text-slate">
                No opted-in talent profiles match your current filters.
              </CardContent>
            </Card>
          ) : (
            <div className="grid gap-5 md:grid-cols-2">
              {talent.map((profile) => (
                <Card key={profile.id}>
                  <CardHeader>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Badge variant="navy">{formatEnumLabel(profile.availability)}</Badge>
                      <Badge variant="outline">
                        {EXPERIENCE_LEVEL_LABELS[profile.experienceLevel]}
                      </Badge>
                    </div>
                    <CardTitle className="pt-2">{profile.displayName}</CardTitle>
                    <CardDescription className="font-medium text-ink">
                      {profile.headline}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-3 text-sm">
                    <p className="text-xs text-slate">
                      {profile.industry} · {profile.location}
                    </p>
                    {profile.bio ? <p className="text-ink">{profile.bio}</p> : null}
                    <div className="flex flex-wrap gap-1.5">
                      {profile.skills.map((skill) => (
                        <Badge key={skill} variant="neutral">
                          {skill}
                        </Badge>
                      ))}
                    </div>
                    {toSafeHttpUrl(profile.portfolioUrl) ? (
                      <a
                        href={toSafeHttpUrl(profile.portfolioUrl)!}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-semibold text-crimson hover:underline"
                      >
                        <Globe className="h-3.5 w-3.5" />
                        Portfolio
                      </a>
                    ) : null}
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </div>
      ) : null}

      {activeTab === "community" ? (
        <div className="grid gap-6 lg:grid-cols-[1fr_1.5fr]">
          <Card className="h-fit">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <MessageSquare className="h-5 w-5 text-crimson" />
                Share with the {BRAND_CONFIG.productName} Community
              </CardTitle>
              <CardDescription>
                Discuss Nigerian hiring trends, career advice, and {BRAND_CONFIG.legalEntity}{" "}
                ecosystem updates.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {user ? (
                <form noValidate onSubmit={(e) => void handleCreatePost(e)} className="space-y-3">
                  <Input
                    label="Post Title"
                    required
                    minLength={5}
                    value={postTitle}
                    onChange={(e) => setPostTitle(e.target.value)}
                  />
                  <Select
                    label="Category"
                    value={postCategory}
                    onChange={(e) => setPostCategory(e.target.value as CommunityPostCategory)}
                    options={[
                      { value: "CAREER_ADVICE", label: "Career Advice" },
                      { value: "INDUSTRY_INSIGHT", label: "Industry Insight" },
                      { value: "HIRING_TREND", label: "Hiring Trend" },
                      { value: "BVODAC_UPDATE", label: `${BRAND_CONFIG.legalEntity} Update` },
                    ]}
                  />
                  <div>
                    <label
                      htmlFor="community-body"
                      className="mb-1.5 block text-sm font-medium text-ink"
                    >
                      Discussion Content
                    </label>
                    <textarea
                      id="community-body"
                      required
                      minLength={10}
                      rows={4}
                      value={postBody}
                      onChange={(e) => setPostBody(e.target.value)}
                      className="w-full rounded-md border border-border bg-white px-3 py-2 text-sm text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-navy"
                    />
                  </div>
                  <Button type="submit" variant="primary" isLoading={posting}>
                    Publish Post
                  </Button>
                </form>
              ) : (
                <p className="text-sm text-slate">
                  <Link href="/login" className="font-semibold text-crimson underline">
                    Log in
                  </Link>{" "}
                  to publish posts and join discussions.
                </p>
              )}
            </CardContent>
          </Card>

          <div className="space-y-4">
            {posts.map((post) => (
              <Card key={post.id}>
                <CardHeader>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Badge variant="navy">{formatEnumLabel(post.category)}</Badge>
                    <span className="text-xs text-slate">
                      {post.authorName} · {formatDate(post.createdAt)}
                    </span>
                  </div>
                  <CardTitle className="pt-1 text-lg">{post.title}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4 text-sm">
                  <p className="whitespace-pre-line text-ink">{post.body}</p>

                  <div className="space-y-2 border-t border-border pt-3">
                    <p className="text-xs font-semibold uppercase text-slate">
                      Comments ({post.comments?.length ?? post.commentsCount ?? 0})
                    </p>
                    {(post.comments ?? []).map((comment) => (
                      <div key={comment.id} className="rounded bg-surface-muted p-2.5 text-xs">
                        <span className="font-semibold text-navy">{comment.authorName}: </span>
                        <span className="text-ink">{comment.body}</span>
                      </div>
                    ))}

                    {user ? (
                      <div className="flex gap-2 pt-1">
                        <input
                          type="text"
                          aria-label={`Comment on ${post.title}`}
                          placeholder="Write a comment..."
                          value={commentByPost[post.id] ?? ""}
                          onChange={(e) =>
                            setCommentByPost((prev) => ({ ...prev, [post.id]: e.target.value }))
                          }
                          className="h-9 flex-1 rounded-md border border-border bg-white px-3 text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-navy"
                        />
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => void handleAddComment(post.id)}
                        >
                          Reply
                        </Button>
                      </div>
                    ) : null}
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      ) : null}

      {activeTab === "my-profile" && user?.role === "CANDIDATE" ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <UserPlus className="h-5 w-5 text-navy" />
              My Opt-In Talent Network Profile
            </CardTitle>
            <CardDescription>
              NDPA 2023 requires active Talent Network consent before your profile appears publicly.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={(e) => void handleSaveTalentProfile(e)} className="space-y-4">
              <Input
                label="Headline"
                required
                minLength={3}
                value={headline}
                onChange={(e) => setHeadline(e.target.value)}
              />
              <div className="grid gap-4 sm:grid-cols-3">
                <Select
                  label="Industry"
                  value={profIndustry}
                  onChange={(e) => setProfIndustry(e.target.value)}
                  options={INDUSTRIES.map((i) => ({ value: i, label: i }))}
                />
                <Select
                  label="Location"
                  value={profLocation}
                  onChange={(e) => setProfLocation(e.target.value)}
                  options={LOCATION_NAMES.map((l) => ({ value: l, label: l }))}
                />
                <Select
                  label="Experience Level"
                  value={profExp}
                  onChange={(e) => setProfExp(e.target.value as ExperienceLevel)}
                  options={EXPERIENCE_LEVELS.map((lvl) => ({
                    value: lvl,
                    label: EXPERIENCE_LEVEL_LABELS[lvl],
                  }))}
                />
              </div>
              <div className="grid gap-4 sm:grid-cols-3">
                <Input
                  label="Skills (comma-separated)"
                  required
                  value={skillsText}
                  onChange={(e) => setSkillsText(e.target.value)}
                />
                <Select
                  label="Availability"
                  value={availability}
                  onChange={(e) => setAvailability(e.target.value as TalentAvailability)}
                  options={[
                    { value: "IMMEDIATE", label: "Immediate" },
                    { value: "TWO_WEEKS", label: "2 Weeks Notice" },
                    { value: "OPEN", label: "Open to Offers" },
                    { value: "NOT_LOOKING", label: "Not Looking" },
                  ]}
                />
                <Input
                  label="Portfolio URL (optional)"
                  type="url"
                  value={portfolioUrl}
                  onChange={(e) => setPortfolioUrl(e.target.value)}
                />
              </div>
              <div>
                <label htmlFor="talent-bio" className="mb-1.5 block text-sm font-medium text-ink">
                  Bio (optional)
                </label>
                <textarea
                  id="talent-bio"
                  rows={3}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  className="w-full rounded-md border border-border bg-white px-3 py-2 text-sm text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-navy"
                />
              </div>

              <label className="flex items-start gap-2.5 rounded-md border border-border bg-surface-muted p-3 text-sm text-ink">
                <input
                  type="checkbox"
                  checked={isVisible}
                  onChange={(e) => setIsVisible(e.target.checked)}
                  className="mt-1 h-4 w-4 accent-navy"
                />
                <span>
                  Publish my profile in the {BRAND_CONFIG.productName} Talent Directory{" "}
                  {!hasTalentConsent
                    ? "(automatically grants NDPA Talent Network consent when saved)"
                    : "(NDPA Talent Network consent active)"}
                </span>
              </label>

              <Button type="submit" variant="primary" isLoading={savingTalent}>
                Save Talent Profile
              </Button>
            </form>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
