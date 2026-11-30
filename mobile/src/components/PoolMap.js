import { useEffect, useMemo, useRef } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import MapView, { Circle, Marker, Polyline } from "react-native-maps";
import { colors } from "../theme";

const markerColor = (marker) => (
  marker.isCreator ? "#C83F4F" :
    marker.isRinging ? "#E18A19" :
      marker.isNearby ? "#64748B" :
      marker.isSelf ? "#3577B7" : "#27835A"
);

export default function PoolMap({
  members,
  center,
  loading,
  nearbyDots = [],
  showRingingLegend = false,
}) {
  const coordinates = useMemo(() => members.filter(
    (member) => Number.isFinite(member.latitude) && Number.isFinite(member.longitude),
  ), [members]);
  const visibleNearbyDots = useMemo(() => {
    const memberIds = new Set(members.map((member) => String(member.id)));
    return nearbyDots.filter((person) =>
      Number.isFinite(person.latitude) &&
      Number.isFinite(person.longitude) &&
      !memberIds.has(String(person._id || person.id)),
    );
  }, [members, nearbyDots]);
  const origin =
    coordinates.find((member) => member.isCreator) ||
    coordinates[0] ||
    (center ? { latitude: center.latitude, longitude: center.longitude } : null);
  const mapRef = useRef(null);
  const fitCoordinates = useMemo(() => [
    ...coordinates.map(({ latitude, longitude }) => ({ latitude, longitude })),
    ...visibleNearbyDots.map(({ latitude, longitude }) => ({ latitude, longitude })),
  ], [coordinates, visibleNearbyDots]);
  const fitKey = useMemo(() => [
    ...coordinates.map((member) => `member:${member.id}`),
    ...visibleNearbyDots.map((person) => `nearby:${person._id || person.id}`),
  ].sort().join("|"), [coordinates, visibleNearbyDots]);
  const lastFitKey = useRef("");

  useEffect(() => {
    if (fitCoordinates.length < 2 || fitKey === lastFitKey.current) return undefined;
    lastFitKey.current = fitKey;
    const timer = setTimeout(() => {
      mapRef.current?.fitToCoordinates(fitCoordinates, {
        edgePadding: { top: 48, right: 40, bottom: 56, left: 40 },
        animated: true,
      });
    }, 250);
    return () => clearTimeout(timer);
  }, [fitCoordinates, fitKey]);

  if (loading && !origin) {
    return <View style={styles.empty}><ActivityIndicator color={colors.primary} /></View>;
  }
  if (!origin) {
    return (
      <View style={styles.empty}>
        <Text style={styles.emptyTitle}>Location unavailable</Text>
        <Text style={styles.emptyText}>Allow location access to show your position.</Text>
      </View>
    );
  }

  const initialRegion = {
    latitude: origin.latitude,
    longitude: origin.longitude,
    latitudeDelta: 0.04,
    longitudeDelta: 0.04,
  };

  return (
    <View style={styles.wrapper}>
      <MapView ref={mapRef} style={styles.map} initialRegion={initialRegion} showsUserLocation={Boolean(center)}>
        {origin && (
          <Circle
            center={{ latitude: origin.latitude, longitude: origin.longitude }}
            radius={5000}
            strokeColor="rgba(200,63,79,0.25)"
            fillColor="rgba(200,63,79,0.025)"
            strokeWidth={1}
          />
        )}
        {origin && (
          <Circle
            center={{ latitude: origin.latitude, longitude: origin.longitude }}
            radius={120}
            strokeColor="rgba(200,63,79,0.65)"
            fillColor="rgba(200,63,79,0.12)"
          />
        )}
        {coordinates.map((member) => (
          <Marker
            key={member.id}
            coordinate={{ latitude: member.latitude, longitude: member.longitude }}
            title={`${member.name || "Member"}${member.isSelf ? " (You)" : ""}`}
            description={member.isCreator ? "SOS sender · live location" : member.isSelf ? "Your live location" : "Accepted helper · live location"}
            pinColor={markerColor(member)}
          />
        ))}
        {visibleNearbyDots.map((person) => {
          const isRinging = person.isRinging;
          return (
            <Marker
              key={`nearby-${person._id}`}
              coordinate={{ latitude: person.latitude, longitude: person.longitude }}
              title={person.name || "Nearby user"}
              description={isRinging
                ? "SOS alert sent · last known location"
                : "Nearby SafeCircle user · not in the pool"}
              pinColor={markerColor(person)}
            />
          );
        })}
        {origin &&
          coordinates
            .filter((member) => !member.isCreator)
            .map((member) => (
              <Polyline
                key={`route-${member.id}`}
                coordinates={[
                  { latitude: origin.latitude, longitude: origin.longitude },
                  { latitude: member.latitude, longitude: member.longitude },
                ]}
                strokeColor="#3577B7"
                strokeWidth={2}
                lineDashPattern={[5, 5]}
              />
            ))}
      </MapView>
      <View style={styles.legend}>
        <Legend color="#C83F4F" label="SOS" />
        <Legend color="#3577B7" label="You" />
        <Legend color="#27835A" label="Helper" />
        {showRingingLegend || visibleNearbyDots.some((person) => person.isRinging)
          ? <Legend color="#E18A19" label="Ringing" />
          : null}
        {visibleNearbyDots.some((person) => !person.isRinging)
          ? <Legend color="#64748B" label="Nearby" />
          : null}
      </View>
    </View>
  );
}

function Legend({ color, label }) {
  return (
    <View style={styles.legendItem}>
      <View style={[styles.dot, { backgroundColor: color }]} />
      <Text style={styles.legendLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: { overflow: "hidden", borderRadius: 14 },
  map: { height: 320, width: "100%" },
  empty: { height: 220, alignItems: "center", justifyContent: "center", backgroundColor: "#F0F5F3", borderRadius: 14, padding: 18 },
  emptyTitle: { color: colors.ink, fontWeight: "700", fontSize: 15 },
  emptyText: { color: colors.muted, fontSize: 13, marginTop: 5, textAlign: "center" },
  legend: { flexDirection: "row", justifyContent: "center", paddingVertical: 10, backgroundColor: "#F5F8F7" },
  legendItem: { flexDirection: "row", alignItems: "center", marginHorizontal: 8 },
  dot: { width: 8, height: 8, borderRadius: 4, marginRight: 5 },
  legendLabel: { color: colors.muted, fontSize: 11, fontWeight: "600" },
});
