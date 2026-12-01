const PROVIDER_URL = "https://api.scrapingdog.com/google_maps";
const CACHE_TTL_MS = 10 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 20000;
const MAX_RADIUS_METERS = 25000;
const cache = new Map();
const inFlightRequests = new Map();
const searchCategories = [
    { type: "Police", query: "police station" },
    { type: "Hospital", query: "hospital" },
    { type: "Clinic", query: "emergency clinic" },
    { type: "Fire station", query: "fire station" },
    { type: "Ambulance", query: "ambulance service" },
    { type: "Women's support", query: "women helpline one stop centre" },
    { type: "Pharmacy", query: "24 hour pharmacy" }
];

class EmergencyServicesError extends Error {
    constructor(message, code, status) {
        super(message);
        this.name = "EmergencyServicesError";
        this.code = code;
        this.status = status;
    }
}

function parseCoordinates(latitude, longitude, radiusMeters) {
    const lat = Number(latitude);
    const lng = Number(longitude);
    const radius = Number(radiusMeters);
    if (
        !Number.isFinite(lat) || lat < -90 || lat > 90 ||
        !Number.isFinite(lng) || lng < -180 || lng > 180
    ) {
        throw new EmergencyServicesError(
            "Valid latitude and longitude are required",
            "INVALID_COORDINATES",
            400
        );
    }
    if (![5000, 15000, 25000].includes(radius)) {
        throw new EmergencyServicesError(
            "Radius must be 5000, 15000, or 25000 meters",
            "INVALID_RADIUS",
            400
        );
    }
    return { latitude: lat, longitude: lng, radiusMeters: radius };
}

function distanceMeters(first, second) {
    const radians = (value) => value * Math.PI / 180;
    const latitudeDelta = radians(second.latitude - first.latitude);
    const longitudeDelta = radians(second.longitude - first.longitude);
    const haversine =
        Math.sin(latitudeDelta / 2) ** 2 +
        Math.cos(radians(first.latitude)) * Math.cos(radians(second.latitude)) *
        Math.sin(longitudeDelta / 2) ** 2;
    return 6371008.8 * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine));
}

function normalizeResult(result, category, center) {
    const latitude = Number(result?.gps_coordinates?.latitude);
    const longitude = Number(result?.gps_coordinates?.longitude);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;

    return {
        id: result.place_id || result.data_id || `${category.type}:${latitude}:${longitude}:${result.title || ""}`,
        name: typeof result.title === "string" && result.title.trim()
            ? result.title.trim()
            : category.type,
        type: category.type,
        latitude,
        longitude,
        distanceMeters: Math.round(distanceMeters(center, { latitude, longitude })),
        address: typeof result.address === "string" ? result.address : "",
        phone: typeof result.phone === "string" ? result.phone : "",
        website: typeof result.website === "string" ? result.website : "",
        rating: Number.isFinite(Number(result.rating)) ? Number(result.rating) : null,
        placeId: result.place_id || null,
        dataId: result.data_id || null
    };
}

async function requestCategory({ category, page, location, apiKey, fetchImpl }) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
        const url = new URL(PROVIDER_URL);
        url.searchParams.set("api_key", apiKey);
        url.searchParams.set("query", `${category.query} in India`);
        url.searchParams.set("ll", `@${location.latitude},${location.longitude},${location.radiusMeters === 25000 ? 11 : location.radiusMeters === 15000 ? 12 : 13}z`);
        url.searchParams.set("country", "in");
        url.searchParams.set("domain", "google.co.in");
        url.searchParams.set("language", "en");
        url.searchParams.set("page", String(page));
        const response = await fetchImpl(url, { signal: controller.signal });
        if (!response.ok) {
            throw new EmergencyServicesError(
                `Google Maps search provider returned HTTP ${response.status}`,
                "SCRAPINGDOG_REQUEST_FAILED",
                502
            );
        }
        const data = await response.json();
        const results = Array.isArray(data?.search_results)
            ? data.search_results
            : Array.isArray(data?.local_results)
                ? data.local_results
                : null;
        if (!results) {
            throw new EmergencyServicesError(
                "Google Maps search provider returned an unexpected response",
                "SCRAPINGDOG_INVALID_RESPONSE",
                502
            );
        }
        return results
            .map((result) => normalizeResult(result, category, location))
            .filter(Boolean)
            .filter((service) => service.distanceMeters <= location.radiusMeters);
    } catch (error) {
        if (error instanceof EmergencyServicesError) throw error;
        throw new EmergencyServicesError(
            error.name === "AbortError"
                ? "Nearby services search timed out"
                : "Nearby services provider could not be reached",
            error.name === "AbortError" ? "SCRAPINGDOG_TIMEOUT" : "SCRAPINGDOG_UNAVAILABLE",
            502
        );
    } finally {
        clearTimeout(timeout);
    }
}

async function getNearbyEmergencyServices({
    latitude,
    longitude,
    radiusMeters = 15000,
    apiKey = process.env.SCRAPINGDOG_API_KEY,
    fetchImpl = globalThis.fetch
} = {}) {
    const location = parseCoordinates(latitude, longitude, radiusMeters);
    if (typeof apiKey !== "string" || !apiKey.trim()) {
        throw new EmergencyServicesError(
            "Nearby services are not configured. Set SCRAPINGDOG_API_KEY on the backend.",
            "SCRAPINGDOG_NOT_CONFIGURED",
            503
        );
    }
    if (typeof fetchImpl !== "function") {
        throw new EmergencyServicesError(
            "Backend fetch is unavailable",
            "FETCH_UNAVAILABLE",
            500
        );
    }

    const cacheKey = `${location.latitude.toFixed(3)}:${location.longitude.toFixed(3)}:${location.radiusMeters}`;
    const cached = cache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) return cached.services;
    if (inFlightRequests.has(cacheKey)) return inFlightRequests.get(cacheKey);

    const request = Promise.all(searchCategories.flatMap((category) =>
        [0, 20].map((page) =>
            requestCategory({ category, page, location, apiKey: apiKey.trim(), fetchImpl })
        )
    ))
        .then((categoryResults) => {
            const unique = new Map();
            for (const service of categoryResults.flat()) {
                if (!unique.has(service.id)) unique.set(service.id, service);
            }
            const services = [...unique.values()].sort((first, second) =>
                first.distanceMeters - second.distanceMeters ||
                first.name.localeCompare(second.name)
            );
            cache.set(cacheKey, { services, expiresAt: Date.now() + CACHE_TTL_MS });
            return services;
        })
        .finally(() => inFlightRequests.delete(cacheKey));

    inFlightRequests.set(cacheKey, request);
    return request;
}

function clearEmergencyServicesCache() {
    cache.clear();
    inFlightRequests.clear();
}

module.exports = {
    clearEmergencyServicesCache,
    getNearbyEmergencyServices,
    parseCoordinates
};
