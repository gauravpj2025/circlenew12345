const test = require("node:test");
const assert = require("node:assert/strict");
const { parseModeration, parseReport, parseReview, parseViewport } = require("../utils/zoneValidation");

test("parseViewport accepts valid bounds and applies the default limit", () => {
    assert.deepEqual(
        parseViewport({ west: "-123", south: "35", east: "-122", north: "36" }),
        { value: { west: -123, south: 35, east: -122, north: 36, limit: 75 } }
    );
});

test("parseViewport rejects reversed bounds and invalid limits", () => {
    assert.match(parseViewport({ west: "2", south: "0", east: "1", north: "1" }).error, /viewport/);
    assert.match(
        parseViewport({ west: "0", south: "0", east: "1", north: "1", limit: "101" }).error,
        /between 1 and 100/
    );
});

test("parseReview validates classification, text length, and coordinate order", () => {
    const parsed = parseReview({
        latitude: 51.5,
        longitude: -0.12,
        classification: "red",
        description: "  Street lighting is out  ",
        areaLabel: "  High Street "
    });
    assert.deepEqual(parsed.value, {
        location: { type: "Point", coordinates: [-0.12, 51.5] },
        classification: "RED",
        radiusMeters: 1000,
        description: "Street lighting is out",
        areaLabel: "High Street"
    });
    assert.equal(parseReview({
        latitude: 0,
        longitude: 0,
        classification: "GREEN",
        radiusMeters: 250,
        description: "Clear path"
    }).value.radiusMeters, 250);
    assert.match(parseReview({
        latitude: 0,
        longitude: 0,
        classification: "GREEN",
        radiusMeters: 50000,
        description: "Concern"
    }).error, /Radius/);
    assert.match(parseReview({
        latitude: 91,
        longitude: 0,
        classification: "RED",
        description: "Concern"
    }).error, /latitude and longitude/);
    assert.match(parseReview({
        latitude: 0,
        longitude: 0,
        classification: "BLUE",
        description: "Concern"
    }).error, /Classification/);
    assert.match(parseReview({
        latitude: 0,
        longitude: 0,
        classification: "GREEN",
        description: "Concern",
        areaLabel: 12
    }).error, /Area label/);
});

test("parseReport and parseModeration reject invalid values", () => {
    assert.match(parseReport({ reason: " " }).error, /reason/);
    assert.deepEqual(parseReport({ reason: "  Spam  " }), { value: { reason: "Spam" } });
    assert.match(parseModeration({ status: "pending" }).error, /published or hidden/);
    assert.deepEqual(parseModeration({ status: "hidden", note: " duplicate " }), {
        value: { status: "hidden", note: "duplicate" }
    });
});
