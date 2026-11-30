import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AppState,
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import * as Location from "expo-location";
import { SafeAreaView } from "react-native-safe-area-context";
import { useAuth } from "../context/AuthContext";
import api, { getErrorMessage } from "../services/api";
import { recordDiagnostic, updateDiagnosticState } from "../services/diagnostics";
import { connectSocket, emitSocketEvent } from "../services/socket";
import { colors } from "../theme";
import { EmptyState, ErrorBanner, Panel, PrimaryButton, ScreenTitle } from "../components/Ui";
import InvitationCard from "../components/InvitationCard";
import PoolChat from "../components/PoolChat";
import PoolMap from "../components/PoolMap";
import PoolMembersPanel from "../components/PoolMembersPanel";

const idString = (value) => (value == null ? "" : String(value));

export default function AlertsScreen() {
  const { user, token, signOut } = useAuth();
  const [socket, setSocket] = useState(null);
  const [socketConnected, setSocketConnected] = useState(false);
  const [activePool, setActivePool] = useState(null);
  const [invitations, setInvitations] = useState([]);
  const [memberLocations, setMemberLocations] = useState({});
  const [nearbyDots, setNearbyDots] = useState([]);
  const [myLocation, setMyLocation] = useState(null);
  const [nearbyCount, setNearbyCount] = useState(0);
  const [permission, setPermission] = useState("unknown");
  const [locationError, setLocationError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [poolError, setPoolError] = useState("");
  const [logoutError, setLogoutError] = useState("");
  const [loading, setLoading] = useState(true);
  const [sosLoading, setSosLoading] = useState(false);
  const [actionLoading, setActionLoading] = useState("");
  const [locationAttempt, setLocationAttempt] = useState(0);
  const activePoolRef = useRef(null);
  const socketRef = useRef(null);
  const locationRef = useRef(null);
  const lastHttpLocationAttemptRef = useRef(0);

  useEffect(() => { activePoolRef.current = activePool; }, [activePool]);
  useEffect(() => { locationRef.current = myLocation; }, [myLocation]);

  const loadPool = useCallback(async (poolId) => {
    try {
      const response = await api.get(`/pools/${poolId}`);
      setActivePool(response.data.pool);
      setInvitations((previous) => previous.filter((item) => idString(item.poolId) !== idString(poolId)));
      setPoolError("");
    } catch (error) {
      setPoolError(getErrorMessage(error, "Could not load emergency pool details."));
    }
  }, []);

  const refreshPools = useCallback(async () => {
    try {
      const response = await api.get("/pools/active");
      const pool = response.data.activePool || null;
      setActivePool(pool);
      setInvitations(response.data.pendingInvitations || []);
      setLoadError("");
      updateDiagnosticState({ activePoolStatus: pool?.status || "none" });
      recordDiagnostic("success", "Pool", "Pool and invitation state refreshed", {
        activeStatus: pool?.status || "none",
        pendingInvitations: response.data.pendingInvitations?.length || 0,
      });
    } catch (error) {
      recordDiagnostic("error", "Pool", "Could not refresh pool and invitation state", {
        status: error?.response?.status || "no response",
      });
      setLoadError(getErrorMessage(error, "Could not load your alerts."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let refreshing = false;
    const refreshIfActive = async () => {
      if (refreshing || AppState.currentState !== "active") return;
      refreshing = true;
      try {
        await refreshPools();
      } finally {
        refreshing = false;
      }
    };
    const interval = setInterval(refreshIfActive, 30000);
    const subscription = AppState.addEventListener("change", (nextState) => {
      if (nextState === "active") {
        recordDiagnostic("info", "App", "App returned to foreground; refreshing SOS state");
        refreshIfActive();
      }
    });
    return () => {
      clearInterval(interval);
      subscription.remove();
    };
  }, [refreshPools]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) refreshPools();
    });
    return () => { active = false; };
  }, [refreshPools]);

  useEffect(() => {
    if (!token) return undefined;
    const connection = connectSocket(token);
    socketRef.current = connection;
    const handleConnect = () => {
      setSocket(connection);
      setSocketConnected(true);
      const currentPool = activePoolRef.current;
      if (currentPool?.status === "active") {
        recordDiagnostic("info", "Pool", "Rejoining active pool after socket connection", {
          poolId: idString(currentPool._id),
        });
        emitSocketEvent(connection, "join-pool", idString(currentPool._id), {
          poolId: idString(currentPool._id),
        });
      }
    };
    connection.on("connect", handleConnect);
    if (connection.connected) handleConnect();
    connection.on("disconnect", () => setSocketConnected(false));
    connection.on("pool-invitation", (data) => {
      const poolId = idString(data.poolId);
      recordDiagnostic("success", "SOS", "Nearby SOS invitation received", { poolId });
      setInvitations((previous) => {
        if (previous.some((item) => idString(item.poolId) === poolId)) return previous;
        return [{
          poolId,
          senderId: idString(data.senderId),
          senderName: data.senderName || "Someone",
          senderLocation: data.senderLocation || null,
          createdAt: new Date().toISOString(),
        }, ...previous];
      });
      Alert.alert("Nearby SOS", `${data.senderName || "Someone"} needs help nearby. Review the invitation in Alerts.`);
    });
    connection.on("pool-joined", (data) => {
      recordDiagnostic("success", "Pool", "Socket joined emergency pool", { poolId: data?.poolId });
      if (data?.poolId) loadPool(data.poolId);
    });
    connection.on("pool-member-joined", (data) => {
      if (!data?.user) return;
      recordDiagnostic("info", "Pool", "A member joined the emergency pool", { poolId: data.poolId });
      setActivePool((previous) => {
        if (!previous || idString(previous._id) !== idString(data.poolId)) return previous;
        const exists = previous.members?.some((member) => idString(member._id) === idString(data.user._id));
        return {
          ...previous,
          members: exists ? previous.members : [...(previous.members || []), data.user],
          invitations: (previous.invitations || []).map((invite) =>
            idString(typeof invite.user === "object" ? invite.user?._id : invite.user) === idString(data.user._id)
              ? { ...invite, status: "accepted" }
              : invite,
          ),
        };
      });
    });
    connection.on("pool-member-left", (data) => {
      recordDiagnostic("info", "Pool", "A member left the emergency pool", { poolId: data?.poolId });
      setActivePool((previous) => {
        if (!previous || idString(previous._id) !== idString(data?.poolId)) return previous;
        return { ...previous, members: (previous.members || []).filter((member) => idString(member._id) !== idString(data.userId)) };
      });
    });
    connection.on("member-location-updated", (data) => {
      if (!data?.userId) return;
      updateDiagnosticState({ lastMemberLocationAt: data.updatedAt || new Date().toISOString() });
      setMemberLocations((previous) => ({
        ...previous,
        [idString(data.userId)]: {
          latitude: data.latitude,
          longitude: data.longitude,
          updatedAt: data.updatedAt,
        },
      }));
    });
    const onPoolEnded = (data) => {
      recordDiagnostic("warn", "Pool", "Emergency pool ended", {
        poolId: data?.poolId,
        status: data?.status || "ended",
      });
      setNearbyDots([]);
      setInvitations((previous) => previous.filter((item) => idString(item.poolId) !== idString(data?.poolId)));
      setActivePool((previous) =>
        previous && idString(previous._id) === idString(data?.poolId)
          ? { ...previous, status: data.status || "closed" }
          : previous,
      );
    };
    connection.on("sos-resolved", onPoolEnded);
    connection.on("sos-cancelled", onPoolEnded);
    connection.on("pool-closed", onPoolEnded);
    connection.on("pool-ended", onPoolEnded);
    connection.on("pool-error", (data) => {
      recordDiagnostic("error", "Pool", "Server rejected pool socket action", {
        reason: data?.message || "unknown",
      });
      setPoolError(data?.message || "Emergency pool connection error.");
    });

    return () => {
      connection.off("connect", handleConnect);
      connection.disconnect();
      socketRef.current = null;
    };
  }, [token, loadPool, refreshPools]);

  useEffect(() => {
    let previousState = AppState.currentState;
    const subscription = AppState.addEventListener("change", (nextState) => {
      const resumed = previousState.match(/inactive|background/) && nextState === "active";
      previousState = nextState;
      if (!resumed) return;
      refreshPools();
      const currentPool = activePoolRef.current;
      const connection = socketRef.current;
      if (currentPool?.status === "active" && connection?.connected) {
        connection.emit("join-pool", idString(currentPool._id));
      }
    });
    return () => subscription.remove();
  }, [refreshPools]);

  useEffect(() => {
    let cancelled = false;
    let subscription;
    let successfulLocationSyncs = 0;
    const syncPosition = async (position) => {
      const { latitude, longitude, accuracy } = position.coords;
      const next = {
        latitude,
        longitude,
        accuracy,
        updatedAt: new Date().toISOString(),
      };
      if (cancelled) return;
      setMyLocation(next);
      locationRef.current = next;
      setLocationError("");
      const currentPool = activePoolRef.current;
      const currentSocket = socketRef.current;
      if (currentPool?.status === "active" && currentSocket?.connected) {
        emitSocketEvent(currentSocket, "update-pool-location", {
          poolId: idString(currentPool._id),
          latitude,
          longitude,
          accuracy,
        }, {
          poolId: idString(currentPool._id),
        });
      }

      const now = Date.now();
      if (now - lastHttpLocationAttemptRef.current < 30000) return;
      lastHttpLocationAttemptRef.current = now;
      try {
        const response = await api.put("/sos/location", { latitude, longitude });
        if (cancelled) return;
        updateDiagnosticState({ lastLocationUpdate: next.updatedAt });
        successfulLocationSyncs += 1;
        if (successfulLocationSyncs === 1 || successfulLocationSyncs % 5 === 0) {
          recordDiagnostic("success", "Location", "Location heartbeat synced with server", {
            sample: successfulLocationSyncs,
            accuracyM: Math.round(accuracy || 0),
          });
        }
        if (typeof response.data.nearbyUsersCount === "number") setNearbyCount(response.data.nearbyUsersCount);
      } catch (error) {
        if (!cancelled) {
          recordDiagnostic("error", "Location", "Location heartbeat failed; live socket update was attempted independently", {
            status: error?.response?.status || "no response",
          });
          setLocationError(getErrorMessage(error, "Your location could not be synced."));
        }
      }
    };
    const startLocation = async () => {
      const result = await Location.requestForegroundPermissionsAsync();
      if (cancelled) return;
      if (result.status !== "granted") {
        setPermission("denied");
        updateDiagnosticState({ locationPermission: result.status });
        recordDiagnostic("warn", "Location", "Foreground location permission not granted", {
          status: result.status,
        });
        setLocationError("Location access is off. Enable it to share your position with an emergency pool.");
        return;
      }
      setPermission("granted");
      updateDiagnosticState({ locationPermission: "granted" });
      recordDiagnostic("success", "Location", "Foreground location permission granted");
      const firstFix = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      recordDiagnostic("success", "Location", "GPS fix acquired", {
        accuracyM: Math.round(firstFix.coords.accuracy || 0),
      });
      await syncPosition(firstFix);
      if (cancelled) return;
      const locationSubscription = await Location.watchPositionAsync(
        {
          accuracy: Location.Accuracy.Balanced,
          timeInterval: activePoolRef.current?.status === "active" ? 8000 : 30000,
          distanceInterval: 20,
        },
        syncPosition,
      );
      recordDiagnostic("success", "Location", "Foreground location tracking started");
      if (cancelled) locationSubscription.remove();
      else subscription = locationSubscription;
    };
    startLocation().catch((error) => {
      if (!cancelled) {
        recordDiagnostic("error", "Location", "Could not start location tracking", {
          code: error?.code || error?.name || "unknown",
        });
        setLocationError(getErrorMessage(error, "Could not get your location."));
      }
    });
    return () => {
      cancelled = true;
      subscription?.remove();
    };
  }, [token, locationAttempt, activePool?.status]);

  useEffect(() => {
    if (!socketConnected || !socket || activePool?.status !== "active" || !activePool?._id) return;
    emitSocketEvent(socket, "join-pool", idString(activePool._id), {
      poolId: idString(activePool._id),
    });
  }, [socketConnected, socket, activePool?._id, activePool?.status]);

  useEffect(() => {
    updateDiagnosticState({ activePoolStatus: activePool?.status || "none" });
  }, [activePool?.status]);

  const markerList = useMemo(() => {
    if (!activePool?.members) return [];
    const creatorId =
      typeof activePool.creator === "object" ? activePool.creator?._id : activePool.creator;
    return activePool.members.map((member) => {
      const id = idString(member._id);
      const live = memberLocations[id];
      const coords = member.location?.coordinates;
      let latitude = null;
      let longitude = null;
      if (id === idString(user?._id || user?.id) && myLocation) {
        latitude = myLocation.latitude;
        longitude = myLocation.longitude;
      } else if (live) {
        latitude = live.latitude;
        longitude = live.longitude;
      } else if (Array.isArray(coords) && coords.length === 2) {
        [longitude, latitude] = coords;
      } else if (id === idString(creatorId) && activePool.sosLocation) {
        ({ latitude, longitude } = activePool.sosLocation);
      }
      return {
        id,
        name: member.name,
        latitude,
        longitude,
        isCreator: id === idString(creatorId),
        isSelf: id === idString(user?._id || user?.id),
      };
    });
  }, [activePool, memberLocations, myLocation, user]);
  const isPoolCreator = activePool &&
    idString(typeof activePool.creator === "object" ? activePool.creator?._id : activePool.creator) ===
    idString(user?._id || user?.id);

  const sendSos = async () => {
    recordDiagnostic("info", "SOS", "SOS submission started");
    setSosLoading(true);
    setPoolError("");
    try {
      let location = locationRef.current;
      if (!location) {
        const result = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
        location = {
          latitude: result.coords.latitude,
          longitude: result.coords.longitude,
          accuracy: result.coords.accuracy,
        };
        setMyLocation(location);
      }
      const response = await api.post("/sos/send", {
        latitude: location.latitude,
        longitude: location.longitude,
      });
      recordDiagnostic("success", "SOS", "SOS created and invitations dispatched", {
        poolId: response.data.poolId,
        nearbyCount: response.data.nearbyUsersCount || 0,
      });
      if (typeof response.data.nearbyUsersCount === "number") setNearbyCount(response.data.nearbyUsersCount);
      setNearbyDots(
        Array.isArray(response.data.nearbyUsers)
          ? response.data.nearbyUsers.filter((person) =>
              Number.isFinite(person.latitude) && Number.isFinite(person.longitude),
            )
          : [],
      );
      if (response.data.poolId) {
        if (socketRef.current?.connected) {
          emitSocketEvent(socketRef.current, "join-pool", idString(response.data.poolId), {
            poolId: idString(response.data.poolId),
          });
        }
        await loadPool(response.data.poolId);
      }
      Alert.alert("SOS sent", `${response.data.nearbyUsersCount || 0} nearby helper(s) were notified.`);
    } catch (error) {
      if (error?.response?.status === 409 && error?.response?.data?.poolId) {
        recordDiagnostic("warn", "SOS", "An active SOS already exists; restoring it", {
          poolId: error.response.data.poolId,
        });
        await loadPool(error.response.data.poolId);
        Alert.alert("Active SOS restored", "Your existing emergency pool is open.");
        return;
      }
      if (!error?.response || error.response.status >= 500) {
        try {
          recordDiagnostic("warn", "SOS", "SOS response was uncertain; checking for a created pool");
          const current = await api.get("/pools/active");
          const pool = current.data.activePool;
          const creatorId = typeof pool?.creator === "object" ? pool.creator?._id : pool?.creator;
          if (pool?.status === "active" && idString(creatorId) === idString(user?._id || user?.id)) {
            recordDiagnostic("success", "SOS", "Confirmed SOS pool after an uncertain request response", {
              poolId: pool._id,
            });
            setActivePool(pool);
            Alert.alert("SOS confirmed", "The server created your emergency pool. Reconnected to its current state.");
            return;
          }
        } catch (reconciliationError) {
          recordDiagnostic("warn", "SOS", "Could not verify whether SOS reached the server", {
            status: reconciliationError?.response?.status || "no response",
          });
        }
      }
      const message = getErrorMessage(error, "SOS request failed.");
      recordDiagnostic("error", "SOS", "SOS submission failed", {
        status: error?.response?.status || "no response",
      });
      setPoolError(message);
      Alert.alert("Could not send SOS", message);
    } finally {
      setSosLoading(false);
    }
  };

  const confirmSos = () => {
    Alert.alert(
      "Send emergency SOS?",
      `This will notify nearby helpers and create a private pool. Your live location will be shared with pool members.${nearbyCount ? ` Currently nearby: ${nearbyCount}.` : ""}`,
      [
        { text: "Cancel", style: "cancel" },
        { text: "Send SOS", style: "destructive", onPress: sendSos },
      ],
    );
  };

  const runPoolAction = async (action) => {
    if (!activePool?._id || actionLoading) return;
    if (action === "cancel") {
      Alert.alert("Cancel this SOS?", "This will notify the emergency pool that the SOS is cancelled.", [
        { text: "Keep active", style: "cancel" },
        { text: "Cancel SOS", style: "destructive", onPress: () => submitPoolAction(action) },
      ]);
      return;
    }
    await submitPoolAction(action);
  };

  const submitPoolAction = async (action) => {
    recordDiagnostic("info", "Pool", `Submitting pool action: ${action}`, {
      poolId: activePool?._id,
    });
    setActionLoading(action);
    setPoolError("");
    try {
      const response = await api.post(`/pools/${activePool._id}/${action}`, {});
      recordDiagnostic("success", "Pool", `Pool action succeeded: ${action}`, {
        poolId: activePool._id,
        status: response.data.status || "n/a",
      });
      if (action === "leave") {
        setActivePool(null);
        setMemberLocations({});
        setNearbyDots([]);
      } else {
        setActivePool((previous) => previous ? { ...previous, status: response.data.status } : previous);
      }
    } catch (error) {
      recordDiagnostic("error", "Pool", `Pool action failed: ${action}`, {
        status: error?.response?.status || "no response",
      });
      setPoolError(getErrorMessage(error, `Could not ${action} the emergency pool.`));
    } finally {
      setActionLoading("");
    }
  };

  const onInvitationAccepted = (poolId) => {
    setInvitations((previous) => previous.filter((item) => idString(item.poolId) !== idString(poolId)));
    loadPool(poolId);
  };

  const onInvitationDismissed = (poolId) => {
    setInvitations((previous) => previous.filter((item) => idString(item.poolId) !== idString(poolId)));
  };

  const handleSignOut = async () => {
    setLogoutError("");
    try {
      await signOut();
    } catch (error) {
      setLogoutError(getErrorMessage(error, "Could not securely sign out."));
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.topBar}>
          <View>
            <Text style={styles.brand}>SafeCircle</Text>
            <Text style={styles.greeting}>Hello, {user?.name || "there"}</Text>
          </View>
          <View style={styles.topActions}>
            <View style={[styles.connection, socketConnected ? styles.online : styles.offline]}>
              <View style={[styles.connectionDot, socketConnected ? styles.onlineDot : styles.offlineDot]} />
              <Text style={styles.connectionText}>{socketConnected ? "Live" : "Offline"}</Text>
            </View>
            <Pressable onPress={handleSignOut} hitSlop={10}>
              <Text style={styles.signOut}>Sign out</Text>
            </Pressable>
          </View>
        </View>

        <ScreenTitle title="Alerts" subtitle="Emergency support from your nearby community." />
        {logoutError ? <ErrorBanner message={logoutError} /> : null}
        <Panel style={styles.summary}>
          <View style={styles.summaryItem}>
            <Text style={styles.summaryLabel}>GPS</Text>
            <Text style={[styles.summaryValue, permission === "denied" && styles.dangerText]}>
              {permission === "granted" ? "Location on" : permission === "denied" ? "Permission off" : "Checking…"}
            </Text>
          </View>
          <View style={styles.summaryDivider} />
          <View style={styles.summaryItem}>
            <Text style={styles.summaryLabel}>Nearby helpers</Text>
            <Text style={styles.summaryValue}>{nearbyCount}</Text>
          </View>
          <View style={styles.summaryDivider} />
          <View style={styles.summaryItem}>
            <Text style={styles.summaryLabel}>Invitations</Text>
            <Text style={styles.summaryValue}>{invitations.length}</Text>
          </View>
        </Panel>

        {locationError ? (
          <View style={styles.locationError}>
            <ErrorBanner message={locationError} />
            <Pressable onPress={() => setLocationAttempt((value) => value + 1)}>
              <Text style={styles.retryLocation}>Retry location</Text>
            </Pressable>
          </View>
        ) : null}
        {loadError ? (
          <View style={styles.errorBlock}>
            <ErrorBanner message={loadError} />
            <Pressable onPress={() => { setLoading(true); refreshPools(); }}><Text style={styles.retryLocation}>Retry</Text></Pressable>
          </View>
        ) : null}
        {poolError ? <ErrorBanner message={poolError} /> : null}

        {invitations.length > 0 ? (
          <View style={styles.section}>
            <Text style={styles.sectionHeading}>Nearby SOS invitations</Text>
            {invitations.map((invitation) => (
              <InvitationCard
                key={idString(invitation.poolId)}
                invitation={invitation}
                location={myLocation}
                socket={socket}
                onAccepted={onInvitationAccepted}
                onDismissed={onInvitationDismissed}
              />
            ))}
          </View>
        ) : null}

        {loading ? (
          <Panel style={styles.loadingPanel}>
            <ActivityIndicator color={colors.primary} />
            <Text style={styles.loadingText}>Checking your active emergency pool…</Text>
          </Panel>
        ) : activePool ? (
          <View style={styles.section}>
            <View style={styles.poolTitleRow}>
              <Text style={styles.sectionHeading}>Emergency support</Text>
              <Pressable onPress={() => { setLoading(true); refreshPools(); }}><Text style={styles.refresh}>Refresh</Text></Pressable>
            </View>
            {activePool.status === "active" ? (
              <Panel style={styles.mapPanel}>
                <Text style={styles.cardHeading}>Live member locations</Text>
                <Text style={styles.cardSubheading}>Shared only within this emergency pool.</Text>
                <PoolMap
                  members={markerList}
                  center={myLocation}
                  loading={permission !== "granted"}
                  nearbyDots={isPoolCreator ? nearbyDots : []}
                />
              </Panel>
            ) : (
              <Panel style={styles.endedPanel}>
                <Text style={styles.cardHeading}>Pool {activePool.status}</Text>
                <Text style={styles.cardSubheading}>This emergency pool is no longer active.</Text>
                <PrimaryButton title="Return to standby" onPress={() => { setActivePool(null); setMemberLocations({}); }} />
              </Panel>
            )}
            <PoolMembersPanel
              pool={activePool}
              currentUserId={user?._id || user?.id}
              currentLocation={myLocation}
              memberLocations={memberLocations}
              actionLoading={actionLoading}
              onAction={runPoolAction}
            />
            <PoolChat key={idString(activePool._id)} poolId={idString(activePool._id)} poolStatus={activePool.status} socket={socket} user={user} />
          </View>
        ) : (
          <Panel style={styles.sosPanel}>
            <View style={styles.sosIcon}><Text style={styles.sosIconText}>SOS</Text></View>
            <Text style={styles.sosTitle}>Need immediate help?</Text>
            <Text style={styles.sosBody}>
              Send an emergency alert to nearby helpers. They can join a private pool to coordinate with you.
            </Text>
            <Text style={styles.permissionHint}>
              Instant alerts require the recipient app to be online. Background push delivery, a loud ringing alarm, and voice rooms are not available yet.
            </Text>
            {loadError ? (
              <EmptyState title="Alerts could not be refreshed" message="Retry loading before creating a new emergency pool." />
            ) : (
              <PrimaryButton title="Send emergency SOS" onPress={confirmSos} loading={sosLoading} disabled={permission !== "granted"} tone="danger" />
            )}
            {permission !== "granted" ? (
              <Text style={styles.permissionHint}>Enable location permission to send an SOS.</Text>
            ) : null}
          </Panel>
        )}

        {!loading && !activePool && invitations.length === 0 && !loadError ? (
          <Text style={styles.standby}>You’re in standby. If someone nearby sends an SOS, an invitation will appear here.</Text>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  content: { padding: 18, paddingBottom: 32 },
  topBar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 21 },
  brand: { color: colors.primary, fontSize: 13, fontWeight: "900", letterSpacing: 0.6 },
  greeting: { color: colors.ink, fontSize: 17, fontWeight: "700", marginTop: 3 },
  topActions: { alignItems: "flex-end" },
  connection: { flexDirection: "row", alignItems: "center", borderRadius: 12, paddingVertical: 5, paddingHorizontal: 9 },
  online: { backgroundColor: colors.successSoft },
  offline: { backgroundColor: "#F0F2F1" },
  connectionDot: { height: 6, width: 6, borderRadius: 3, marginRight: 5 },
  onlineDot: { backgroundColor: colors.success },
  offlineDot: { backgroundColor: colors.muted },
  connectionText: { color: colors.muted, fontSize: 10, fontWeight: "700" },
  signOut: { color: colors.muted, fontSize: 11, fontWeight: "600", marginTop: 7 },
  summary: { flexDirection: "row", alignItems: "center", justifyContent: "space-around", paddingVertical: 14, paddingHorizontal: 8 },
  summaryItem: { alignItems: "center", flex: 1 },
  summaryLabel: { color: colors.muted, fontSize: 10, fontWeight: "600" },
  summaryValue: { color: colors.ink, fontSize: 13, fontWeight: "800", marginTop: 4 },
  summaryDivider: { height: 27, width: 1, backgroundColor: colors.border },
  dangerText: { color: colors.danger },
  section: { marginTop: 8 },
  sectionHeading: { color: colors.ink, fontSize: 17, fontWeight: "800", marginBottom: 12 },
  poolTitleRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  refresh: { color: colors.primary, fontSize: 12, fontWeight: "700", marginBottom: 12 },
  locationError: { marginTop: 3 },
  errorBlock: { marginTop: 4 },
  retryLocation: { color: colors.primary, fontSize: 12, fontWeight: "700", marginTop: -5, marginBottom: 10 },
  loadingPanel: { alignItems: "center", paddingVertical: 24 },
  loadingText: { color: colors.muted, fontSize: 13, marginTop: 9 },
  mapPanel: { padding: 12 },
  cardHeading: { color: colors.ink, fontSize: 15, fontWeight: "800" },
  cardSubheading: { color: colors.muted, fontSize: 12, lineHeight: 17, marginTop: 4, marginBottom: 12 },
  endedPanel: { borderColor: "#F2DADA" },
  sosPanel: { alignItems: "center", paddingVertical: 25, paddingHorizontal: 20, marginTop: 5, borderColor: "#F0D8DA" },
  sosIcon: { width: 60, height: 60, borderRadius: 20, alignItems: "center", justifyContent: "center", backgroundColor: colors.dangerSoft, marginBottom: 13 },
  sosIconText: { color: colors.danger, fontSize: 17, fontWeight: "900" },
  sosTitle: { color: colors.ink, fontSize: 19, fontWeight: "800", textAlign: "center" },
  sosBody: { color: colors.muted, fontSize: 13, lineHeight: 19, textAlign: "center", marginTop: 7, marginBottom: 18 },
  permissionHint: { color: colors.muted, fontSize: 11, marginTop: 10, textAlign: "center" },
  standby: { color: colors.muted, fontSize: 12, lineHeight: 18, textAlign: "center", paddingHorizontal: 16, marginTop: 3 },
});
