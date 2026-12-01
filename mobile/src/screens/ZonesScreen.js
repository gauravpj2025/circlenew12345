import { Ionicons } from "@expo/vector-icons";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Animated,
  ActivityIndicator,
  Alert,
  Keyboard,
  Linking,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from "react-native";
import MapView, { Circle, Marker } from "react-native-maps";
import * as Location from "expo-location";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useAuth } from "../context/AuthContext";
import api, { getErrorMessage } from "../services/api";
import { recordDiagnostic } from "../services/diagnostics";
import { colors } from "../theme";
import { distanceMeters, formatDistance } from "../utils/geo";
import { ErrorBanner, PrimaryButton, TextField } from "../components/Ui";
import { emergencyHotlines, fetchNearbyEmergencyServices } from "../services/emergencyServices";

const classificationOptions = [
  { value: "RED", label: "High concern", color: "#C83F4F", background: "#FFF0F1" },
  { value: "YELLOW", label: "Caution", color: "#A66A13", background: "#FFF7E8" },
  { value: "GREEN", label: "Low concern", color: "#217A52", background: "#EAF7EF" },
];
const radiusOptions = [100, 250, 500, 1000, 2000];
const emergencySearchRadii = [5000, 15000, 25000];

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
  const lastServiceSearch = useRef(null);
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const sheetHeight = Math.min(windowHeight * 0.82, 760);
  const collapsedHeight = 62 + insets.bottom;
  const closedSheetOffset = Math.max(0, sheetHeight - collapsedHeight);
  const [sheetTranslateY] = useState(() => new Animated.Value(closedSheetOffset));
  const [region, setRegion] = useState(null);
  const [permission, setPermission] = useState("checking");
  const [selectedLocation, setSelectedLocation] = useState(null);
  const [reviews, setReviews] = useState([]);
  const [zones, setZones] = useState([]);
  const [emergencyServices, setEmergencyServices] = useState([]);
  const [loadingServices, setLoadingServices] = useState(false);
  const [serviceError, setServiceError] = useState("");
  const [serviceWarning, setServiceWarning] = useState("");
  const [serviceReloadCount, setServiceReloadCount] = useState(0);
  const [serviceRadius, setServiceRadius] = useState(15000);
  const [selectedServiceId, setSelectedServiceId] = useState(null);
  const [sheetMode, setSheetMode] = useState("report");
  const [radiusZonesSupported, setRadiusZonesSupported] = useState(null);
  const [loadingReviews, setLoadingReviews] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [locationError, setLocationError] = useState("");
  const [classification, setClassification] = useState("YELLOW");
  const [radiusMeters, setRadiusMeters] = useState(500);
  const [description, setDescription] = useState("");
  const [areaLabel, setAreaLabel] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [searchError, setSearchError] = useState("");
  const [searching, setSearching] = useState(false);
  const [sheetExpanded, setSheetExpanded] = useState(false);
  const [reportId, setReportId] = useState(null);
  const [reportReason, setReportReason] = useState("");
  const [reportBusy, setReportBusy] = useState(false);
  const [reportError, setReportError] = useState("");
  const [reloadCount, setReloadCount] = useState(0);

  useEffect(() => {
    Animated.spring(sheetTranslateY, {
      toValue: sheetExpanded ? 0 : closedSheetOffset,
      useNativeDriver: true,
      damping: 28,
      stiffness: 240,
      mass: 0.8,
    }).start();
  }, [sheetExpanded, closedSheetOffset, sheetTranslateY]);

  const sheetPanResponder = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_event, gesture) =>
      Math.abs(gesture.dy) > 5 && Math.abs(gesture.dy) > Math.abs(gesture.dx),
    onPanResponderGrant: () => sheetTranslateY.stopAnimation(),
    onPanResponderMove: (_event, gesture) => {
      const startOffset = sheetExpanded ? 0 : closedSheetOffset;
      const next = Math.max(0, Math.min(closedSheetOffset, startOffset + gesture.dy));
      sheetTranslateY.setValue(next);
    },
    onPanResponderRelease: (_event, gesture) => {
      const nextOpen = gesture.dy < -55 ? true : gesture.dy > 55 ? false : sheetExpanded;
      setSheetExpanded(nextOpen);
    },
    onPanResponderTerminate: () => setSheetExpanded(sheetExpanded),
  }), [closedSheetOffset, setSheetExpanded, sheetExpanded, sheetTranslateY]);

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
        setLocationError("Location access is off. Search for a place or enable location to center the map.");
        return;
      }
      setPermission("granted");
      const current = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      recordDiagnostic("success", "Zones", "Map centered on current location");
      const next = {
        latitude: current.coords.latitude,
        longitude: current.coords.longitude,
      };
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
  }, [setLocationError, setPermission, setRegion]);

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
          setZones(response.data.zones || []);
          setRadiusZonesSupported(response.data.capabilities?.radiusZones === true);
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

  useEffect(() => {
    if (!region) return undefined;
    const previousSearch = lastServiceSearch.current;
    const forcedReload = previousSearch && previousSearch.reloadCount !== serviceReloadCount;
    if (
      previousSearch &&
      !forcedReload &&
      previousSearch.radiusMeters === serviceRadius &&
      distanceMeters(previousSearch.center, region) < 1000
    ) {
      return undefined;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      lastServiceSearch.current = { center: region, radiusMeters: serviceRadius, reloadCount: serviceReloadCount };
      setLoadingServices(true);
      setServiceError("");
      fetchNearbyEmergencyServices(region, serviceRadius, controller.signal)
        .then(({ services, warnings }) => {
          setEmergencyServices(services);
          setServiceWarning(
            warnings.length
              ? "Some service categories could not be loaded due to ScrapingDog rate limits. Check the API plan and credits."
              : ""
          );
          recordDiagnostic("success", "Zones", "Nearby emergency services loaded", {
            count: services.length,
            warnings,
          });
        })
        .catch((error) => {
          if (error?.name !== "AbortError" && error?.code !== "ERR_CANCELED") {
            recordDiagnostic("error", "Zones", "Nearby emergency services could not load", {
              status: error?.response?.status || "no response",
              message: error?.message || "unknown",
            });
            setServiceError(
              error?.response?.status === 404
                ? "Nearby services API is not deployed on the server yet (HTTP 404). Deploy the backend update, then retry."
                : error?.response?.status === 429
                  ? "ScrapingDog is rate-limiting this key (HTTP 429). The app now uses fewer requests and retries once. Check the key's ScrapingDog plan, remaining credits, and rate limits; code cannot override a provider quota."
                  : getErrorMessage(error, "Could not load nearby service locations. Try again later.")
            );
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoadingServices(false);
        });
    }, 1200);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [region, serviceRadius, serviceReloadCount]);

  const classificationInfo = (value) =>
    classificationOptions.find((option) => option.value === value) || classificationOptions[1];

  const selectedReviews = useMemo(() => {
    if (!selectedLocation) return [];
    return reviews.filter((review) => {
      const coordinates = review.location?.coordinates;
      if (!Array.isArray(coordinates) || coordinates.length !== 2) return false;
      const [longitude, latitude] = coordinates;
      return distanceMeters(selectedLocation, { latitude, longitude }) <= radiusMeters;
    }).slice(0, 12);
  }, [reviews, selectedLocation, radiusMeters]);

  const searchPlace = async () => {
    const query = searchQuery.trim();
    if (!query) return;
    Keyboard.dismiss();
    setSearching(true);
    setSearchError("");
    recordDiagnostic("info", "Zones", "Place search started");
    try {
      const matches = await Location.geocodeAsync(query);
      if (!matches.length) {
        setSearchError("No matching place found. Try a city or neighborhood name.");
        return;
      }
      const { latitude, longitude } = matches[0];
      setSelectedLocation(null);
      setRegion({ latitude, longitude, latitudeDelta: 0.035, longitudeDelta: 0.035 });
      mapRef.current?.animateToRegion(
        { latitude, longitude, latitudeDelta: 0.035, longitudeDelta: 0.035 },
        350
      );
      recordDiagnostic("success", "Zones", "Place search completed");
    } catch (error) {
      recordDiagnostic("error", "Zones", "Place search failed", {
        code: error?.code || error?.name || "unknown",
      });
      setSearchError(getErrorMessage(error, "Could not search for that place."));
    } finally {
      setSearching(false);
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

  const openServiceOnMap = async (service) => {
    setSelectedServiceId(service.id);
    const isHotline = service.hotline === true;
    const target = isHotline
      ? `tel:${service.phone}`
      : `https://www.google.com/maps/search/?api=1&query=${service.latitude},${service.longitude}`;
    try {
      await Linking.openURL(target);
    } catch (error) {
      Alert.alert(
        isHotline ? "Unable to open phone" : "Unable to open Google Maps",
        error?.message || "Please try again."
      );
    }
  };

  const selectEmergencyService = (service) => {
    setSelectedServiceId(service.id);
    if (Number.isFinite(service.latitude) && Number.isFinite(service.longitude)) {
      mapRef.current?.animateToRegion({
        latitude: service.latitude,
        longitude: service.longitude,
        latitudeDelta: region?.latitudeDelta || 0.035,
        longitudeDelta: region?.longitudeDelta || 0.035,
      }, 350);
    }
    openServiceOnMap(service);
  };

  const clearSelection = () => {
    setSelectedLocation(null);
    setSubmitError("");
    setSheetExpanded(false);
  };

  const submitReview = async () => {
    if (!selectedLocation) return;
    if (radiusZonesSupported !== true) {
      setSubmitError("This server needs the Zone Mapping update before radius reports can be submitted.");
      return;
    }
    recordDiagnostic("info", "Zones", "Community review submission started", {
      classification,
      radiusMeters,
    });
    setSubmitError("");
    setSubmitting(true);
    try {
      const response = await api.post("/zones/reviews", {
        latitude: selectedLocation.latitude,
        longitude: selectedLocation.longitude,
        classification,
        radiusMeters,
        description: description.trim(),
        areaLabel: areaLabel.trim(),
      });
      const newReview = response.data.review;
      recordDiagnostic("success", "Zones", "Community review submitted", {
        reviewId: newReview?._id,
        classification,
        radiusMeters,
      });
      setReviews((previous) => [newReview, ...previous.filter((review) => review._id !== newReview._id)]);
      setDescription("");
      setReloadCount((count) => count + 1);
      Alert.alert("Report added", "Your community report is visible on the map. It is not independently verified.");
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
    setReportBusy(true);
    setReportError("");
    try {
      await api.post(`/zones/reviews/${reportId}/reports`, { reason: reportReason.trim() });
      setReportId(null);
      setReportReason("");
      Alert.alert("Report sent", "A moderator can review this community report.");
    } catch (error) {
      setReportError(getErrorMessage(error, "Could not report this review."));
    } finally {
      setReportBusy(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={[]}>
      {region ? (
        <MapView
          ref={mapRef}
          style={StyleSheet.absoluteFill}
          initialRegion={region}
          showsUserLocation={permission === "granted"}
          onRegionChangeComplete={setRegion}
          onPress={(event) => {
            const { latitude, longitude } = event.nativeEvent.coordinate;
            setSelectedLocation({ latitude, longitude });
            setSheetMode("report");
            setSelectedServiceId(null);
            setSubmitError("");
            setSheetExpanded(true);
          }}
        >
          {zones.map((zone) => {
            const option = classificationInfo(zone.classification);
            return (
              <Fragment key={`zone-${zone._id}`}>
                <Circle
                  center={{ latitude: zone.center.latitude, longitude: zone.center.longitude }}
                  radius={(zone.radiusMeters || 1000) + 18}
                  strokeColor="transparent"
                  fillColor={`${option.color}10`}
                  strokeWidth={0}
                />
                <Circle
                  center={{ latitude: zone.center.latitude, longitude: zone.center.longitude }}
                  radius={zone.radiusMeters || 1000}
                  strokeColor={`${option.color}A8`}
                  fillColor={`${option.color}26`}
                  strokeWidth={1.5}
                  onPress={() => {
                    const review = reviews.find((item) => item._id === zone._id);
                    if (review) moveToReview(review);
                  }}
                />
              </Fragment>
            );
          })}
          {selectedLocation ? (
            <Circle
              center={selectedLocation}
              radius={radiusMeters + 18}
              strokeColor="transparent"
              fillColor={`${classificationInfo(classification).color}10`}
              strokeWidth={0}
            />
          ) : null}
          {selectedLocation ? (
            <Circle
              center={selectedLocation}
              radius={radiusMeters}
              strokeColor={`${classificationInfo(classification).color}C8`}
              fillColor={`${classificationInfo(classification).color}35`}
              strokeWidth={1.5}
            />
          ) : null}
          {emergencyServices.map((service) => (
            <Marker
              key={service.id}
              coordinate={{ latitude: service.latitude, longitude: service.longitude }}
              tracksViewChanges={false}
              onPress={() => {
                setSelectedServiceId(service.id);
                setSheetMode("services");
                setSheetExpanded(true);
              }}
            >
              <View style={[
                styles.serviceMapMarker,
                selectedServiceId === service.id && styles.serviceMapMarkerSelected,
              ]}>
                <Ionicons name={service.icon} size={15} color={colors.primaryDark} />
              </View>
            </Marker>
          ))}
        </MapView>
      ) : (
        <View style={styles.mapLoading}>
          <ActivityIndicator color={colors.primary} />
          <Text style={styles.mapLoadingText}>Search a place or allow location access to open the map.</Text>
        </View>
      )}

      <View style={[styles.topControls, { top: insets.top + 8 }]}>
        <View style={styles.searchBar}>
          <Ionicons name="search" size={18} color={colors.muted} />
          <TextInput
            value={searchQuery}
            onChangeText={setSearchQuery}
            onSubmitEditing={searchPlace}
            placeholder="Search a city or neighborhood"
            placeholderTextColor={colors.muted}
            returnKeyType="search"
            style={styles.searchInput}
            accessibilityLabel="Search a city or neighborhood"
          />
          {searching ? (
            <ActivityIndicator size="small" color={colors.primary} />
          ) : (
            <Pressable onPress={searchPlace} hitSlop={8} accessibilityLabel="Search places">
              <Ionicons name="arrow-forward-circle" size={26} color={colors.primary} />
            </Pressable>
          )}
        </View>
        {searchError ? <Text style={styles.searchError}>{searchError}</Text> : null}
        {locationError ? <Text style={styles.locationHint}>{locationError}</Text> : null}
      </View>

      <View style={[styles.mapButtons, { top: insets.top + 72 }]}>
        <Pressable
          style={styles.mapButton}
          onPress={() => {
            setSheetMode("services");
            setSheetExpanded(true);
          }}
          accessibilityRole="button"
          accessibilityLabel="Show nearby emergency services"
        >
          <Ionicons name="medical" size={20} color={colors.primary} />
          <View style={styles.serviceCountBadge}>
            <Text style={styles.serviceCountText}>
            {emergencyServices.length + emergencyHotlines.length > 99
              ? "99+"
              : emergencyServices.length + emergencyHotlines.length}
            </Text>
          </View>
        </Pressable>
        {selectedLocation ? (
          <Pressable
            style={styles.mapButton}
            onPress={clearSelection}
            accessibilityRole="button"
            accessibilityLabel="Remove selected area"
          >
            <Ionicons name="close" size={21} color={colors.ink} />
          </Pressable>
        ) : null}
        <Pressable
          style={styles.mapButton}
          onPress={setInitialLocation}
          accessibilityLabel="Center on my location"
        >
          <Ionicons name="locate" size={21} color={colors.ink} />
        </Pressable>
        {selectedLocation ? (
          <Pressable
            style={styles.mapButton}
            onPress={() => Linking.openURL(
              `https://www.google.com/maps/search/?api=1&query=${selectedLocation.latitude},${selectedLocation.longitude}`
            )}
            accessibilityLabel="Open selected location in Google Maps"
          >
            <Ionicons name="navigate" size={19} color={colors.ink} />
          </Pressable>
        ) : null}
      </View>

      <View style={[styles.legend, { top: insets.top + 70 }]}>
        {classificationOptions.map((option) => (
          <View key={option.value} style={styles.legendItem}>
            <View style={[styles.legendDot, { backgroundColor: option.color }]} />
            <Text style={styles.legendText}>{option.label}</Text>
          </View>
        ))}
      </View>

      <Animated.View
        style={[
          styles.sheet,
          {
            height: sheetHeight,
            paddingBottom: insets.bottom,
            transform: [{ translateY: sheetTranslateY }],
          },
        ]}
      >
        <View {...sheetPanResponder.panHandlers} style={styles.sheetHeading}>
          <Pressable
            style={styles.sheetGrabber}
            onPress={() => setSheetExpanded((expanded) => !expanded)}
            accessibilityRole="button"
            accessibilityLabel={sheetExpanded ? "Collapse report panel" : "Pull up to report an area"}
          >
            <View style={styles.sheetHandle} />
            {sheetExpanded ? (
              <View style={styles.headingRow}>
                <View style={styles.headingText}>
                  <Text style={styles.eyebrow}>
                    {sheetMode === "services" ? "NEARBY HELP" : "COMMUNITY MAP"}
                  </Text>
                  <Text style={styles.headingTitle}>
                    {sheetMode === "services"
                      ? "Emergency services"
                      : selectedLocation ? "Report this area" : "Explore reported areas"}
                  </Text>
                </View>
                <View style={styles.reportCount}>
                  <Text style={styles.reportCountValue}>
                    {sheetMode === "services"
                      ? loadingServices ? "…" : emergencyServices.length + emergencyHotlines.length
                      : loadingReviews ? "…" : reviews.length}
                  </Text>
                  <Text style={styles.reportCountLabel}>
                    {sheetMode === "services" ? "nearby" : "reports"}
                  </Text>
                </View>
              </View>
            ) : null}
          </Pressable>
        </View>

        <ScrollView
          contentContainerStyle={styles.sheetContent}
          pointerEvents={sheetExpanded ? "auto" : "none"}
          style={[styles.sheetScroll, !sheetExpanded && styles.sheetScrollHidden]}
          keyboardShouldPersistTaps="handled"
          nestedScrollEnabled
        >
          {sheetExpanded ? (
            <View style={styles.sheetTabs}>
              <Pressable
                onPress={() => setSheetMode("report")}
                style={[styles.sheetTab, sheetMode === "report" && styles.sheetTabSelected]}
              >
                <Text style={[styles.sheetTabText, sheetMode === "report" && styles.sheetTabTextSelected]}>
                  Map report
                </Text>
              </Pressable>
              <Pressable
                onPress={() => setSheetMode("services")}
                style={[styles.sheetTab, sheetMode === "services" && styles.sheetTabSelected]}
              >
                <Text style={[styles.sheetTabText, sheetMode === "services" && styles.sheetTabTextSelected]}>
                  Emergency services
                </Text>
              </Pressable>
            </View>
          ) : null}
          {sheetMode === "services" ? (
            <>
              <Text style={styles.serviceIntro}>
                Nearby mapped services. Tap a place to open it in Google Maps.
              </Text>
              <Text style={styles.serviceSectionTitle}>Emergency numbers · India</Text>
              {emergencyHotlines.map((hotline) => (
                <Pressable
                  key={hotline.id}
                  style={styles.serviceRow}
                  onPress={() => openServiceOnMap(hotline)}
                >
                  <View style={[styles.serviceIcon, styles.hotlineIcon]}>
                    <Ionicons name={hotline.icon} size={17} color={colors.primary} />
                  </View>
                  <View style={styles.serviceCopy}>
                    <Text style={styles.serviceName}>{hotline.name}</Text>
                    <Text style={styles.serviceType}>{hotline.type}</Text>
                  </View>
                  <Text style={styles.hotlineNumber}>{hotline.phone}</Text>
                  <Ionicons name="call-outline" size={16} color={colors.primary} />
                </Pressable>
              ))}
              <View style={styles.serviceListHeading}>
                <Text style={styles.serviceSectionTitle}>Nearby places</Text>
                <Text style={styles.serviceRadius}>Search distance</Text>
              </View>
              <View style={styles.serviceRadiusOptions}>
                {emergencySearchRadii.map((radius) => (
                  <Pressable
                    key={radius}
                    onPress={() => setServiceRadius(radius)}
                    style={[
                      styles.serviceRadiusChip,
                      radius === serviceRadius && styles.serviceRadiusChipSelected,
                    ]}
                  >
                    <Text style={[
                      styles.serviceRadiusChipText,
                      radius === serviceRadius && styles.serviceRadiusChipTextSelected,
                    ]}>
                      {radius / 1000} km
                    </Text>
                  </Pressable>
                ))}
              </View>
              {loadingServices ? (
                <View style={styles.serviceLoading}>
                  <ActivityIndicator size="small" color={colors.primary} />
                  <Text style={styles.serviceLoadingText}>Finding nearby services…</Text>
                </View>
              ) : null}
              {serviceError ? (
                <View style={styles.serviceError}>
                  <Text style={styles.serviceErrorText}>{serviceError}</Text>
                  <Pressable onPress={() => setServiceReloadCount((count) => count + 1)}>
                    <Text style={styles.retryText}>Retry</Text>
                  </Pressable>
                </View>
              ) : null}
              {serviceWarning ? (
                <View style={styles.serviceError}>
                  <Text style={styles.serviceErrorText}>{serviceWarning}</Text>
                </View>
              ) : null}
              {!loadingServices && !serviceError && emergencyServices.length === 0 ? (
                <Text style={styles.emptyText}>No mapped services found within {serviceRadius / 1000} km. This list may not be complete.</Text>
              ) : null}
              {emergencyServices.map((service) => (
                <Pressable
                  key={service.id}
                  style={[
                    styles.serviceRow,
                    selectedServiceId === service.id && styles.serviceRowSelected,
                  ]}
                  onPress={() => selectEmergencyService(service)}
                >
                  <View style={styles.serviceIcon}>
                    <Ionicons name={service.icon} size={17} color={colors.primary} />
                  </View>
                  <View style={styles.serviceCopy}>
                    <Text style={styles.serviceName} numberOfLines={1}>{service.name}</Text>
                    <Text style={styles.serviceType}>
                      {service.type}{service.address ? ` · ${service.address}` : ""}
                    </Text>
                  </View>
                  <Text style={styles.serviceDistance}>{formatDistance(service.distanceMeters)}</Text>
                  <Ionicons name="open-outline" size={15} color={colors.primary} />
                </Pressable>
              ))}
              <Text style={styles.osmAttribution}>
                Google Maps places via ScrapingDog. Up to 40 results per category; listings may be incomplete or outdated.
              </Text>
            </>
          ) : (
            <>
          <View style={styles.disclaimer}>
            <Ionicons name="information-circle-outline" size={17} color={colors.warning} />
            <Text style={styles.disclaimerText}>
              Community observations, not verified safety facts. A single report can create a zone.
            </Text>
          </View>
          {radiusZonesSupported === false ? (
            <View style={styles.serverNotice}>
              <Ionicons name="cloud-offline-outline" size={16} color={colors.warning} />
              <Text style={styles.serverNoticeText}>
                The connected server needs the Zone Mapping backend update before radius reports can be submitted.
              </Text>
            </View>
          ) : null}
          {loadError ? (
            <View style={styles.errorWrap}>
              <ErrorBanner message={loadError} />
              <Pressable onPress={() => setReloadCount((count) => count + 1)}>
                <Text style={styles.retryText}>Retry</Text>
              </Pressable>
            </View>
          ) : null}

          {selectedLocation ? (
            <>
              <Text style={styles.pinSummary}>
                <Ionicons name="locate-outline" size={14} color={colors.primary} />
                {"  "}{selectedLocation.latitude.toFixed(5)}, {selectedLocation.longitude.toFixed(5)}
                {"  ·  "}Tap map to move the circle
              </Text>

              <Text style={styles.fieldHeading}>Area rating</Text>
              <View style={styles.optionRow}>
                {classificationOptions.map((option) => {
                  const selected = classification === option.value;
                  return (
                    <Pressable
                      key={option.value}
                      onPress={() => setClassification(option.value)}
                      style={[
                        styles.ratingOption,
                        selected && { backgroundColor: option.background, borderColor: option.color },
                      ]}
                    >
                      <View style={[styles.legendDot, { backgroundColor: option.color }]} />
                      <Text style={[styles.ratingText, selected && { color: option.color }]}>
                        {option.value}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
              <View style={styles.radiusHeading}>
                <Text style={styles.fieldHeading}>Coverage radius</Text>
                <Text style={styles.radiusNote}>Up to 2 km</Text>
              </View>
              <View style={styles.radiusRow}>
                {radiusOptions.map((radius) => (
                  <Pressable
                    key={radius}
                    onPress={() => setRadiusMeters(radius)}
                    style={[styles.radiusChip, radiusMeters === radius && styles.radiusChipSelected]}
                  >
                    <Text style={[styles.radiusText, radiusMeters === radius && styles.radiusTextSelected]}>
                      {radius < 1000 ? `${radius} m` : `${radius / 1000} km`}
                    </Text>
                  </Pressable>
                ))}
              </View>

              <TextField
                label="Area name (optional)"
                value={areaLabel}
                onChangeText={setAreaLabel}
                placeholder="Street, park, or nearby landmark"
                maxLength={120}
              />
              <TextField
                label="What did you observe?"
                value={description}
                onChangeText={setDescription}
                placeholder="Add context. Avoid personal details."
                multiline
                maxLength={1000}
              />
              <ErrorBanner message={submitError} />
              <PrimaryButton
                title="Add community report"
                onPress={submitReview}
                loading={submitting}
                disabled={!description.trim() || radiusZonesSupported !== true}
              />
            </>
          ) : (
            <Pressable
              style={styles.dropPinHint}
              onPress={() => setSheetExpanded(false)}
            >
              <Ionicons name="pin-outline" size={19} color={colors.primary} />
              <Text style={styles.dropPinText}>
                Tap the map to place a precise pin. Searching a city only moves the map; it never marks the whole city.
              </Text>
            </Pressable>
          )}

          <View style={styles.nearbyHeading}>
            <Text style={styles.nearbyTitle}>
              {selectedLocation ? "Reports in this radius" : "Recent reports"}
            </Text>
            <Text style={styles.nearbySubtitle}>
              {selectedLocation ? `Within ${radiusMeters} m` : "Tap a circle to inspect"}
            </Text>
          </View>
          {selectedReviews.length === 0 ? (
            <Text style={styles.emptyText}>
              {selectedLocation ? "No reports here yet. Your report can appear on the map immediately." : "No reports in this view yet."}
            </Text>
          ) : selectedReviews.map((review) => {
            const option = classificationInfo(review.classification);
            const isReporting = reportId === review._id;
            const ownReview = String(review.contributor?._id) === String(user?._id || user?.id);
            return (
              <View key={review._id} style={styles.reviewCard}>
                <View style={styles.reviewTop}>
                  <View style={styles.reviewTitleRow}>
                    <View style={[styles.legendDot, { backgroundColor: option.color }]} />
                    <Text style={[styles.reviewClassification, { color: option.color }]}>
                      {review.classification}
                    </Text>
                    <Text style={styles.reviewRadius}>
                      · {review.radiusMeters || 1000} m radius
                    </Text>
                  </View>
                  <Pressable
                    onPress={() => {
                      setReportId(isReporting ? null : review._id);
                      setReportError("");
                      setReportReason("");
                    }}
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
                    <PrimaryButton
                      title="Send report"
                      onPress={submitReport}
                      loading={reportBusy}
                      disabled={!reportReason.trim()}
                    />
                  </View>
                ) : null}
              </View>
            );
          })}
            </>
          )}
        </ScrollView>
      </Animated.View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: "#E8EEEB" },
  mapLoading: { ...StyleSheet.absoluteFillObject, alignItems: "center", justifyContent: "center", padding: 32 },
  mapLoadingText: { color: colors.muted, marginTop: 10, fontSize: 13, textAlign: "center" },
  topControls: { position: "absolute", top: 10, left: 16, right: 16, zIndex: 2 },
  searchBar: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    paddingHorizontal: 14,
    shadowColor: "#152923",
    shadowOpacity: 0.16,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 5 },
    elevation: 5,
  },
  searchInput: { flex: 1, height: 50, color: colors.ink, fontSize: 14, marginLeft: 9 },
  searchError: { color: colors.danger, backgroundColor: "#FFF", borderRadius: 9, padding: 8, marginTop: 5, fontSize: 12 },
  locationHint: { color: colors.ink, backgroundColor: "#FFFFFFE8", borderRadius: 9, padding: 8, marginTop: 5, fontSize: 11 },
  mapButtons: { position: "absolute", right: 16, top: 82, zIndex: 2, gap: 9 },
  mapButton: {
    height: 46,
    width: 46,
    borderRadius: 15,
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#152923",
    shadowOpacity: 0.15,
    shadowRadius: 9,
    shadowOffset: { width: 0, height: 3 },
    elevation: 4,
  },
  serviceCountBadge: {
    position: "absolute",
    top: -3,
    right: -3,
    minWidth: 17,
    height: 17,
    borderRadius: 9,
    paddingHorizontal: 3,
    backgroundColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1.5,
    borderColor: "#FFFFFF",
  },
  serviceCountText: { color: "#FFFFFF", fontSize: 8, fontWeight: "900" },
  serviceMapMarker: {
    width: 31,
    height: 31,
    borderRadius: 16,
    backgroundColor: "#FFFFFF",
    borderWidth: 2,
    borderColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#173B30",
    shadowOpacity: 0.24,
    shadowRadius: 5,
    shadowOffset: { width: 0, height: 2 },
    elevation: 5,
  },
  serviceMapMarkerSelected: {
    backgroundColor: "#DDF3E9",
    borderColor: colors.primary,
    transform: [{ scale: 1.12 }],
  },
  legend: {
    position: "absolute",
    left: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: "#FFFFFFF2",
    borderRadius: 14,
    paddingHorizontal: 11,
    paddingVertical: 9,
    elevation: 3,
  },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 4 },
  legendDot: { height: 9, width: 9, borderRadius: 5 },
  legendText: { color: colors.ink, fontSize: 9, fontWeight: "700" },
  sheet: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    overflow: "hidden",
    backgroundColor: "#FFFFFF",
    borderTopLeftRadius: 25,
    borderTopRightRadius: 25,
    paddingBottom: 8,
    shadowColor: "#10241E",
    shadowOpacity: 0.16,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: -4 },
    elevation: 15,
  },
  sheetHeading: { paddingHorizontal: 20 },
  sheetGrabber: { minHeight: 50, paddingTop: 10, paddingBottom: 8, justifyContent: "center" },
  sheetHandle: { width: 38, height: 4, borderRadius: 3, backgroundColor: "#C9D3CE", alignSelf: "center", marginBottom: 8 },
  headingRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  headingText: { flex: 1 },
  eyebrow: { color: colors.primary, fontSize: 9, fontWeight: "900", letterSpacing: 1.2 },
  headingTitle: { color: colors.ink, fontSize: 20, fontWeight: "800", marginTop: 2 },
  reportCount: { minWidth: 55, alignItems: "center", borderLeftWidth: 1, borderLeftColor: colors.border },
  reportCountValue: { color: colors.ink, fontSize: 18, fontWeight: "800" },
  reportCountLabel: { color: colors.muted, fontSize: 9 },
  sheetScroll: { flex: 1 },
  sheetScrollHidden: { opacity: 0 },
  sheetContent: { paddingHorizontal: 18, paddingBottom: 20 },
  sheetTabs: {
    flexDirection: "row",
    padding: 4,
    backgroundColor: "#F1F5F3",
    borderRadius: 12,
    marginBottom: 12,
  },
  sheetTab: { flex: 1, minHeight: 34, alignItems: "center", justifyContent: "center", borderRadius: 9 },
  sheetTabSelected: { backgroundColor: "#FFFFFF", shadowColor: "#132B23", shadowOpacity: 0.08, shadowRadius: 4, elevation: 1 },
  sheetTabText: { color: colors.muted, fontSize: 11, fontWeight: "700" },
  sheetTabTextSelected: { color: colors.primaryDark },
  serviceIntro: { color: colors.muted, fontSize: 11, lineHeight: 16, marginBottom: 12 },
  serviceSectionTitle: { color: colors.ink, fontSize: 12, fontWeight: "800" },
  serviceListHeading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 16, marginBottom: 3 },
  serviceRadius: { color: colors.muted, fontSize: 10 },
  serviceRadiusOptions: { flexDirection: "row", gap: 7, marginTop: 8, marginBottom: 8 },
  serviceRadiusChip: { borderWidth: 1, borderColor: colors.border, paddingVertical: 6, paddingHorizontal: 12, borderRadius: 10 },
  serviceRadiusChipSelected: { backgroundColor: colors.primary, borderColor: colors.primary },
  serviceRadiusChipText: { color: colors.muted, fontSize: 10, fontWeight: "700" },
  serviceRadiusChipTextSelected: { color: "#FFFFFF" },
  serviceRow: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 62,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
    gap: 10,
    paddingVertical: 8,
  },
  serviceRowSelected: { backgroundColor: "#F3F8F5" },
  serviceIcon: { width: 36, height: 36, borderRadius: 12, backgroundColor: "#EAF4EF", alignItems: "center", justifyContent: "center" },
  hotlineIcon: { backgroundColor: "#E3F1EB" },
  serviceCopy: { flex: 1 },
  serviceName: { color: colors.ink, fontSize: 12, fontWeight: "750" },
  serviceType: { color: colors.muted, fontSize: 10, lineHeight: 14, marginTop: 2 },
  hotlineNumber: { color: colors.primary, fontSize: 15, fontWeight: "900", marginRight: 1 },
  serviceDistance: { color: colors.muted, fontSize: 10, fontWeight: "700" },
  serviceLoading: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 16 },
  serviceLoadingText: { color: colors.muted, fontSize: 11 },
  serviceError: { paddingVertical: 10 },
  serviceErrorText: { color: colors.danger, fontSize: 11, lineHeight: 16 },
  osmAttribution: { color: colors.muted, fontSize: 9, lineHeight: 13, marginTop: 14 },
  disclaimer: { flexDirection: "row", alignItems: "center", backgroundColor: colors.warningSoft, padding: 9, borderRadius: 11, marginBottom: 12 },
  disclaimerText: { flex: 1, color: colors.warning, fontSize: 10, lineHeight: 15, marginLeft: 6 },
  serverNotice: { flexDirection: "row", alignItems: "center", gap: 7, backgroundColor: colors.warningSoft, borderRadius: 10, padding: 9, marginBottom: 12 },
  serverNoticeText: { flex: 1, color: colors.warning, fontSize: 10, lineHeight: 14 },
  errorWrap: { marginBottom: 10 },
  retryText: { color: colors.primary, fontSize: 12, fontWeight: "700", paddingTop: 6 },
  pinSummary: { color: colors.primary, fontSize: 11, fontWeight: "700", marginBottom: 12 },
  fieldHeading: { color: colors.ink, fontSize: 12, fontWeight: "800", marginBottom: 7 },
  optionRow: { flexDirection: "row", gap: 7, marginBottom: 12 },
  ratingOption: { flex: 1, minHeight: 38, flexDirection: "row", justifyContent: "center", alignItems: "center", gap: 5, borderWidth: 1, borderColor: colors.border, borderRadius: 11 },
  ratingText: { color: colors.muted, fontSize: 10, fontWeight: "800" },
  radiusHeading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  radiusNote: { color: colors.muted, fontSize: 10, marginBottom: 7 },
  radiusRow: { flexDirection: "row", gap: 6, marginBottom: 12 },
  radiusChip: { flex: 1, alignItems: "center", justifyContent: "center", minHeight: 34, borderRadius: 10, borderWidth: 1, borderColor: colors.border, backgroundColor: "#FFFFFF" },
  radiusChipSelected: { backgroundColor: colors.primary, borderColor: colors.primary },
  radiusText: { color: colors.muted, fontSize: 10, fontWeight: "700" },
  radiusTextSelected: { color: "#FFFFFF" },
  nearbyHeading: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", marginTop: 16, marginBottom: 7 },
  nearbyTitle: { color: colors.ink, fontSize: 14, fontWeight: "800" },
  nearbySubtitle: { color: colors.muted, fontSize: 10 },
  dropPinHint: { flexDirection: "row", alignItems: "center", backgroundColor: "#F2F7F5", padding: 12, borderRadius: 12, marginBottom: 4 },
  dropPinText: { flex: 1, color: colors.muted, fontSize: 11, lineHeight: 16, marginLeft: 8 },
  emptyText: { color: colors.muted, fontSize: 12, lineHeight: 18, paddingVertical: 10 },
  reviewCard: { borderTopWidth: 1, borderTopColor: colors.border, paddingVertical: 11 },
  reviewTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  reviewTitleRow: { flexDirection: "row", alignItems: "center" },
  reviewClassification: { fontSize: 10, fontWeight: "900" },
  reviewRadius: { color: colors.muted, fontSize: 10 },
  reportLink: { color: colors.danger, fontSize: 10, fontWeight: "700" },
  disabledReport: { color: colors.muted },
  areaLabel: { color: colors.ink, fontSize: 12, fontWeight: "700", marginTop: 7 },
  reviewDescription: { color: colors.ink, fontSize: 12, lineHeight: 17, marginTop: 5 },
  reviewMeta: { color: colors.muted, fontSize: 9, marginTop: 6 },
  reportEditor: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 10, marginTop: 10 },
});
