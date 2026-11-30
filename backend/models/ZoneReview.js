const mongoose = require("mongoose");

const zoneReviewSchema = new mongoose.Schema(
    {
        location: {
            type: {
                type: String,
                enum: ["Point"],
                required: true
            },
            coordinates: {
                type: [Number],
                required: true,
                validate: {
                    validator(value) {
                        return Array.isArray(value) &&
                            value.length === 2 &&
                            Number.isFinite(value[0]) &&
                            Number.isFinite(value[1]) &&
                            value[0] >= -180 && value[0] <= 180 &&
                            value[1] >= -90 && value[1] <= 90;
                    },
                    message: "Coordinates must be a valid [longitude, latitude] pair"
                }
            }
        },
        areaLabel: {
            type: String,
            trim: true,
            maxlength: 120,
            default: ""
        },
        classification: {
            type: String,
            enum: ["RED", "YELLOW", "GREEN"],
            required: true
        },
        radiusMeters: {
            type: Number,
            min: 100,
            max: 2000,
            default: 1000,
            required: true
        },
        description: {
            type: String,
            required: true,
            trim: true,
            minlength: 1,
            maxlength: 1000
        },
        contributor: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },
        moderationStatus: {
            type: String,
            enum: ["published", "hidden"],
            default: "published",
            required: true
        },
        moderationNote: {
            type: String,
            trim: true,
            maxlength: 500,
            default: ""
        },
        moderatedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User"
        },
        moderatedAt: {
            type: Date
        },
        reports: [
            {
                reporter: {
                    type: mongoose.Schema.Types.ObjectId,
                    ref: "User",
                    required: true
                },
                reason: {
                    type: String,
                    required: true,
                    trim: true,
                    maxlength: 500
                },
                createdAt: {
                    type: Date,
                    default: Date.now
                }
            }
        ]
    },
    { timestamps: true }
);

zoneReviewSchema.index({ location: "2dsphere", moderationStatus: 1, createdAt: -1 });

module.exports = mongoose.model("ZoneReview", zoneReviewSchema);
