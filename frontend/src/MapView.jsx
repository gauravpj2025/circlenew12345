import { useEffect, useMemo, useRef } from "react";
import {
    MapContainer,
    TileLayer,
    Marker,
    Popup,
    Circle,
    Polyline,
    useMap
} from "react-leaflet";
import L from "leaflet";
import { calculateDistanceMeters, formatDistance, formatTime } from "./utils/geo";

// ── Pin icon factory ──────────────────────────────────────────────────────────
function createPinIcon(label, variant) {
    const colors = {
        sos:    { bg: "#dc2626", ring: "rgba(220,38,38,0.4)" },
        self:   { bg: "#2563eb", ring: "rgba(37,99,235,0.3)" },
        member: { bg: "#059669", ring: "rgba(5,150,105,0.3)" },
        nearby: { bg: "#64748b", ring: "rgba(100,116,139,0.25)" }
    };
    const palette = colors[variant] || colors.member;
    const animClass = variant === "sos" ? " map-pin-sos" : "";

    return L.divIcon({
        className: "custom-map-pin-wrapper",
        html: `<div class="map-pin${animClass}" style="background:${palette.bg};box-shadow:0 0 0 6px ${palette.ring}"><span>${label}</span></div>`,
        iconSize: [34, 34],
        iconAnchor: [17, 17],
        popupAnchor: [0, -20]
    });
}

function createDotIcon() {
    return L.divIcon({
        className: "custom-map-pin-wrapper",
        html: `<div class="nearby-dot"></div>`,
        iconSize: [12, 12],
        iconAnchor: [6, 6],
        popupAnchor: [0, -8]
    });
}

// ── Auto-fit bounds helper ────────────────────────────────────────────────────
function FitBoundsHelper({ positions, triggerCount }) {
    const map = useMap();
    const lastTriggerRef = useRef(-1);

    useEffect(() => {
        if (positions.length === 0) return;
        if (lastTriggerRef.current === triggerCount) return;
        lastTriggerRef.current = triggerCount;

        if (positions.length === 1) {
            map.setView(positions[0], 15, { animate: true });
        } else {
            const bounds = L.latLngBounds(positions);
            map.fitBounds(bounds, { padding: [52, 52], maxZoom: 16, animate: true });
        }
    }, [map, positions, triggerCount]);

    return null;
}

// ── Main component ────────────────────────────────────────────────────────────
/**
 * @param {Array}  members      – pool members with { id, name, latitude, longitude, isCreator, isSelf, accuracy, lastUpdated }
 * @param {Object} sosLocation  – { latitude, longitude } – fallback SOS pin
 * @param {number} latitude     – fallback legacy single-coord
 * @param {number} longitude    – fallback legacy single-coord
 * @param {number} fitTrigger   – increment to trigger re-fit
 * @param {Array}  nearbyDots   – nearby non-member users { _id, name, latitude, longitude } (shown to creator only)
 */
function MapView({
    members = [],
    sosLocation = null,
    latitude,
    longitude,
    fitTrigger = 0,
    nearbyDots = []
}) {
    // Normalise member list — only include those with valid coordinates
    const normalizedMarkers = useMemo(() => {
        const list = [];

        members.forEach((m) => {
            if (typeof m.latitude === "number" && typeof m.longitude === "number") {
                list.push(m);
            }
        });

        // Fallback: render a single pin from legacy props
        if (
            list.length === 0 &&
            typeof latitude === "number" &&
            typeof longitude === "number"
        ) {
            list.push({
                id: "sos-fallback",
                name: "Emergency Location",
                latitude,
                longitude,
                isCreator: true,
                isSelf: false
            });
        }

        return list;
    }, [members, latitude, longitude]);

    // Determine where the SOS (creator) is
    const sosCoords = useMemo(() => {
        const creator = normalizedMarkers.find((m) => m.isCreator);
        if (creator) return { latitude: creator.latitude, longitude: creator.longitude };
        if (
            sosLocation &&
            typeof sosLocation.latitude === "number" &&
            typeof sosLocation.longitude === "number"
        ) {
            return sosLocation;
        }
        return normalizedMarkers[0] || null;
    }, [normalizedMarkers, sosLocation]);

    const selfMarker = useMemo(
        () => normalizedMarkers.find((m) => m.isSelf),
        [normalizedMarkers]
    );

    // All lat/lng pairs used for fitBounds (members + valid nearby dots)
    const positions = useMemo(
        () => normalizedMarkers.map((m) => [m.latitude, m.longitude]),
        [normalizedMarkers]
    );

    if (positions.length === 0) {
        return (
            <div className="map-empty-state">
                <p>Waiting for live GPS coordinates...</p>
            </div>
        );
    }

    const initialCenter = positions[0];

    // Helpers (non-creator members) for drawing polylines to SOS point
    const helperMarkers = normalizedMarkers.filter((m) => !m.isCreator);

    return (
        <div className="map-container-shell">
            <MapContainer
                center={initialCenter}
                zoom={15}
                style={{ height: "100%", width: "100%", minHeight: "340px" }}
            >
                {/* CartoDB Voyager tiles — looks similar to Google Maps, no API key needed */}
                <TileLayer
                    attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/">CARTO</a>'
                    url="https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png"
                    subdomains="abcd"
                    maxZoom={20}
                />

                <FitBoundsHelper
                    positions={positions}
                    triggerCount={fitTrigger + positions.length}
                />

                {/* ── 5 km radius circle (the notification zone) ── */}
                {sosCoords && (
                    <Circle
                        center={[sosCoords.latitude, sosCoords.longitude]}
                        radius={5000}
                        pathOptions={{
                            color: "#dc2626",
                            fillColor: "#ef4444",
                            fillOpacity: 0.04,
                            weight: 1.5,
                            dashArray: "10,6"
                        }}
                    />
                )}

                {/* ── 120 m inner SOS zone ── */}
                {sosCoords && (
                    <Circle
                        center={[sosCoords.latitude, sosCoords.longitude]}
                        radius={120}
                        pathOptions={{
                            color: "#dc2626",
                            fillColor: "#ef4444",
                            fillOpacity: 0.14,
                            weight: 2
                        }}
                    />
                )}

                {/* ── Polylines from each helper → SOS sender ── */}
                {sosCoords &&
                    helperMarkers.map((helper) => (
                        <Polyline
                            key={`line-${helper.id}`}
                            positions={[
                                [helper.latitude, helper.longitude],
                                [sosCoords.latitude, sosCoords.longitude]
                            ]}
                            pathOptions={{
                                color: "#2563eb",
                                weight: 2,
                                dashArray: "7,5",
                                opacity: 0.65
                            }}
                        />
                    ))}

                {/* ── Nearby user dots (shown to creator before they join) ── */}
                {nearbyDots.map((dot) => {
                    if (typeof dot.latitude !== "number" || typeof dot.longitude !== "number") return null;
                    return (
                        <Marker
                            key={`nearby-${dot._id || dot.name}`}
                            position={[dot.latitude, dot.longitude]}
                            icon={createDotIcon()}
                        >
                            <Popup>
                                <div className="map-popup">
                                    <strong>{dot.name || "Nearby User"}</strong>
                                    <div className="map-popup-role">Nearby (not yet joined)</div>
                                    {sosCoords && (
                                        <div>
                                            Distance to you:{" "}
                                            {formatDistance(
                                                calculateDistanceMeters(
                                                    dot.latitude,
                                                    dot.longitude,
                                                    sosCoords.latitude,
                                                    sosCoords.longitude
                                                )
                                            )}
                                        </div>
                                    )}
                                </div>
                            </Popup>
                        </Marker>
                    );
                })}

                {/* ── Pool member markers ── */}
                {normalizedMarkers.map((member) => {
                    const variant = member.isCreator
                        ? "sos"
                        : member.isSelf
                        ? "self"
                        : "member";
                    const initials = member.isCreator
                        ? "SOS"
                        : member.isSelf
                        ? "YOU"
                        : (member.name || "M").slice(0, 2).toUpperCase();

                    const distToSos =
                        sosCoords && !member.isCreator
                            ? calculateDistanceMeters(
                                  member.latitude,
                                  member.longitude,
                                  sosCoords.latitude,
                                  sosCoords.longitude
                              )
                            : null;

                    const distToSelf =
                        selfMarker && !member.isSelf
                            ? calculateDistanceMeters(
                                  member.latitude,
                                  member.longitude,
                                  selfMarker.latitude,
                                  selfMarker.longitude
                              )
                            : null;

                    return (
                        <Marker
                            key={member.id}
                            position={[member.latitude, member.longitude]}
                            icon={createPinIcon(initials, variant)}
                        >
                            <Popup>
                                <div className="map-popup">
                                    <strong>
                                        {member.name || "User"}
                                        {member.isSelf ? " (You)" : ""}
                                    </strong>
                                    <div className="map-popup-role">
                                        {member.isCreator ? "🆘 SOS Sender" : "🤝 Pool Helper"}
                                    </div>
                                    {distToSos !== null && (
                                        <div>Distance to SOS: {formatDistance(distToSos)}</div>
                                    )}
                                    {distToSelf !== null && (
                                        <div>Distance from you: {formatDistance(distToSelf)}</div>
                                    )}
                                    {typeof member.accuracy === "number" && (
                                        <div>GPS accuracy: ±{Math.round(member.accuracy)} m</div>
                                    )}
                                    {member.lastUpdated && (
                                        <div>Updated: {formatTime(member.lastUpdated)}</div>
                                    )}
                                </div>
                            </Popup>
                        </Marker>
                    );
                })}
            </MapContainer>
        </div>
    );
}

export default MapView;
