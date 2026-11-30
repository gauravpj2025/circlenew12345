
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

        clientTempId: {
            type: String,
            trim: true,
            maxlength: 128
        },

        text: {
            type: String,
            required: true,
            trim: true
        }
    },
    { timestamps: true }
);

messageSchema.index(
    { poolId: 1, senderId: 1, clientTempId: 1 },
    {
        unique: true,
        partialFilterExpression: { clientTempId: { $type: "string" } }
    }
);

const Message = mongoose.model("Message", messageSchema);

module.exports = Message;
