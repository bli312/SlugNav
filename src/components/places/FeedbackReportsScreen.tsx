import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { getSupabase } from "@/lib/supabase";
import { useOptionalAuth } from "@/providers/auth-provider";
import {
  commentReportReasons,
  deleteComment,
  deleteVote,
  getUserSubmissions,
  reportReasons,
  type UserCommentSubmission,
  type UserReportSubmission,
  type UserSubmissions,
  type UserVoteSubmission,
} from "./feedback";
import { photoReportReasons } from "./photos";
import { placeTypes } from "./places";
import {
  addModerator,
  getModerationHistory,
  getModerationQueue,
  getMyModeratorProfile,
  moderateDismissCommentReports,
  moderateDismissPhotoReports,
  moderateDismissPlaceReports,
  moderateRemoveComment,
  moderateRemovePhoto,
  moderateRemovePlace,
  removeModerator,
  undoModerationAction,
  updateModeratorRole,
  type ModerationHistoryItem,
  type ModerationQueueData,
  type ModeratorProfile,
} from "./moderation";
import ModerationPanel from "./ModerationPanel";
import { colors, surfaces, typography } from "../ui/theme";
import Tabs from "../ui/Tabs";
import Button from "../ui/Button";
import EmptyState from "../ui/EmptyState";

type Tab = "comments" | "votes" | "reports" | "moderation";

type Props = {
  onViewPlaceOnMap?: (placeId: number) => void;
};

export default function FeedbackReportsScreen({ onViewPlaceOnMap }: Props) {
  const auth = useOptionalAuth();
  const userId = auth?.session?.user?.id;

  const [activeTab, setActiveTab] = useState<Tab>("comments");
  const [submissions, setSubmissions] = useState<UserSubmissions | null>(null);
  const [modProfile, setModProfile] = useState<ModeratorProfile>({
    isMod: false,
    role: null,
    email: null,
  });
  const [modQueue, setModQueue] = useState<ModerationQueueData>({
    places: [],
    comments: [],
    photos: [],
    moderators: [],
  });
  const [modHistory, setModHistory] = useState<ModerationHistoryItem[]>([]);
  const [historyScope, setHistoryScope] = useState<"all" | "my">("all");
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    setLoading(true);
    setError(null);
    const client = getSupabase();

    Promise.all([
      getUserSubmissions(client, userId),
      typeof getMyModeratorProfile === "function"
        ? getMyModeratorProfile(client)
        : Promise.resolve({ isMod: false, role: null, email: null }),
    ])
      .then(async ([data, profile]) => {
        if (!active) return;
        setSubmissions(data);
        setModProfile(profile);
        if (profile.isMod) {
          const [queue, hist] = await Promise.all([
            getModerationQueue(client),
            typeof getModerationHistory === "function"
              ? getModerationHistory(client, "all")
              : Promise.resolve([]),
          ]);
          if (active) {
            setModQueue(queue);
            setModHistory(hist);
          }
        }
      })
      .catch((err) => {
        if (active) {
          setError(
            err instanceof Error ? err.message : "Could not load submissions.",
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [userId]);

  async function refreshModerationData(scope: "all" | "my" = historyScope) {
    const client = getSupabase();
    const [queue, hist, updatedSubs] = await Promise.all([
      getModerationQueue(client),
      typeof getModerationHistory === "function"
        ? getModerationHistory(client, scope)
        : Promise.resolve([]),
      userId ? getUserSubmissions(client, userId) : Promise.resolve(null),
    ]);
    setModQueue(queue);
    setModHistory(hist);
    if (updatedSubs) setSubmissions(updatedSubs);
  }

  async function handleHistoryScopeChange(nextScope: "all" | "my") {
    setHistoryScope(nextScope);
    setActionError(null);
    try {
      const hist = await getModerationHistory(getSupabase(), nextScope);
      setModHistory(hist);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Could not load history.",
      );
    }
  }

  async function handleRemoveReportedPlace(placeId: number) {
    setActionError(null);
    try {
      await moderateRemovePlace(getSupabase(), placeId);
      await refreshModerationData();
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Could not remove place.",
      );
    }
  }

  async function handleDismissReportedPlace(placeId: number) {
    setActionError(null);
    try {
      await moderateDismissPlaceReports(getSupabase(), placeId);
      await refreshModerationData();
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Could not dismiss reports.",
      );
    }
  }

  async function handleRemoveReportedComment(commentId: number) {
    setActionError(null);
    try {
      await moderateRemoveComment(getSupabase(), commentId);
      await refreshModerationData();
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Could not remove comment.",
      );
    }
  }

  async function handleDismissReportedComment(commentId: number) {
    setActionError(null);
    try {
      await moderateDismissCommentReports(getSupabase(), commentId);
      await refreshModerationData();
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Could not dismiss reports.",
      );
    }
  }

  async function handleRemoveReportedPhoto(photoId: number) {
    setActionError(null);
    try {
      await moderateRemovePhoto(getSupabase(), photoId);
      await refreshModerationData();
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Could not remove photo.",
      );
    }
  }

  async function handleDismissReportedPhoto(photoId: number) {
    setActionError(null);
    try {
      await moderateDismissPhotoReports(getSupabase(), photoId);
      await refreshModerationData();
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Could not dismiss reports.",
      );
    }
  }

  async function handleUndoAction(actionId: number) {
    setActionError(null);
    try {
      await undoModerationAction(getSupabase(), actionId);
      setModHistory((prev) => prev.filter((item) => item.id !== actionId));
      await refreshModerationData();
      scrollRef.current?.scrollTo?.({ y: 0, animated: true });
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Could not undo action.",
      );
    }
  }

  async function handleAddModerator(
    email: string,
    role: "developer" | "reviewer",
  ) {
    await addModerator(getSupabase(), email, role);
    await refreshModerationData();
  }

  async function handleUpdateModeratorRole(
    email: string,
    role: "developer" | "reviewer",
  ) {
    setActionError(null);
    try {
      await updateModeratorRole(getSupabase(), email, role);
      await refreshModerationData();
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Could not update role.",
      );
    }
  }

  async function handleRemoveModerator(email: string) {
    setActionError(null);
    try {
      await removeModerator(getSupabase(), email);
      await refreshModerationData();
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Could not remove moderator.",
      );
    }
  }

  async function handleDeleteComment(commentId: number) {
    setActionError(null);
    try {
      await deleteComment(getSupabase(), commentId);
      setSubmissions((prev) =>
        prev
          ? {
              ...prev,
              comments: prev.comments.filter((c) => c.id !== commentId),
            }
          : prev,
      );
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Could not delete comment.",
      );
    }
  }

  async function handleDeleteVote(vote: UserVoteSubmission) {
    setActionError(null);
    try {
      await deleteVote(getSupabase(), vote.placeId, vote.optionKey);
      setSubmissions((prev) =>
        prev
          ? {
              ...prev,
              votes: prev.votes.filter(
                (v) =>
                  !(
                    v.placeId === vote.placeId && v.optionKey === vote.optionKey
                  ),
              ),
            }
          : prev,
      );
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Could not remove vote.",
      );
    }
  }

  if (!userId) {
    return (
      <EmptyState
        title="Sign in Required"
        description="Sign in with your UCSC email to manage your feedback and reports."
      />
    );
  }

  if (loading && !submissions) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={styles.loadingText}>Loading your activity…</Text>
      </View>
    );
  }

  const cCount = submissions?.comments.length ?? 0;
  const vCount = submissions?.votes.length ?? 0;
  const rCount = submissions?.reports.length ?? 0;
  const modCount =
    modQueue.places.length + modQueue.comments.length + modQueue.photos.length;

  const tabOptions: { value: Tab; label: string }[] = [
    { value: "comments", label: `Comments (${cCount})` },
    { value: "votes", label: `Votes & Likes (${vCount})` },
    { value: "reports", label: `Reports (${rCount})` },
    ...(modProfile.isMod
      ? [{ value: "moderation" as const, label: `Moderation (${modCount})` }]
      : []),
  ];

  return (
    <View style={styles.container}>
      <Tabs
        options={tabOptions}
        value={activeTab}
        onChange={setActiveTab}
      />

      {error && (
        <Text accessibilityRole="alert" style={styles.errorText}>
          {error}
        </Text>
      )}

      {actionError && (
        <Text accessibilityRole="alert" style={styles.errorText}>
          {actionError}
        </Text>
      )}

      <ScrollView ref={scrollRef} contentContainerStyle={styles.scrollContent}>
        {activeTab === "comments" && (
          <CommentsList
            comments={submissions?.comments ?? []}
            onDelete={handleDeleteComment}
          />
        )}

        {activeTab === "votes" && (
          <VotesList
            votes={submissions?.votes ?? []}
            onDelete={handleDeleteVote}
          />
        )}

        {activeTab === "reports" && (
          <ReportsList reports={submissions?.reports ?? []} />
        )}

        {activeTab === "moderation" && modProfile.isMod && (
          <ModerationPanel
            queue={modQueue}
            history={modHistory}
            historyScope={historyScope}
            myRole={modProfile.role}
            myEmail={modProfile.email}
            onHistoryScopeChange={(scope) =>
              void handleHistoryScopeChange(scope)
            }
            onViewPlaceOnMap={onViewPlaceOnMap}
            onRemovePlace={handleRemoveReportedPlace}
            onDismissPlace={handleDismissReportedPlace}
            onRemoveComment={handleRemoveReportedComment}
            onDismissComment={handleDismissReportedComment}
            onRemovePhoto={handleRemoveReportedPhoto}
            onDismissPhoto={handleDismissReportedPhoto}
            onUndoAction={handleUndoAction}
            onAddModerator={handleAddModerator}
            onUpdateModeratorRole={handleUpdateModeratorRole}
            onRemoveModerator={handleRemoveModerator}
          />
        )}
      </ScrollView>
    </View>
  );
}

function SubmissionCard({
  item,
  date,
  action,
  children,
}: {
  item: { placeName: string; placeType: string };
  date: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <View style={styles.card}>
      <View style={styles.cardHeader}>
        <View style={styles.cardTitleGroup}>
          <Text style={typography.title}>{item.placeName}</Text>
          <Text style={typography.detail}>
            {placeTypes[item.placeType as keyof typeof placeTypes] ??
              item.placeType}
          </Text>
        </View>
        {action}
      </View>
      {children}
      <Text style={typography.detail}>
        {new Date(date).toLocaleDateString()}
      </Text>
    </View>
  );
}

function CommentsList({
  comments,
  onDelete,
}: {
  comments: UserCommentSubmission[];
  onDelete: (id: number) => void;
}) {
  if (!comments.length)
    return (
      <EmptyState
        title="No comments yet"
        description="Comments you post on classrooms or amenities will appear here."
      />
    );
  return (
    <View style={styles.list}>
      {comments.map((item) => {
        const isDeleted = Boolean(item.deletedAt);
        const statusLabel =
          item.deletedReason === "moderated"
            ? "Removed by moderator (-5 pts)"
            : isDeleted
              ? "Deleted by you"
              : null;
        return (
          <SubmissionCard
            key={item.id}
            item={item}
            date={item.createdAt}
            action={
              isDeleted ? (
                <Text style={styles.deletedLabel}>{statusLabel}</Text>
              ) : (
                <Button
                  title="Delete"
                  variant="danger"
                  accessibilityLabel={"Delete comment on " + item.placeName}
                  onPress={() => onDelete(item.id)}
                />
              )
            }
          >
            <Text style={typography.body}>{item.content}</Text>
          </SubmissionCard>
        );
      })}
    </View>
  );
}

function VotesList({
  votes,
  onDelete,
}: {
  votes: UserVoteSubmission[];
  onDelete: (vote: UserVoteSubmission) => void;
}) {
  if (!votes.length)
    return (
      <EmptyState
        title="No votes or likes yet"
        description="Places you like or vote on will appear here."
      />
    );
  return (
    <View style={styles.list}>
      {votes.map((item) => {
        const isLike = item.optionKey === "like";
        return (
          <SubmissionCard
            key={item.placeId + "-" + item.optionKey}
            item={item}
            date={item.updatedAt}
            action={
              <Button
                title={isLike ? "Unlike" : "Remove"}
                variant="danger"
                accessibilityLabel={
                  isLike
                    ? "Unlike " + item.placeName
                    : "Remove vote for " +
                      item.optionKey +
                      " on " +
                      item.placeName
                }
                onPress={() => onDelete(item)}
              />
            }
          >
            <Text style={typography.body}>
              {isLike
                ? "Liked this location"
                : item.optionKey + ": " + item.choice}
            </Text>
          </SubmissionCard>
        );
      })}
    </View>
  );
}

function formatReportReasonLabel(item: UserReportSubmission): string {
  if (item.targetType === "comment") {
    return (
      commentReportReasons[item.reason as keyof typeof commentReportReasons] ??
      item.reason
    );
  }
  if (item.targetType === "photo") {
    return (
      photoReportReasons[item.reason as keyof typeof photoReportReasons] ??
      item.reason
    );
  }
  return (
    reportReasons[item.reason as keyof typeof reportReasons] ?? item.reason
  );
}

function ReportsList({ reports }: { reports: UserReportSubmission[] }) {
  if (!reports.length)
    return (
      <EmptyState
        title="No reports submitted"
        description="Reports you submit for review will appear here."
      />
    );
  return (
    <View style={styles.list}>
      {reports.map((item) => {
        const key = `${item.targetType ?? "place"}-${item.id}`;
        const status = item.status ?? "pending";
        const statusText =
          status === "approved"
            ? "Approved"
            : status === "dismissed"
              ? "Dismissed"
              : "Under Review";
        const statusStyle =
          status === "approved"
            ? styles.approvedLabel
            : status === "dismissed"
              ? typography.detail
              : styles.pendingLabel;
        return (
          <SubmissionCard
            key={key}
            item={item}
            date={item.createdAt}
            action={<Text style={statusStyle}>{statusText}</Text>}
          >
            {item.targetType && item.targetType !== "place" && (
              <Text style={typography.detail}>
                Target: {item.targetType === "comment" ? "Comment" : "Photo"}
                {item.targetLabel ? ` — "${item.targetLabel}"` : ""}
              </Text>
            )}
            <Text style={typography.body}>
              Reason: {formatReportReasonLabel(item)}
            </Text>
            {Boolean(item.details) && (
              <Text style={typography.detail}>{item.details}</Text>
            )}
          </SubmissionCard>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  scrollContent: {
    padding: 16,
    flexGrow: 1,
  },
  list: { gap: 12 },
  card: {
    ...surfaces.card,
    gap: 8,
  },
  cardHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
  },
  cardTitleGroup: { flex: 1, marginRight: 8 },
  centered: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    padding: 24,
  },
  loadingText: { ...typography.detail, marginTop: 12 },
  errorText: {
    ...typography.detail,
    color: colors.error,
    padding: 12,
    textAlign: "center",
  },
  deletedLabel: {
    ...typography.detail,
    color: colors.muted,
    fontStyle: "italic",
  },
  approvedLabel: {
    ...typography.detail,
    color: colors.error,
    fontWeight: "600",
  },
  pendingLabel: {
    ...typography.detail,
    color: colors.primary,
    fontWeight: "600",
  },
});
