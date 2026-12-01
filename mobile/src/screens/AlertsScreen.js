import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AppState,
  ActivityIndicator,
  Alert,
  Keyboard,
  Linking,
  KeyboardAvoidingView,
  Platform,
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
import { ErrorBanner, Panel, PrimaryButton } from "../components/Ui";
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
  const [sosFeedback, setSosFeedback] = useState("");
  const [loading, setLoading] = useState(true);
  const [sosLoading, setSosLoading] = useState(false);
  const [actionLoading, setActionLoading] = useState("");
  const [locationAttempt, setLocationAttempt] = useState(0);
  const activePoolRef = useRef(null);
  const pageScrollRef = useRef(null);
  const resolvedPoolsRef = useRef(new Set());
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
      const receivedPool = response.data.activePool || null;
      const pool = receivedPool && resolvedPoolsRef.current.has(idString(receivedPool._id))
        ? null
        : receivedPool;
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
    let scrollTimer;
    const subscription = Keyboard.addListener("keyboardDidShow", () => {
      clearTimeout(scrollTimer);
      scrollTimer = setTimeout(() => pageScrollRef.current?.scrollToEnd({ animated: true }), 100);
    });
    return () => {
      subscription.remove();
      clearTimeout(scrollTimer);
    };
  }, []);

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
      refreshPools();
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
  const mapNearbyDots = useMemo(() => {
    const pendingInvitations = (activePool?.invitations || [])
      .filter((invitation) => invitation.status === "pending");
    const pendingInviteeIds = new Set(pendingInvitations.map((invitation) =>
      idString(typeof invitation.user === "object" ? invitation.user?._id : invitation.user),
    ));
    const liveLocations = new Map(nearbyDots.map((person) => [
      idString(person._id || person.id),
      person,
    ]));
    const poolInvitees = pendingInvitations.map((invitation) => {
      const person = invitation.user;
      const id = idString(typeof person === "object" ? person?._id : person);
      const live = liveLocations.get(id);
      const coordinates = person?.location?.coordinates;
      return {
        ...(typeof person === "object" ? person : {}),
        ...(live || {}),
        _id: id,
        name: person?.name || live?.name || "Nearby helper",
        latitude: live?.latitude ?? coordinates?.[1] ?? null,
        longitude: live?.longitude ?? coordinates?.[0] ?? null,
        isRinging: true,
        isNearby: true,
      };
    });
    const extraPendingInvitees = nearbyDots
      .filter((person) => pendingInviteeIds.has(idString(person._id || person.id)) &&
        !poolInvitees.some((invitee) => invitee._id === idString(person._id || person.id)));
    return [...poolInvitees, ...extraPendingInvitees];
  }, [activePool?.invitations, nearbyDots]);
  const ringingPhonesCount = (activePool?.invitations || []).filter(
    (invitation) => invitation.status === "pending",
  ).length;
  const sosMarker = markerList.find((member) => member.isCreator);
  const sosLocation = sosMarker && Number.isFinite(sosMarker.latitude) && Number.isFinite(sosMarker.longitude)
    ? sosMarker
    : activePool?.sosLocation;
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
      resolvedPoolsRef.current.clear();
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
      const helpers = response.data.nearbyUsersCount || 0;
      setSosFeedback(helpers
        ? `SOS sent. ${helpers} nearby ${helpers === 1 ? "helper was" : "helpers were"} notified.`
        : "SOS sent. Nearby helpers will be notified when available.");
    } catch (error) {
      if (error?.response?.status === 409 && error?.response?.data?.poolId) {
        recordDiagnostic("warn", "SOS", "An active SOS already exists; restoring it", {
          poolId: error.response.data.poolId,
        });
        await loadPool(error.response.data.poolId);
        setSosFeedback("Your active SOS is open.");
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
            setSosFeedback("SOS sent. Reconnected to your active emergency pool.");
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
    } finally {
      setSosLoading(false);
    }
  };

  const runPoolAction = async (action) => {
    if (!activePool?._id || actionLoading) return;
    await submitPoolAction(action);
  };

  const openSosLocationInMaps = async () => {
    if (!sosLocation || !Number.isFinite(sosLocation.latitude) || !Number.isFinite(sosLocation.longitude)) {
      setPoolError("The SOS location is not available yet.");
      return;
    }
    const url = `https://www.google.com/maps/search/?api=1&query=${sosLocation.latitude},${sosLocation.longitude}`;
    try {
      await Linking.openURL(url);
    } catch (error) {
      setPoolError(getErrorMessage(error, "Could not open this location in Google Maps."));
    }
  };

  const submitPoolAction = async (action) => {
    const poolBeingResolved = activePool;
    const resolvingPoolId = idString(poolBeingResolved?._id);
    if (action === "resolve") {
      resolvedPoolsRef.current.add(resolvingPoolId);
      setActivePool(null);
      setMemberLocations({});
      setNearbyDots([]);
      setPoolError("");
      setLoadError("");
      setLoading(false);
      setSosFeedback("Resolving emergency…");
      recordDiagnostic("info", "Pool", "Returning to standby while SOS resolution completes", {
        poolId: resolvingPoolId,
      });
    }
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
      } else if (action !== "resolve") {
        setActivePool((previous) => previous ? { ...previous, status: response.data.status } : previous);
      }
      if (action === "resolve") {
        setSosFeedback("");
        recordDiagnostic("success", "Pool", "SOS resolved; emergency chat ended", {
          poolId: resolvingPoolId,
        });
      }
    } catch (error) {
      if (action === "resolve") {
        resolvedPoolsRef.current.delete(resolvingPoolId);
        setActivePool(poolBeingResolved);
        setSosFeedback("");
      }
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
      <KeyboardAvoidingView
        style={styles.keyboardFrame}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        keyboardVerticalOffset={0}
      >
      <ScrollView
        ref={pageScrollRef}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        nestedScrollEnabled
        keyboardDismissMode={Platform.OS === "ios" ? "interactive" : "on-drag"}
      >
        <View style={styles.topBar}>
          <View style={styles.brandBlock}>
            <View style={styles.brandMark}><Text style={styles.brandMarkText}>S</Text></View>
            <View>
              <Text style={styles.brand}>SafeCircle</Text>
              <Text style={styles.greeting}>{user?.name || "Safety network"}</Text>
            </View>
          </View>
          <View style={styles.topActions}>
            <View style={[styles.connection, socketConnected ? styles.online : styles.offline]}>
              <View style={[styles.connectionDot, socketConnected ? styles.onlineDot : styles.offlineDot]} />
              <Text style={styles.connectionText}>{socketConnected ? "CONNECTED" : "OFFLINE"}</Text>
            </View>
            <Pressable onPress={handleSignOut} hitSlop={10} style={styles.signOutButton}>
              <Text style={styles.signOut}>Sign out</Text>
            </Pressable>
          </View>
        </View>

        {logoutError ? <ErrorBanner message={logoutError} /> : null}
        {loading ? (
          <View style={styles.loadingPanel}>
            <ActivityIndicator color={colors.danger} />
            <Text style={styles.loadingText}>Checking your safety status…</Text>
          </View>
        ) : activePool ? (
          <View style={styles.section}>
            <View style={styles.activeBanner}>
              <View style={styles.activePulse} />
              <View style={styles.activeCopy}>
                <Text style={styles.activeEyebrow}>{activePool.status === "active" ? "EMERGENCY IN PROGRESS" : "EMERGENCY UPDATE"}</Text>
                <Text style={styles.activeTitle}>
                  {activePool.status !== "active"
                    ? `Pool ${activePool.status}`
                    : isPoolCreator ? "Your SOS is active" : "You’re helping nearby"}
                </Text>
                <Text style={styles.activeSubtitle}>
                  {activePool.status === "active" ? "Your support circle and live map are below." : "Your emergency support details are below."}
                </Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Refresh emergency status"
                onPress={() => { setLoading(true); refreshPools(); }}
                style={styles.refreshButton}
              >
                <Text style={styles.refreshButtonText}>↻</Text>
              </Pressable>
            </View>
            {poolError ? <ErrorBanner message={poolError} /> : null}
            {activePool.status === "active" ? (
              <Panel style={styles.mapPanel}>
                <View style={styles.mapHeading}>
                  <View style={styles.mapHeadingCopy}>
                    <Text style={styles.cardHeading}>Live location</Text>
                    <Text style={styles.cardSubheading}>
                      {sosLocation && Number.isFinite(sosLocation.latitude) && Number.isFinite(sosLocation.longitude)
                        ? `${sosLocation.latitude.toFixed(5)}, ${sosLocation.longitude.toFixed(5)}`
                        : "Waiting for SOS coordinates"}
                    </Text>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    onPress={openSosLocationInMaps}
                    disabled={!sosLocation}
                    style={({ pressed }) => [styles.mapsButton, pressed && styles.mapsButtonPressed, !sosLocation && styles.mapsButtonDisabled]}
                  >
                    <Text style={styles.mapsButtonText}>Open in Maps ↗</Text>
                  </Pressable>
                </View>
                <PoolMap
                  members={markerList}
                  center={myLocation}
                  loading={permission !== "granted"}
                  nearbyDots={mapNearbyDots}
                />
                <View style={styles.mapSummary}>
                  <Text style={styles.mapSummaryText}>
                    {markerList.filter((member) => !member.isCreator).length} joined
                    {isPoolCreator ? `  ·  ${ringingPhonesCount} ringing` : ""}
                  </Text>
                  <Text style={styles.mapFreshness}>
                    Ringing phones show their last known location, not live tracking.
                  </Text>
                </View>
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
          <View style={styles.standbyPage}>
            <View style={styles.standbyHeader}>
              <Text style={styles.standbyEyebrow}>SAFETY CENTER</Text>
              <Text style={styles.standbyTitle}>Need help?</Text>
              <Text style={styles.standbyDescription}>Tap SOS to alert nearby helpers and share your location.</Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={sosLoading ? "Sending emergency SOS" : "Send emergency SOS now"}
              accessibilityHint="Immediately alerts nearby helpers. No confirmation step."
              onPress={() => {
                setSosFeedback("");
                sendSos();
              }}
              disabled={sosLoading || permission !== "granted" || Boolean(loadError)}
              style={({ pressed }) => [
                styles.sosButtonOuter,
                (sosLoading || permission !== "granted" || loadError) && styles.sosButtonUnavailable,
                pressed && !sosLoading && permission === "granted" && !loadError && styles.sosButtonPressed,
              ]}
            >
              <View style={styles.sosButtonInner}>
                {sosLoading ? (
                  <ActivityIndicator size="large" color="#FFFFFF" />
                ) : (
                  <>
                    <Text style={styles.sosButtonLabel}>SOS</Text>
                    <View style={styles.sosButtonRule} />
                    <Text style={styles.sosButtonAction}>SEND ALERT</Text>
                  </>
                )}
              </View>
            </Pressable>
            <Text style={styles.sosInstruction}>
              {sosLoading ? "Sending your alert…" : permission === "granted" ? "One tap. Nearby helpers are notified." : "Turn on location to send an SOS."}
            </Text>

            <View style={styles.statusRow}>
              <View style={styles.statusItem}>
                <View style={[styles.statusIcon, permission === "granted" ? styles.statusIconGood : styles.statusIconMuted]}>
                  <Text style={styles.statusIconText}>⌖</Text>
                </View>
                <View style={styles.statusCopy}>
                  <Text style={styles.statusLabel}>LOCATION</Text>
                  <Text style={styles.statusValue}>{permission === "granted" ? "Ready" : permission === "denied" ? "Permission off" : "Checking…"}</Text>
                </View>
              </View>
              <View style={styles.statusDivider} />
              <View style={styles.statusItem}>
                <View style={[styles.statusIcon, socketConnected ? styles.statusIconGood : styles.statusIconMuted]}>
                  <Text style={styles.statusIconText}>⌁</Text>
                </View>
                <View style={styles.statusCopy}>
                  <Text style={styles.statusLabel}>NETWORK</Text>
                  <Text style={styles.statusValue}>{socketConnected ? "Connected" : "Reconnecting"}</Text>
                </View>
              </View>
              {nearbyCount > 0 ? (
                <>
                  <View style={styles.statusDivider} />
                  <View style={styles.statusItem}>
                    <View style={[styles.statusIcon, styles.statusIconGood]}>
                      <Text style={styles.statusIconText}>◎</Text>
                    </View>
                    <View style={styles.statusCopy}>
                      <Text style={styles.statusLabel}>NEARBY</Text>
                      <Text style={styles.statusValue}>{nearbyCount} helpers</Text>
                    </View>
                  </View>
                </>
              ) : null}
            </View>

            {permission !== "granted" ? (
              <Pressable onPress={() => setLocationAttempt((value) => value + 1)} style={styles.locationAction}>
                <Text style={styles.locationActionText}>{permission === "denied" ? "Enable location access" : "Retry location check"}</Text>
                <Text style={styles.locationActionArrow}>→</Text>
              </Pressable>
            ) : null}
            {sosFeedback ? <View style={styles.successMessage}><Text style={styles.successMark}>✓</Text><Text style={styles.successText}>{sosFeedback}</Text></View> : null}
            {locationError ? <View style={styles.inlineMessage}><ErrorBanner message={locationError} /></View> : null}
            {loadError ? (
              <View style={styles.inlineMessage}>
                <ErrorBanner message={loadError} />
                <Pressable onPress={() => { setLoading(true); refreshPools(); }}><Text style={styles.retryLocation}>Retry</Text></Pressable>
              </View>
            ) : null}
            {poolError ? <View style={styles.inlineMessage}><ErrorBanner message={poolError} /></View> : null}
            <Text style={styles.standby}>Your SOS is shared with nearby helpers using the SafeCircle app.</Text>
          </View>
        )}

        {invitations.length > 0 ? (
          <View style={styles.section}>
            <Text style={styles.sectionHeading}>Nearby requests for help</Text>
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
      </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: "#F8F9FB" },
  keyboardFrame: { flex: 1 },
  content: { flexGrow: 1, paddingHorizontal: 20, paddingTop: 12, paddingBottom: 36 },
  topBar: { minHeight: 52, flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 28 },
  brandBlock: { flexDirection: "row", alignItems: "center", gap: 10 },
  brandMark: { width: 38, height: 38, alignItems: "center", justifyContent: "center", borderRadius: 13, backgroundColor: "#E94C58" },
  brandMarkText: { color: "#FFFFFF", fontSize: 18, fontWeight: "900" },
  brand: { color: "#1C2533", fontSize: 15, fontWeight: "800", letterSpacing: -0.3 },
  greeting: { color: "#8992A0", fontSize: 11, fontWeight: "500", marginTop: 2 },
  topActions: { flexDirection: "row", alignItems: "center", gap: 11 },
  connection: { flexDirection: "row", alignItems: "center", borderRadius: 20, paddingVertical: 7, paddingHorizontal: 9 },
  online: { backgroundColor: "#E9F7F0" },
  offline: { backgroundColor: "#EFF1F4" },
  connectionDot: { height: 6, width: 6, borderRadius: 3, marginRight: 6 },
  onlineDot: { backgroundColor: "#29A874" },
  offlineDot: { backgroundColor: "#9AA2AE" },
  connectionText: { color: "#66717F", fontSize: 8, fontWeight: "800", letterSpacing: 0.45 },
  signOutButton: { paddingVertical: 8, paddingLeft: 3 },
  signOut: { color: "#7D8794", fontSize: 10, fontWeight: "650" },
  standbyPage: { alignItems: "center", paddingTop: 14, paddingBottom: 22 },
  standbyHeader: { alignItems: "center", marginBottom: 27 },
  standbyEyebrow: { color: "#E54E5A", fontSize: 9, fontWeight: "900", letterSpacing: 1.8 },
  standbyTitle: { color: "#1B2432", fontSize: 28, lineHeight: 34, fontWeight: "800", letterSpacing: -0.8, marginTop: 8 },
  standbyDescription: { maxWidth: 270, color: "#7B8593", fontSize: 12, lineHeight: 18, textAlign: "center", marginTop: 6 },
  sosButtonOuter: {
    width: 220,
    height: 220,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 110,
    backgroundColor: "#F9DDE0",
    shadowColor: "#E54C59",
    shadowOffset: { width: 0, height: 7 },
    shadowOpacity: 0.2,
    shadowRadius: 17,
    elevation: 7,
  },
  sosButtonInner: {
    width: 184,
    height: 184,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 92,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.35)",
    backgroundColor: "#E84451",
  },
  sosButtonUnavailable: { opacity: 0.48, shadowOpacity: 0.04, elevation: 1 },
  sosButtonPressed: { transform: [{ scale: 0.97 }], shadowOpacity: 0.1, elevation: 3 },
  sosButtonLabel: { color: "#FFFFFF", fontSize: 51, lineHeight: 58, fontWeight: "900", letterSpacing: 1 },
  sosButtonRule: { width: 43, height: 2, borderRadius: 1, marginVertical: 7, backgroundColor: "rgba(255,255,255,0.7)" },
  sosButtonAction: { color: "#FFFFFF", fontSize: 10, fontWeight: "900", letterSpacing: 1.8 },
  sosInstruction: { color: "#7A8492", fontSize: 11, fontWeight: "600", marginTop: 17 },
  statusRow: {
    width: "100%",
    maxWidth: 430,
    minHeight: 74,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    marginTop: 28,
    paddingVertical: 12,
    paddingHorizontal: 5,
    borderWidth: 1,
    borderColor: "#EAEDF1",
    borderRadius: 15,
    backgroundColor: "#FFFFFF",
  },
  statusItem: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7 },
  statusIcon: { width: 29, height: 29, alignItems: "center", justifyContent: "center", borderRadius: 10 },
  statusIconGood: { backgroundColor: "#EAF7F0" },
  statusIconMuted: { backgroundColor: "#F1F3F6" },
  statusIconText: { color: "#697583", fontSize: 16, fontWeight: "700" },
  statusCopy: { alignItems: "flex-start" },
  statusLabel: { color: "#9AA3AF", fontSize: 7, fontWeight: "800", letterSpacing: 0.7 },
  statusValue: { color: "#3E4A58", fontSize: 9, fontWeight: "700", marginTop: 3 },
  statusDivider: { width: 1, height: 30, backgroundColor: "#EDF0F3" },
  locationAction: { flexDirection: "row", alignItems: "center", gap: 7, paddingVertical: 12 },
  locationActionText: { color: "#D74754", fontSize: 11, fontWeight: "750" },
  locationActionArrow: { color: "#D74754", fontSize: 15, fontWeight: "700" },
  successMessage: { width: "100%", maxWidth: 430, flexDirection: "row", alignItems: "center", gap: 9, marginTop: 17, padding: 12, borderWidth: 1, borderColor: "#CFEBDD", borderRadius: 11, backgroundColor: "#F0FAF5" },
  successMark: { color: "#258A5C", fontSize: 15, fontWeight: "900" },
  successText: { flex: 1, color: "#287A57", fontSize: 11, lineHeight: 16, fontWeight: "650" },
  inlineMessage: { width: "100%", maxWidth: 430, marginTop: 13 },
  standby: { maxWidth: 330, color: "#A0A8B3", fontSize: 9, lineHeight: 14, textAlign: "center", marginTop: 23 },
  section: { marginTop: 13 },
  sectionHeading: { color: "#202A38", fontSize: 16, fontWeight: "800", marginBottom: 12 },
  retryLocation: { color: colors.primary, fontSize: 12, fontWeight: "700", marginTop: 2 },
  loadingPanel: { alignItems: "center", paddingVertical: 48 },
  loadingText: { color: "#818B98", fontSize: 12, marginTop: 10 },
  activeBanner: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 15, padding: 15, borderWidth: 1, borderColor: "#F2D9DC", borderRadius: 14, backgroundColor: "#FFF7F7" },
  activePulse: { width: 11, height: 11, borderRadius: 6, backgroundColor: "#E64956" },
  activeCopy: { flex: 1 },
  activeEyebrow: { color: "#D65A63", fontSize: 8, fontWeight: "900", letterSpacing: 1 },
  activeTitle: { color: "#242D3A", fontSize: 16, fontWeight: "800", marginTop: 4 },
  activeSubtitle: { color: "#818A96", fontSize: 10, marginTop: 3 },
  refreshButton: { width: 34, height: 34, alignItems: "center", justifyContent: "center", borderRadius: 10, backgroundColor: "#FFFFFF", borderWidth: 1, borderColor: "#F0E4E5" },
  refreshButtonText: { color: "#D34B57", fontSize: 20, lineHeight: 23 },
  mapPanel: { padding: 12 },
  mapHeading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10, marginBottom: 12 },
  mapHeadingCopy: { flex: 1 },
  cardHeading: { color: colors.ink, fontSize: 15, fontWeight: "800" },
  cardSubheading: { color: colors.muted, fontSize: 11, lineHeight: 16, marginTop: 4 },
  mapsButton: { paddingVertical: 9, paddingHorizontal: 11, borderRadius: 9, backgroundColor: "#FCEBED" },
  mapsButtonPressed: { opacity: 0.72 },
  mapsButtonDisabled: { opacity: 0.45 },
  mapsButtonText: { color: colors.danger, fontSize: 10, fontWeight: "800" },
  mapSummary: { paddingHorizontal: 4, paddingTop: 10 },
  mapSummaryText: { color: colors.ink, fontSize: 11, fontWeight: "750" },
  mapFreshness: { color: colors.muted, fontSize: 9, lineHeight: 14, marginTop: 4 },
  endedPanel: { borderColor: "#F2DADA" },
});
