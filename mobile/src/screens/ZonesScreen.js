import { Ionicons } from "@expo/vector-icons";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import MapView, { Callout, Marker } from "react-native-maps";
import * as Location from "expo-location";
import { SafeAreaView } from "react-native-safe-area-context";
import { useAuth } from "../context/AuthContext";
import api, { getErrorMessage } from "../services/api";
import { recordDiagnostic } from "../services/diagnostics";
import { colors } from "../theme";
import { distanceMeters } from "../utils/geo";
import { EmptyState, ErrorBanner, Panel, PrimaryButton, ScreenTitle, TextField } from "../components/Ui";

const classificationOptions = [
  { value: "RED", label: "High concern", color: "#C83F4F", background: "#FFF0F1" },
  { value: "YELLOW", label: "Caution", color: "#A66A13", background: "#FFF7E8" },
  { value: "GREEN", label: "Low concern", color: "#217A52", background: "#EAF7EF" },
];

const toDateLabel = (value) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Time unavailable" : date.toLocaleString();
};

function getViewport(region) {
  return {
    west: Math.max(-180, region.longitude - region.longitudeDelta / 2),
    south: Math.max(-90, region.latitude - region.latitudeDelta / 2),
    east: Math.min(180, region.longitude + region.longitudeDelta / 2),
    north: Math.min(90, region.latitude + region.latitudeDelta / 2),
    limit: 100,
  };
}

export default function ZonesScreen() {
  const { user } = useAuth();
  const mapRef = useRef(null);
  const [region, setRegion] = useState(null);
  const [permission, setPermission] = useState("checking");
  const [selectedLocation, setSelectedLocation] = useState(null);
  const [reviews, setReviews] = useState([]);
  const [loadingReviews, setLoadingReviews] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [locationError, setLocationError] = useState("");
  const [classification, setClassification] = useState("YELLOW");
  const [description, setDescription] = useState("");
  const [areaLabel, setAreaLabel] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [reportId, setReportId] = useState(null);
  const [reportReason, setReportReason] = useState("");
  const [reportBusy, setReportBusy] = useState(false);
  const [reportError, setReportError] = useState("");
  const [reloadCount, setReloadCount] = useState(0);

  const setInitialLocation = useCallback(async () => {
    recordDiagnostic("info", "Zones", "Requesting foreground location for zone map");
    setLocationError("");
    try {
      const response = await Location.requestForegroundPermissionsAsync();
      if (response.status !== "granted") {
        setPermission("denied");
        recordDiagnostic("warn", "Zones", "Location permission denied for zone map", {
          status: response.status,
        });
        setLocationError("Allow location access to center the map on your area.");
        return;
      }
      setPermission("granted");
      const current = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      recordDiagnostic("success", "Zones", "Map centered on current location");
      const next = {
        latitude: current.coords.latitude,
        longitude: current.coords.longitude,
      };
      setSelectedLocation(next);
      setRegion({
        ...next,
        latitudeDelta: 0.035,
        longitudeDelta: 0.035,
      });
    } catch (error) {
      setPermission("unavailable");
      recordDiagnostic("error", "Zones", "Could not center zone map", {
        code: error?.code || error?.name || "unknown",
      });
      setLocationError(getErrorMessage(error, "Could not determine your current location."));
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) setInitialLocation();
    });
    return () => { active = false; };
  }, [setInitialLocation]);

  useEffect(() => {
    if (!region) return undefined;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setLoadingReviews(true);
      api.get("/zones/reviews", {
        params: getViewport(region),
        signal: controller.signal,
      })
        .then((response) => {
          setReviews(response.data.reviews || []);
          setLoadError("");
        })
        .catch((error) => {
          if (error?.code !== "ERR_CANCELED") {
            setLoadError(getErrorMessage(error, "Could not load community zone reports."));
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoadingReviews(false);
        });
    }, 350);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [region, reloadCount]);

  const selectedReviews = useMemo(() => {
    if (!selectedLocation) return [];
    return reviews.filter((review) => {
      const coordinates = review.location?.coordinates;
      if (!Array.isArray(coordinates) || coordinates.length !== 2) return false;
      const [longitude, latitude] = coordinates;
      return distanceMeters(selectedLocation, { latitude, longitude }) <= 300;
    });
  }, [reviews, selectedLocation]);

  const submitReview = async () => {
    if (!selectedLocation) return;
    recordDiagnostic("info", "Zones", "Community review submission started", {
      classification,
    });
    setSubmitError("");
    setSubmitting(true);
    try {
      const response = await api.post("/zones/reviews", {
        latitude: selectedLocation.latitude,
        longitude: selectedLocation.longitude,
        classification,
        description: description.trim(),
        areaLabel: areaLabel.trim(),
      });
      const newReview = response.data.review;
      recordDiagnostic("success", "Zones", "Community review submitted", {
        reviewId: newReview?._id,
        classification,
      });
      setReviews((previous) => [newReview, ...previous.filter((review) => review._id !== newReview._id)]);
      setDescription("");
      Alert.alert("Report submitted", "Your community report is now visible with its timestamp and contributor.");
    } catch (error) {
      recordDiagnostic("error", "Zones", "Community review submission failed", {
        status: error?.response?.status || "no response",
      });
      setSubmitError(getErrorMessage(error, "Could not submit your zone report."));
    } finally {
      setSubmitting(false);
    }
  };

  const submitReport = async () => {
    if (!reportId) return;
    recordDiagnostic("info", "Zones", "Review report submission started", { reviewId: reportId });
    setReportBusy(true);
    setReportError("");
    try {
      await api.post(`/zones/reviews/${reportId}/reports`, { reason: reportReason.trim() });
      recordDiagnostic("success", "Zones", "Review report submitted", { reviewId: reportId });
      setReportId(null);
      setReportReason("");
      Alert.alert("Report sent", "A moderator can review this community report.");
    } catch (error) {
      recordDiagnostic("error", "Zones", "Review report submission failed", {
        status: error?.response?.status || "no response",
      });
      setReportError(getErrorMessage(error, "Could not report this review."));
    } finally {
      setReportBusy(false);
    }
  };

  const moveToReview = (review) => {
    const [longitude, latitude] = review.location.coordinates;
    const point = { latitude, longitude };
    setSelectedLocation(point);
    mapRef.current?.animateToRegion({
      ...point,
      latitudeDelta: region?.latitudeDelta || 0.035,
      longitudeDelta: region?.longitudeDelta || 0.035,
    }, 350);
  };

  const classificationInfo = (value) =>
    classificationOptions.find((option) => option.value === value) || classificationOptions[1];

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <ScreenTitle
          eyebrow="Community reports"
          title="Zone Mapping"
          subtitle="Explore timestamped reports from people in your community."
        />
        {locationError ? (
          <Panel style={styles.locationPanel}>
            <ErrorBanner message={locationError} />
            {permission === "denied" ? (
              <Pressable onPress={() => Linking.openSettings()}>
                <Text style={styles.link}>Open location settings</Text>
              </Pressable>
            ) : null}
            <Pressable onPress={setInitialLocation}><Text style={styles.link}>Try location again</Text></Pressable>
          </Panel>
        ) : null}
        {region ? (
          <View style={styles.mapShell}>
            <MapView
              ref={mapRef}
              style={styles.map}
              initialRegion={region}
              showsUserLocation={permission === "granted"}
              onRegionChangeComplete={setRegion}
              onPress={(event) => {
                const { latitude, longitude } = event.nativeEvent.coordinate;
                setSelectedLocation({ latitude, longitude });
                setSubmitError("");
              }}
            >
              {reviews.map((review) => {
                const coordinates = review.location?.coordinates;
                if (!Array.isArray(coordinates) || coordinates.length !== 2) return null;
                const [longitude, latitude] = coordinates;
                const color = classificationInfo(review.classification).color;
                return (
                  <Marker
                    key={review._id}
                    coordinate={{ latitude, longitude }}
                    pinColor={color}
                    onPress={() => setSelectedLocation({ latitude, longitude })}
                  >
                    <Callout onPress={() => moveToReview(review)}>
                      <View style={styles.callout}>
                        <Text style={[styles.calloutStatus, { color }]}>{review.classification} · community report</Text>
                        <Text style={styles.calloutArea}>{review.areaLabel || "Reported area"}</Text>
                        <Text style={styles.calloutBody} numberOfLines={3}>{review.description}</Text>
                        <Text style={styles.calloutMeta}>{review.contributor?.name || "Community member"} · {toDateLabel(review.createdAt)}</Text>
                      </View>
                    </Callout>
                  </Marker>
                );
              })}
              {selectedLocation ? (
                <Marker
                  coordinate={selectedLocation}
                  pinColor={colors.primary}
                  title="Selected area"
                  description="Tap submit below to add a community report."
                />
              ) : null}
            </MapView>
            <View style={styles.mapFooter}>
              <View style={styles.mapFooterIcon}>
                <Ionicons name="locate-outline" size={16} color={colors.primary} />
              </View>
              <Text style={styles.mapFooterText}>
                {loadingReviews ? "Updating reports…" : `${reviews.length}${reviews.length === 100 ? "+" : ""} reports in view`}
              </Text>
              <Pressable onPress={setInitialLocation} hitSlop={8}>
                <Text style={styles.link}>My location</Text>
              </Pressable>
            </View>
          </View>
        ) : (
          <Panel style={styles.mapLoading}>
            <ActivityIndicator color={colors.primary} />
            <Text style={styles.mapLoadingText}>
              {permission === "checking" ? "Finding your location…" : "A map location is needed to continue."}
            </Text>
          </Panel>
        )}

        <View style={styles.disclaimer}>
          <Ionicons name="information-circle-outline" size={18} color={colors.warning} />
          <Text style={styles.disclaimerText}>
            These are subjective community reports, not verified safety facts. Reports can conflict; check their timestamps and context.
          </Text>
        </View>
        {loadError ? (
          <View style={styles.loadError}>
            <ErrorBanner message={loadError} />
            <Pressable onPress={() => setReloadCount((count) => count + 1)}>
              <Text style={styles.link}>Retry loading reports</Text>
            </Pressable>
          </View>
        ) : null}
        {reviews.length === 100 ? (
          <Text style={styles.limitNotice}>Showing the 100 newest reports in this map view.</Text>
        ) : null}

        <Panel style={styles.reportForm}>
          <Text style={styles.sectionTitle}>Report this area</Text>
          <Text style={styles.sectionDescription}>
            Select a point on the map, then share what you observed. Your report is attributed to {user?.name || "your account"}.
          </Text>
          {selectedLocation ? (
            <Text style={styles.selectedCoords}>
              Selected point · {selectedLocation.latitude.toFixed(5)}, {selectedLocation.longitude.toFixed(5)}
            </Text>
          ) : <Text style={styles.selectedCoords}>Tap the map to select a point.</Text>}

          <Text style={styles.fieldHeading}>Community classification</Text>
          <View style={styles.classificationRow}>
            {classificationOptions.map((option) => {
              const selected = classification === option.value;
              return (
                <Pressable
                  key={option.value}
                  onPress={() => setClassification(option.value)}
                  style={[
                    styles.classification,
                    { backgroundColor: selected ? option.background : "#fff", borderColor: selected ? option.color : colors.border },
                  ]}
                >
                  <View style={[styles.classificationDot, { backgroundColor: option.color }]} />
                  <Text style={[styles.classificationLabel, selected && { color: option.color }]}>
                    {option.value}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <View style={styles.legendLabels}>
            {classificationOptions.map((option) => (
              <Text key={option.value} style={styles.legendLabel}>{option.label}</Text>
            ))}
          </View>
          <TextField
            label="Area label (optional)"
            value={areaLabel}
            onChangeText={setAreaLabel}
            placeholder="Street, park, or nearby landmark"
            maxLength={120}
          />
          <TextField
            label="What did you observe?"
            value={description}
            onChangeText={setDescription}
            placeholder="Describe your experience or observation (avoid personal details)."
            multiline
            maxLength={1000}
          />
          <Text style={styles.counter}>{description.length}/1000</Text>
          <ErrorBanner message={submitError} />
          <PrimaryButton
            title="Submit community report"
            onPress={submitReview}
            loading={submitting}
            disabled={!selectedLocation || !description.trim()}
          />
        </Panel>

        <View style={styles.reviewsHeader}>
          <View style={styles.flex}>
            <Text style={styles.sectionTitle}>Reports near selected point</Text>
            <Text style={styles.sectionDescription}>Within 300 m · each report remains independent.</Text>
          </View>
        </View>
        {selectedReviews.length === 0 ? (
          <Panel>
            <EmptyState
              title={selectedLocation ? "No reports nearby yet" : "Choose an area"}
              message={selectedLocation ? "Be the first to share a community observation for this point." : "Tap a point on the map to inspect community reports."}
            />
          </Panel>
        ) : selectedReviews.map((review) => {
          const option = classificationInfo(review.classification);
          const isReporting = reportId === review._id;
          const ownReview = String(review.contributor?._id) === String(user?._id || user?.id);
          return (
            <Panel key={review._id} style={styles.reviewCard}>
              <View style={styles.reviewTop}>
                <View style={[styles.reviewBadge, { backgroundColor: option.background }]}>
                  <View style={[styles.classificationDot, { backgroundColor: option.color }]} />
                  <Text style={[styles.reviewClassification, { color: option.color }]}>{review.classification}</Text>
                </View>
                <Pressable
                  onPress={() => {
                    setReportId(isReporting ? null : review._id);
                    setReportError("");
                    setReportReason("");
                  }}
                  hitSlop={8}
                  disabled={ownReview}
                >
                  <Text style={[styles.reportLink, ownReview && styles.disabledReport]}>Report</Text>
                </Pressable>
              </View>
              {review.areaLabel ? <Text style={styles.areaLabel}>{review.areaLabel}</Text> : null}
              <Text style={styles.reviewDescription}>{review.description}</Text>
              <Text style={styles.reviewMeta}>
                {review.contributor?.name || "Community member"} · {toDateLabel(review.createdAt)}
              </Text>
              {isReporting ? (
                <View style={styles.reportEditor}>
                  <TextField
                    label="Why should this be reviewed?"
                    value={reportReason}
                    onChangeText={setReportReason}
                    placeholder="Explain what may be misleading or inappropriate."
                    multiline
                    maxLength={500}
                  />
                  <ErrorBanner message={reportError} />
                  <PrimaryButton title="Send report" onPress={submitReport} loading={reportBusy} disabled={!reportReason.trim()} />
                  <Pressable onPress={() => setReportId(null)} style={styles.cancelReport}>
                    <Text style={styles.link}>Cancel</Text>
                  </Pressable>
                </View>
              ) : null}
            </Panel>
          );
        })}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  content: { padding: 18, paddingBottom: 30 },
  locationPanel: { marginBottom: 12 },
  loadError: { marginBottom: 12 },
  link: { color: colors.primary, fontSize: 12, fontWeight: "700" },
  mapShell: { overflow: "hidden", borderRadius: 17, borderWidth: 1, borderColor: colors.border, marginBottom: 12 },
  map: { height: 310, width: "100%" },
  mapFooter: { flexDirection: "row", alignItems: "center", paddingHorizontal: 12, paddingVertical: 10, backgroundColor: colors.surface },
  mapFooterIcon: { marginRight: 6 },
  mapFooterText: { flex: 1, color: colors.muted, fontSize: 12, fontWeight: "600" },
  mapLoading: { height: 230, alignItems: "center", justifyContent: "center" },
  mapLoadingText: { color: colors.muted, marginTop: 10, fontSize: 13 },
  callout: { width: 200, padding: 5 },
  calloutStatus: { fontSize: 10, fontWeight: "800" },
  calloutArea: { color: colors.ink, fontSize: 13, fontWeight: "700", marginTop: 4 },
  calloutBody: { color: colors.muted, fontSize: 11, lineHeight: 15, marginTop: 3 },
  calloutMeta: { color: colors.muted, fontSize: 9, marginTop: 5 },
  disclaimer: { flexDirection: "row", alignItems: "flex-start", backgroundColor: colors.warningSoft, padding: 11, borderRadius: 12, marginBottom: 14 },
  disclaimerText: { flex: 1, color: colors.warning, fontSize: 11, lineHeight: 16, marginLeft: 7 },
  limitNotice: { color: colors.warning, fontSize: 11, marginBottom: 10 },
  reportForm: { padding: 15 },
  sectionTitle: { color: colors.ink, fontSize: 16, fontWeight: "800" },
  sectionDescription: { color: colors.muted, fontSize: 12, lineHeight: 18, marginTop: 5, marginBottom: 13 },
  selectedCoords: { color: colors.primary, fontSize: 11, fontWeight: "700", marginBottom: 14 },
  fieldHeading: { color: colors.ink, fontSize: 13, fontWeight: "700", marginBottom: 8 },
  classificationRow: { flexDirection: "row", justifyContent: "space-between" },
  classification: { flex: 1, minHeight: 44, borderWidth: 1, borderRadius: 11, flexDirection: "row", alignItems: "center", justifyContent: "center", marginHorizontal: 2 },
  classificationDot: { height: 8, width: 8, borderRadius: 4, marginRight: 5 },
  classificationLabel: { color: colors.muted, fontSize: 12, fontWeight: "800" },
  legendLabels: { flexDirection: "row", justifyContent: "space-between", marginTop: 5, marginBottom: 15 },
  legendLabel: { color: colors.muted, flex: 1, textAlign: "center", fontSize: 9 },
  counter: { alignSelf: "flex-end", color: colors.muted, fontSize: 10, marginTop: -8, marginBottom: 12 },
  reviewsHeader: { flexDirection: "row", alignItems: "flex-start", marginTop: 5, marginBottom: 3 },
  flex: { flex: 1 },
  reviewCard: { padding: 14 },
  reviewTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  reviewBadge: { flexDirection: "row", alignItems: "center", paddingVertical: 5, paddingHorizontal: 9, borderRadius: 12 },
  reviewClassification: { fontSize: 11, fontWeight: "900" },
  reportLink: { color: colors.danger, fontSize: 11, fontWeight: "700" },
  disabledReport: { color: colors.muted },
  areaLabel: { color: colors.ink, fontSize: 13, fontWeight: "700", marginTop: 10 },
  reviewDescription: { color: colors.ink, fontSize: 13, lineHeight: 19, marginTop: 8 },
  reviewMeta: { color: colors.muted, fontSize: 10, lineHeight: 15, marginTop: 8 },
  reportEditor: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 12, marginTop: 12 },
  cancelReport: { alignItems: "center", padding: 10 },
});
