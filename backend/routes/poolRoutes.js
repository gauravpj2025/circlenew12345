const express = require("express");
const Message = require("../models/Message");
const Pool = require("../models/Pool");
const User = require("../models/User");
const auth = require("../middleware/auth");
const { publishEmergencyEnded } = require("../services/poolChatService");

const router = express.Router();

// ── helpers ──────────────────────────────────────────────────────────────────

function idStr(v) { return v?.toString(); }

const populatePool = (query) =>
    query
        .populate("creator", "_id name location lastLocationUpdate")
        .populate("members", "_id name location lastLocationUpdate")
        .populate("invitations.user", "_id name location lastLocationUpdate");

function mapLocation(user) {
    const coordinates = user?.location?.coordinates;
    if (!Array.isArray(coordinates) || coordinates.length !== 2) {
        return { latitude: null, longitude: null };
    }
    return { latitude: coordinates[1], longitude: coordinates[0] };
}

function invitedPoolMap(pool, currentUserId) {
    const creatorId = idStr(pool.creator?._id);
    const members = (pool.members || []).map((member) => {
        const { latitude, longitude } = mapLocation(member);
        const id = idStr(member._id);
        const creatorFallback = id === creatorId ? pool.sosLocation : null;
        return {
            id,
            name: member.name,
            latitude: latitude ?? creatorFallback?.latitude ?? null,
            longitude: longitude ?? creatorFallback?.longitude ?? null,
            isCreator: id === creatorId,
            isSelf: id === currentUserId,
            isRinging: false
        };
    });

    if (!members.some((member) => member.isCreator) && pool.sosLocation) {
        members.unshift({
            id: creatorId,
            name: pool.creator?.name || "SOS sender",
            latitude: pool.sosLocation.latitude,
            longitude: pool.sosLocation.longitude,
            isCreator: true,
            isSelf: creatorId === currentUserId,
            isRinging: false
        });
    }

    const ringingPhones = (pool.invitations || [])
        .filter((invitation) => invitation.status === "pending")
        .map((invitation) => {
            const person = invitation.user;
            const { latitude, longitude } = mapLocation(person);
            return {
                id: idStr(person?._id),
                name: person?.name || "Nearby helper",
                latitude,
                longitude,
                isCreator: false,
                isSelf: idStr(person?._id) === currentUserId,
                isRinging: true
            };
        })
        .filter((person) => person.id);

    return {
        members: [
            ...members,
            ...ringingPhones.filter((person) => person.isSelf)
        ],
        ringingPhones: ringingPhones.filter((person) => !person.isSelf)
    };
}

async function handlePoolEnd(req, res, newStatus, eventName, successMessage) {
    try {
        const { poolId } = req.params;
        const pool = await Pool.findById(poolId);

        if (!pool) return res.status(404).json({ message: "Emergency pool not found" });

        if (idStr(pool.creator) !== req.user.id) {
            return res.status(403).json({ message: "Only the SOS creator can perform this action" });
        }

        if (pool.status !== "active") {
            return res.status(400).json({ message: `Pool is already ${pool.status}` });
        }

        pool.status = newStatus;
        pool.endedAt = new Date();
        await pool.save();

        const io = req.app.get("io");
        if (io) {
            const payload = {
                poolId: idStr(pool._id),
                status: newStatus,
                endedAt: pool.endedAt,
                message: successMessage
            };

            await publishEmergencyEnded(io, pool, payload, eventName);
        }

        res.json({ message: successMessage, poolId: pool._id, status: newStatus });
    } catch (error) {
        console.error(`Emergency ${newStatus} error:`, error);
        res.status(500).json({ message: `Failed to ${newStatus} emergency` });
    }
}

// ── routes ────────────────────────────────────────────────────────────────────

/**
 * GET /api/pools/active
 * Returns:
 *   activePool  – pool where the user is a MEMBER (null if none)
 *   pendingInvitations – ALL pools where the user has a pending invite
 *                        (returned as array so the UI can list them all)
 */
router.get("/active", auth, async (req, res) => {
    try {
        const activePool = await populatePool(
            Pool.findOne({ status: "active", members: req.user.id }).sort({ createdAt: -1 })
        );

        // All live pools where I was invited but haven't responded yet
        const pendingPools = await Pool.find({
            status: "active",
            invitations: { $elemMatch: { user: req.user.id, status: "pending" } }
        })
            .populate("creator", "_id name")
            .populate("members", "_id name location lastLocationUpdate")
            .populate("invitations.user", "_id name location lastLocationUpdate")
            .sort({ createdAt: -1 });

        const pendingInvitations = pendingPools.map((pool) => ({
            poolId: idStr(pool._id),
            senderId: idStr(pool.creator?._id),
            senderName: pool.creator?.name || "Someone",
            message: "Someone nearby needs help. Join their emergency pool.",
            senderLocation: pool.sosLocation || null,
            ...invitedPoolMap(pool, req.user.id),
            createdAt: pool.createdAt
        }));

        res.json({ activePool, pendingInvitations });
    } catch (error) {
        console.error("Get active pool error:", error);
        res.status(500).json({ message: "Failed to fetch active pool" });
    }
});

/**
 * GET /api/pools/:poolId
 * Returns full pool details — accessible to members only.
 */
router.get("/:poolId", auth, async (req, res) => {
    try {
        const { poolId } = req.params;

        const pool = await populatePool(
            Pool.findOne({ _id: poolId, members: req.user.id })
        );

        if (!pool) {
            return res.status(403).json({ message: "You are not a member of this pool" });
        }

        res.json({ pool });
    } catch (error) {
        console.error("Get pool error:", error);
        res.status(500).json({ message: "Failed to fetch pool details" });
    }
});

/**
 * POST /api/pools/:poolId/accept
 * Accept an invitation → become a member → auto-join socket room.
 */
router.post("/:poolId/accept", auth, async (req, res) => {
    try {
        const { poolId } = req.params;
        const userId = req.user.id;

        const pool = await Pool.findOne({
            _id: poolId,
            status: "active",
            invitations: { $elemMatch: { user: userId, status: "pending" } }
        });

        if (!pool) {
            return res.status(404).json({ message: "Invitation not found or already responded to" });
        }

        const invitation = pool.invitations.find((i) => idStr(i.user) === userId);
        invitation.status = "accepted";

        if (!pool.members.some((m) => idStr(m) === userId)) {
            pool.members.push(userId);
        }

        await pool.save();

        const user = await User.findById(userId).select("_id name location lastLocationUpdate");

        const io = req.app.get("io");
        if (io) {
            // Add all of this user's sockets to the pool room
            io.in(userId).socketsJoin(idStr(pool._id));

            // Notify everyone in the pool that a new member joined
            io.to(idStr(pool._id)).emit("pool-member-joined", {
                poolId: idStr(pool._id),
                user
            });
        }

        res.json({ message: "Pool invitation accepted", poolId: pool._id });
    } catch (error) {
        console.error("Accept invitation error:", error);
        res.status(500).json({ message: "Failed to accept invitation" });
    }
});

/**
 * POST /api/pools/:poolId/reject
 * Reject an invitation — user stays out of the pool.
 */
router.post("/:poolId/reject", auth, async (req, res) => {
    try {
        const { poolId } = req.params;
        const userId = req.user.id;

        const pool = await Pool.findOne({
            _id: poolId,
            status: "active",
            invitations: { $elemMatch: { user: userId, status: "pending" } }
        });

        if (!pool) {
            return res.status(404).json({ message: "Invitation not found or already responded to" });
        }

        const invitation = pool.invitations.find((i) => idStr(i.user) === userId);
        invitation.status = "rejected";
        await pool.save();

        const io = req.app.get("io");
        if (io) {
            io.to(idStr(pool._id)).emit("pool-invitation-updated", {
                poolId: idStr(pool._id),
                userId,
                status: "rejected"
            });
        }

        res.json({ message: "Pool invitation rejected" });
    } catch (error) {
        console.error("Reject invitation error:", error);
        res.status(500).json({ message: "Failed to reject invitation", error: error.message });
    }
});

/**
 * POST /api/pools/:poolId/leave
 * Permanently leaves the emergency response team. Use the socket chat-leave
 * event to leave only the live chat while remaining a team member.
 */
router.post("/:poolId/leave", auth, async (req, res) => {
    try {
        const { poolId } = req.params;
        const userId = req.user.id;

        const pool = await Pool.findOne({ _id: poolId, status: "active", members: userId });

        if (!pool) {
            return res.status(404).json({ message: "Active pool not found or you are not a member" });
        }

        if (idStr(pool.creator) === userId) {
            return res.status(400).json({
                message: "The SOS creator cannot leave the response team. Resolve or cancel the SOS instead."
            });
        }

        pool.members = pool.members.filter((m) => idStr(m) !== userId);
        await pool.save();

        const user = await User.findById(userId).select("_id name");

        const io = req.app.get("io");
        if (io) {
            io.in(userId).socketsLeave(idStr(pool._id));
            io.to(idStr(pool._id)).emit("pool-member-left", {
                poolId: idStr(pool._id),
                userId,
                name: user?.name || "A member"
            });
        }

        res.json({ message: "You left the emergency response team", poolId: pool._id });
    } catch (error) {
        console.error("Leave pool error:", error);
        res.status(500).json({ message: "Failed to leave emergency response team" });
    }
});

// SOS lifecycle actions (creator only). Ending an SOS closes its live chat.
router.post("/:poolId/resolve", auth, (req, res) =>
    handlePoolEnd(req, res, "resolved", "sos-resolved", "Emergency resolved. The emergency chat is closed.")
);
router.post("/:poolId/cancel", auth, (req, res) =>
    handlePoolEnd(req, res, "cancelled", "sos-cancelled", "SOS cancelled. The emergency chat is closed.")
);
router.post("/:poolId/end", auth, (req, res) =>
    handlePoolEnd(req, res, "closed", "pool-closed", "Emergency ended. The emergency chat is closed.")
);
// Keep the old URL working for already-installed clients.
router.post("/:poolId/close", auth, (req, res) =>
    handlePoolEnd(req, res, "closed", "pool-closed", "Emergency ended. The emergency chat is closed.")
);

/**
 * GET /api/pools/:poolId/messages
 * Retrieve chat history for a pool (members only).
 */
router.get("/:poolId/messages", auth, async (req, res) => {
    try {
        const { poolId } = req.params;

        const pool = await Pool.findOne({ _id: poolId, members: req.user.id });

        if (!pool) {
            return res.status(403).json({ message: "You are not a member of this pool" });
        }

        const messages = await Message.find({ poolId })
            .populate("senderId", "name")
            .sort({ createdAt: 1 });

        res.json({ messages });
    } catch (error) {
        console.error("Chat history error:", error);
        res.status(500).json({ message: "Failed to retrieve messages" });
    }
});

module.exports = router;
module.exports.invitedPoolMap = invitedPoolMap;
