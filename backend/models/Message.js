
const mongoose = require("mongoose");

const messageSchema = new mongoose.Schema(
    {
        poolId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Pool",
            required: true
        },

        senderId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },

        text: {
            type: String,
            required: true,
            trim: true
        }
    },
    { timestamps: true }
);

const Message = mongoose.model("Message", messageSchema);

module.exports = Message;
