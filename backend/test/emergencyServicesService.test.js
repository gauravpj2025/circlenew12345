const test = require("node:test");
const assert = require("node:assert/strict");
const {
    clearEmergencyServicesCache,
    getNearbyEmergencyServices,
    parseCoordinates
} = require("../services/emergencyServicesService");

const center = { latitude: 26.77, longitude: 75.87 };

function providerResult(title, latitude, longitude, placeId, extra = {}) {
    return {
        title,
        place_id: placeId,
        gps_coordinates: { latitude, longitude },
        address: "Jaipur, Rajasthan, India",
        phone: "0141-1234567",
        ...extra
    };
}

test("coordinates and city search radii are validated", () => {
    assert.deepEqual(parseCoordinates("26.77", "75.87", "25000"), {
        latitude: 26.77,
        longitude: 75.87,
        radiusMeters: 25000
    });
    assert.throws(() => parseCoordinates("91", "75", 15000), { code: "INVALID_COORDINATES" });
    assert.throws(() => parseCoordinates("26", "75", 80000), { code: "INVALID_RADIUS" });
});

test("services are normalized, deduplicated and filtered to the selected radius", async () => {
    clearEmergencyServicesCache();
    const calls = [];
    const fetchImpl = async (input) => {
        const url = new URL(input);
        calls.push(url);
        const query = url.searchParams.get("query");
        const page = url.searchParams.get("page");
        const searchResults = query.startsWith("police")
            ? [providerResult(
                page === "0" ? "Local Police Station" : "Second Police Station",
                center.latitude + (page === "0" ? 0 : 0.003),
                center.longitude,
                page === "0" ? "police-1" : "police-2"
            )]
            : query.startsWith("hospital")
                ? [
                    providerResult("Central Hospital", center.latitude + 0.001, center.longitude, "same-id"),
                    ...(page === "0" ? [providerResult("Distant Hospital", 27.1, 76.2, "hospital-far")] : [])
                ]
                : [];
        return { ok: true, json: async () => ({ search_results: searchResults }) };
    };

    const services = await getNearbyEmergencyServices({
        ...center,
        radiusMeters: 15000,
        apiKey: "test-secret-key",
        fetchImpl
    });

    assert.equal(calls.length, 14);
    assert.ok(calls.every((url) => url.origin === "https://api.scrapingdog.com"));
    assert.ok(calls.every((url) => url.pathname === "/google_maps"));
    assert.ok(calls.every((url) => url.searchParams.get("api_key") === "test-secret-key"));
    assert.ok(calls.every((url) => url.searchParams.get("country") === "in"));
    assert.equal(services.length, 3);
    assert.deepEqual(
        services.map(({ name, type }) => [name, type]),
        [
            ["Local Police Station", "Police"],
            ["Central Hospital", "Hospital"],
            ["Second Police Station", "Police"]
        ]
    );
    assert.ok(services.every((service) => Number.isInteger(service.distanceMeters)));
});

test("search results are cached and concurrent same-area requests share provider calls", async () => {
    clearEmergencyServicesCache();
    let calls = 0;
    const fetchImpl = async () => {
        calls += 1;
        await new Promise((resolve) => setTimeout(resolve, 2));
        return { ok: true, json: async () => ({ search_results: [] }) };
    };
    const args = { ...center, radiusMeters: 5000, apiKey: "test-key", fetchImpl };
    const [first, second] = await Promise.all([
        getNearbyEmergencyServices(args),
        getNearbyEmergencyServices(args)
    ]);
    assert.deepEqual(first, second);
    assert.equal(calls, 14);
    await getNearbyEmergencyServices(args);
    assert.equal(calls, 14);
});

test("missing key and provider failures return explicit errors", async () => {
    clearEmergencyServicesCache();
    await assert.rejects(
        getNearbyEmergencyServices({ ...center, radiusMeters: 15000, apiKey: "" }),
        { code: "SCRAPINGDOG_NOT_CONFIGURED", status: 503 }
    );
    await assert.rejects(
        getNearbyEmergencyServices({
            ...center,
            radiusMeters: 5000,
            apiKey: "test-key",
            fetchImpl: async () => ({ ok: false, status: 429 })
        }),
        { code: "SCRAPINGDOG_REQUEST_FAILED", status: 502 }
    );
});
