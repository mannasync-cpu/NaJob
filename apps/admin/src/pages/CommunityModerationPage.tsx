import type { CommunityPostDto, CommunityPostStatus } from "@xjobs/contracts";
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
  Modal,
  Select,
  StatusPill,
} from "@xjobs/ui";
import { EyeOff, Flag, RefreshCw, RotateCcw, ShieldCheck } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { EmptyState } from "../components/EmptyState";
import { PageHeader } from "../components/PageHeader";
import { adminApi } from "../lib/api-client";
import { useAuth } from "../lib/auth-context";
import { formatDateTime } from "../lib/format";

export function CommunityModerationPage() {
  const { accessToken } = useAuth();
  const [posts, setPosts] = useState<CommunityPostDto[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [sessionModerated, setSessionModerated] = useState<CommunityPostDto[]>([]);

  const [selectedPost, setSelectedPost] = useState<CommunityPostDto | null>(null);
  const [targetStatus, setTargetStatus] = useState<CommunityPostStatus>("FLAGGED");
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const [manualPostId, setManualPostId] = useState("");
  const [manualStatus, setManualStatus] = useState<CommunityPostStatus>("PUBLISHED");
  const [manualReason, setManualReason] = useState("");
  const [manualSubmitting, setManualSubmitting] = useState(false);

  const loadPosts = useCallback(async (targetPage: number) => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminApi.getCommunityPosts(targetPage, 15);
      setPosts(res.items);
      setPage(res.page);
      setTotalPages(Math.max(res.totalPages, 1));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load community posts.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPosts(page);
  }, [loadPosts, page]);

  const applyModeration = async (
    postId: string,
    status: CommunityPostStatus,
    moderationReason?: string,
  ) => {
    if (!accessToken) return;
    const res = await adminApi.moderateCommunityPost(accessToken, postId, {
      status,
      ...(moderationReason?.trim() ? { moderationReason: moderationReason.trim() } : {}),
    });

    setSessionModerated((prev) => {
      const filtered = prev.filter((item) => item.id !== res.post.id);
      return [res.post, ...filtered];
    });

    if (status === "PUBLISHED") {
      await loadPosts(page);
    } else {
      setPosts((prev) => prev.filter((item) => item.id !== res.post.id));
    }

    setNotice(`Post "${res.post.title}" set to ${res.post.status}.`);
  };

  const openModal = (post: CommunityPostDto, nextStatus: CommunityPostStatus) => {
    setSelectedPost(post);
    setTargetStatus(nextStatus);
    setReason("");
    setModalError(null);
  };

  const closeModal = () => {
    setSelectedPost(null);
    setModalError(null);
  };

  const handleModalSubmit = async () => {
    if (!selectedPost) return;
    setSubmitting(true);
    setModalError(null);
    try {
      await applyModeration(selectedPost.id, targetStatus, reason);
      closeModal();
    } catch (err) {
      setModalError(err instanceof Error ? err.message : "Unable to moderate post.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleManualSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!manualPostId.trim()) return;
    setManualSubmitting(true);
    setError(null);
    try {
      await applyModeration(manualPostId.trim(), manualStatus, manualReason);
      setManualPostId("");
      setManualReason("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to update post by UUID.");
    } finally {
      setManualSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Community Moderation"
        description="Review published talent network posts, flag or hide policy violations, and restore posts by UUID."
        actions={
          <Button
            variant="outline"
            size="sm"
            isLoading={loading}
            onClick={() => void loadPosts(page)}
          >
            <RefreshCw aria-hidden="true" className="h-4 w-4" />
            <span>Refresh Posts</span>
          </Button>
        }
      />

      {notice ? (
        <Alert variant="success" title="Moderation Applied" onDismiss={() => setNotice(null)}>
          {notice}
        </Alert>
      ) : null}

      {error ? (
        <Alert variant="error" title="Moderation Error" onDismiss={() => setError(null)}>
          {error}
        </Alert>
      ) : null}

      {/* Direct Moderate by UUID (for previously flagged/hidden posts) */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Moderate or Restore Post by UUID</CardTitle>
          <CardDescription>
            Because the public feed lists PUBLISHED posts only, use a post UUID to restore or
            re-moderate hidden/flagged items.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form
            onSubmit={(e) => void handleManualSubmit(e)}
            className="grid gap-3 md:grid-cols-4 md:items-end"
          >
            <Input
              label="Post UUID"
              required
              placeholder="00000000-0000-0000-0000-000000000000"
              value={manualPostId}
              onChange={(e) => setManualPostId(e.target.value)}
            />
            <Select
              label="Target Status"
              value={manualStatus}
              onChange={(e) => setManualStatus(e.target.value as CommunityPostStatus)}
              options={[
                { value: "PUBLISHED", label: "PUBLISHED (Restore)" },
                { value: "FLAGGED", label: "FLAGGED" },
                { value: "HIDDEN", label: "HIDDEN" },
              ]}
            />
            <Input
              label="Reason (optional)"
              placeholder="Audit reason"
              value={manualReason}
              onChange={(e) => setManualReason(e.target.value)}
            />
            <Button type="submit" variant="primary" isLoading={manualSubmitting}>
              Apply Status
            </Button>
          </form>
        </CardContent>
      </Card>

      {/* Session Moderated History for quick undo */}
      {sessionModerated.length > 0 ? (
        <Card data-testid="session-moderated-history">
          <CardHeader>
            <CardTitle className="text-base">Moderated This Session</CardTitle>
            <CardDescription>Quick undo / re-publish for posts acted upon now</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {sessionModerated.map((item) => (
              <div
                key={item.id}
                className="flex flex-col justify-between gap-2 rounded-md border border-[#E2E8F0] bg-[#F3F5F8] p-3 text-sm sm:flex-row sm:items-center"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-[#14274E]">{item.title}</span>
                    <StatusPill status={item.status} />
                  </div>
                  <p className="font-mono text-xs text-[#64748B]">{item.id}</p>
                </div>
                {item.status !== "PUBLISHED" ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void applyModeration(item.id, "PUBLISHED", "Restored by moderator")}
                  >
                    <RotateCcw aria-hidden="true" className="h-4 w-4" />
                    <span>Re-publish</span>
                  </Button>
                ) : null}
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}

      {/* Published Community Feed */}
      {loading ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-[#64748B]">
            Loading published community posts...
          </CardContent>
        </Card>
      ) : posts.length === 0 ? (
        <EmptyState
          icon={ShieldCheck}
          title="No Published Community Posts"
          description="Published community posts will appear here for moderation."
        />
      ) : (
        <div className="space-y-4">
          {posts.map((post) => (
            <Card key={post.id}>
              <CardHeader>
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <CardTitle>{post.title}</CardTitle>
                      <StatusPill status={post.status} />
                      <Badge variant="navy">{post.category.replace(/_/g, " ")}</Badge>
                    </div>
                    <CardDescription>
                      By {post.authorName} • {formatDateTime(post.createdAt)} • ID:{" "}
                      <span className="font-mono">{post.id}</span>
                    </CardDescription>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => openModal(post, "FLAGGED")}
                    >
                      <Flag aria-hidden="true" className="h-4 w-4" />
                      <span>Flag</span>
                    </Button>
                    <Button
                      variant="danger"
                      size="sm"
                      onClick={() => openModal(post, "HIDDEN")}
                    >
                      <EyeOff aria-hidden="true" className="h-4 w-4" />
                      <span>Hide</span>
                    </Button>
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                <p className="whitespace-pre-line text-sm text-[#252B36]">{post.body}</p>
              </CardContent>
            </Card>
          ))}

          <div className="flex items-center justify-between pt-2">
            <p className="text-xs text-[#64748B]">
              Page {page} of {totalPages}
            </p>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Previous
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </Button>
            </div>
          </div>
        </div>
      )}

      <Modal
        open={Boolean(selectedPost)}
        onClose={closeModal}
        title={`Set Post Status: ${targetStatus}`}
        description={selectedPost?.title}
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={closeModal}>
              Cancel
            </Button>
            <Button
              variant={targetStatus === "HIDDEN" ? "danger" : "primary"}
              size="sm"
              isLoading={submitting}
              onClick={() => void handleModalSubmit()}
            >
              Confirm {targetStatus}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {modalError ? (
            <Alert variant="error" title="Moderation Failed" onDismiss={() => setModalError(null)}>
              {modalError}
            </Alert>
          ) : null}
          <Input
            label="Moderation Reason (optional)"
            placeholder="Document policy or quality rationale"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </div>
      </Modal>
    </div>
  );
}
