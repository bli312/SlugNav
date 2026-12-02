import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import Button from "../ui/Button";
import Choice from "../ui/Choice";
import Sheet from "../ui/Sheet";
import { colors, surfaces, typography } from "../ui/theme";
import { getSupabase } from "@/lib/supabase";
import { useOptionalAuth } from "@/providers/auth-provider";
import {
  castVote,
  commentReportReasons,
  deleteComment,
  deleteVote,
  getPlaceFeedback,
  placeVoteDefinitions,
  postComment,
  reportReasons,
  submitCommentReport,
  submitReport,
  type CommentReportReason,
  type PlaceFeedback,
  type ReportReason,
} from "./feedback";
import {
  formatPlaceReportSummary,
  placeTypes,
  REPORT_WARNING_THRESHOLD,
  type Place,
  type PlaceReportSummary,
} from "./places";
import PlacePhotos from "./PlacePhotos";
import DisplayNameEditor from "../leaderboard/DisplayNameEditor";
import {
  getAnonymousSlug,
  getContributionPointStatus,
  getDisplayNamesMap,
} from "../leaderboard/leaderboard";
import { PointsToastView, usePointsToast } from "../leaderboard/PointsToast";

interface PlaceFeedbackModalProps {
  place: Place | null;
  reportSummary?: PlaceReportSummary;
  visible: boolean;
  onClose: () => void;
  onReportSubmitted?: () => void;
}

export default function PlaceFeedbackModal({
  place,
  reportSummary,
  visible,
  onClose,
  onReportSubmitted,
}: PlaceFeedbackModalProps) {
  const auth = useOptionalAuth();
  const userId = auth?.session?.user?.id;
  const { showPointsToast, registerModal } = usePointsToast();

  useEffect(() => {
    if (visible) {
      return registerModal();
    }
  }, [visible, registerModal]);

  const [feedback, setFeedback] = useState<PlaceFeedback | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [commentText, setCommentText] = useState("");
  const [submittingComment, setSubmittingComment] = useState(false);
  const [displayName, setDisplayName] = useState(
    userId ? getAnonymousSlug(userId) : "UCSC Student",
  );

  const [reportingCommentId, setReportingCommentId] = useState<number | null>(
    null,
  );
  const [commentReportReason, setCommentReportReason] =
    useState<CommentReportReason>("spam");
  const [commentReportDetails, setCommentReportDetails] = useState("");
  const [submittingCommentReport, setSubmittingCommentReport] = useState(false);

  const [showReportForm, setShowReportForm] = useState(false);
  const [reportReason, setReportReason] = useState<ReportReason>("inaccurate");
  const [reportDetails, setReportDetails] = useState("");
  const [submittingReport, setSubmittingReport] = useState(false);

  useEffect(() => {
    if (!visible || !place) {
      setFeedback(null);
      setError(null);
      setShowReportForm(false);
      setReportingCommentId(null);
      return;
    }

    let active = true;
    setLoading(true);
    setError(null);
    const client = getSupabase();

    Promise.all([
      getPlaceFeedback(client, place.id, userId),
      userId
        ? getDisplayNamesMap(client, [userId])
        : Promise.resolve({} as Record<string, string>),
    ])
      .then(([data, names]) => {
        if (!active) return;
        setFeedback(data);
        if (userId) {
          setDisplayName(names[userId] ?? getAnonymousSlug(userId));
        }
      })
      .catch((err) => {
        if (active) {
          setError(
            err instanceof Error ? err.message : "Could not load feedback.",
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [place, visible, userId]);

  if (!visible || !place) return null;

  const voteOptions = placeVoteDefinitions[place.type] || [];
  const isLiked = feedback?.votes["like"]?.userChoice === "liked";
  const likesCount = feedback?.votes["like"]?.counts["liked"] ?? 0;

  async function handleToggleLike() {
    if (!place) return;
    const client = getSupabase();
    try {
      if (isLiked) {
        await deleteVote(client, place.id, "like");
      } else {
        await castVote(client, place.id, "like", "liked");
        const status = await getContributionPointStatus(
          client,
          "vote",
          `${place.id}:like`,
          5,
          "Liked this location",
        );
        showPointsToast(status.points, status.message, {
          allowZero: status.allowZero,
        });
      }
      const updated = await getPlaceFeedback(client, place.id, userId);
      setFeedback(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update like.");
    }
  }

  async function handleVote(optionKey: string, choiceValue: string) {
    if (!place) return;
    const client = getSupabase();
    const hadPriorVote = Boolean(feedback?.votes[optionKey]?.userChoice);
    try {
      await castVote(client, place.id, optionKey, choiceValue);
      if (!hadPriorVote) {
        const status = await getContributionPointStatus(
          client,
          "vote",
          `${place.id}:${optionKey}`,
          5,
          `Voted on ${optionKey}`,
        );
        showPointsToast(status.points, status.message, {
          allowZero: status.allowZero,
        });
      }
      // Refresh feedback to reflect updated counts
      const updated = await getPlaceFeedback(client, place.id, userId);
      setFeedback(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Vote failed.");
    }
  }

  async function handleAddComment() {
    if (!place || !commentText.trim() || submittingComment) return;
    const trimmed = commentText.trim();
    const client = getSupabase();
    setSubmittingComment(true);
    setError(null);
    try {
      const newComment = await postComment(client, place.id, commentText);
      if (trimmed.length < 5) {
        showPointsToast(
          0,
          "Comments need at least 5 characters to earn points.",
          { allowZero: true },
        );
      } else {
        const status = await getContributionPointStatus(
          client,
          "comment",
          String(newComment.id),
          10,
          "Comment posted",
        );
        showPointsToast(status.points, status.message, {
          allowZero: status.allowZero,
        });
      }
      setCommentText("");
      setFeedback((prev) =>
        prev
          ? {
              ...prev,
              comments: [
                { ...newComment, authorName: displayName },
                ...prev.comments,
              ],
            }
          : prev,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Comment failed.");
    } finally {
      setSubmittingComment(false);
    }
  }

  async function handleSubmitCommentReport(commentId: number) {
    if (submittingCommentReport) return;
    setSubmittingCommentReport(true);
    setError(null);
    try {
      await submitCommentReport(
        getSupabase(),
        commentId,
        commentReportReason,
        commentReportDetails,
      );
      setReportingCommentId(null);
      setCommentReportDetails("");
      setFeedback((prev) =>
        prev
          ? {
              ...prev,
              reportedCommentIds: [
                ...(prev.reportedCommentIds ?? []),
                commentId,
              ],
            }
          : prev,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Comment report failed.");
    } finally {
      setSubmittingCommentReport(false);
    }
  }

  async function handleDeleteComment(commentId: number) {
    try {
      await deleteComment(getSupabase(), commentId);
      setFeedback((prev) =>
        prev
          ? {
              ...prev,
              comments: prev.comments.filter((c) => c.id !== commentId),
            }
          : prev,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Delete failed.");
    }
  }

  async function handleSubmitReport() {
    if (!place || submittingReport) return;
    setSubmittingReport(true);
    setError(null);
    try {
      await submitReport(getSupabase(), place.id, reportReason, reportDetails);
      setShowReportForm(false);
      setFeedback((prev) => (prev ? { ...prev, hasReported: true } : prev));
      onReportSubmitted?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Report failed.");
    } finally {
      setSubmittingReport(false);
    }
  }

  const isFlaggedPlace =
    Boolean(reportSummary) &&
    reportSummary!.totalReports >= REPORT_WARNING_THRESHOLD;

  return (
    <Sheet
      visible={visible}
      title={place.name}
      subtitle={placeTypes[place.type] + " · Community Feedback"}
      closeLabel="Close feedback modal"
      onClose={onClose}
      footer={<PointsToastView />}
    >
      {isFlaggedPlace && (
        <View style={styles.warningBanner}>
          <Text accessibilityRole="alert" style={styles.warningBannerText}>
            {formatPlaceReportSummary(reportSummary!)}
          </Text>
        </View>
      )}
      {error && (
        <Text accessibilityRole="alert" style={styles.errorText}>
          {error}
        </Text>
      )}

      {loading ? (
        <View style={styles.centered}>
          <ActivityIndicator color={colors.primary} />
        </View>
      ) : (
        <>
          {userId && (
            <View style={styles.nameSection}>
              <DisplayNameEditor
                compact
                userId={userId}
                displayName={displayName}
                onUpdated={setDisplayName}
              />
            </View>
          )}
          <PlacePhotos
            place={place}
            userId={userId}
            currentUserName={displayName}
            onPhotoAdded={(savedPhoto) => {
              void getContributionPointStatus(
                getSupabase(),
                "photo",
                String(savedPhoto.id),
                20,
                "Photo added",
              ).then((status) => {
                showPointsToast(status.points, status.message, {
                  allowZero: status.allowZero,
                });
              });
            }}
          />
          {/* Like this location */}
          <View style={styles.likeSection}>
            <Button
              title={`${isLiked ? "Liked" : "Like this location"} (${likesCount})`}
              variant={isLiked ? "primary" : "secondary"}
              accessibilityState={{ selected: isLiked }}
              accessibilityLabel={
                isLiked ? "Unlike this location" : "Like this location"
              }
              onPress={() => void handleToggleLike()}
            />
          </View>

          {/* 1. Predefined Voting Options */}
          <View style={styles.section}>
            <Text style={styles.sectionHeader}>Features</Text>
            {voteOptions.map((opt) => {
              const summary = feedback?.votes[opt.key];
              return (
                <View key={opt.key} style={styles.optionContainer}>
                  <Text style={styles.optionLabel}>{opt.label}</Text>
                  <View style={styles.choicesRow}>
                    {opt.choices.map((choice) => {
                      const count = summary?.counts[choice.value] ?? 0;
                      const isSelected = summary?.userChoice === choice.value;
                      return (
                        <Button
                          key={choice.value}
                          title={`${choice.label} (${count})`}
                          variant={isSelected ? "primary" : "secondary"}
                          accessibilityState={{ selected: isSelected }}
                          accessibilityLabel={`${opt.label}: ${choice.label} (${count})`}
                          onPress={() => void handleVote(opt.key, choice.value)}
                        />
                      );
                    })}
                  </View>
                </View>
              );
            })}
          </View>

          {/* 2. Comments */}
          <View style={styles.section}>
            <Text style={styles.sectionHeader}>Comments</Text>
            <View style={styles.commentInputRow}>
              <TextInput
                accessibilityLabel="Write a comment"
                placeholder="Share tips about this place..."
                value={commentText}
                onChangeText={setCommentText}
                style={styles.commentInput}
              />
              <Button
                title={submittingComment ? "Posting…" : "Post"}
                accessibilityLabel="Post comment"
                disabled={!commentText.trim() || submittingComment}
                onPress={() => void handleAddComment()}
              />
            </View>

            {feedback?.comments.length ? (
              feedback.comments.map((item) => {
                const isOwn = item.userId === userId;
                const isCommentReported = Boolean(
                  feedback.reportedCommentIds?.includes(item.id),
                );
                const authorLabel = isOwn
                  ? `${displayName} (You)`
                  : item.authorName || getAnonymousSlug(item.userId);
                return (
                  <View key={item.id} style={styles.commentCard}>
                    <View style={styles.commentHeader}>
                      <Text style={styles.commentAuthor}>{authorLabel}</Text>
                      {isOwn ? (
                        <Button
                          title="Delete"
                          variant="danger"
                          accessibilityLabel={`Delete comment ${item.id}`}
                          onPress={() => void handleDeleteComment(item.id)}
                        />
                      ) : isCommentReported ? (
                        <Text style={typography.detail}>Reported</Text>
                      ) : (
                        <Button
                          title="Report"
                          variant="quiet"
                          accessibilityLabel={`Report comment ${item.id}`}
                          onPress={() => {
                            setReportingCommentId(item.id);
                            setCommentReportReason("spam");
                            setCommentReportDetails("");
                          }}
                        />
                      )}
                    </View>
                    {item.parentDeleted && (
                      <Text style={styles.deletedParentNote}>
                        The comment this replied to was deleted
                      </Text>
                    )}
                    <Text style={styles.commentContent}>{item.content}</Text>
                    {reportingCommentId === item.id && (
                      <View style={styles.commentReportForm}>
                        <Text style={styles.fieldLabel}>
                          Report this comment:
                        </Text>
                        <View style={styles.reasonsList}>
                          {Object.entries(commentReportReasons).map(
                            ([rKey, rLabel]) => (
                              <Choice
                                key={rKey}
                                role="radio"
                                label={rLabel}
                                checked={commentReportReason === rKey}
                                onPress={() =>
                                  setCommentReportReason(
                                    rKey as CommentReportReason,
                                  )
                                }
                              />
                            ),
                          )}
                        </View>
                        <TextInput
                          accessibilityLabel="Comment report details"
                          placeholder="Additional details (optional)..."
                          value={commentReportDetails}
                          onChangeText={setCommentReportDetails}
                          style={styles.detailsInput}
                        />
                        <View style={styles.reportActions}>
                          <Button
                            title={
                              submittingCommentReport
                                ? "Submitting…"
                                : "Submit report"
                            }
                            accessibilityLabel={`Submit report for comment ${item.id}`}
                            disabled={submittingCommentReport}
                            onPress={() =>
                              void handleSubmitCommentReport(item.id)
                            }
                          />
                          <Button
                            title="Cancel"
                            variant="secondary"
                            accessibilityLabel={`Cancel report for comment ${item.id}`}
                            onPress={() => setReportingCommentId(null)}
                          />
                        </View>
                      </View>
                    )}
                  </View>
                );
              })
            ) : (
              <Text style={styles.emptyText}>No comments yet.</Text>
            )}
          </View>

          {/* 3. Reporting */}
          <View style={[styles.section, { borderBottomWidth: 0 }]}>
            {feedback?.hasReported ? (
              <Text style={styles.reportedNotice}>
                ✓ You have reported this place for review.
              </Text>
            ) : showReportForm ? (
              <View style={styles.reportForm}>
                <Text style={styles.sectionHeader}>Report this place</Text>
                <Text style={styles.fieldLabel}>Select reason:</Text>
                <View style={styles.reasonsList}>
                  {Object.entries(reportReasons).map(([rKey, rLabel]) => (
                    <Choice
                      key={rKey}
                      role="radio"
                      label={rLabel}
                      checked={reportReason === rKey}
                      onPress={() => setReportReason(rKey as ReportReason)}
                    />
                  ))}
                </View>
                <TextInput
                  accessibilityLabel="Report details"
                  placeholder="Additional details (optional)..."
                  value={reportDetails}
                  onChangeText={setReportDetails}
                  style={styles.detailsInput}
                />
                <View style={styles.reportActions}>
                  <Button
                    title={submittingReport ? "Submitting…" : "Submit report"}
                    accessibilityLabel="Submit report"
                    disabled={submittingReport}
                    onPress={() => void handleSubmitReport()}
                  />
                  <Button
                    title="Cancel"
                    variant="secondary"
                    accessibilityLabel="Cancel report"
                    onPress={() => setShowReportForm(false)}
                  />
                </View>
              </View>
            ) : (
              <Button
                title="Report an issue with this place"
                variant="quiet"
                accessibilityLabel="Report an issue with this place"
                onPress={() => setShowReportForm(true)}
              />
            )}
          </View>
        </>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  errorText: { ...typography.detail, color: colors.error, padding: 12 },
  centered: { padding: 40, alignItems: "center" },
  likeSection: {
    paddingVertical: 12,
    alignItems: "flex-start",
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  section: {
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  sectionHeader: {
    ...typography.title,
    marginBottom: 10,
  },
  optionContainer: { marginBottom: 12 },
  optionLabel: {
    ...typography.title,
    marginBottom: 6,
  },
  choicesRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  commentInputRow: { flexDirection: "row", gap: 8, marginBottom: 12 },
  commentInput: {
    ...surfaces.input,
    flex: 1,
  },
  commentCard: {
    backgroundColor: colors.background,
    borderRadius: 8,
    padding: 10,
    marginBottom: 8,
  },
  commentHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 4,
  },
  commentAuthor: typography.title,
  commentContent: typography.body,
  emptyText: typography.detail,
  reportedNotice: {
    ...typography.detail,
    color: colors.primary,
    textAlign: "center",
  },
  reportForm: {
    backgroundColor: colors.background,
    padding: 12,
    borderRadius: 8,
  },
  fieldLabel: { ...typography.detail, marginBottom: 6 },
  reasonsList: { gap: 6, marginBottom: 8 },
  detailsInput: {
    ...surfaces.input,
    marginBottom: 8,
  },
  reportActions: { flexDirection: "row", gap: 8, justifyContent: "flex-end" },
  warningBanner: {
    backgroundColor: "#FDECEC",
    borderColor: colors.error,
    borderWidth: 1,
    borderRadius: 8,
    padding: 10,
    marginBottom: 8,
  },
  warningBannerText: {
    ...typography.detail,
    color: colors.error,
    fontWeight: "600",
  },
  nameSection: {
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  deletedParentNote: {
    ...typography.detail,
    fontStyle: "italic",
    marginBottom: 4,
  },
  commentReportForm: {
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
});
