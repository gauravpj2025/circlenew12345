import { StyleSheet, Text, View } from "react-native";
import { colors } from "../theme";
import { distanceMeters, formatDistance } from "../utils/geo";
import { Panel, PrimaryButton } from "./Ui";

const userId = (value) => (typeof value === "object" ? value?._id : value);

export default function PoolMembersPanel({
  pool,
  currentUserId,
  currentLocation,
  memberLocations,
  actionLoading,
  onAction,
}) {
  const creatorId = userId(pool.creator);
  const isCreator = String(creatorId) === String(currentUserId);
  const active = pool.status === "active";
  const acceptedInvites = pool.invitations || [];
  const creator =
    pool.members?.find((member) => String(member._id) === String(creatorId)) || pool.creator;
  const creatorIdValue = typeof creator === "object" ? creator?._id : creator;
  const creatorLive = memberLocations?.[String(creatorIdValue)];
  const creatorCoords = creatorLive || (creator?.location?.coordinates
    ? { longitude: creator.location.coordinates[0], latitude: creator.location.coordinates[1] }
    : pool.sosLocation);
  const sosLocation = creatorCoords || pool.sosLocation;

  return (
    <Panel>
      <View style={styles.headingRow}>
        <View>
          <Text style={styles.heading}>Emergency pool</Text>
          <Text style={styles.subheading}>{pool.members?.length || 0} accepted member(s)</Text>
        </View>
        <View style={[styles.status, active ? styles.active : styles.ended]}>
          <Text style={[styles.statusText, active ? styles.activeText : styles.endedText]}>
            {pool.status.toUpperCase()}
          </Text>
        </View>
      </View>

      {active ? (
        <View style={styles.actions}>
          {isCreator ? (
            <>
              <PrimaryButton title="Resolve emergency" onPress={() => onAction("resolve")} loading={actionLoading === "resolve"} disabled={Boolean(actionLoading)} />
              <View style={styles.actionSpacer} />
              <PrimaryButton title="Cancel SOS" onPress={() => onAction("cancel")} loading={actionLoading === "cancel"} disabled={Boolean(actionLoading)} tone="danger" />
              <View style={styles.actionSpacer} />
              <PrimaryButton title="Close pool" onPress={() => onAction("close")} loading={actionLoading === "close"} disabled={Boolean(actionLoading)} />
            </>
          ) : (
            <PrimaryButton title="Leave pool" onPress={() => onAction("leave")} loading={actionLoading === "leave"} disabled={Boolean(actionLoading)} tone="danger" />
          )}
        </View>
      ) : null}

      <Text style={styles.sectionTitle}>Accepted members</Text>
      {(pool.members || []).map((member) => {
        const id = member._id || member;
        const isSelf = String(id) === String(currentUserId);
        const isOwner = String(id) === String(creatorId);
        const liveLocation = memberLocations?.[String(id)];
        const storedCoordinates = member.location?.coordinates;
        const coordinates = (isSelf && currentLocation) || liveLocation || (
          Array.isArray(storedCoordinates) && storedCoordinates.length === 2
            ? { longitude: storedCoordinates[0], latitude: storedCoordinates[1], updatedAt: member.lastLocationUpdate }
            : null
        );
        const distance = !isOwner && coordinates && sosLocation
          ? distanceMeters(coordinates, sosLocation)
          : null;
        return (
          <View key={String(id)} style={styles.member}>
            <View style={[styles.memberDot, { backgroundColor: isOwner ? colors.danger : colors.success }]} />
            <View style={styles.memberCopy}>
              <Text style={styles.memberName}>
                {member.name || "Member"}{isSelf ? " (You)" : ""}
              </Text>
              <Text style={styles.memberMeta}>
                {isOwner ? "SOS sender" : distance != null ? `${formatDistance(distance)} from SOS` : coordinates ? "Location shared" : "Location pending"}
                {coordinates?.updatedAt ? ` · ${new Date(coordinates.updatedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : ""}
              </Text>
            </View>
            <Text style={styles.memberRole}>{isOwner ? "SOS" : "Joined"}</Text>
          </View>
        );
      })}

      {acceptedInvites.length > 0 ? (
        <>
          <Text style={[styles.sectionTitle, styles.inviteTitle]}>Invitations</Text>
          {acceptedInvites.map((invitation, index) => {
            const person = invitation.user;
            return (
              <View key={String(userId(person) || index)} style={styles.invitation}>
                <Text style={styles.memberName}>{person?.name || "Nearby user"}</Text>
                <Text style={styles.inviteStatus}>{invitation.status}</Text>
              </View>
            );
          })}
        </>
      ) : null}
    </Panel>
  );
}

const styles = StyleSheet.create({
  headingRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start" },
  heading: { color: colors.ink, fontSize: 17, fontWeight: "800" },
  subheading: { color: colors.muted, fontSize: 12, marginTop: 4 },
  status: { paddingVertical: 5, paddingHorizontal: 9, borderRadius: 12 },
  active: { backgroundColor: colors.successSoft },
  ended: { backgroundColor: "#F0F2F1" },
  statusText: { fontSize: 10, fontWeight: "800" },
  activeText: { color: colors.success },
  endedText: { color: colors.muted },
  actions: { marginTop: 14 },
  actionSpacer: { height: 8 },
  sectionTitle: { color: colors.ink, fontSize: 13, fontWeight: "800", marginTop: 20, marginBottom: 8 },
  member: { flexDirection: "row", alignItems: "center", minHeight: 34 },
  memberDot: { height: 8, width: 8, borderRadius: 4, marginRight: 9 },
  memberName: { flex: 1, color: colors.ink, fontSize: 13, fontWeight: "600" },
  memberCopy: { flex: 1 },
  memberMeta: { color: colors.muted, fontSize: 10, marginTop: 2 },
  memberRole: { color: colors.muted, fontSize: 11 },
  inviteTitle: { marginTop: 16 },
  invitation: { flexDirection: "row", alignItems: "center", paddingVertical: 5 },
  inviteStatus: { color: colors.muted, textTransform: "capitalize", fontSize: 11 },
});
