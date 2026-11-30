const test = require("node:test");
const assert = require("node:assert/strict");
const {
    buildQualifyingZone,
    distanceMeters,
    getAggregatedZones
} = require("../services/zoneAggregation");

const center = [-122.4194, 37.7749];

function makeReview(index, classification = "RED", coordinates = center, radiusMeters = 1000) {
    return {
        _id: `review-${index}`,
        location: { type: "Point", coordinates },
        classification,
        radiusMeters,
        areaLabel: "Central area",
        description: `Reason ${index}`,
        contributor: {
            _id: `64b${index.toString(16).padStart(21, "0")}`,
            name: `Member ${index}`
        },
        createdAt: new Date(Date.UTC(2026, 0, index + 1))
    };
}

test("a single report creates a community zone with its chosen radius", () => {
    const report = makeReview(1, "RED", center, 250);
    const zone = buildQualifyingZone(report, [report]);

    assert.equal(zone.classification, "RED");
    assert.equal(zone.radiusMeters, 250);
    assert.equal(zone.contributorCount, 1);
    assert.equal(zone.reportCount, 1);
    assert.equal(zone.reports.length, 1);
    assert.equal(zone.status, "community-reported");
});

test("multiple reports from one contributor count as one contributor", () => {
    const reports = [makeReview(1), makeReview(2)];
    reports[1].contributor._id = reports[0].contributor._id;
    const zone = buildQualifyingZone(reports[0], reports);

    assert.equal(zone.contributorCount, 1);
    assert.equal(zone.reports.length, 1);
    assert.equal(zone.reportCount, 2);
});

test("distance uses meter-scale great-circle calculations", () => {
    const distance = distanceMeters([0, 0], [0.01, 0]);
    assert.ok(distance > 1100 && distance < 1120);
});

test("viewport aggregation returns each overlapping single-report circle with its radius", async () => {
    const anchors = [
        makeReview(1, "RED", center, 250),
        makeReview(2, "RED", [center[0] + 0.001, center[1]], 500),
        makeReview(3, "GREEN", center, 2000)
    ];
    const ZoneReviewModel = {
        find(filter) {
            const results = filter.$or ? anchors : anchors;
            const query = {
                select() { return this; },
                sort() { return this; },
                limit() { return this; },
                populate() { return this; },
                lean: async () => results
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

    assert.equal(zones.length, 3);
    assert.deepEqual(
        zones.map((zone) => [zone.classification, zone.radiusMeters]).sort(),
        [["GREEN", 2000], ["RED", 250], ["RED", 500]]
    );
    assert.ok(zones.every((zone) => zone.contributorCount >= 1));
    assert.ok(zones.some((zone) => zone.classification === "GREEN" && zone.reportCount === 1));
});
