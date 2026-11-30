const express = require("express");
const mongoose = require("mongoose");
const ZoneReview = require("../models/ZoneReview");
const auth = require("../middleware/auth");
const requireModerator = require("../middleware/requireModerator");
const { parseModeration, parseReport, parseReview, parseViewport } = require("../utils/zoneValidation");
const { getAggregatedZones } = require("../services/zoneAggregation");

const router = express.Router();
const populateReview = (query) =>
    query
        .populate("contributor", "_id name")
        .populate("moderatedBy", "_id name");

router.get("/reviews", auth, async (req, res) => {
    const viewport = parseViewport(req.query);
    if (viewport.error) return res.status(400).json({ message: viewport.error });

    try {
        const { west, south, east, north, limit } = viewport.value;
        const [reviews, zones] = await Promise.all([
            ZoneReview.find({
                moderationStatus: "published",
                location: {
                    $geoWithin: {
                        $box: [[west, south], [east, north]]
                    }
                }
            })
                .select("_id location areaLabel classification radiusMeters description contributor createdAt")
                .populate("contributor", "_id name")
                .sort({ createdAt: -1 })
                .limit(limit)
                .lean(),
            getAggregatedZones({
                bounds: { west, south, east, north },
                limit
            })
        ]);

        return res.json({
            reviews,
            zones,
            capabilities: {
                radiusZones: true,
                singleReportZones: true
            }
        });
    } catch (error) {
        console.error("Zone review query error:", error);
        return res.status(500).json({ message: "Could not load zone reviews" });
    }
});

router.post("/reviews", auth, async (req, res) => {
    const parsed = parseReview(req.body);
    if (parsed.error) return res.status(400).json({ message: parsed.error });

    try {
        const review = await ZoneReview.create({
            ...parsed.value,
            contributor: req.user.id
        });
        await review.populate("contributor", "_id name");
        return res.status(201).json({ message: "Community report submitted", review });
    } catch (error) {
        console.error("Zone review submission error:", error);
        return res.status(500).json({ message: "Could not submit zone review" });
    }
});

router.post("/reviews/:reviewId/reports", auth, async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.reviewId)) {
        return res.status(404).json({ message: "Zone review not found" });
    }
    const parsed = parseReport(req.body);
    if (parsed.error) return res.status(400).json({ message: parsed.error });

    try {
        const review = await ZoneReview.findOne({
            _id: req.params.reviewId,
            moderationStatus: "published"
        }).select("contributor");
        if (!review) return res.status(404).json({ message: "Zone review not found" });
        if (review.contributor.toString() === req.user.id) {
            return res.status(400).json({ message: "You cannot report your own review" });
        }

        const result = await ZoneReview.updateOne(
            {
                _id: review._id,
                moderationStatus: "published",
                "reports.reporter": { $ne: req.user.id }
            },
            { $push: { reports: { reporter: req.user.id, reason: parsed.value.reason } } }
        );
        if (result.modifiedCount === 0) {
            return res.status(409).json({ message: "You have already reported this review" });
        }
        return res.status(201).json({ message: "Report submitted for moderator review" });
    } catch (error) {
        console.error("Zone review report error:", error);
        return res.status(500).json({ message: "Could not report zone review" });
    }
});

router.get("/moderation/reports", auth, requireModerator, async (_req, res) => {
    try {
        const reviews = await populateReview(
            ZoneReview.find({
                moderationStatus: "published",
                "reports.0": { $exists: true }
            }).sort({ "reports.createdAt": 1 })
        ).populate("reports.reporter", "_id name");

        return res.json({ reviews });
    } catch (error) {
        console.error("Zone moderation queue error:", error);
        return res.status(500).json({ message: "Could not load moderation queue" });
    }
});

router.patch("/reviews/:reviewId/moderation", auth, requireModerator, async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.reviewId)) {
        return res.status(404).json({ message: "Zone review not found" });
    }
    const parsed = parseModeration(req.body);
    if (parsed.error) return res.status(400).json({ message: parsed.error });

    try {
        const review = await ZoneReview.findByIdAndUpdate(
            req.params.reviewId,
            {
                $set: {
                    moderationStatus: parsed.value.status,
                    moderationNote: parsed.value.note,
                    moderatedBy: req.user.id,
                    moderatedAt: new Date()
                }
            },
            { new: true, runValidators: true }
        );
        if (!review) return res.status(404).json({ message: "Zone review not found" });
        await review.populate("contributor", "_id name");
        await review.populate("moderatedBy", "_id name");
        return res.json({ message: "Zone review moderation updated", review });
    } catch (error) {
        console.error("Zone review moderation error:", error);
        return res.status(500).json({ message: "Could not update zone review moderation" });
    }
});

module.exports = router;
