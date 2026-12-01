import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { getSupabase } from "@/lib/supabase";
import { useOptionalAuth } from "@/providers/auth-provider";
import {
  commentReportReasons,
  deleteComment,
  deleteVote,
  getUserSubmissions,
  replyToReport,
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
  closePointAppeal,
  closeReportThread,
  formatThreadSender,
  getAppealHistory,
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
  reopenPointAppeal,
  reopenReportThread,
  replyToPointAppealAsModerator,
  replyToReportAsModerator,
  reviewPointAppeal,
  undoModerationAction,
  updateModeratorDisplayName,
  updateModeratorRole,
  type ModerationAppealItem,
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
    followups: [],
    appeals: [],
    moderators: [],
  });
  const [modHistory, setModHistory] = useState<ModerationHistoryItem[]>([]);
  const [historyScope, setHistoryScope] = useState<"all" | "my">("all");
  const [appealHistory, setAppealHistory] = useState<ModerationAppealItem[]>(
    [],
  );
  const [appealHistoryScope, setAppealHistoryScope] = useState<"all" | "my">(
    "all",
  );
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const [reportReplyInputs, setReportReplyInputs] = useState<
    Record<string, string>
  >({});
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
          const [queue, hist, aHist] = await Promise.all([
            getModerationQueue(client),
            typeof getModerationHistory === "function"
              ? getModerationHistory(client, "all")
              : Promise.resolve([]),
            typeof getAppealHistory === "function"
              ? getAppealHistory(client, "all").catch(() => [])
              : Promise.resolve([]),
          ]);
          if (active) {
            setModQueue(queue);
            setModHistory(hist);
            setAppealHistory(aHist);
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

  async function refreshModerationData(
    scope: "all" | "my" = historyScope,
    aScope: "all" | "my" = appealHistoryScope,
  ) {
    const client = getSupabase();
    const [queue, hist, aHist, updatedSubs] = await Promise.all([
      getModerationQueue(client),
      typeof getModerationHistory === "function"
        ? getModerationHistory(client, scope)
        : Promise.resolve([]),
      typeof getAppealHistory === "function"
        ? getAppealHistory(client, aScope).catch(() => [])
        : Promise.resolve([]),
      userId ? getUserSubmissions(client, userId) : Promise.resolve(null),
    ]);
    setModQueue(queue);
    setModHistory(hist);
    setAppealHistory(aHist);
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

  async function handleAppealHistoryScopeChange(nextScope: "all" | "my") {
    setAppealHistoryScope(nextScope);
    setActionError(null);
    try {
      const aHist = await getAppealHistory(getSupabase(), nextScope);
      setAppealHistory(aHist);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Could not load appeal history.",
      );
    }
  }

  async function handleRemoveReportedPlace(placeId: number, reply?: string) {
    setActionError(null);
    try {
      const client = getSupabase();
      if (reply) {
        await moderateRemovePlace(client, placeId, reply);
      } else {
        await moderateRemovePlace(client, placeId);
      }
      await refreshModerationData();
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Could not remove place.",
      );
    }
  }

  async function handleDismissReportedPlace(placeId: number, reply?: string) {
    setActionError(null);
    try {
      const client = getSupabase();
      if (reply) {
        await moderateDismissPlaceReports(client, placeId, reply);
      } else {
        await moderateDismissPlaceReports(client, placeId);
      }
      await refreshModerationData();
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Could not dismiss reports.",
      );
    }
  }

  async function handleRemoveReportedComment(
    commentId: number,
    reply?: string,
  ) {
    setActionError(null);
    try {
      const client = getSupabase();
      if (reply) {
        await moderateRemoveComment(client, commentId, reply);
      } else {
        await moderateRemoveComment(client, commentId);
      }
      await refreshModerationData();
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Could not remove comment.",
      );
    }
  }

  async function handleDismissReportedComment(
    commentId: number,
    reply?: string,
  ) {
    setActionError(null);
    try {
      const client = getSupabase();
      if (reply) {
        await moderateDismissCommentReports(client, commentId, reply);
      } else {
        await moderateDismissCommentReports(client, commentId);
      }
      await refreshModerationData();
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Could not dismiss reports.",
      );
    }
  }

  async function handleRemoveReportedPhoto(photoId: number, reply?: string) {
    setActionError(null);
    try {
      const client = getSupabase();
      if (reply) {
        await moderateRemovePhoto(client, photoId, reply);
      } else {
        await moderateRemovePhoto(client, photoId);
      }
      await refreshModerationData();
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Could not remove photo.",
      );
    }
  }

  async function handleDismissReportedPhoto(photoId: number, reply?: string) {
    setActionError(null);
    try {
      const client = getSupabase();
      if (reply) {
        await moderateDismissPhotoReports(client, photoId, reply);
      } else {
        await moderateDismissPhotoReports(client, photoId);
      }
      await refreshModerationData();
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Could not dismiss reports.",
      );
    }
  }

  async function handleReviewAppeal(
    appealId: number,
    decision: "approved" | "rejected",
    reply?: string,
  ) {
    setActionError(null);
    try {
      const client = getSupabase();
      if (reply) {
        await reviewPointAppeal(client, appealId, decision, reply);
      } else {
        await reviewPointAppeal(client, appealId, decision);
      }
      await refreshModerationData();
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Could not review appeal.",
      );
    }
  }

  async function handleReplyAppealAsMod(appealId: number, reply: string) {
    setActionError(null);
    try {
      await replyToPointAppealAsModerator(getSupabase(), appealId, reply);
      await refreshModerationData();
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Could not send reply.",
      );
    }
  }

  async function handleCloseAppeal(appealId: number) {
    setActionError(null);
    try {
      await closePointAppeal(getSupabase(), appealId);
      await refreshModerationData();
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Could not close appeal.",
      );
    }
  }

  async function handleReplyReportAsMod(
    reportType: "place" | "comment" | "photo",
    reportId: number,
    reply: string,
  ) {
    setActionError(null);
    try {
      await replyToReportAsModerator(getSupabase(), reportType, reportId, reply);
      await refreshModerationData();
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Could not send reply.",
      );
    }
  }

  async function handleCloseReportAsMod(
    reportType: "place" | "comment" | "photo",
    reportId: number,
  ) {
    setActionError(null);
    try {
      await closeReportThread(getSupabase(), reportType, reportId);
      await refreshModerationData();
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Could not close report.",
      );
    }
  }

  async function handleReplyOwnReport(item: UserReportSubmission) {
    const key = `${item.targetType ?? "place"}-${item.id}`;
    const body = reportReplyInputs[key] ?? "";
    if (!body.trim()) return;
    setActionError(null);
    try {
      const client = getSupabase();
      await replyToReport(
        client,
        item.targetType ?? "place",
        item.rawId ?? item.id,
        body,
      );
      setReportReplyInputs((prev) => ({ ...prev, [key]: "" }));
      if (userId) {
        const updated = await getUserSubmissions(client, userId);
        setSubmissions(updated);
      }
      if (modProfile.isMod) {
        await refreshModerationData();
      }
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Could not send reply.",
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

  async function handleReopenAppeal(appealId: number) {
    setActionError(null);
    try {
      await reopenPointAppeal(getSupabase(), appealId);
      await refreshModerationData();
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Could not reopen appeal.",
      );
    }
  }

  async function handleReopenReportAsMod(
    reportType: "place" | "comment" | "photo",
    reportId: number,
  ) {
    setActionError(null);
    try {
      await reopenReportThread(getSupabase(), reportType, reportId);
      await refreshModerationData();
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Could not reopen report.",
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

  async function handleUpdateModeratorDisplayName(name: string) {
    const updated = await updateModeratorDisplayName(getSupabase(), name);
    setModProfile((prev) => ({ ...prev, displayName: updated }));
    await refreshModerationData();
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
        description="Please sign in to view your submitted feedback and reports."
      />
    );
  }

  if (loading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator color={colors.primary} />
        <Text style={styles.loadingText}>Loading your submissions…</Text>
      </View>
    );
  }

  const commentsCount = submissions?.comments.length ?? 0;
  const votesCount = submissions?.votes.length ?? 0;
  const reportsCount = submissions?.reports.length ?? 0;
  const moderationCount =
    modQueue.places.length +
    modQueue.comments.length +
    modQueue.photos.length +
    (modQueue.followups?.length ?? 0) +
    (modQueue.appeals?.length ?? 0);

  const tabOptions: { value: Tab; label: string }[] = [
    { value: "comments", label: `Comments (${commentsCount})` },
    { value: "votes", label: `Votes & Likes (${votesCount})` },
    { value: "reports", label: `Reports (${reportsCount})` },
  ];
  if (modProfile.isMod) {
    tabOptions.push({
      value: "moderation",
      label: `Moderation (${moderationCount})`,
    });
  }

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

      {/* Content */}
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
          <ReportsList
            reports={submissions?.reports ?? []}
            replyInputs={reportReplyInputs}
            onReplyInputChange={(key, val) =>
              setReportReplyInputs((prev) => ({ ...prev, [key]: val }))
            }
            onSendReply={(item) => void handleReplyOwnReport(item)}
          />
        )}

        {activeTab === "moderation" && modProfile.isMod && (
          <ModerationPanel
            queue={modQueue}
            history={modHistory}
            historyScope={historyScope}
            appealHistory={appealHistory}
            appealHistoryScope={appealHistoryScope}
            myRole={modProfile.role}
            myEmail={modProfile.email}
            myDisplayName={modProfile.displayName}
            onUpdateModeratorDisplayName={handleUpdateModeratorDisplayName}
            onHistoryScopeChange={(scope) =>
              void handleHistoryScopeChange(scope)
            }
            onAppealHistoryScopeChange={(scope) =>
              void handleAppealHistoryScopeChange(scope)
            }
            onViewPlaceOnMap={onViewPlaceOnMap}
            onRemovePlace={handleRemoveReportedPlace}
            onDismissPlace={handleDismissReportedPlace}
            onRemoveComment={handleRemoveReportedComment}
            onDismissComment={handleDismissReportedComment}
            onRemovePhoto={handleRemoveReportedPhoto}
            onDismissPhoto={handleDismissReportedPhoto}
            onReviewAppeal={handleReviewAppeal}
            onReplyAppeal={handleReplyAppealAsMod}
            onCloseAppeal={handleCloseAppeal}
            onReopenAppeal={handleReopenAppeal}
            onReplyReport={handleReplyReportAsMod}
            onCloseReport={handleCloseReportAsMod}
            onReopenReport={handleReopenReportAsMod}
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
        const isModerated = item.deletedReason === "moderated";
        return (
          <SubmissionCard
            key={item.id}
            item={item}
            date={item.createdAt}
            action={
              isModerated ? (
                <Text style={styles.moderatedLabel}>
                  Removed by moderator (-5 pts)
                </Text>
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

function ReportsList({
  reports,
  replyInputs,
  onReplyInputChange,
  onSendReply,
}: {
  reports: UserReportSubmission[];
  replyInputs: Record<string, string>;
  onReplyInputChange: (key: string, val: string) => void;
  onSendReply: (item: UserReportSubmission) => void;
}) {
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
        const canReply =
          !item.closedAt &&
          (status === "approved" ||
            status === "dismissed" ||
            (item.messages?.length ?? 0) > 0);
        const replyDraft = replyInputs[key] ?? "";
        return (
          <SubmissionCard
            key={key}
            item={item}
            date={item.createdAt}
            action={
              <Text style={statusStyle}>
                {statusText}
                {item.closedAt ? " (Closed)" : ""}
              </Text>
            }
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
            {item.messages && item.messages.length > 0 ? (
              <View style={styles.threadBox}>
                {item.messages.map((msg) => (
                  <Text
                    key={msg.id}
                    style={
                      msg.senderRole === "user"
                        ? typography.detail
                        : styles.replyText
                    }
                  >
                    {msg.senderRole === "user"
                      ? `You: ${msg.body}`
                      : `${formatThreadSender(msg.senderLabel, msg.senderRole)}: ${msg.body}`}
                  </Text>
                ))}
              </View>
            ) : (
              Boolean(item.moderationReply) && (
                <Text style={styles.replyText}>
                  Moderator reply: {item.moderationReply}
                </Text>
              )
            )}
            {item.closedAt ? (
              <Text style={typography.detail}>
                Thread closed — submit a new report if needed.
              </Text>
            ) : (
              canReply && (
                <View style={styles.replyForm}>
                  <TextInput
                    accessibilityLabel={`Reply to report ${item.id}`}
                    placeholder="Reply to moderator..."
                    placeholderTextColor={colors.muted}
                    style={surfaces.input}
                    value={replyDraft}
                    onChangeText={(val) => onReplyInputChange(key, val)}
                  />
                  <Button
                    title="Send reply"
                    accessibilityLabel={`Send reply to report ${item.id}`}
                    disabled={!replyDraft.trim()}
                    onPress={() => onSendReply(item)}
                  />
                </View>
              )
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
  moderatedLabel: {
    ...typography.detail,
    color: colors.error,
    fontWeight: "600",
  },
  approvedLabel: {
    ...typography.detail,
    color: colors.primary,
    fontWeight: "600",
  },
  pendingLabel: {
    ...typography.detail,
    fontWeight: "600",
  },
  replyText: {
    ...typography.detail,
    color: colors.text,
    fontWeight: "600",
  },
  threadBox: {
    backgroundColor: colors.background,
    borderRadius: 6,
    padding: 8,
    gap: 4,
  },
  replyForm: {
    gap: 6,
    marginTop: 4,
  },
});
