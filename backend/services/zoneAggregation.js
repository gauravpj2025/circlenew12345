const ZoneReview = require("../models/ZoneReview");

const DEFAULT_RADIUS_METERS = 1000;
const MAX_RADIUS_METERS = 2000;
const EARTH_RADIUS_METERS = 6371008.8;

function coordinatesOf(review) {
    const coordinates = review.location?.coordinates;
    return Array.isArray(coordinates) && coordinates.length === 2 ? coordinates : null;
}

function radiusOf(review) {
    return Number.isFinite(review.radiusMeters)
        ? review.radiusMeters
        : DEFAULT_RADIUS_METERS;
}

function contributorIdOf(review) {
    const contributor = review.contributor;
    return (typeof contributor === "object" ? contributor?._id : contributor)?.toString();
}

function distanceMeters(first, second) {
    const radians = (degrees) => degrees * Math.PI / 180;
    const latitudeDelta = radians(second[1] - first[1]);
    const longitudeDelta = radians(second[0] - first[0]);
    const firstLatitude = radians(first[1]);
    const secondLatitude = radians(second[1]);
    const haversine =
        Math.sin(latitudeDelta / 2) ** 2 +
        Math.cos(firstLatitude) * Math.cos(secondLatitude) *
        Math.sin(longitudeDelta / 2) ** 2;
    return 2 * EARTH_RADIUS_METERS * Math.asin(Math.sqrt(haversine));
}

function expandViewport(bounds) {
    const latitudePadding = MAX_RADIUS_METERS / 111320;
    const highestLatitude = Math.max(Math.abs(bounds.south), Math.abs(bounds.north));
    const longitudePadding = highestLatitude >= 89.9
        ? 180
        : MAX_RADIUS_METERS / (111320 * Math.cos(highestLatitude * Math.PI / 180));

    return {
        west: Math.max(-180, bounds.west - longitudePadding),
        south: Math.max(-90, bounds.south - latitudePadding),
        east: Math.min(180, bounds.east + longitudePadding),
        north: Math.min(90, bounds.north + latitudePadding)
    };
}

function circleIntersectsViewport(center, radiusMeters, bounds) {
    const nearestLongitude = Math.max(bounds.west, Math.min(bounds.east, center[0]));
    const nearestLatitude = Math.max(bounds.south, Math.min(bounds.north, center[1]));
    return distanceMeters(center, [nearestLongitude, nearestLatitude]) <= radiusMeters;
}

function buildQualifyingZone(anchor, nearbyReviews) {
    const center = coordinatesOf(anchor);
    if (!center) return null;

    const latestReviewByContributor = new Map();
    for (const review of nearbyReviews) {
        const contributorId = contributorIdOf(review);
        const key = contributorId || review._id?.toString();
        if (key && !latestReviewByContributor.has(key)) {
            latestReviewByContributor.set(key, review);
        }
    }

    const reports = [...latestReviewByContributor.values()].map((review) => ({
        _id: review._id,
        areaLabel: review.areaLabel,
        description: review.description,
        contributor: review.contributor,
        createdAt: review.createdAt
    }));

    return {
        _id: anchor._id,
        classification: anchor.classification,
        status: "community-reported",
        center: { longitude: center[0], latitude: center[1] },
        radiusMeters: radiusOf(anchor),
        contributorCount: latestReviewByContributor.size,
        reportCount: nearbyReviews.length,
        reports
    };
}

async function getAggregatedZones(
    { bounds, limit },
    { ZoneReviewModel = ZoneReview } = {}
) {
    const candidateBounds = expandViewport(bounds);
    const anchors = await ZoneReviewModel.find({
        moderationStatus: "published",
        location: {
            $geoWithin: {
                $box: [
                    [candidateBounds.west, candidateBounds.south],
                    [candidateBounds.east, candidateBounds.north]
                ]
            }
        }
    })
        .select("_id location classification radiusMeters createdAt")
        .sort({ createdAt: -1 })
        .limit(limit)
        .lean();

    const uniqueAnchors = new Map();
    for (const anchor of anchors) {
        const coordinates = coordinatesOf(anchor);
        if (!coordinates) continue;
        const key = `${anchor.classification}:${coordinates[0]}:${coordinates[1]}`;
        if (!uniqueAnchors.has(key)) uniqueAnchors.set(key, anchor);
    }
    const candidates = [...uniqueAnchors.values()];
    if (candidates.length === 0) return [];

    const nearbyReviews = await ZoneReviewModel.find({
        moderationStatus: "published",
        $or: candidates.map((anchor) => {
            const [longitude, latitude] = coordinatesOf(anchor);
            return {
                classification: anchor.classification,
                location: {
                    $geoWithin: {
                        $centerSphere: [
                            [longitude, latitude],
                            radiusOf(anchor) / EARTH_RADIUS_METERS
                        ]
                    }
                }
            };
        })
    })
        .select("_id areaLabel classification radiusMeters description contributor createdAt location")
        .populate("contributor", "_id name")
        .sort({ createdAt: -1 })
        .lean();

    return candidates
        .map((anchor) => {
            const center = coordinatesOf(anchor);
            const reportsInZone = nearbyReviews.filter((review) => {
                const coordinates = coordinatesOf(review);
                return review.classification === anchor.classification &&
                    coordinates &&
                    distanceMeters(center, coordinates) <= radiusOf(anchor);
            });
            return buildQualifyingZone(anchor, reportsInZone);
        })
        .filter(Boolean)
        .filter((zone) =>
            circleIntersectsViewport(
                [zone.center.longitude, zone.center.latitude],
                zone.radiusMeters,
                bounds
            )
        );
}

module.exports = {
    buildQualifyingZone,
    distanceMeters,
    getAggregatedZones
};
