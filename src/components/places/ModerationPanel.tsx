import React, { useState } from "react";
import { Image, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import Button from "../ui/Button";
import Choice from "../ui/Choice";
import EmptyState from "../ui/EmptyState";
import { colors, surfaces, typography } from "../ui/theme";
import { placeTypes } from "./places";
import {
  formatThreadSender,
  type ModerationAppealItem,
  type ModerationHistoryItem,
  type ModerationQueueData,
  type ModerationReportThread,
  type ModeratorRole,
} from "./moderation";

type Props = {
  queue: ModerationQueueData;
  history: ModerationHistoryItem[];
  historyScope: "all" | "my";
  appealHistory?: ModerationAppealItem[];
  appealHistoryScope?: "all" | "my";
  myRole: ModeratorRole | null;
  myEmail: string | null;
  myDisplayName?: string | null;
  onUpdateModeratorDisplayName?: (name: string) => Promise<void>;
  onHistoryScopeChange: (scope: "all" | "my") => void;
  onAppealHistoryScopeChange?: (scope: "all" | "my") => void;
  onViewPlaceOnMap?: (placeId: number) => void;
  onRemovePlace: (placeId: number, reply?: string) => Promise<void>;
  onDismissPlace: (placeId: number, reply?: string) => Promise<void>;
  onRemoveComment: (commentId: number, reply?: string) => Promise<void>;
  onDismissComment: (commentId: number, reply?: string) => Promise<void>;
  onRemovePhoto: (photoId: number, reply?: string) => Promise<void>;
  onDismissPhoto: (photoId: number, reply?: string) => Promise<void>;
  onReviewAppeal?: (
    appealId: number,
    decision: "approved" | "rejected",
    reply?: string,
  ) => Promise<void>;
  onReplyAppeal?: (appealId: number, reply: string) => Promise<void>;
  onCloseAppeal?: (appealId: number) => Promise<void>;
  onReopenAppeal?: (appealId: number) => Promise<void>;
  onReplyReport?: (
    reportType: "place" | "comment" | "photo",
    reportId: number,
    reply: string,
  ) => Promise<void>;
  onCloseReport?: (
    reportType: "place" | "comment" | "photo",
    reportId: number,
  ) => Promise<void>;
  onReopenReport?: (
    reportType: "place" | "comment" | "photo",
    reportId: number,
  ) => Promise<void>;
  onUndoAction: (actionId: number) => Promise<void>;
  onAddModerator: (
    email: string,
    role: "developer" | "reviewer",
  ) => Promise<void>;
  onUpdateModeratorRole: (
    email: string,
    role: "developer" | "reviewer",
  ) => Promise<void>;
  onRemoveModerator: (email: string) => Promise<void>;
};

export default function ModerationPanel({
  queue,
  history,
  historyScope,
  appealHistory = [],
  appealHistoryScope = "all",
  myRole,
  myEmail,
  myDisplayName = null,
  onUpdateModeratorDisplayName,
  onHistoryScopeChange,
  onAppealHistoryScopeChange,
  onViewPlaceOnMap,
  onRemovePlace,
  onDismissPlace,
  onRemoveComment,
  onDismissComment,
  onRemovePhoto,
  onDismissPhoto,
  onReviewAppeal,
  onReplyAppeal,
  onCloseAppeal,
  onReopenAppeal,
  onReplyReport,
  onCloseReport,
  onReopenReport,
  onUndoAction,
  onAddModerator,
  onUpdateModeratorRole,
  onRemoveModerator,
}: Props) {
  const [newEmail, setNewEmail] = useState("");
  const [newRole, setNewRole] = useState<"developer" | "reviewer">("reviewer");
  const [addingMod, setAddingMod] = useState(false);
  const [modStatus, setModStatus] = useState<string | null>(null);
  const [modError, setModError] = useState<string | null>(null);
  const [editingModName, setEditingModName] = useState(false);
  const [modNameDraft, setModNameDraft] = useState(myDisplayName ?? "");
  const [savingModName, setSavingModName] = useState(false);
  const [modNameError, setModNameError] = useState<string | null>(null);
  const [modNameSaved, setModNameSaved] = useState<string | null>(null);
  const [reportReplies, setReportReplies] = useState<Record<string, string>>({});
  const [appealReplies, setAppealReplies] = useState<Record<number, string>>({});
  const [appealHistReplies, setAppealHistReplies] = useState<
    Record<number, string>
  >({});
  const [followupReplies, setFollowupReplies] = useState<Record<string, string>>(
    {},
  );
  const [historyReplies, setHistoryReplies] = useState<Record<string, string>>(
    {},
  );

  const appeals = queue.appeals ?? [];
  const followups = queue.followups ?? [];

  function setReportReply(key: string, text: string) {
    setReportReplies((prev) => ({ ...prev, [key]: text }));
  }

  function getCleanReply(key: string): string | undefined {
    const val = reportReplies[key]?.trim();
    return val ? val : undefined;
  }

  const canManageAll = myRole === "owner";
  const canManageReviewers = myRole === "owner" || myRole === "developer";

  function canUndoItem(item: ModerationHistoryItem): boolean {
    if (item.undoneAt) return false;
    if (myRole === "owner" || myRole === "developer") return true;
    return Boolean(
      myEmail && item.actorEmail.toLowerCase() === myEmail.toLowerCase(),
    );
  }

  async function handleAddModerator() {
    setModStatus(null);
    setModError(null);
    setAddingMod(true);
    const assignedRole = myRole === "owner" ? newRole : "reviewer";
    try {
      await onAddModerator(newEmail, assignedRole);
      setModStatus(
        `Granted ${assignedRole} access to ${newEmail.trim().toLowerCase()}.`,
      );
      setNewEmail("");
    } catch (err) {
      setModError(
        err instanceof Error ? err.message : "Could not add moderator.",
      );
    } finally {
      setAddingMod(false);
    }
  }

  const activeModDisplayName =
    myDisplayName?.trim() ||
    (myRole ? myRole.charAt(0).toUpperCase() + myRole.slice(1) : "Moderator");

  async function handleSaveModName() {
    if (!onUpdateModeratorDisplayName) return;
    setModNameError(null);
    setModNameSaved(null);
    setSavingModName(true);
    try {
      await onUpdateModeratorDisplayName(modNameDraft);
      setEditingModName(false);
      setModNameSaved("Moderator display name updated.");
    } catch (err) {
      setModNameError(
        err instanceof Error
          ? err.message
          : "Could not update moderator display name.",
      );
    } finally {
      setSavingModName(false);
    }
  }

  return (
    <View style={styles.container}>
      {myRole && (
        <View style={styles.roleBanner}>
          <Text style={styles.roleBannerText}>
            Your access: {myRole.charAt(0).toUpperCase() + myRole.slice(1)}
            {myEmail ? ` (${myEmail})` : ""}
          </Text>
          <Text style={styles.roleBannerSubtext}>
            Moderator name shown to users: {activeModDisplayName} (separate from
            comments & leaderboard; email stays hidden)
          </Text>
          {modNameSaved && (
            <Text style={styles.statusText}>{modNameSaved}</Text>
          )}
          {onUpdateModeratorDisplayName && !editingModName && (
            <View style={styles.modNameActions}>
              <Button
                title="Edit moderator name"
                variant="quiet"
                accessibilityLabel="Edit moderator display name"
                onPress={() => {
                  setModNameDraft(myDisplayName ?? "");
                  setModNameError(null);
                  setModNameSaved(null);
                  setEditingModName(true);
                }}
              />
            </View>
          )}
          {onUpdateModeratorDisplayName && editingModName && (
            <View style={styles.addModForm}>
              <TextInput
                accessibilityLabel="Moderator display name"
                placeholder="Enter moderator name (1-32 chars)"
                placeholderTextColor={colors.muted}
                style={surfaces.input}
                value={modNameDraft}
                maxLength={32}
                onChangeText={setModNameDraft}
              />
              {modNameError && (
                <Text accessibilityRole="alert" style={styles.errorText}>
                  {modNameError}
                </Text>
              )}
              <View style={styles.actions}>
                <Button
                  title={savingModName ? "Saving..." : "Save moderator name"}
                  accessibilityLabel="Save moderator display name"
                  disabled={savingModName || !modNameDraft.trim()}
                  onPress={() => void handleSaveModName()}
                />
                <Button
                  title="Cancel"
                  variant="secondary"
                  disabled={savingModName}
                  onPress={() => {
                    setEditingModName(false);
                    setModNameError(null);
                  }}
                />
              </View>
            </View>
          )}
        </View>
      )}

      <View style={styles.section}>
        <Text style={styles.sectionHeader}>
          Reported Places ({queue.places.length})
        </Text>
        {queue.places.length === 0 ? (
          <EmptyState
            title="No reported places"
            description="Places flagged by students will appear here for review."
          />
        ) : (
          queue.places.map((item) => (
            <View key={item.placeId} style={styles.card}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`View ${item.placeName} on map`}
                onPress={() => onViewPlaceOnMap?.(item.placeId)}
                style={styles.placeLinkArea}
              >
                <View style={styles.placeLinkHeader}>
                  <Text style={typography.title}>{item.placeName}</Text>
                  {onViewPlaceOnMap && (
                    <Text style={styles.mapLinkText}>View on map →</Text>
                  )}
                </View>
                <Text style={typography.detail}>
                  {placeTypes[item.placeType as keyof typeof placeTypes] ??
                    item.placeType}{" "}
                  · {item.reportCount}{" "}
                  {item.reportCount === 1 ? "report" : "reports"}
                </Text>
                <Text style={styles.reasonText}>
                  Reasons: {item.reasonsSummary}
                </Text>
              </Pressable>
              <TextInput
                accessibilityLabel={`Reply to reporter for place ${item.placeName}`}
                placeholder="Reply to reporter (optional)..."
                placeholderTextColor={colors.muted}
                style={surfaces.input}
                value={reportReplies[`place-${item.placeId}`] ?? ""}
                onChangeText={(text) =>
                  setReportReply(`place-${item.placeId}`, text)
                }
              />
              <View style={styles.actions}>
                <Button
                  title="Remove place (-25 pts)"
                  variant="danger"
                  accessibilityLabel={`Remove reported place ${item.placeName}`}
                  onPress={() =>
                    void onRemovePlace(
                      item.placeId,
                      getCleanReply(`place-${item.placeId}`),
                    )
                  }
                />
                <Button
                  title="Dismiss"
                  variant="secondary"
                  accessibilityLabel={`Dismiss reports for ${item.placeName}`}
                  onPress={() =>
                    void onDismissPlace(
                      item.placeId,
                      getCleanReply(`place-${item.placeId}`),
                    )
                  }
                />
              </View>
            </View>
          ))
        )}
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionHeader}>
          Reported Comments ({queue.comments.length})
        </Text>
        {queue.comments.length === 0 ? (
          <EmptyState
            title="No reported comments"
            description="Comments flagged as meaningless or inappropriate will appear here."
          />
        ) : (
          queue.comments.map((item) => (
            <View key={item.commentId} style={styles.card}>
              <Text style={typography.title}>{item.placeName}</Text>
              <Text style={typography.detail}>
                By {item.authorName} · {item.reportCount}{" "}
                {item.reportCount === 1 ? "report" : "reports"}
              </Text>
              <Text style={typography.body}>{item.content}</Text>
              <Text style={styles.reasonText}>Reasons: {item.reasonsSummary}</Text>
              <TextInput
                accessibilityLabel={`Reply to reporter for comment ${item.commentId}`}
                placeholder="Reply to reporter (optional)..."
                placeholderTextColor={colors.muted}
                style={surfaces.input}
                value={reportReplies[`comment-${item.commentId}`] ?? ""}
                onChangeText={(text) =>
                  setReportReply(`comment-${item.commentId}`, text)
                }
              />
              <View style={styles.actions}>
                <Button
                  title="Remove comment (-5 pts)"
                  variant="danger"
                  accessibilityLabel={`Remove reported comment ${item.commentId}`}
                  onPress={() =>
                    void onRemoveComment(
                      item.commentId,
                      getCleanReply(`comment-${item.commentId}`),
                    )
                  }
                />
                <Button
                  title="Dismiss"
                  variant="secondary"
                  accessibilityLabel={`Dismiss reports for comment ${item.commentId}`}
                  onPress={() =>
                    void onDismissComment(
                      item.commentId,
                      getCleanReply(`comment-${item.commentId}`),
                    )
                  }
                />
              </View>
            </View>
          ))
        )}
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionHeader}>
          Reported Photos ({queue.photos.length})
        </Text>
        {queue.photos.length === 0 ? (
          <EmptyState
            title="No reported photos"
            description="Photos flagged by students will appear here for review."
          />
        ) : (
          queue.photos.map((item) => (
            <View key={item.photoId} style={styles.card}>
              <Text style={typography.title}>{item.placeName}</Text>
              <Text style={typography.detail}>
                By {item.authorName} · {item.reportCount}{" "}
                {item.reportCount === 1 ? "report" : "reports"}
              </Text>
              {Boolean(item.url) && (
                <Image
                  accessibilityLabel={`Reported photo for ${item.placeName}`}
                  source={{ uri: item.url }}
                  style={styles.photoPreview}
                />
              )}
              <Text style={styles.reasonText}>Reasons: {item.reasonsSummary}</Text>
              <TextInput
                accessibilityLabel={`Reply to reporter for photo ${item.photoId}`}
                placeholder="Reply to reporter (optional)..."
                placeholderTextColor={colors.muted}
                style={surfaces.input}
                value={reportReplies[`photo-${item.photoId}`] ?? ""}
                onChangeText={(text) =>
                  setReportReply(`photo-${item.photoId}`, text)
                }
              />
              <View style={styles.actions}>
                <Button
                  title="Remove photo (-10 pts)"
                  variant="danger"
                  accessibilityLabel={`Remove reported photo ${item.photoId}`}
                  onPress={() =>
                    void onRemovePhoto(
                      item.photoId,
                      getCleanReply(`photo-${item.photoId}`),
                    )
                  }
                />
                <Button
                  title="Dismiss"
                  variant="secondary"
                  accessibilityLabel={`Dismiss reports for photo ${item.photoId}`}
                  onPress={() =>
                    void onDismissPhoto(
                      item.photoId,
                      getCleanReply(`photo-${item.photoId}`),
                    )
                  }
                />
              </View>
            </View>
          ))
        )}
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionHeader}>
          Reporter Follow-ups ({followups.length})
        </Text>
        {followups.length === 0 ? (
          <EmptyState
            title="No reporter follow-ups"
            description="When a reporter replies to an approved or dismissed report, it will pop up here."
          />
        ) : (
          followups.map((item) => {
            const fKey = `${item.reportType}-${item.reportId}`;
            const fReply = followupReplies[fKey] ?? "";
            return (
              <View key={fKey} style={styles.card}>
                <Text style={typography.title}>
                  {item.targetLabel} ({item.status})
                </Text>
                <Text style={typography.detail}>
                  Reporter: {item.reporterName} · Reason: {item.reason}
                </Text>
                {(item.messages ?? []).map((msg) => (
                  <Text key={msg.id} style={typography.detail}>
                    {formatThreadSender(msg.senderLabel, msg.senderRole)}:{" "}
                    {msg.body}
                  </Text>
                ))}
                <TextInput
                  accessibilityLabel={`Reply to followup ${fKey}`}
                  placeholder="Reply to reporter..."
                  placeholderTextColor={colors.muted}
                  style={surfaces.input}
                  value={fReply}
                  onChangeText={(text) =>
                    setFollowupReplies((prev) => ({ ...prev, [fKey]: text }))
                  }
                />
                <View style={styles.actions}>
                  <Button
                    title="Send reply"
                    accessibilityLabel={`Send reply to followup ${fKey}`}
                    disabled={!fReply.trim()}
                    onPress={() => {
                      void onReplyReport?.(
                        item.reportType,
                        item.reportId,
                        fReply.trim(),
                      ).then(() =>
                        setFollowupReplies((prev) => ({ ...prev, [fKey]: "" })),
                      );
                    }}
                  />
                  <Button
                    title="Close thread"
                    variant="secondary"
                    accessibilityLabel={`Close report ${fKey}`}
                    onPress={() =>
                      void onCloseReport?.(item.reportType, item.reportId)
                    }
                  />
                </View>
              </View>
            );
          })
        )}
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionHeader}>
          Point Appeals ({appeals.length})
        </Text>
        {appeals.length === 0 ? (
          <EmptyState
            title="No pending appeals"
            description="Appeals from contributors explaining why their removed item is valid will appear here."
          />
        ) : (
          appeals.map((appeal) => {
            const replyVal = appealReplies[appeal.appealId]?.trim() || undefined;
            const threadMessages =
              appeal.messages && appeal.messages.length > 0
                ? appeal.messages
                : [
                    {
                      id: 0,
                      senderRole: "user",
                      senderLabel: appeal.appellantName,
                      body: appeal.appealReason,
                      createdAt: appeal.createdAt,
                    },
                  ];
            return (
              <View key={appeal.appealId} style={styles.card}>
                <View style={styles.placeLinkHeader}>
                  <Text style={typography.title}>
                    {appeal.appellantName} ({appeal.penaltyPoints} pts) ·{" "}
                    {appeal.status}
                  </Text>
                  {appeal.targetType === "place" &&
                    appeal.targetId != null &&
                    onViewPlaceOnMap && (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`View appealed place ${appeal.targetId} on map`}
                        onPress={() => onViewPlaceOnMap(appeal.targetId!)}
                      >
                        <Text style={styles.mapLinkText}>View on map →</Text>
                      </Pressable>
                    )}
                </View>
                <Text style={typography.detail}>
                  {appeal.penaltyDescription}
                </Text>
                {threadMessages.map((msg) => (
                  <Text key={msg.id} style={typography.body}>
                    {formatThreadSender(msg.senderLabel, msg.senderRole)}:{" "}
                    {msg.body}
                  </Text>
                ))}
                <TextInput
                  accessibilityLabel={`Reply to appeal ${appeal.appealId}`}
                  placeholder="Reply to contributor..."
                  placeholderTextColor={colors.muted}
                  style={surfaces.input}
                  value={appealReplies[appeal.appealId] ?? ""}
                  onChangeText={(text) =>
                    setAppealReplies((prev) => ({
                      ...prev,
                      [appeal.appealId]: text,
                    }))
                  }
                />
                <View style={styles.actions}>
                  {appeal.status === "pending" ? (
                    <>
                      <Button
                        title="Approve & restore"
                        accessibilityLabel={`Approve appeal ${appeal.appealId}`}
                        onPress={() =>
                          void onReviewAppeal?.(
                            appeal.appealId,
                            "approved",
                            replyVal,
                          )
                        }
                      />
                      <Button
                        title="Reject"
                        variant="danger"
                        accessibilityLabel={`Reject appeal ${appeal.appealId}`}
                        onPress={() =>
                          void onReviewAppeal?.(
                            appeal.appealId,
                            "rejected",
                            replyVal,
                          )
                        }
                      />
                    </>
                  ) : (
                    <>
                      <Button
                        title="Send reply"
                        accessibilityLabel={`Send reply to appeal ${appeal.appealId}`}
                        disabled={!replyVal}
                        onPress={() => {
                          if (!replyVal) return;
                          void onReplyAppeal?.(appeal.appealId, replyVal).then(
                            () =>
                              setAppealReplies((prev) => ({
                                ...prev,
                                [appeal.appealId]: "",
                              })),
                          );
                        }}
                      />
                      <Button
                        title="Close appeal"
                        variant="secondary"
                        accessibilityLabel={`Close appeal ${appeal.appealId}`}
                        onPress={() => void onCloseAppeal?.(appeal.appealId)}
                      />
                    </>
                  )}
                </View>
              </View>
            );
          })
        )}
      </View>

      <View style={styles.section}>
        <View style={styles.historyHeaderRow}>
          <Text style={styles.sectionHeader}>
            Appeal History ({appealHistory.length})
          </Text>
          {onAppealHistoryScopeChange && (
            <View style={styles.scopeButtons}>
              <Button
                title="All"
                variant={appealHistoryScope === "all" ? "primary" : "secondary"}
                accessibilityLabel="Show all appeal history"
                onPress={() => onAppealHistoryScopeChange("all")}
              />
              <Button
                title="My"
                variant={appealHistoryScope === "my" ? "primary" : "secondary"}
                accessibilityLabel="Show my appeal history"
                onPress={() => onAppealHistoryScopeChange("my")}
              />
            </View>
          )}
        </View>
        {appealHistory.length === 0 ? (
          <EmptyState
            title="No appeal history"
            description="Reviewed or closed point appeals will appear here."
          />
        ) : (
          appealHistory.map((appeal) => {
            const hReply = appealHistReplies[appeal.appealId] ?? "";
            const threadMessages =
              appeal.messages && appeal.messages.length > 0
                ? appeal.messages
                : [
                    {
                      id: 0,
                      senderRole: "user",
                      senderLabel: appeal.appellantName,
                      body: appeal.appealReason,
                      createdAt: appeal.createdAt,
                    },
                  ];
            return (
              <View key={appeal.appealId} style={styles.card}>
                <Text style={typography.title}>
                  {appeal.appellantName} ({appeal.penaltyPoints} pts) ·{" "}
                  {appeal.status}
                  {appeal.closedAt ? " (Closed)" : ""}
                </Text>
                <Text style={typography.detail}>
                  Reviewed by: {appeal.reviewedByEmail ?? "moderator"} ·{" "}
                  {new Date(appeal.createdAt).toLocaleDateString()}
                </Text>
                {threadMessages.map((msg) => (
                  <Text key={msg.id} style={typography.detail}>
                    {formatThreadSender(msg.senderLabel, msg.senderRole)}:{" "}
                    {msg.body}
                  </Text>
                ))}
                {appeal.closedAt ? (
                  appeal.status === "resolved" ? (
                    <Text style={typography.detail}>
                      Resolved when moderation action was undone.
                    </Text>
                  ) : (
                    <View style={styles.actions}>
                      <Text style={typography.detail}>
                        Closed by {appeal.closedByEmail ?? "moderator"}.
                      </Text>
                      <Button
                        title="Reopen appeal"
                        variant="secondary"
                        accessibilityLabel={`Reopen appeal ${appeal.appealId}`}
                        onPress={() => void onReopenAppeal?.(appeal.appealId)}
                      />
                    </View>
                  )
                ) : (
                  <View style={styles.addModForm}>
                    <TextInput
                      accessibilityLabel={`Append reply for appeal ${appeal.appealId}`}
                      placeholder="Append reply to contributor..."
                      placeholderTextColor={colors.muted}
                      style={surfaces.input}
                      value={hReply}
                      onChangeText={(text) =>
                        setAppealHistReplies((prev) => ({
                          ...prev,
                          [appeal.appealId]: text,
                        }))
                      }
                    />
                    <View style={styles.actions}>
                      <Button
                        title="Send reply"
                        accessibilityLabel={`Send history reply for appeal ${appeal.appealId}`}
                        disabled={!hReply.trim()}
                        onPress={() => {
                          void onReplyAppeal?.(
                            appeal.appealId,
                            hReply.trim(),
                          ).then(() =>
                            setAppealHistReplies((prev) => ({
                              ...prev,
                              [appeal.appealId]: "",
                            })),
                          );
                        }}
                      />
                      <Button
                        title="Close appeal"
                        variant="secondary"
                        accessibilityLabel={`Close history appeal ${appeal.appealId}`}
                        onPress={() => void onCloseAppeal?.(appeal.appealId)}
                      />
                    </View>
                  </View>
                )}
              </View>
            );
          })
        )}
      </View>

      <View style={styles.section}>
        <View style={styles.historyHeaderRow}>
          <Text style={styles.sectionHeader}>
            Moderation History ({history.length})
          </Text>
          <View style={styles.scopeButtons}>
            <Button
              title="All"
              variant={historyScope === "all" ? "primary" : "secondary"}
              accessibilityLabel="Show all moderation history"
              onPress={() => onHistoryScopeChange("all")}
            />
            <Button
              title="My"
              variant={historyScope === "my" ? "primary" : "secondary"}
              accessibilityLabel="Show my moderation history"
              onPress={() => onHistoryScopeChange("my")}
            />
          </View>
        </View>
        {history.length === 0 ? (
          <EmptyState
            title="No moderation history"
            description="Actions taken by reviewers, developers, or the owner will appear here."
          />
        ) : (
          history.map((item) => {
            const threads: ModerationReportThread[] =
              item.reportThreads && item.reportThreads.length > 0
                ? item.reportThreads
                : (item.reportIds ?? []).map((rid, idx) => ({
                    reportId: rid,
                    reporterName:
                      (item.reportIds?.length ?? 0) > 1
                        ? `Reporter #${idx + 1}`
                        : "Reporter",
                    closedAt:
                      item.anyOpenReport === false ? item.createdAt : null,
                    messages: idx === 0 ? item.messages : undefined,
                  }));
            const multiThread = threads.length > 1;
            return (
              <View key={item.id} style={styles.card}>
                <Text style={typography.title}>
                  {item.actionType === "remove" ? "Removed" : "Dismissed"}{" "}
                  {item.targetType}: {item.targetLabel}
                </Text>
                <Text style={typography.detail}>
                  Handled by: {item.actorEmail} ({item.actorRole}) ·{" "}
                  {new Date(item.createdAt).toLocaleDateString()}
                </Text>
                {item.penaltyPoints < 0 && (
                  <Text style={styles.reasonText}>
                    Penalty applied: {item.penaltyPoints} pts
                  </Text>
                )}
                {item.undoneAt ? (
                  <Text style={styles.statusText}>
                    Undone by {item.undoneByEmail ?? "moderator"}
                  </Text>
                ) : canUndoItem(item) ? (
                  <View style={styles.actions}>
                    <Button
                      title="Undo"
                      variant="secondary"
                      accessibilityLabel={`Undo moderation action ${item.id}`}
                      onPress={() => void onUndoAction(item.id)}
                    />
                  </View>
                ) : null}
                {threads.map((thread) => {
                  const draftKey = `${item.id}-${thread.reportId}`;
                  const hReply = historyReplies[draftKey] ?? "";
                  const labelSuffix = multiThread
                    ? `history ${item.id} report ${thread.reportId}`
                    : `history ${item.id}`;
                  const threadMsgs = thread.messages ?? [];
                  return (
                    <View key={thread.reportId} style={styles.addModForm}>
                      {multiThread && (
                        <Text style={typography.detail}>
                          Thread: {thread.reporterName}
                          {thread.reason ? ` (${thread.reason})` : ""}
                        </Text>
                      )}
                      {threadMsgs.map((msg) => (
                        <Text key={msg.id} style={typography.detail}>
                          {formatThreadSender(msg.senderLabel, msg.senderRole)}:{" "}
                          {msg.body}
                        </Text>
                      ))}
                      {thread.closedAt == null ? (
                        <View style={styles.addModForm}>
                          <TextInput
                            accessibilityLabel={`Append reply for ${labelSuffix}`}
                            placeholder="Append reply to reporter..."
                            placeholderTextColor={colors.muted}
                            style={surfaces.input}
                            value={hReply}
                            onChangeText={(text) =>
                              setHistoryReplies((prev) => ({
                                ...prev,
                                [draftKey]: text,
                              }))
                            }
                          />
                          <View style={styles.actions}>
                            <Button
                              title="Send reply"
                              accessibilityLabel={`Send reply for ${labelSuffix}`}
                              disabled={!hReply.trim()}
                              onPress={() => {
                                void onReplyReport?.(
                                  item.targetType,
                                  thread.reportId,
                                  hReply.trim(),
                                ).then(() =>
                                  setHistoryReplies((prev) => ({
                                    ...prev,
                                    [draftKey]: "",
                                  })),
                                );
                              }}
                            />
                            <Button
                              title="Close thread"
                              variant="secondary"
                              accessibilityLabel={`Close thread for ${labelSuffix}`}
                              onPress={() =>
                                void onCloseReport?.(
                                  item.targetType,
                                  thread.reportId,
                                )
                              }
                            />
                          </View>
                        </View>
                      ) : (
                        <View style={styles.actions}>
                          <Text style={typography.detail}>Thread closed.</Text>
                          <Button
                            title="Reopen thread"
                            variant="secondary"
                            accessibilityLabel={`Reopen thread for ${labelSuffix}`}
                            onPress={() =>
                              void onReopenReport?.(
                                item.targetType,
                                thread.reportId,
                              )
                            }
                          />
                        </View>
                      )}
                    </View>
                  );
                })}
              </View>
            );
          })
        )}
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionHeader}>Developer / Moderator Access</Text>
        <View style={styles.card}>
          <Text style={typography.detail}>
            Current team ({queue.moderators.length}):
          </Text>
          {queue.moderators.map((mod) => {
            const canRemoveThis =
              mod.role !== "owner" &&
              (canManageAll ||
                (myRole === "developer" && mod.role === "reviewer"));
            return (
              <View key={mod.email} style={styles.modRow}>
                <View style={styles.modInfo}>
                  <Text style={typography.body}>
                    {mod.email} ({mod.role})
                  </Text>
                  {mod.displayName ? (
                    <Text style={typography.detail}>
                      Moderator name: {mod.displayName}
                    </Text>
                  ) : null}
                </View>
                <View style={styles.modActions}>
                  {canManageAll && mod.role !== "owner" && (
                    <Button
                      title={
                        mod.role === "developer"
                          ? "Make Reviewer"
                          : "Make Developer"
                      }
                      variant="secondary"
                      accessibilityLabel={`Change role for ${mod.email}`}
                      onPress={() =>
                        void onUpdateModeratorRole(
                          mod.email,
                          mod.role === "developer" ? "reviewer" : "developer",
                        )
                      }
                    />
                  )}
                  {canRemoveThis && (
                    <Button
                      title="Remove"
                      variant="danger"
                      accessibilityLabel={`Remove moderator ${mod.email}`}
                      onPress={() => void onRemoveModerator(mod.email)}
                    />
                  )}
                </View>
              </View>
            );
          })}

          {canManageReviewers && (
            <View style={styles.addModForm}>
              {canManageAll && (
                <View style={styles.roleChoices}>
                  <Choice
                    role="radio"
                    label="Reviewer"
                    checked={newRole === "reviewer"}
                    onPress={() => setNewRole("reviewer")}
                  />
                  <Choice
                    role="radio"
                    label="Developer"
                    checked={newRole === "developer"}
                    onPress={() => setNewRole("developer")}
                  />
                </View>
              )}
              <TextInput
                accessibilityLabel="Add moderator email"
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="email-address"
                placeholder="teammate@ucsc.edu"
                placeholderTextColor={colors.muted}
                style={surfaces.input}
                value={newEmail}
                onChangeText={setNewEmail}
              />
              {modError && (
                <Text accessibilityRole="alert" style={styles.errorText}>
                  {modError}
                </Text>
              )}
              {modStatus && <Text style={styles.statusText}>{modStatus}</Text>}
              <Button
                title={
                  addingMod
                    ? "Adding…"
                    : canManageAll
                      ? `Add ${newRole}`
                      : "Add reviewer"
                }
                accessibilityLabel="Add moderator"
                disabled={!newEmail.trim() || addingMod}
                onPress={() => void handleAddModerator()}
              />
            </View>
          )}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: 18 },
  roleBanner: {
    backgroundColor: colors.secondary,
    borderRadius: 8,
    padding: 10,
    gap: 4,
  },
  roleBannerText: {
    ...typography.detail,
    color: colors.primary,
    fontWeight: "600",
  },
  roleBannerSubtext: {
    ...typography.detail,
    color: colors.text,
  },
  modNameActions: {
    alignItems: "flex-start",
    marginTop: 2,
  },
  section: { gap: 10 },
  sectionHeader: typography.title,
  card: {
    ...surfaces.card,
    gap: 8,
  },
  placeLinkArea: {
    gap: 4,
  },
  placeLinkHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 8,
  },
  mapLinkText: {
    ...typography.detail,
    color: colors.primary,
    fontWeight: "600",
  },
  photoPreview: {
    width: 140,
    height: 140,
    borderRadius: 6,
    backgroundColor: colors.border,
  },
  reasonText: {
    ...typography.detail,
    color: colors.error,
  },
  actions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  historyHeaderRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 8,
  },
  scopeButtons: {
    flexDirection: "row",
    gap: 6,
  },
  modRow: {
    gap: 6,
    paddingVertical: 4,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  modInfo: {
    gap: 2,
  },
  modActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  addModForm: {
    marginTop: 6,
    gap: 8,
  },
  roleChoices: {
    flexDirection: "row",
    gap: 8,
  },
  errorText: {
    ...typography.detail,
    color: colors.error,
  },
  statusText: {
    ...typography.detail,
    color: colors.primary,
  },
});
