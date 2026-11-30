
const express = require("express");

const User = require("../models/User");
const auth = require("../middleware/auth");

const router = express.Router();

// UPDATE USER LOCATION
router.put("/location", auth, async (req, res) => {
    try {
        const { latitude, longitude } = req.body;

        // Validate coordinates
        if (
            typeof latitude !== "number" ||
            typeof longitude !== "number" ||
            latitude < -90 ||
            latitude > 90 ||
            longitude < -180 ||
            longitude > 180
        ) {
            return res.status(400).json({
                message: "Valid latitude and longitude are required"
            });
        }

        // Update user's location
        await User.findByIdAndUpdate(req.user.id, {
            location: {
                type: "Point",
                coordinates: [longitude, latitude]
            },
            lastLocationUpdate: new Date()
        });

        res.json({
            message: "Location updated successfully"
        });

    } catch (error) {
        res.status(500).json({
            message: "Location update failed"
        });
    }
});


// SEND SOS
router.post("/send", auth, async (req, res) => {
    try {
        const { latitude, longitude } = req.body;

        // Validate coordinates
        if (
            typeof latitude !== "number" ||
            typeof longitude !== "number" ||
            latitude < -90 ||
            latitude > 90 ||
            longitude < -180 ||
            longitude > 180
        ) {
            return res.status(400).json({
                message: "Valid latitude and longitude are required"
            });
        }

        // Update sender's location
        await User.findByIdAndUpdate(req.user.id, {
            location: {
                type: "Point",
                coordinates: [longitude, latitude]
            },
            lastLocationUpdate: new Date()
        });

        // Location must be updated within the last 5 minutes
        const recentTime = new Date(Date.now() - 5 * 60 * 1000);

        // Find nearby users within 3 km
        const nearbyUsers = await User.find({
            _id: { $ne: req.user.id },

            availableForSOS: true,

            lastLocationUpdate: {
                $gte: recentTime
            },

            location: {
                $near: {
                    $geometry: {
                        type: "Point",
                        coordinates: [longitude, latitude]
                    },
                    $maxDistance: 3000
                }
            }

        }).select("_id name");

       const io = req.app.get("io");

nearbyUsers.forEach((user) => {
    io.to(user._id.toString()).emit("receive-sos", {
        message: "Emergency! Someone nearby needs help.",
        senderId: req.user.id,
        senderLocation: {
            latitude: latitude,
            longitude: longitude
        },
        time: new Date()
    });
});

res.json({
    message: "SOS sent successfully",
    nearbyUsersCount: nearbyUsers.length,
    nearbyUsers
});

    } catch (error) {
        res.status(500).json({
            message: "SOS request failed"
        });
    }
});

module.exports = router;
