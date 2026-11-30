const test = require("node:test");
const assert = require("node:assert/strict");
const {
    buildQualifyingZone,
    distanceMeters,
    getAggregatedZones,
    removeDuplicateZones
} = require("../services/zoneAggregation");

const center = [-122.4194, 37.7749];

function makeReview(index, classification = "RED") {
    return {
        _id: `review-${index}`,
        location: { type: "Point", coordinates: center },
        classification,
        areaLabel: "Central area",
        description: `Reason ${index}`,
        contributor: {
            _id: `64b${index.toString(16).padStart(21, "0")}`,
            name: `Member ${index}`
        },
        createdAt: new Date(Date.UTC(2026, 0, index + 1))
    };
}

test("a zone requires 100 distinct contributors and returns their reasons", () => {
    const anchor = makeReview(0);
    const ninetyNineReports = Array.from({ length: 99 }, (_, index) => makeReview(index));
    const hundredReports = Array.from({ length: 100 }, (_, index) => makeReview(index));

    assert.equal(buildQualifyingZone(anchor, ninetyNineReports), null);

    const zone = buildQualifyingZone(anchor, hundredReports);
    assert.equal(zone.classification, "RED");
    assert.equal(zone.radiusMeters, 1000);
    assert.equal(zone.contributorCount, 100);
    assert.equal(zone.reports.length, 100);
    assert.equal(zone.reports[0].description, "Reason 0");
    assert.equal(zone.status, "community-reported");
});

test("multiple reports from one contributor count once", () => {
    const reports = Array.from({ length: 99 }, (_, index) => makeReview(index));
    reports.push(makeReview(0));

    assert.equal(buildQualifyingZone(makeReview(1), reports), null);
});

test("overlapping same-colour circles collapse to the strongest zone but other colours remain visible", () => {
    const makeZone = (classification, longitude, contributorCount) => ({
        classification,
        center: { longitude, latitude: center[1] },
        contributorCount,
        reports: [{ createdAt: new Date("2026-01-01T00:00:00.000Z") }]
    });
    const zones = removeDuplicateZones([
        makeZone("RED", center[0], 100),
        makeZone("RED", center[0] + 0.005, 125),
        makeZone("GREEN", center[0], 100)
    ]);

    assert.equal(zones.length, 2);
    assert.deepEqual(
        zones.map((zone) => [zone.classification, zone.contributorCount]).sort(),
        [["GREEN", 100], ["RED", 125]]
    );
});

test("distance uses meter-scale great-circle calculations", () => {
    const distance = distanceMeters([0, 0], [0.01, 0]);
    assert.ok(distance > 1100 && distance < 1120);
});

test("viewport aggregation returns separate qualifying circles for conflicting classifications", async () => {
    const anchors = [makeReview(0, "RED"), makeReview(1, "GREEN")];
    const reports = [
        ...Array.from({ length: 100 }, (_, index) => makeReview(index, "RED")),
        ...Array.from({ length: 100 }, (_, index) => makeReview(index + 100, "GREEN"))
    ];
    const ZoneReviewModel = {
        find(filter) {
            const results = filter.$or ? reports : anchors;
            let limit = results.length;
            const query = {
                select() { return this; },
                sort() { return this; },
                limit(value) {
                    limit = value;
                    return this;
                },
                populate() { return this; },
                lean: async () => results.slice(0, limit)
            };
            return query;
        }
    };

    const zones = await getAggregatedZones(
        {
            bounds: { west: -123, south: 37, east: -122, north: 38 },
            limit: 100
        },
        { ZoneReviewModel }
    );

    assert.deepEqual(
        zones.map((zone) => zone.classification).sort(),
        ["GREEN", "RED"]
    );
    assert.ok(zones.every((zone) => zone.contributorCount === 100));
});
