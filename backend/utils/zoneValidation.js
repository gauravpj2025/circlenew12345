const classifications = new Set(["RED", "YELLOW", "GREEN"]);
const allowedRadii = new Set([100, 250, 500, 1000, 2000]);

function parseNumber(value) {
    if (typeof value !== "string" || value.trim() === "") return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
}

function parseViewport(query) {
    const west = parseNumber(query.west);
    const south = parseNumber(query.south);
    const east = parseNumber(query.east);
    const north = parseNumber(query.north);
    const requestedLimit = query.limit === undefined ? 75 : parseNumber(query.limit);

    if (
        west === null || south === null || east === null || north === null ||
        west < -180 || west > 180 || east < -180 || east > 180 ||
        south < -90 || south > 90 || north < -90 || north > 90 ||
        east <= west || north <= south
    ) {
        return { error: "A valid, non-wrapping map viewport is required" };
    }
    if (requestedLimit === null || !Number.isInteger(requestedLimit) || requestedLimit < 1 || requestedLimit > 100) {
        return { error: "Limit must be an integer between 1 and 100" };
    }

    return { value: { west, south, east, north, limit: requestedLimit } };
}

function parseReview(body) {
    const latitude = body?.latitude;
    const longitude = body?.longitude;
    const classification =
        typeof body?.classification === "string" ? body.classification.trim().toUpperCase() : "";
    const description = typeof body?.description === "string" ? body.description.trim() : "";
    const areaLabel = typeof body?.areaLabel === "string" ? body.areaLabel.trim() : "";
    const radiusMeters = body?.radiusMeters === undefined ? 1000 : body.radiusMeters;

    if (body?.areaLabel !== undefined && typeof body.areaLabel !== "string") {
        return { error: "Area label must be text" };
    }
    if (
        typeof latitude !== "number" || !Number.isFinite(latitude) ||
        latitude < -90 || latitude > 90 ||
        typeof longitude !== "number" || !Number.isFinite(longitude) ||
        longitude < -180 || longitude > 180
    ) {
        return { error: "Valid latitude and longitude are required" };
    }
    if (!classifications.has(classification)) {
        return { error: "Classification must be RED, YELLOW, or GREEN" };
    }
    if (!allowedRadii.has(radiusMeters)) {
        return { error: "Radius must be one of 100, 250, 500, 1000, or 2000 meters" };
    }
    if (!description || description.length > 1000) {
        return { error: "Description is required and must be 1000 characters or fewer" };
    }
    if (areaLabel.length > 120) {
        return { error: "Area label must be 120 characters or fewer" };
    }

    return {
        value: {
            location: { type: "Point", coordinates: [longitude, latitude] },
            classification,
            radiusMeters,
            description,
            areaLabel
        }
    };
}

function parseReport(body) {
    const reason = typeof body?.reason === "string" ? body.reason.trim() : "";
    if (!reason || reason.length > 500) {
        return { error: "A report reason of 1 to 500 characters is required" };
    }
    return { value: { reason } };
}

function parseModeration(body) {
    const status = body?.status;
    const note = typeof body?.note === "string" ? body.note.trim() : "";
    if (!["published", "hidden"].includes(status)) {
        return { error: "Status must be published or hidden" };
    }
    if (body?.note !== undefined && typeof body.note !== "string") {
        return { error: "Moderation note must be text" };
    }
    if (note.length > 500) {
        return { error: "Moderation note must be 500 characters or fewer" };
    }
    return { value: { status, note } };
}

module.exports = { parseModeration, parseReport, parseReview, parseViewport };
