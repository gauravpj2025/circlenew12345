
const mongoose = require("mongoose");

const poolSchema = new mongoose.Schema(
    {
        creator: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },

        members: [
            {
                type: mongoose.Schema.Types.ObjectId,
                ref: "User"
            }
        ],

        invitations: [
            {
                user: {
                    type: mongoose.Schema.Types.ObjectId,
                    ref: "User",
                    required: true
                },

                status: {
                    type: String,
                    enum: ["pending", "accepted", "rejected"],
                    default: "pending"
                }
            }
        ],

        sosLocation: {
            latitude: { type: Number },
            longitude: { type: Number }
        },

        status: {
            type: String,
            enum: ["active", "resolved", "cancelled", "closed"],
            default: "active"
        },

        endedAt: {
            type: Date
        }
    },
    { timestamps: true }
);

const Pool = mongoose.model("Pool", poolSchema);

module.exports = Pool;
