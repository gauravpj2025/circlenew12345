const mongoose = require("mongoose");
const Pool = require("../models/Pool");

function createPoolChatError(message, code, status) {
    const error = new Error(message);
    error.code = code;
    error.status = status;
    return error;
}

function idString(value) {
    return value?.toString();
}

async function findActiveMemberPool(poolId, userId, PoolModel) {
    if (typeof poolId !== "string" || !mongoose.isValidObjectId(poolId)) {
        throw createPoolChatError("A valid emergency ID is required", "INVALID_EMERGENCY_ID", 400);
    }

    const pool = await PoolModel.findById(poolId).lean();
    if (!pool) {
        throw createPoolChatError("Emergency not found", "EMERGENCY_NOT_FOUND", 404);
    }
    if (pool.status !== "active") {
        throw createPoolChatError("This emergency has ended", "EMERGENCY_ENDED", 410);
    }
    if (!pool.members.some((memberId) => idString(memberId) === userId)) {
        throw createPoolChatError("You are not part of this emergency", "NOT_EMERGENCY_MEMBER", 403);
    }
    return pool;
}

async function joinEmergencyChat(
    { poolId, userId, socket },
    { PoolModel = Pool } = {}
) {
    await findActiveMemberPool(poolId, userId, PoolModel);
    await socket.join(poolId);

    try {
        await findActiveMemberPool(poolId, userId, PoolModel);
    } catch (error) {
        await socket.leave(poolId);
        throw error;
    }
}

async function leaveEmergencyChat(
    { poolId, userId, socket },
    { PoolModel = Pool } = {}
) {
    if (typeof poolId !== "string" || !mongoose.isValidObjectId(poolId)) {
        throw createPoolChatError("A valid emergency ID is required", "INVALID_EMERGENCY_ID", 400);
    }

    const pool = await PoolModel.findById(poolId).lean();
    if (!pool) {
        throw createPoolChatError("Emergency not found", "EMERGENCY_NOT_FOUND", 404);
    }
    if (!pool.members.some((memberId) => idString(memberId) === userId)) {
        throw createPoolChatError("You are not part of this emergency", "NOT_EMERGENCY_MEMBER", 403);
    }

    await socket.leave(poolId);
}

async function publishEmergencyEnded(io, pool, payload, eventName) {
    const poolId = idString(pool._id);
    const recipients = new Set((pool.members || []).map(idString).filter(Boolean));
    for (const invitation of pool.invitations || []) {
        if (invitation.status === "pending") {
            const userId = idString(invitation.user);
            if (userId) recipients.add(userId);
        }
    }

    const emitToEmergencyRooms = (name) => {
        let target = io.to(poolId);
        for (const userId of recipients) {
            target = target.to(userId);
        }
        target.emit(name, payload);
    };

    emitToEmergencyRooms(eventName);
    emitToEmergencyRooms("emergency-ended");
    emitToEmergencyRooms("pool-ended");

    if (poolId) {
        await io.in(poolId).socketsLeave(poolId);
    }
}

module.exports = {
    joinEmergencyChat,
    leaveEmergencyChat,
    publishEmergencyEnded
};
