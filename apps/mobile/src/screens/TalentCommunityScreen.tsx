import {
  BRAND_CONFIG,
  EXPERIENCE_LEVELS,
  type ExperienceLevel,
  INDUSTRIES,
  NIGERIAN_LOCATIONS,
} from "@xjobs/config";
import type {
  CommunityPostCategory,
  CommunityPostDto,
  TalentAvailability,
  TalentProfilePublicDto,
} from "@xjobs/contracts";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Input,
  Select,
} from "@xjobs/ui";
import { MessageSquare, Search, Send, Users } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { EmptyState } from "../components/EmptyState";
import { useAuth } from "../context/AuthContext";
import { useNetwork } from "../context/NetworkContext";
import { ApiError, apiClient } from "../lib/api-client";
import { formatEnumLabel, formatShortDate } from "../lib/format";
import type { MobileRoute } from "../lib/routes";
import {
  cacheGet,
  cacheSet,
  isCommunityPostArray,
  isTalentProfileArray,
} from "../lib/storage";

export interface TalentCommunityScreenProps {
  initialTab?: "directory" | "my-profile" | "community";
  onNavigate: (route: MobileRoute) => void;
}

export function TalentCommunityScreen({
  initialTab = "directory",
  onNavigate,
}: TalentCommunityScreenProps) {
  const { user } = useAuth();
  const { retryTick, markOnlineSync, markOfflineFallback } = useNetwork();
  const [tab, setTab] = useState<"directory" | "my-profile" | "community">(initialTab);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  // Directory
  const [talentQuery, setTalentQuery] = useState("");
  const [talentIndustry, setTalentIndustry] = useState("");
  const [talentLocation, setTalentLocation] = useState("");
  const [talentLevel, setTalentLevel] = useState("");
  const [talents, setTalents] = useState<TalentProfilePublicDto[]>(
    () => cacheGet<TalentProfilePublicDto[]>("talent.directory", isTalentProfileArray)?.data ?? [],
  );

  // My Talent Profile
  const [headline, setHeadline] = useState("");
  const [bio, setBio] = useState("");
  const [skillsText, setSkillsText] = useState("");
  const [myIndustry, setMyIndustry] = useState<string>(INDUSTRIES[0]);
  const [myLocation, setMyLocation] = useState("Lagos");
  const [myLevel, setMyLevel] = useState<ExperienceLevel>("MID");
  const [availability, setAvailability] = useState<TalentAvailability>("OPEN");
  const [portfolioUrl, setPortfolioUrl] = useState("");
  const [isVisible, setIsVisible] = useState(true);
  const [consentRequiredError, setConsentRequiredError] = useState(false);

  // Community
  const [posts, setPosts] = useState<CommunityPostDto[]>(
    () => cacheGet<CommunityPostDto[]>("community.posts", isCommunityPostArray)?.data ?? [],
  );
  const [postTitle, setPostTitle] = useState("");
  const [postCategory, setPostCategory] = useState<CommunityPostCategory>("CAREER_ADVICE");
  const [postBody, setPostBody] = useState("");
  const [commentInputs, setCommentInputs] = useState<Record<string, string>>({});

  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadDirectory = useCallback(async () => {
    try {
      const res = await apiClient.searchTalentNetwork({
        q: talentQuery.trim() || undefined,
        industry: talentIndustry || undefined,
        location: talentLocation || undefined,
        experienceLevel: (talentLevel || undefined) as never,
      });
      setTalents(res.items);
      cacheSet("talent.directory", res.items);
      markOnlineSync();
    } catch (err) {
      if (err instanceof ApiError && err.isNetworkError) {
        const cached = cacheGet<TalentProfilePublicDto[]>(
          "talent.directory",
          isTalentProfileArray,
        );
        if (cached) setTalents(cached.data);
        markOfflineFallback(cached?.cachedAt ?? null);
      }
    }
  }, [talentQuery, talentIndustry, talentLocation, talentLevel, markOnlineSync, markOfflineFallback]);

  const loadPosts = useCallback(async () => {
    try {
      const res = await apiClient.getCommunityPosts();
      setPosts(res.items);
      cacheSet("community.posts", res.items);
      markOnlineSync();
    } catch (err) {
      if (err instanceof ApiError && err.isNetworkError) {
        const cached = cacheGet<CommunityPostDto[]>("community.posts", isCommunityPostArray);
        if (cached) setPosts(cached.data);
        markOfflineFallback(cached?.cachedAt ?? null);
      }
    }
  }, [markOnlineSync, markOfflineFallback]);

  useEffect(() => {
    void loadDirectory();
    void loadPosts();
  }, [loadDirectory, loadPosts, retryTick]);

  const handleSaveTalentProfile = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    setConsentRequiredError(false);
    try {
      const skills = skillsText
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await apiClient.upsertTalentProfile({
        headline: headline.trim(),
        bio: bio.trim() || undefined,
        skills,
        industry: myIndustry,
        location: myLocation,
        experienceLevel: myLevel,
        availability,
        isVisible,
        portfolioUrl: portfolioUrl.trim() || undefined,
      });
      setMessage(
        res.profile.isVisible
          ? "Talent profile saved and listed publicly."
          : "Talent profile saved (hidden from directory).",
      );
      void loadDirectory();
    } catch (err) {
      if (err instanceof ApiError && err.code === "CONSENT_REQUIRED") {
        setConsentRequiredError(true);
        setError(err.message);
      } else {
        setError(err instanceof ApiError ? err.message : "Failed to save talent profile.");
      }
    } finally {
      setBusy(false);
    }
  };

  const handleCreatePost = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await apiClient.createCommunityPost({
        title: postTitle.trim(),
        category: postCategory,
        body: postBody.trim(),
      });
      setPosts((prev) => [res.post, ...prev]);
      setPostTitle("");
      setPostBody("");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to publish post.");
    } finally {
      setBusy(false);
    }
  };

  const handleCreateComment = async (postId: string) => {
    const body = (commentInputs[postId] ?? "").trim();
    if (body.length < 2) return;
    setError(null);
    try {
      const res = await apiClient.createCommunityComment(postId, { body });
      setPosts((prev) =>
        prev.map((p) =>
          p.id === postId
            ? {
                ...p,
                comments: [...(p.comments ?? []), res.comment],
                commentsCount: (p.commentsCount ?? 0) + 1,
              }
            : p,
        ),
      );
      setCommentInputs((prev) => ({ ...prev, [postId]: "" }));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to post comment.");
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="font-heading text-lg font-bold text-[#14274E]">
          Talent Network &amp; Community
        </h1>
        <p className="text-xs text-[#64748B]">
          {BRAND_CONFIG.productName} professional directory &amp; community insights
        </p>
      </div>

      <div className="grid grid-cols-3 gap-1 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] p-1 text-xs">
        <button
          type="button"
          onClick={() => setTab("directory")}
          className={`rounded-md py-2 font-semibold ${
            tab === "directory" ? "bg-[#14274E] text-[#FFFFFF]" : "text-[#64748B]"
          }`}
        >
          Talent Directory
        </button>
        <button
          type="button"
          onClick={() => setTab("my-profile")}
          className={`rounded-md py-2 font-semibold ${
            tab === "my-profile" ? "bg-[#14274E] text-[#FFFFFF]" : "text-[#64748B]"
          }`}
        >
          My Talent Profile
        </button>
        <button
          type="button"
          onClick={() => setTab("community")}
          className={`rounded-md py-2 font-semibold ${
            tab === "community" ? "bg-[#14274E] text-[#FFFFFF]" : "text-[#64748B]"
          }`}
        >
          Community
        </button>
      </div>

      {message ? (
        <Alert variant="success" title="Success">
          {message}
        </Alert>
      ) : null}

      {error ? (
        <Alert variant="error" title="Notice">
          <div className="space-y-2">
            <p>{error}</p>
            {consentRequiredError ? (
              <Button variant="primary" size="sm" onClick={() => onNavigate("ndpa-privacy")}>
                Enable Talent Network Consent in NDPA Settings
              </Button>
            ) : null}
          </div>
        </Alert>
      ) : null}

      {tab === "directory" ? (
        <div className="space-y-3">
          <Card>
            <CardContent className="space-y-2 p-3">
              <div className="flex gap-2">
                <div className="flex-1">
                  <Input
                    label="Search Talent"
                    value={talentQuery}
                    onChange={(e) => setTalentQuery(e.target.value)}
                    placeholder="Skills, role, or name..."
                  />
                </div>
                <div className="self-end">
                  <Button
                    variant="primary"
                    onClick={() => void loadDirectory()}
                    aria-label="Search talent network"
                  >
                    <Search aria-hidden="true" className="h-4 w-4" />
                  </Button>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <Select
                  label="Industry"
                  value={talentIndustry}
                  onChange={(e) => setTalentIndustry(e.target.value)}
                  placeholder="All"
                  options={INDUSTRIES.map((i) => ({ value: i, label: i }))}
                />
                <Select
                  label="Location"
                  value={talentLocation}
                  onChange={(e) => setTalentLocation(e.target.value)}
                  placeholder="All"
                  options={NIGERIAN_LOCATIONS.map((l) => ({ value: l.name, label: l.name }))}
                />
                <Select
                  label="Level"
                  value={talentLevel}
                  onChange={(e) => setTalentLevel(e.target.value)}
                  placeholder="All"
                  options={EXPERIENCE_LEVELS.map((l) => ({ value: l, label: formatEnumLabel(l) }))}
                />
              </div>
            </CardContent>
          </Card>

          {talents.length === 0 ? (
            <EmptyState
              icon={<Users className="h-6 w-6" />}
              title="No matching talent profiles"
              description="Opt-in candidate profiles matching your search will appear here."
            />
          ) : (
            talents.map((t) => (
              <Card key={t.id}>
                <CardContent className="space-y-2 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="font-heading text-sm font-semibold text-[#14274E]">
                        {t.displayName}
                      </h3>
                      <p className="text-xs font-medium text-[#252B36]">{t.headline}</p>
                    </div>
                    <Badge variant="navy">{formatEnumLabel(t.availability)}</Badge>
                  </div>
                  <p className="text-xs text-[#64748B]">
                    {t.location} • {t.industry} • {formatEnumLabel(t.experienceLevel)}
                  </p>
                  <div className="flex flex-wrap gap-1">
                    {t.skills.map((s) => (
                      <Badge key={s} variant="neutral">
                        {s}
                      </Badge>
                    ))}
                  </div>
                </CardContent>
              </Card>
            ))
          )}
        </div>
      ) : tab === "my-profile" ? (
        !user ? (
          <EmptyState
            icon={<Users className="h-6 w-6" />}
            title="Sign In Required"
            description="Sign in to create or update your opt-in Talent Network profile."
            actionLabel="Sign In"
            onAction={() => onNavigate("auth")}
          />
        ) : (
          <Card>
            <CardHeader>
              <CardTitle>Opt-In Talent Profile</CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={(e) => void handleSaveTalentProfile(e)} className="space-y-3">
                <Input
                  label="Headline"
                  required
                  value={headline}
                  onChange={(e) => setHeadline(e.target.value)}
                  placeholder="Full-Stack Cloud Architect"
                />
                <Input
                  label="Skills (comma-separated)"
                  required
                  value={skillsText}
                  onChange={(e) => setSkillsText(e.target.value)}
                  placeholder="TypeScript, PostgreSQL, Kubernetes"
                />
                <div className="grid grid-cols-2 gap-2">
                  <Select
                    label="Industry"
                    value={myIndustry}
                    onChange={(e) => setMyIndustry(e.target.value)}
                    options={INDUSTRIES.map((i) => ({ value: i, label: i }))}
                  />
                  <Select
                    label="Location"
                    value={myLocation}
                    onChange={(e) => setMyLocation(e.target.value)}
                    options={NIGERIAN_LOCATIONS.map((l) => ({ value: l.name, label: l.name }))}
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <Select
                    label="Experience Level"
                    value={myLevel}
                    onChange={(e) => setMyLevel(e.target.value as ExperienceLevel)}
                    options={EXPERIENCE_LEVELS.map((l) => ({
                      value: l,
                      label: formatEnumLabel(l),
                    }))}
                  />
                  <Select
                    label="Availability"
                    value={availability}
                    onChange={(e) => setAvailability(e.target.value as TalentAvailability)}
                    options={[
                      { value: "IMMEDIATE", label: "Immediate" },
                      { value: "TWO_WEEKS", label: "Two Weeks" },
                      { value: "OPEN", label: "Open to Offers" },
                      { value: "NOT_LOOKING", label: "Not Looking" },
                    ]}
                  />
                </div>
                <Input
                  label="Portfolio URL (Optional)"
                  type="url"
                  value={portfolioUrl}
                  onChange={(e) => setPortfolioUrl(e.target.value)}
                  placeholder="https://portfolio.example.ng"
                />
                <div className="flex flex-col gap-1.5">
                  <label className="text-sm font-medium text-[#14274E]">Bio</label>
                  <textarea
                    rows={3}
                    value={bio}
                    onChange={(e) => setBio(e.target.value)}
                    className="w-full rounded-md border border-[#E2E8F0] bg-[#FFFFFF] px-3 py-2 text-sm text-[#252B36]"
                  />
                </div>
                <label className="flex items-center gap-2 text-xs text-[#252B36]">
                  <input
                    type="checkbox"
                    checked={isVisible}
                    onChange={(e) => setIsVisible(e.target.checked)}
                    className="h-4 w-4 accent-[#14274E]"
                  />
                  <span>Make my profile visible in the public Talent Directory (requires NDPA Talent Network consent)</span>
                </label>
                <Button type="submit" variant="primary" className="w-full" isLoading={busy}>
                  Save Talent Profile
                </Button>
              </form>
            </CardContent>
          </Card>
        )
      ) : (
        <div className="space-y-4">
          {user ? (
            <Card>
              <CardHeader>
                <CardTitle>Start a Discussion</CardTitle>
              </CardHeader>
              <CardContent>
                <form onSubmit={(e) => void handleCreatePost(e)} className="space-y-3">
                  <Input
                    label="Title"
                    required
                    minLength={5}
                    value={postTitle}
                    onChange={(e) => setPostTitle(e.target.value)}
                    placeholder="Navigating FinTech Interviews in Lagos"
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
                  <div className="flex flex-col gap-1.5">
                    <label className="text-sm font-medium text-[#14274E]">Post Body</label>
                    <textarea
                      rows={3}
                      required
                      minLength={10}
                      value={postBody}
                      onChange={(e) => setPostBody(e.target.value)}
                      className="w-full rounded-md border border-[#E2E8F0] bg-[#FFFFFF] px-3 py-2 text-sm text-[#252B36]"
                    />
                  </div>
                  <Button type="submit" variant="accent" size="sm" isLoading={busy}>
                    Publish Post
                  </Button>
                </form>
              </CardContent>
            </Card>
          ) : null}

          {posts.length === 0 ? (
            <EmptyState
              icon={<MessageSquare className="h-6 w-6" />}
              title="No community posts yet"
              description="Discussions and career insights will appear here."
            />
          ) : (
            posts.map((post) => (
              <Card key={post.id}>
                <CardContent className="space-y-3 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <Badge variant="navy" className="mb-1">
                        {formatEnumLabel(post.category)}
                      </Badge>
                      <h3 className="font-heading text-sm font-semibold text-[#14274E]">
                        {post.title}
                      </h3>
                      <p className="text-[11px] text-[#64748B]">
                        By {post.authorName} • {formatShortDate(post.createdAt)}
                      </p>
                    </div>
                  </div>
                  <p className="whitespace-pre-line text-sm text-[#252B36]">{post.body}</p>

                  {post.comments && post.comments.length > 0 ? (
                    <div className="space-y-1.5 rounded-md bg-[#F3F5F8] p-2.5 text-xs">
                      {post.comments.map((c) => (
                        <div key={c.id} className="border-b border-[#E2E8F0] pb-1.5 last:border-b-0 last:pb-0">
                          <span className="font-semibold text-[#14274E]">{c.authorName}: </span>
                          <span>{c.body}</span>
                        </div>
                      ))}
                    </div>
                  ) : null}

                  {user ? (
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={commentInputs[post.id] ?? ""}
                        onChange={(e) =>
                          setCommentInputs((prev) => ({ ...prev, [post.id]: e.target.value }))
                        }
                        placeholder="Write a comment..."
                        aria-label={`Comment on ${post.title}`}
                        className="flex-1 rounded-md border border-[#E2E8F0] px-2.5 py-1.5 text-xs"
                      />
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => void handleCreateComment(post.id)}
                        aria-label={`Send comment on ${post.title}`}
                      >
                        <Send aria-hidden="true" className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  ) : null}
                </CardContent>
              </Card>
            ))
          )}
        </div>
      )}
    </div>
  );
}
