
const express = require("express");

const User = require("../models/User");
const Pool = require("../models/Pool");
const auth = require("../middleware/auth");

const router = express.Router();

// UPDATE USER LOCATION
router.put("/location", auth, async (req, res) => {
    try {
        const { latitude, longitude } = req.body;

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

        await User.findByIdAndUpdate(req.user.id, {
            location: {
                type: "Point",
                coordinates: [longitude, latitude]
            },
            lastLocationUpdate: new Date()
        });

        const recentTime = new Date(Date.now() - 5 * 60 * 1000);
        const nearbyUsers = await User.find({
            _id: { $ne: req.user.id },
            availableForSOS: true,
            lastLocationUpdate: { $gte: recentTime },
            location: {
                $near: {
                    $geometry: {
                        type: "Point",
                        coordinates: [longitude, latitude]
                    },
                    $maxDistance: 3000
                }
            }
        }).select("_id");

        res.json({
            message: "Location updated successfully",
            nearbyUsersCount: nearbyUsers.length
        });

    } catch (error) {
        console.error(error);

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

        // Prevent duplicate active SOS pools from the same creator
        const existingPool = await Pool.findOne({
            creator: req.user.id,
            status: "active"
        });

        if (existingPool) {
            return res.status(409).json({
                message: "You already have an active SOS emergency",
                poolId: existingPool._id
            });
        }

        // Update sender's location and get sender name
        const sender = await User.findByIdAndUpdate(
            req.user.id,
            {
                location: {
                    type: "Point",
                    coordinates: [longitude, latitude]
                },
                lastLocationUpdate: new Date()
            },
            { new: true }
        ).select("_id name");

        // Location must be updated within the last 5 minutes
        const recentTime = new Date(Date.now() - 5 * 60 * 1000);

        const nearbyBase = {
            _id: { $ne: req.user.id },
            availableForSOS: true,
            lastLocationUpdate: { $gte: recentTime }
        };

        // 3 km — users who get invited into the pool
        const inviteUsers = await User.find({
            ...nearbyBase,
            location: {
                $near: {
                    $geometry: { type: "Point", coordinates: [longitude, latitude] },
                    $maxDistance: 3000
                }
            }
        }).select("_id name");

        // 5 km — wider set for map dots (superset of inviteUsers)
        const nearbyUsers = await User.find({
            ...nearbyBase,
            location: {
                $near: {
                    $geometry: { type: "Point", coordinates: [longitude, latitude] },
                    $maxDistance: 5000
                }
            }
        // Include location so the creator can render nearby-user dots on the map
        }).select("_id name location lastLocationUpdate");

        // Get Socket.IO instance
        const io = req.app.get("io");

        // CREATE NEW POOL — only invite users within 3 km
        const pool = await Pool.create({
            creator: req.user.id,

            members: [req.user.id],

            invitations: inviteUsers.map((user) => ({
                user: user._id,
                status: "pending"
            })),

            sosLocation: {
                latitude,
                longitude
            },

            status: "active"
        });
// Automatically join sender to the pool room
io.in(req.user.id.toString()).socketsJoin(
    pool._id.toString()
);


        // SEND EVENTS TO NEARBY USERS (invite radius = 3 km)
        inviteUsers.forEach((user) => {

            // Existing SOS notification
            io.to(user._id.toString()).emit("receive-sos", {
                message: "Emergency! Someone nearby needs help.",
                senderId: req.user.id,
                senderName: sender?.name || "Someone",
                poolId: pool._id,
                senderLocation: {
                    latitude,
                    longitude
                },
                time: new Date()
            });

            // New pool invitation
            io.to(user._id.toString()).emit("pool-invitation", {
                poolId: pool._id,
                senderId: req.user.id,
                senderName: sender?.name || "Someone",
                message: "Someone nearby needs help. Join their emergency pool.",
                senderLocation: {
                    latitude,
                    longitude
                }
            });

        });

        res.json({
            message: "SOS sent and pool created successfully",
            poolId: pool._id,
            nearbyUsersCount: nearbyUsers.length,
            // Return nearby users with flattened lat/lng so the frontend can
            // render them as map dots.  location.coordinates = [lng, lat].
            nearbyUsers: nearbyUsers.map((u) => ({
                _id: u._id,
                name: u.name,
                latitude: u.location?.coordinates?.[1] ?? null,
                longitude: u.location?.coordinates?.[0] ?? null
            }))
        });

    } catch (error) {
        console.error("SOS error:", error);

        res.status(500).json({
            message: "SOS request failed"
        });
    }
});

module.exports = router;
