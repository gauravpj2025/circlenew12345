const mongoose = require("mongoose");

const userSchema = new mongoose.Schema({
    name: {
        type: String,
        required: true,
        trim: true
    },

    email: {
        type: String,
        required: true,
        unique: true,
        lowercase: true,
        trim: true
    },

    password: {
        type: String,
        required: true
    },

    location: {
        type: {
            type: String,
            enum: ["Point"]
        },
        coordinates: {
            type: [Number]
        }
    },

    lastLocationUpdate: {
        type: Date
    },

    availableForSOS: {
        type: Boolean,
        default: true
    },

    role: {
        type: String,
        enum: ["member", "moderator"],
        default: "member",
        required: true
    }

}, { timestamps: true });

// Geospatial index for nearby-user searches
userSchema.index({ location: "2dsphere" });

const User = mongoose.model("User", userSchema);

module.exports = User;