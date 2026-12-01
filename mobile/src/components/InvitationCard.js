import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import api, { getErrorMessage } from "../services/api";
import { recordDiagnostic } from "../services/diagnostics";
import { emitSocketEvent } from "../services/socket";
import { colors } from "../theme";
import { distanceMeters, formatDistance } from "../utils/geo";
import { ErrorBanner, Panel } from "./Ui";
import PoolMap from "./PoolMap";

export default function InvitationCard({ invitation, location, socket, onAccepted, onDismissed }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const distance = distanceMeters(location, invitation.senderLocation);

  const respond = async (accept) => {
    setBusy(true);
    setError("");
    recordDiagnostic("info", "Invitation", `${accept ? "Accepting" : "Declining"} SOS invitation`);
    try {
      await api.post(`/pools/${invitation.poolId}/${accept ? "accept" : "reject"}`, {});
      if (accept && socket?.connected) {
        emitSocketEvent(socket, "join-pool", invitation.poolId, { poolId: invitation.poolId });
      }
      recordDiagnostic("success", "Invitation", `SOS invitation ${accept ? "accepted" : "declined"}`, {
        poolId: invitation.poolId,
      });
      if (accept) onAccepted(invitation.poolId);
      else onDismissed(invitation.poolId);
    } catch (requestError) {
      if (accept) {
        try {
          const response = await api.get(`/pools/${invitation.poolId}`);
          if (response.data.pool?._id) {
            recordDiagnostic("success", "Invitation", "Invitation acceptance confirmed after the request response failed", {
              poolId: invitation.poolId,
            });
            if (socket?.connected) {
              emitSocketEvent(socket, "join-pool", invitation.poolId, { poolId: invitation.poolId });
            }
            onAccepted(invitation.poolId);
            return;
          }
        } catch (reconciliationError) {
          recordDiagnostic("warn", "Invitation", "Could not verify invitation acceptance", {
            status: reconciliationError?.response?.status || "no response",
          });
        }
      }
      recordDiagnostic("error", "Invitation", `Could not ${accept ? "accept" : "decline"} SOS invitation`, {
        status: requestError?.response?.status || "no response",
      });
      setError(getErrorMessage(requestError, `Could not ${accept ? "join" : "decline"} this invitation.`));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel style={styles.card}>
      <View style={styles.top}>
        <View style={styles.avatar}>
          <Text style={styles.avatarText}>{(invitation.senderName || "?").slice(0, 1).toUpperCase()}</Text>
        </View>
        <View style={styles.copy}>
          <Text style={styles.name}>{invitation.senderName || "Nearby user"} needs help</Text>
          <Text style={styles.meta}>
            {distance == null ? "Location unknown" : `${formatDistance(distance)} away`}
            {invitation.createdAt ? `  ·  ${new Date(invitation.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : ""}
          </Text>
        </View>
      </View>
      <Text style={styles.description}>
        Nearby ringing phones are shown around the SOS location. Join to share your live location with the group.
      </Text>
      {Array.isArray(invitation.members) && invitation.members.length > 0 ? (
        <View style={styles.mapSection}>
          <Text style={styles.mapTitle}>Nearby response map</Text>
          <PoolMap
            members={invitation.members.map((member) => (
              member.isSelf && location
                ? { ...member, latitude: location.latitude, longitude: location.longitude }
                : member
            ))}
            center={location || invitation.senderLocation}
            loading={false}
            nearbyDots={invitation.ringingPhones || []}
            height={220}
          />
          <Text style={styles.mapFootnote}>Ringing phones show their last shared location.</Text>
        </View>
      ) : null}
      <ErrorBanner message={error} />
      <View style={styles.actions}>
        <Pressable
          disabled={busy}
          onPress={() => respond(true)}
          style={({ pressed }) => [styles.accept, (busy || pressed) && styles.dim]}
        >
          <Text style={styles.acceptText}>{busy ? "Please wait…" : "Join pool"}</Text>
        </Pressable>
        <Pressable disabled={busy} onPress={() => respond(false)} style={styles.decline}>
          <Text style={styles.declineText}>Decline</Text>
        </Pressable>
      </View>
    </Panel>
  );
}

const styles = StyleSheet.create({
  card: { borderColor: "#F1D2D5" },
  top: { flexDirection: "row", alignItems: "center" },
  avatar: { width: 42, height: 42, borderRadius: 21, alignItems: "center", justifyContent: "center", backgroundColor: colors.dangerSoft, marginRight: 11 },
  avatarText: { color: colors.danger, fontWeight: "800", fontSize: 16 },
  copy: { flex: 1 },
  name: { color: colors.ink, fontSize: 15, fontWeight: "800" },
  meta: { color: colors.muted, fontSize: 12, marginTop: 3 },
  description: { color: colors.muted, fontSize: 13, lineHeight: 19, marginVertical: 13 },
  mapSection: { marginBottom: 14 },
  mapTitle: { color: colors.ink, fontSize: 13, fontWeight: "800", marginBottom: 8 },
  mapFootnote: { color: colors.muted, fontSize: 10, marginTop: 6 },
  actions: { flexDirection: "row" },
  accept: { flex: 1, height: 44, alignItems: "center", justifyContent: "center", backgroundColor: colors.success, borderRadius: 11, marginRight: 8 },
  acceptText: { color: "#fff", fontWeight: "700" },
  decline: { height: 44, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: colors.border, paddingHorizontal: 15, borderRadius: 11 },
  declineText: { color: colors.ink, fontWeight: "700" },
  dim: { opacity: 0.65 },
});
