const express = require("express");
const auth = require("../middleware/auth");
const { getNearbyEmergencyServices } = require("../services/emergencyServicesService");

const router = express.Router();

router.get("/", auth, async (req, res) => {
    try {
        const { services, warnings } = await getNearbyEmergencyServices({
            latitude: req.query.latitude,
            longitude: req.query.longitude,
            radiusMeters: req.query.radiusMeters
        });
        return res.json({
            source: "Google Maps via ScrapingDog",
            radiusMeters: Number(req.query.radiusMeters || 15000),
            warnings,
            services
        });
    } catch (error) {
        const status = Number.isInteger(error.status) ? error.status : 502;
        const code = error.code || "EMERGENCY_SERVICES_UNAVAILABLE";
        console.error("Nearby emergency services request failed:", { code });
        return res.status(status).json({
            code,
            message: error.status ? error.message : "Could not load nearby emergency services"
        });
    }
});

module.exports = router;
