import React, { useState } from "react";
import { Image, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import Button from "../ui/Button";
import Choice from "../ui/Choice";
import EmptyState from "../ui/EmptyState";
import { colors, surfaces, typography } from "../ui/theme";
import { placeTypes } from "./places";
import type {
  ModerationHistoryItem,
  ModerationQueueData,
  ModeratorRole,
} from "./moderation";

type Props = {
  queue: ModerationQueueData;
  history: ModerationHistoryItem[];
  historyScope: "all" | "my";
  myRole: ModeratorRole | null;
  myEmail: string | null;
  onHistoryScopeChange: (scope: "all" | "my") => void;
  onViewPlaceOnMap?: (placeId: number) => void;
  onRemovePlace: (placeId: number) => Promise<void>;
  onDismissPlace: (placeId: number) => Promise<void>;
  onRemoveComment: (commentId: number) => Promise<void>;
  onDismissComment: (commentId: number) => Promise<void>;
  onRemovePhoto: (photoId: number) => Promise<void>;
  onDismissPhoto: (photoId: number) => Promise<void>;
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
  myRole,
  myEmail,
  onHistoryScopeChange,
  onViewPlaceOnMap,
  onRemovePlace,
  onDismissPlace,
  onRemoveComment,
  onDismissComment,
  onRemovePhoto,
  onDismissPhoto,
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

  return (
    <View style={styles.container}>
      {myRole && (
        <View style={styles.roleBanner}>
          <Text style={styles.roleBannerText}>
            Your access: {myRole.charAt(0).toUpperCase() + myRole.slice(1)}
            {myEmail ? ` (${myEmail})` : ""}
          </Text>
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
              <View style={styles.actions}>
                <Button
                  title="Remove place (-25 pts)"
                  variant="danger"
                  accessibilityLabel={`Remove reported place ${item.placeName}`}
                  onPress={() => void onRemovePlace(item.placeId)}
                />
                <Button
                  title="Dismiss"
                  variant="secondary"
                  accessibilityLabel={`Dismiss reports for ${item.placeName}`}
                  onPress={() => void onDismissPlace(item.placeId)}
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
            description="Reported comments will appear here for review."
          />
        ) : (
          queue.comments.map((item) => (
            <View key={item.commentId} style={styles.card}>
              <Text style={typography.title}>{item.placeName}</Text>
              <Text style={typography.detail}>
                By {item.authorName} · {item.reportCount}{" "}
                {item.reportCount === 1 ? "report" : "reports"}
              </Text>
              <Text style={typography.body}>“{item.content}”</Text>
              <Text style={styles.reasonText}>
                Reasons: {item.reasonsSummary}
              </Text>
              <View style={styles.actions}>
                <Button
                  title="Delete comment (-5 pts)"
                  variant="danger"
                  accessibilityLabel={`Delete reported comment ${item.commentId}`}
                  onPress={() => void onRemoveComment(item.commentId)}
                />
                <Button
                  title="Dismiss"
                  variant="secondary"
                  accessibilityLabel={`Dismiss reports for comment ${item.commentId}`}
                  onPress={() => void onDismissComment(item.commentId)}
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
            description="Reported photos will appear here for review."
          />
        ) : (
          queue.photos.map((item) => (
            <View key={item.photoId} style={styles.card}>
              <Text style={typography.title}>{item.placeName}</Text>
              <Text style={typography.detail}>
                By {item.authorName} · {item.reportCount}{" "}
                {item.reportCount === 1 ? "report" : "reports"}
              </Text>
              {item.url && (
                <Image
                  accessibilityLabel={`Reported photo for ${item.placeName}`}
                  source={{ uri: item.url }}
                  style={styles.photoPreview}
                />
              )}
              <Text style={styles.reasonText}>
                Reasons: {item.reasonsSummary}
              </Text>
              <View style={styles.actions}>
                <Button
                  title="Remove photo (-10 pts)"
                  variant="danger"
                  accessibilityLabel={`Remove reported photo ${item.photoId}`}
                  onPress={() => void onRemovePhoto(item.photoId)}
                />
                <Button
                  title="Dismiss"
                  variant="secondary"
                  accessibilityLabel={`Dismiss reports for photo ${item.photoId}`}
                  onPress={() => void onDismissPhoto(item.photoId)}
                />
              </View>
            </View>
          ))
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
            title="No moderation actions yet"
            description="Removed or dismissed reports appear here and can be undone if needed."
          />
        ) : (
          history.map((item) => (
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
            </View>
          ))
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
                keyboardType="email-address"
                placeholder={
                  canManageAll
                    ? "Enter @ucsc.edu email..."
                    : "Enter @ucsc.edu reviewer email..."
                }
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
                disabled={addingMod || !newEmail.trim()}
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
  },
  roleBannerText: {
    ...typography.detail,
    color: colors.primary,
    fontWeight: "600",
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
