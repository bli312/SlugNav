import React, { useEffect, useState } from "react";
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
  deleteComment,
  deleteVote,
  getUserSubmissions,
  reportReasons,
  type UserCommentSubmission,
  type UserReportSubmission,
  type UserSubmissions,
  type UserVoteSubmission,
} from "./feedback";
import { placeTypes } from "./places";
import { colors, surfaces, typography } from "../ui/theme";
import Tabs from "../ui/Tabs";
import Button from "../ui/Button";
import EmptyState from "../ui/EmptyState";

type Tab = "comments" | "votes" | "reports";

export default function FeedbackReportsScreen() {
  const auth = useOptionalAuth();
  const userId = auth?.session?.user?.id;

  const [activeTab, setActiveTab] = useState<Tab>("comments");
  const [submissions, setSubmissions] = useState<UserSubmissions | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    setLoading(true);
    setError(null);

    getUserSubmissions(getSupabase(), userId)
      .then((data) => {
        if (active) setSubmissions(data);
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

  return (
    <View style={styles.container}>
      <Tabs
        options={[
          { value: "comments", label: `Comments (${commentsCount})` },
          { value: "votes", label: `Votes & Likes (${votesCount})` },
          { value: "reports", label: `Reports (${reportsCount})` },
        ]}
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
      <ScrollView contentContainerStyle={styles.scrollContent}>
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

function ReportsList({ reports }: { reports: UserReportSubmission[] }) {
  if (!reports.length)
    return (
      <EmptyState
        title="No reports submitted"
        description="Reports you submit for place review will appear here."
      />
    );
  return (
    <View style={styles.list}>
      {reports.map((item) => (
        <SubmissionCard
          key={item.id}
          item={item}
          date={item.createdAt}
          action={<Text style={typography.detail}>Under Review</Text>}
        >
          <Text style={typography.body}>
            Reason: {reportReasons[item.reason] ?? item.reason}
          </Text>
          {Boolean(item.details) && (
            <Text style={typography.detail}>{item.details}</Text>
          )}
        </SubmissionCard>
      ))}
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
});
