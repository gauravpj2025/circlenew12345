import { Ionicons } from "@expo/vector-icons";
import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
} from "react-native";
import * as Location from "expo-location";
import { SafeAreaView } from "react-native-safe-area-context";
import { useAuth } from "../context/AuthContext";
import api, { API_BASE_URL } from "../services/api";
import {
  clearDiagnostics,
  getDiagnosticsSnapshot,
  recordDiagnostic,
  subscribeDiagnostics,
  updateDiagnosticState,
} from "../services/diagnostics";
import { connectSocket, SOCKET_URL } from "../services/socket";
import { colors } from "../theme";
import { ErrorBanner, Panel, ScreenTitle } from "../components/Ui";

const featureRows = [
  {
    title: "SOS creation and emergency pools",
    status: "Available",
    tone: "ready",
    detail: "Creates an active pool; the creator can resolve, cancel, or close it.",
  },
  {
    title: "Nearby SOS alerts",
    status: "Limited",
    tone: "limited",
    detail: "Instant Socket.IO alerts reach connected devices. Offline/background push delivery is not implemented.",
  },
  {
    title: "Ringing / loud emergency alarm",
    status: "Pending",
    tone: "pending",
    detail: "No custom ringtone, repeating alarm, or push-notification service is connected.",
  },
  {
    title: "Live location map",
    status: "Limited",
    tone: "limited",
    detail: "Foreground location is shared with accepted pool members. Nearby invitees are not a live shared map feed.",
  },
  {
    title: "Pool text chat",
    status: "Available",
    tone: "ready",
    detail: "Active pool members can send messages and load saved chat history.",
  },
  {
    title: "Issue voice room",
    status: "Pending",
    tone: "pending",
    detail: "No WebRTC, voice signaling, or media-server integration exists.",
  },
  {
    title: "Community zone reports",
    status: "Available",
    tone: "ready",
    detail: "Members can view, submit, and report timestamped community reviews.",
  },
  {
    title: "Moderator tools in this app",
    status: "Pending",
    tone: "pending",
    detail: "Moderator endpoints exist on the server, but this Expo app has no moderation queue or controls.",
  },
  {
    title: "Marketplace",
    status: "Pending",
    tone: "pending",
    detail: "Listings, payments, orders, and seller tools are not implemented.",
  },
];

const statusColor = (tone) => ({
  ready: colors.success,
  limited: colors.warning,
  pending: colors.muted,
}[tone]);

export default function DiagnosticsScreen() {
  const { token } = useAuth();
  const [snapshot, setSnapshot] = useState(getDiagnosticsSnapshot());
  const [apiProbeBusy, setApiProbeBusy] = useState(false);
  const [socketProbeBusy, setSocketProbeBusy] = useState(false);
  const [permissionRefreshing, setPermissionRefreshing] = useState(false);
  const [probeError, setProbeError] = useState("");

  useEffect(() => subscribeDiagnostics(setSnapshot), []);

  const refreshPermission = useCallback(async () => {
    setPermissionRefreshing(true);
    try {
      const permission = await Location.getForegroundPermissionsAsync();
      const value = permission.granted ? "granted" : permission.status;
      updateDiagnosticState({ locationPermission: value });
      recordDiagnostic("info", "Location", "Foreground permission checked", { status: value });
    } catch (error) {
      recordDiagnostic("error", "Location", "Could not read foreground permission", {
        code: error?.code || error?.name || "unknown",
      });
    } finally {
      setPermissionRefreshing(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) refreshPermission();
    });
    return () => { active = false; };
  }, [refreshPermission]);

  const testApi = async () => {
    setProbeError("");
    setApiProbeBusy(true);
    recordDiagnostic("info", "Diagnostics", "API connectivity test started");
    try {
      const backendOrigin = API_BASE_URL.replace(/\/api\/?$/, "").replace(/\/$/, "");
      const response = await fetch(backendOrigin);
      if (!response.ok) throw new Error(`Backend returned HTTP ${response.status}`);
      const body = await response.text();
      const status = `reachable (HTTP ${response.status})`;
      updateDiagnosticState({ apiStatus: status });
      recordDiagnostic("success", "Diagnostics", "Backend API host is reachable", {
        status: response.status,
        expectedRootResponse: body.includes("Backend is running"),
      });

      const routeResults = await Promise.allSettled([
        api.get("/auth/me"),
        api.get("/pools/active"),
      ]);
      const failedRoutes = routeResults
        .map((result, index) => ({ result, route: ["/auth/me", "/pools/active"][index] }))
        .filter(({ result }) => result.status === "rejected");
      if (failedRoutes.length) {
        recordDiagnostic("warn", "Diagnostics", "Some authenticated API routes did not succeed", {
          failedCount: failedRoutes.length,
          total: routeResults.length,
          statuses: failedRoutes.map(({ result, route }) =>
            `${route}:${result.reason?.response?.status || result.reason?.code || "no response"}`,
          ).join(","),
        });
        const authFailure = failedRoutes.find(({ result }) => result.reason?.response?.status === 401);
        if (authFailure) setProbeError("Backend is reachable, but this session was rejected. Sign out and sign in again.");
      }
    } catch (error) {
      const message = error?.message || "Could not reach the backend host.";
      updateDiagnosticState({ apiStatus: "unreachable" });
      recordDiagnostic("error", "Diagnostics", "Backend host connectivity test failed", {
        code: error?.name || "unknown",
      });
      setProbeError(message);
    } finally {
      setApiProbeBusy(false);
    }
  };

  const testSocket = () => {
    setProbeError("");
    setSocketProbeBusy(true);
    recordDiagnostic("info", "Diagnostics", "Socket connectivity test started");
    const probe = connectSocket(token);
    let finished = false;
    const timeout = setTimeout(() => finish(false, "Connection timed out after 10 seconds"), 10000);

    const finish = (passed, reason) => {
      if (finished) return;
      finished = true;
      clearTimeout(timeout);
      if (passed) {
        recordDiagnostic("success", "Diagnostics", "Socket connectivity test passed");
      } else {
        recordDiagnostic("error", "Diagnostics", "Socket connectivity test failed", { reason });
        setProbeError(reason);
      }
      probe.disconnect();
      setSocketProbeBusy(false);
    };

    probe.once("connect", () => finish(true));
    probe.once("connect_error", (error) => finish(false, error?.message || "Connection failed"));
  };

  const shareReport = async () => {
    const report = [
      "SafeCircle mobile diagnostics",
      `API: ${API_BASE_URL}`,
      `Socket: ${SOCKET_URL}`,
      `API probe: ${snapshot.state.apiStatus}`,
      `Socket connected: ${snapshot.state.socketConnected ? "yes" : "no"}`,
      `Location permission: ${snapshot.state.locationPermission}`,
      `Last location sync: ${snapshot.state.lastLocationUpdate || "none recorded"}`,
      "",
      ...snapshot.entries.slice(0, 60).map((entry) => {
        const time = new Date(entry.timestamp).toLocaleTimeString();
        const details = entry.details ? ` ${JSON.stringify(entry.details)}` : "";
        return `${time} [${entry.level.toUpperCase()}] ${entry.category}: ${entry.message}${details}`;
      }),
    ].join("\n");
    try {
      await Share.share({ message: report });
      recordDiagnostic("info", "Diagnostics", "Diagnostic report share sheet opened");
    } catch (error) {
      recordDiagnostic("error", "Diagnostics", "Could not open share sheet", {
        code: error?.code || error?.name || "unknown",
      });
    }
  };

  const logs = snapshot.entries;

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={permissionRefreshing} onRefresh={refreshPermission} />}
      >
        <ScreenTitle
          eyebrow="Test and troubleshoot"
          title="Diagnostics"
          subtitle="Check this device’s connection and see what the current server supports."
        />

        <Panel style={styles.connectionPanel}>
          <View style={styles.panelHeading}>
            <View style={styles.iconBox}>
              <Ionicons name="pulse-outline" size={20} color={colors.primary} />
            </View>
            <View style={styles.headingCopy}>
              <Text style={styles.heading}>Connection checks</Text>
              <Text style={styles.subheading}>Tests use your signed-in account. Tokens and message contents are never logged.</Text>
            </View>
          </View>
          <View style={styles.endpoint}>
            <Text style={styles.endpointLabel}>API endpoint</Text>
            <Text selectable style={styles.endpointValue}>{API_BASE_URL}</Text>
          </View>
          <View style={styles.endpoint}>
            <Text style={styles.endpointLabel}>Socket endpoint</Text>
            <Text selectable style={styles.endpointValue}>{SOCKET_URL}</Text>
          </View>
          <View style={styles.checkRow}>
            <StatusValue label="API" value={snapshot.state.apiStatus} />
            <StatusValue label="Socket" value={snapshot.state.socketConnected ? "connected" : "not connected"} />
            <StatusValue label="GPS" value={snapshot.state.locationPermission} />
          </View>
          <Text style={styles.runtimeState}>
            Pool: {snapshot.state.activePoolStatus} · Last server location sync:{" "}
            {snapshot.state.lastLocationUpdate
              ? new Date(snapshot.state.lastLocationUpdate).toLocaleTimeString()
              : "none"}
          </Text>
          <View style={styles.buttonRow}>
            <Pressable
              onPress={testApi}
              disabled={apiProbeBusy}
              style={[styles.button, apiProbeBusy && styles.buttonBusy]}
            >
              {apiProbeBusy ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>Test API</Text>}
            </Pressable>
            <Pressable
              onPress={testSocket}
              disabled={socketProbeBusy || !token}
              style={[styles.button, styles.secondaryButton, (socketProbeBusy || !token) && styles.buttonBusy]}
            >
              {socketProbeBusy ? <ActivityIndicator color={colors.primary} /> : <Text style={styles.secondaryButtonText}>Test Socket</Text>}
            </Pressable>
          </View>
          {probeError ? <ErrorBanner message={probeError} /> : null}
          <Text style={styles.caption}>
            Socket test opens a temporary connection and closes it after the result. A successful connection confirms transport/authentication only, not push notifications or voice.
          </Text>
        </Panel>

        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>Feature readiness</Text>
          <Text style={styles.sectionHint}>Compared with the currently deployed API</Text>
        </View>
        {featureRows.map((feature) => (
          <Panel key={feature.title} style={styles.featurePanel}>
            <View style={styles.featureTop}>
              <Text style={styles.featureTitle}>{feature.title}</Text>
              <View style={[styles.badge, { backgroundColor: `${statusColor(feature.tone)}18` }]}>
                <View style={[styles.badgeDot, { backgroundColor: statusColor(feature.tone) }]} />
                <Text style={[styles.badgeText, { color: statusColor(feature.tone) }]}>{feature.status}</Text>
              </View>
            </View>
            <Text style={styles.featureDetail}>{feature.detail}</Text>
          </Panel>
        ))}

        <View style={styles.logsHeader}>
          <View>
            <Text style={styles.sectionTitle}>Debug trace</Text>
            <Text style={styles.sectionHint}>{logs.length} recent event(s), newest first · memory only</Text>
          </View>
          <View style={styles.logActions}>
            <Pressable onPress={shareReport} hitSlop={8}>
              <Text style={styles.actionText}>Share</Text>
            </Pressable>
            <Pressable onPress={clearDiagnostics} hitSlop={8}>
              <Text style={[styles.actionText, styles.clearText]}>Clear</Text>
            </Pressable>
          </View>
        </View>
        <Panel style={styles.logsPanel}>
          {logs.length ? logs.slice(0, 100).map((entry) => (
            <LogRow key={entry.id} entry={entry} />
          )) : (
            <Text style={styles.emptyLogs}>No events yet. Run a connection test or use Alerts and Zone Mapping.</Text>
          )}
        </Panel>
        <Text style={styles.footerNote}>
          Trace entries are kept on this device until the app restarts or you clear them. API logs include route, result, and timing only; credentials, coordinates, and chat text are excluded.
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

function StatusValue({ label, value }) {
  return (
    <View style={styles.statusValue}>
      <Text style={styles.statusLabel}>{label}</Text>
      <Text style={styles.statusText} numberOfLines={1}>{value}</Text>
    </View>
  );
}

function LogRow({ entry }) {
  const color = entry.level === "error" ? colors.danger : entry.level === "warn" ? colors.warning : colors.primary;
  return (
    <View style={styles.logRow}>
      <View style={[styles.logMark, { backgroundColor: color }]} />
      <View style={styles.logCopy}>
        <View style={styles.logTitleRow}>
          <Text style={styles.logCategory}>{entry.category}</Text>
          <Text style={styles.logTime}>{new Date(entry.timestamp).toLocaleTimeString()}</Text>
        </View>
        <Text style={styles.logMessage}>{entry.message}</Text>
        {entry.details ? <Text style={styles.logDetails}>{JSON.stringify(entry.details)}</Text> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  content: { padding: 18, paddingBottom: 34 },
  connectionPanel: { padding: 15 },
  panelHeading: { flexDirection: "row", alignItems: "flex-start", marginBottom: 15 },
  iconBox: { width: 40, height: 40, borderRadius: 13, backgroundColor: "#EAF4F1", alignItems: "center", justifyContent: "center", marginRight: 11 },
  headingCopy: { flex: 1 },
  heading: { color: colors.ink, fontSize: 16, fontWeight: "800" },
  subheading: { color: colors.muted, fontSize: 11, lineHeight: 16, marginTop: 4 },
  endpoint: { paddingVertical: 8, borderTopWidth: 1, borderTopColor: colors.border },
  endpointLabel: { color: colors.muted, fontSize: 10, fontWeight: "700", textTransform: "uppercase", letterSpacing: 0.5 },
  endpointValue: { color: colors.ink, fontSize: 11, marginTop: 3 },
  checkRow: { flexDirection: "row", paddingVertical: 12, marginTop: 5, borderTopWidth: 1, borderTopColor: colors.border },
  statusValue: { flex: 1, paddingHorizontal: 5 },
  statusLabel: { color: colors.muted, fontSize: 10, fontWeight: "600" },
  statusText: { color: colors.ink, fontSize: 12, fontWeight: "800", marginTop: 4 },
  runtimeState: { color: colors.muted, fontSize: 10, lineHeight: 15, marginBottom: 10 },
  buttonRow: { flexDirection: "row", marginTop: 2, marginBottom: 12 },
  button: { minHeight: 44, flex: 1, borderRadius: 12, backgroundColor: colors.primary, alignItems: "center", justifyContent: "center", marginRight: 7 },
  secondaryButton: { backgroundColor: "#EAF4F1", borderWidth: 1, borderColor: colors.border, marginRight: 0 },
  buttonText: { color: "#fff", fontSize: 13, fontWeight: "800" },
  secondaryButtonText: { color: colors.primary, fontSize: 13, fontWeight: "800" },
  buttonBusy: { opacity: 0.65 },
  caption: { color: colors.muted, fontSize: 10, lineHeight: 15 },
  sectionHeader: { marginTop: 10, marginBottom: 9 },
  sectionTitle: { color: colors.ink, fontSize: 18, fontWeight: "800" },
  sectionHint: { color: colors.muted, fontSize: 11, marginTop: 3 },
  featurePanel: { padding: 13, marginBottom: 9 },
  featureTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  featureTitle: { color: colors.ink, fontSize: 13, fontWeight: "800", flex: 1, paddingRight: 8 },
  badge: { flexDirection: "row", alignItems: "center", borderRadius: 10, paddingVertical: 5, paddingHorizontal: 8 },
  badgeDot: { width: 6, height: 6, borderRadius: 3, marginRight: 5 },
  badgeText: { fontSize: 10, fontWeight: "800" },
  featureDetail: { color: colors.muted, fontSize: 11, lineHeight: 16, marginTop: 7 },
  logsHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 17, marginBottom: 9 },
  logActions: { flexDirection: "row", gap: 16 },
  actionText: { color: colors.primary, fontSize: 12, fontWeight: "800" },
  clearText: { color: colors.danger },
  logsPanel: { paddingVertical: 5, paddingHorizontal: 12 },
  logRow: { flexDirection: "row", paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.border },
  logMark: { width: 7, height: 7, borderRadius: 4, marginTop: 5, marginRight: 9 },
  logCopy: { flex: 1 },
  logTitleRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  logCategory: { color: colors.primary, fontSize: 10, fontWeight: "900", textTransform: "uppercase" },
  logTime: { color: colors.muted, fontSize: 9 },
  logMessage: { color: colors.ink, fontSize: 11, lineHeight: 16, marginTop: 2 },
  logDetails: { color: colors.muted, fontSize: 9, lineHeight: 13, marginTop: 2 },
  emptyLogs: { color: colors.muted, fontSize: 12, lineHeight: 18, paddingVertical: 17, textAlign: "center" },
  footerNote: { color: colors.muted, fontSize: 10, lineHeight: 15, marginTop: 6 },
});
