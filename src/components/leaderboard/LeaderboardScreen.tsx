import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import Button from "../ui/Button";
import ListRow from "../ui/ListRow";
import EmptyState from "../ui/EmptyState";
import { colors, surfaces, typography } from "../ui/theme";
import { getSupabase } from "@/lib/supabase";
import { useOptionalAuth } from "@/providers/auth-provider";
import { formatThreadSender } from "../places/moderation";
import DisplayNameEditor from "./DisplayNameEditor";
import {
  formatPoints,
  formatSignedPoints,
  getLeaderboard,
  getMyPointAppeals,
  getUserPointsHistory,
  getUserRank,
  replyToPointAppeal,
  submitPointAppeal,
  type LeaderboardEntry,
  type PointAppeal,
  type PointsHistoryEntry,
  type ThreadMessage,
  type UserRankSummary,
} from "./leaderboard";

export default function LeaderboardScreen() {
  const auth = useOptionalAuth();
  const currentUserId = auth?.session?.user?.id;

  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [userRank, setUserRank] = useState<UserRankSummary | null>(null);
  const [pointsHistory, setPointsHistory] = useState<PointsHistoryEntry[]>([]);
  const [appeals, setAppeals] = useState<PointAppeal[]>([]);
  const [showHistory, setShowHistory] = useState(false);
  const [appealingEntryId, setAppealingEntryId] = useState<number | null>(null);
  const [appealText, setAppealText] = useState("");
  const [submittingAppeal, setSubmittingAppeal] = useState(false);
  const [appealError, setAppealError] = useState<string | null>(null);
  const [appealReplyInputs, setAppealReplyInputs] = useState<
    Record<number, string>
  >({});
  const [sendingAppealReplyId, setSendingAppealReplyId] = useState<
    number | null
  >(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const client = getSupabase();
      const [boardData, rankData, historyData, appealsData] = await Promise.all([
        getLeaderboard(client),
        currentUserId
          ? getUserRank(client, currentUserId)
          : Promise.resolve(null),
        currentUserId
          ? getUserPointsHistory(client, currentUserId, 20).catch(() => [])
          : Promise.resolve([]),
        currentUserId && typeof getMyPointAppeals === "function"
          ? getMyPointAppeals(client).catch(() => [])
          : Promise.resolve([]),
      ]);
      setLeaderboard(boardData);
      setUserRank(rankData);
      setPointsHistory(historyData);
      setAppeals(appealsData);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not load leaderboard.",
      );
    } finally {
      setLoading(false);
    }
  }, [currentUserId]);

  async function handleSubmitAppeal(pointEntryId: number) {
    if (submittingAppeal) return;
    setAppealError(null);
    setSubmittingAppeal(true);
    try {
      const client = getSupabase();
      await submitPointAppeal(client, pointEntryId, appealText);
      const updatedAppeals =
        typeof getMyPointAppeals === "function"
          ? await getMyPointAppeals(client)
          : [];
      setAppeals(updatedAppeals);
      setAppealingEntryId(null);
      setAppealText("");
    } catch (err) {
      setAppealError(
        err instanceof Error ? err.message : "Could not submit appeal.",
      );
    } finally {
      setSubmittingAppeal(false);
    }
  }

  async function handleSendAppealReply(appealId: number) {
    const text = appealReplyInputs[appealId] ?? "";
    if (!text.trim() || sendingAppealReplyId === appealId) return;
    setAppealError(null);
    setSendingAppealReplyId(appealId);
    try {
      const client = getSupabase();
      await replyToPointAppeal(client, appealId, text);
      const updatedAppeals =
        typeof getMyPointAppeals === "function"
          ? await getMyPointAppeals(client)
          : [];
      setAppeals(updatedAppeals);
      setAppealReplyInputs((prev) => ({ ...prev, [appealId]: "" }));
    } catch (err) {
      setAppealError(
        err instanceof Error ? err.message : "Could not send reply.",
      );
    } finally {
      setSendingAppealReplyId(null);
    }
  }

  function renderAppealMessages(appeal: PointAppeal): ThreadMessage[] {
    if (appeal.messages && appeal.messages.length > 0) {
      return appeal.messages;
    }
    const items: ThreadMessage[] = [
      {
        id: 0,
        senderRole: "user",
        senderLabel: "Your appeal",
        body: appeal.reason,
        createdAt: appeal.createdAt,
      },
    ];
    if (appeal.reviewerReply) {
      items.push({
        id: -1,
        senderRole: "reviewer",
        senderLabel: "Reviewer reply",
        body: appeal.reviewerReply,
        createdAt: appeal.reviewedAt ?? appeal.createdAt,
      });
    }
    return items;
  }

  function formatAppealStatusLabel(status: PointAppeal["status"]): string {
    switch (status) {
      case "approved":
        return "Appeal Approved";
      case "rejected":
        return "Appeal Rejected";
      case "resolved":
        return "Appeal Resolved";
      default:
        return "Appeal Under Review";
    }
  }

  function renderAppealBox(appeal: PointAppeal) {
    return (
      <View style={styles.appealStatusBox}>
        <Text style={styles.appealStatusText}>
          {formatAppealStatusLabel(appeal.status)}
          {appeal.closedAt ? " (Closed)" : ""}
        </Text>
        {renderAppealMessages(appeal).map((msg) => (
          <Text
            key={msg.id}
            style={
              msg.senderRole === "user"
                ? typography.detail
                : styles.appealReplyText
            }
          >
            {msg.senderRole === "user"
              ? `Your appeal: ${msg.body}`
              : msg.senderLabel === "Reviewer reply"
                ? `Reviewer reply: ${msg.body}`
                : `${formatThreadSender(msg.senderLabel, msg.senderRole)}: ${msg.body}`}
          </Text>
        ))}
        {appeal.closedAt ? (
          <Text style={styles.historyDate}>This appeal has been closed.</Text>
        ) : (
          <View style={styles.appealForm}>
            <TextInput
              accessibilityLabel={`Reply to appeal ${appeal.id}`}
              placeholder="Reply to reviewer..."
              placeholderTextColor={colors.muted}
              value={appealReplyInputs[appeal.id] ?? ""}
              onChangeText={(val) =>
                setAppealReplyInputs((prev) => ({
                  ...prev,
                  [appeal.id]: val,
                }))
              }
              style={surfaces.input}
            />
            <Button
              title={
                sendingAppealReplyId === appeal.id ? "Sending…" : "Send reply"
              }
              accessibilityLabel={`Send reply to appeal ${appeal.id}`}
              disabled={
                !(appealReplyInputs[appeal.id] ?? "").trim() ||
                sendingAppealReplyId === appeal.id
              }
              onPress={() => void handleSendAppealReply(appeal.id)}
            />
          </View>
        )}
      </View>
    );
  }

  useEffect(() => {
    void loadData();
  }, [loadData]);

  function handleNameUpdated(updated: string) {
    setUserRank((prev) => (prev ? { ...prev, displayName: updated } : null));
    setLeaderboard((prev) =>
      prev.map((entry) =>
        entry.userId === currentUserId
          ? { ...entry, displayName: updated }
          : entry,
      ),
    );
  }

  const renderRankBadge = (rank: number) => {
    if (rank === 1) return "🥇 #1";
    if (rank === 2) return "🥈 #2";
    if (rank === 3) return "🥉 #3";
    return `#${rank}`;
  };

  if (loading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator
          accessibilityLabel="Loading leaderboard"
          color={colors.primary}
          size="large"
        />
        <Text style={styles.loadingText}>Loading campus contributors…</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {/* Privacy Notice Banner */}
      <View style={styles.privacyBanner}>
        <Text style={styles.privacyBannerText}>
          🔒 Anonymous by default: Emails and schedules are never shared.
        </Text>
      </View>

      {/* Logged-in Student Standing Banner */}
      {currentUserId && userRank && (
        <View
          accessibilityLabel="Your leaderboard standing"
          style={styles.currentUserCard}
        >
          <View style={styles.userCardHeader}>
            <View style={styles.userCardInfo}>
              <Text style={styles.standingLabel}>YOUR STANDING</Text>
              <Text style={styles.userDisplayName}>{userRank.displayName}</Text>
            </View>
            <View style={styles.userRankPill}>
              <Text style={styles.userRankText}>
                {userRank.rank != null
                  ? renderRankBadge(userRank.rank)
                  : "Unranked"}
              </Text>
            </View>
          </View>

          <Text style={typography.detail}>
            {formatPoints(userRank.totalPoints)} · {userRank.contributionsCount}{" "}
            {userRank.contributionsCount === 1
              ? "contribution"
              : "contributions"}
          </Text>

          <DisplayNameEditor
            userId={currentUserId}
            displayName={userRank.displayName}
            onUpdated={handleNameUpdated}
          />
          {(() => {
            const visibleHistoryIds = new Set(pointsHistory.map((item) => item.id));
            const olderAppeals = appeals.filter(
              (a) => a.pointEntryId == null || !visibleHistoryIds.has(a.pointEntryId),
            );
            const olderOpenAppeals = olderAppeals.filter((a) => !a.closedAt);
            const olderClosedAppeals = olderAppeals.filter((a) =>
              Boolean(a.closedAt),
            );
            return (
              <>
                {olderOpenAppeals.length > 0 && (
                  <View style={styles.historySection}>
                    <Text style={styles.historyHeader}>
                      Open Appeals ({olderOpenAppeals.length})
                    </Text>
                    {olderOpenAppeals.map((appeal) => (
                      <View key={appeal.id} style={styles.historyRow}>
                        {appeal.penaltyPoints != null && (
                          <Text
                            style={[styles.historyPoints, styles.historyNegative]}
                          >
                            {formatSignedPoints(appeal.penaltyPoints)}
                          </Text>
                        )}
                        <View style={styles.historyDetails}>
                          {Boolean(appeal.penaltyDescription) && (
                            <Text style={typography.detail}>
                              {appeal.penaltyDescription}
                            </Text>
                          )}
                          {renderAppealBox(appeal)}
                        </View>
                      </View>
                    ))}
                  </View>
                )}
                <Button
                  title={showHistory ? "Hide points history" : "Points history"}
                  variant="quiet"
                  accessibilityLabel={
                    showHistory ? "Hide points history" : "View points history"
                  }
                  onPress={() => setShowHistory((prev) => !prev)}
                />
                {showHistory && (
                  <View style={styles.historySection}>
                    <Text style={styles.historyHeader}>
                      Recent Points Activity
                    </Text>
                    {pointsHistory.length === 0 ? (
                      <Text style={typography.detail}>
                        No points activity yet.
                      </Text>
                    ) : (
                      <ScrollView
                        nestedScrollEnabled
                        style={styles.historyScroll}
                        contentContainerStyle={styles.historyScrollContent}
                      >
                        {pointsHistory.map((item) => {
                          const appeal = appeals.find(
                            (a) => a.pointEntryId === item.id,
                          );
                          const isPenalty = item.points < 0;
                          return (
                            <View key={item.id} style={styles.historyRow}>
                              <Text
                                style={[
                                  styles.historyPoints,
                                  item.points < 0
                                    ? styles.historyNegative
                                    : item.points === 0
                                      ? styles.historyZero
                                      : styles.historyPositive,
                                ]}
                              >
                                {formatSignedPoints(item.points)}
                              </Text>
                              <View style={styles.historyDetails}>
                                <Text style={typography.detail}>
                                  {item.description}
                                </Text>
                                {Boolean(item.createdAt) && (
                                  <Text style={styles.historyDate}>
                                    {new Date(
                                      item.createdAt,
                                    ).toLocaleDateString()}
                                  </Text>
                                )}
                                {appeal && renderAppealBox(appeal)}
                                {isPenalty &&
                                  !appeal &&
                                  (appealingEntryId === item.id ? (
                                    <View style={styles.appealForm}>
                                      <TextInput
                                        accessibilityLabel={`Appeal reason for ${item.id}`}
                                        placeholder="Explain why this place or post is real..."
                                        placeholderTextColor={colors.muted}
                                        value={appealText}
                                        onChangeText={setAppealText}
                                        multiline
                                        style={surfaces.input}
                                      />
                                      {appealError && (
                                        <Text
                                          accessibilityRole="alert"
                                          style={styles.errorText}
                                        >
                                          {appealError}
                                        </Text>
                                      )}
                                      <View style={styles.appealActions}>
                                        <Button
                                          title={
                                            submittingAppeal
                                              ? "Submitting…"
                                              : "Submit appeal"
                                          }
                                          accessibilityLabel={`Submit appeal for ${item.id}`}
                                          disabled={
                                            !appealText.trim() || submittingAppeal
                                          }
                                          onPress={() =>
                                            void handleSubmitAppeal(item.id)
                                          }
                                        />
                                        <Button
                                          title="Cancel"
                                          variant="secondary"
                                          onPress={() => {
                                            setAppealingEntryId(null);
                                            setAppealText("");
                                            setAppealError(null);
                                          }}
                                        />
                                      </View>
                                    </View>
                                  ) : (
                                    <Button
                                      title="Appeal"
                                      variant="quiet"
                                      accessibilityLabel={`Appeal penalty ${item.id}`}
                                      onPress={() => {
                                        setAppealingEntryId(item.id);
                                        setAppealText("");
                                        setAppealError(null);
                                      }}
                                    />
                                  ))}
                              </View>
                            </View>
                          );
                        })}
                      </ScrollView>
                    )}
                    {olderClosedAppeals.length > 0 && (
                      <>
                        <Text style={styles.historyHeader}>
                          Earlier Appeals ({olderClosedAppeals.length})
                        </Text>
                        {olderClosedAppeals.map((appeal) => (
                          <View key={appeal.id} style={styles.historyRow}>
                            {appeal.penaltyPoints != null && (
                              <Text
                                style={[
                                  styles.historyPoints,
                                  styles.historyNegative,
                                ]}
                              >
                                {formatSignedPoints(appeal.penaltyPoints)}
                              </Text>
                            )}
                            <View style={styles.historyDetails}>
                              {Boolean(appeal.penaltyDescription) && (
                                <Text style={typography.detail}>
                                  {appeal.penaltyDescription}
                                </Text>
                              )}
                              {renderAppealBox(appeal)}
                            </View>
                          </View>
                        ))}
                      </>
                    )}
                  </View>
                )}
              </>
            );
          })()}
        </View>
      )}

      {error && (
        <View style={styles.errorContainer}>
          <Text accessibilityRole="alert" style={styles.errorText}>
            {error}
          </Text>
          <Button title="Retry" onPress={() => void loadData()} />
        </View>
      )}

      {/* Top Contributors List */}
      <FlatList
        contentContainerStyle={styles.listContent}
        data={leaderboard}
        keyExtractor={(item) => item.userId}
        ListEmptyComponent={
          !error ? (
            <EmptyState
              title="No Contributors Yet"
              description="Add campus places, photos, reviews, or votes to earn points and lead the board!"
            />
          ) : undefined
        }
        ListHeaderComponent={
          leaderboard.length > 0 ? (
            <Text style={styles.sectionHeader}>Campus Rankings</Text>
          ) : undefined
        }
        renderItem={({ item }) => {
          const isCurrentUser = item.userId === currentUserId;
          return (
            <ListRow
              accessibilityLabel={`Rank ${item.rank}: ${item.displayName}, ${item.totalPoints} points${
                isCurrentUser ? ", your account" : ""
              }`}
              highlighted={isCurrentUser}
            >
              <View style={styles.rankBadgeContainer}>
                <Text style={styles.rankBadgeText}>
                  {renderRankBadge(item.rank)}
                </Text>
              </View>

              <View style={styles.entryDetails}>
                <View style={styles.nameRow}>
                  <Text numberOfLines={1} style={styles.entryName}>
                    {item.displayName}
                  </Text>
                  {isCurrentUser && <Text style={typography.detail}>You</Text>}
                </View>
                <Text style={styles.entryContributions}>
                  {item.contributionsCount}{" "}
                  {item.contributionsCount === 1
                    ? "contribution"
                    : "contributions"}
                </Text>
              </View>

              <Text style={styles.pointsText}>
                {formatPoints(item.totalPoints)}
              </Text>
            </ListRow>
          );
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  centered: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    padding: 24,
    backgroundColor: colors.background,
  },
  loadingText: {
    marginTop: 12,
    ...typography.detail,
  },
  privacyBanner: {
    backgroundColor: colors.secondary,
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  privacyBannerText: {
    ...typography.detail,
    color: colors.primary,
    textAlign: "center",
  },
  currentUserCard: {
    ...surfaces.card,
    marginHorizontal: 16,
    marginTop: 12,
    marginBottom: 8,
    gap: 12,
  },
  userCardHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  userCardInfo: {
    flex: 1,
    gap: 2,
  },
  standingLabel: {
    ...typography.detail,
    fontWeight: "700",
    color: colors.primary,
    letterSpacing: 0.5,
  },
  userDisplayName: typography.title,
  userRankPill: {
    backgroundColor: colors.primary,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
  },
  userRankText: {
    ...typography.title,
    color: colors.surface,
  },
  editNameSection: {
    gap: 8,
    marginTop: 4,
  },
  nameErrorText: {
    ...typography.detail,
    color: colors.error,
  },
  editButtonsRow: {
    flexDirection: "row",
    gap: 8,
    justifyContent: "flex-end",
  },
  listContent: {
    paddingHorizontal: 16,
    paddingBottom: 24,
  },
  sectionHeader: {
    ...typography.title,
    marginTop: 8,
    marginBottom: 6,
  },
  rankBadgeContainer: {
    minWidth: 48,
    alignItems: "center",
  },
  rankBadgeText: {
    ...typography.title,
    color: colors.muted,
  },
  entryDetails: {
    flex: 1,
    gap: 2,
  },
  nameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  entryName: {
    ...typography.title,
    flexShrink: 1,
  },
  entryContributions: typography.detail,
  pointsText: {
    ...typography.title,
    color: colors.primary,
  },
  errorContainer: {
    padding: 16,
    alignItems: "center",
    gap: 8,
  },
  errorText: {
    ...typography.detail,
    color: colors.error,
    textAlign: "center",
  },
  historySection: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: 8,
    gap: 6,
  },
  historyScroll: {
    maxHeight: 240,
  },
  historyScrollContent: {
    gap: 8,
    paddingBottom: 4,
  },
  historyHeader: {
    ...typography.detail,
    fontWeight: "700",
    color: colors.text,
  },
  historyRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
  },
  historyPoints: {
    ...typography.detail,
    fontWeight: "700",
    minWidth: 60,
  },
  historyPositive: {
    color: colors.primary,
  },
  historyZero: {
    color: colors.muted,
  },
  historyNegative: {
    color: colors.error,
  },
  historyDetails: {
    flex: 1,
    gap: 4,
  },
  historyDate: {
    ...typography.detail,
    fontSize: 12,
  },
  appealStatusBox: {
    backgroundColor: colors.background,
    borderRadius: 6,
    padding: 8,
    gap: 2,
  },
  appealStatusText: {
    ...typography.detail,
    fontWeight: "700",
    color: colors.primary,
  },
  appealReplyText: {
    ...typography.detail,
    color: colors.text,
    fontWeight: "600",
  },
  appealForm: {
    gap: 6,
    marginTop: 4,
  },
  appealActions: {
    flexDirection: "row",
    gap: 8,
  },
});
