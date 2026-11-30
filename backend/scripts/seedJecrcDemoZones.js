const path = require("node:path");
const dotenv = require("dotenv");
const mongoose = require("mongoose");
const ZoneReview = require("../models/ZoneReview");
const User = require("../models/User");

dotenv.config({ path: path.resolve(__dirname, "../.env") });

const DEMO_PREFIX = "DEMO ONLY: JECRC Jagatpura";
const CENTER = { latitude: 26.7759239, longitude: 75.8745011 };
const samples = [
    { east: 0, north: 0, classification: "YELLOW", radiusMeters: 100 },
    { east: 260, north: 40, classification: "GREEN", radiusMeters: 250 },
    { east: -240, north: 100, classification: "YELLOW", radiusMeters: 250 },
    { east: 80, north: 310, classification: "RED", radiusMeters: 100 },
    { east: -110, north: -300, classification: "GREEN", radiusMeters: 250 },
    { east: 390, north: -210, classification: "YELLOW", radiusMeters: 500 },
    { east: -380, north: 340, classification: "RED", radiusMeters: 250 },
    { east: 480, north: 390, classification: "GREEN", radiusMeters: 500 }
];

async function seed() {
    if (!process.argv.includes("--confirm-write")) {
        throw new Error("Pass --confirm-write to add persistent JECRC demo reports.");
    }
    if (!process.env.MONGODB_URI) {
        throw new Error("MONGODB_URI is required (read from backend/.env or the environment).");
    }
    if (!mongoose.isValidObjectId(process.env.DEMO_CONTRIBUTOR_ID)) {
        throw new Error("Set DEMO_CONTRIBUTOR_ID to an existing account's MongoDB ID.");
    }

    await mongoose.connect(process.env.MONGODB_URI);
    const contributor = await User.exists({ _id: process.env.DEMO_CONTRIBUTOR_ID });
    if (!contributor) throw new Error("DEMO_CONTRIBUTOR_ID does not match an existing account.");

    const descriptions = samples.map((_, index) =>
        `${DEMO_PREFIX} — sample ${index + 1} of ${samples.length}. Fictional map-preview data, not a real safety observation.`
    );
    const existing = await ZoneReview.countDocuments({
        description: { $in: descriptions }
    });
    if (existing === descriptions.length) {
        console.log("The JECRC demo dataset already exists; no reports were added.");
        return;
    }
    if (existing > 0) {
        throw new Error(`Found ${existing} of ${descriptions.length} demo records; refusing a partial duplicate seed.`);
    }

    const latitudeScale = 111320;
    const longitudeScale = latitudeScale * Math.cos(CENTER.latitude * Math.PI / 180);
    const documents = samples.map((sample, index) => ({
        location: {
            type: "Point",
            coordinates: [
                CENTER.longitude + sample.east / longitudeScale,
                CENTER.latitude + sample.north / latitudeScale
            ]
        },
        classification: sample.classification,
        radiusMeters: sample.radiusMeters,
        areaLabel: `JECRC demo map preview ${index + 1}`,
        description: descriptions[index],
        contributor: process.env.DEMO_CONTRIBUTOR_ID,
        moderationStatus: "published"
    }));

    await ZoneReview.insertMany(documents, { ordered: true });
    console.log(`Added ${documents.length} clearly labeled demo reports near JECRC University, Jagatpura.`);
}

seed()
    .catch((error) => {
        console.error("Could not seed JECRC demo reports:", error.message);
        process.exitCode = 1;
    })
    .finally(async () => {
        if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
    });
