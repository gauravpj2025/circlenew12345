const mongoose = require("mongoose");
const Message = require("../models/Message");
const Pool = require("../models/Pool");

function createMessageError(message, code, status) {
    const error = new Error(message);
    error.code = code;
    error.status = status;
    return error;
}

async function savePoolMessage(
    { poolId, text, clientTempId, userId },
    { MessageModel = Message, PoolModel = Pool } = {}
) {
    const normalizedText = typeof text === "string" ? text.trim() : "";
    const normalizedClientTempId =
        typeof clientTempId === "string" ? clientTempId.trim() : "";

    if (
        typeof poolId !== "string" ||
        !mongoose.isValidObjectId(poolId) ||
        !normalizedText ||
        normalizedText.length > 2000 ||
        !normalizedClientTempId ||
        normalizedClientTempId.length > 128
    ) {
        throw createMessageError("Invalid message", "INVALID_MESSAGE", 400);
    }

    const pool = await PoolModel.findById(poolId).lean();
    if (!pool || pool.status !== "active") {
        throw createMessageError("Pool not found or no longer active", "POOL_INACTIVE", 404);
    }

    const isMember = pool.members.some((memberId) => memberId.toString() === userId);
    if (!isMember) {
        throw createMessageError("You are not a member of this pool", "NOT_POOL_MEMBER", 403);
    }

    const identity = {
        poolId,
        senderId: userId,
        clientTempId: normalizedClientTempId
    };

    let message = await MessageModel.findOne(identity);
    let created = false;

    if (message) {
        if (message.text !== normalizedText) {
            throw createMessageError(
                "Message ID was already used for different content",
                "MESSAGE_ID_CONFLICT",
                409
            );
        }
    } else {
        try {
            message = await MessageModel.create({
                ...identity,
                text: normalizedText
            });
            created = true;
        } catch (error) {
            if (error.code !== 11000) throw error;

            message = await MessageModel.findOne(identity);
            if (!message) throw error;
            if (message.text !== normalizedText) {
                throw createMessageError(
                    "Message ID was already used for different content",
                    "MESSAGE_ID_CONFLICT",
                    409
                );
            }
        }
    }

    await message.populate("senderId", "name");
    return { message: message.toObject(), created };
}

module.exports = { savePoolMessage };
