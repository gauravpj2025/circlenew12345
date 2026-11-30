const test = require("node:test");
const assert = require("node:assert/strict");
const {
    joinEmergencyChat,
    leaveEmergencyChat,
    publishEmergencyEnded
} = require("../services/poolChatService");

const poolId = "64b000000000000000000001";
const memberId = "64b000000000000000000002";
const invitedId = "64b000000000000000000003";

function createPoolModel(pool) {
    return {
        findById: () => ({ lean: async () => pool })
    };
}

test("a current emergency team member can join its live chat", async () => {
    const pool = { _id: poolId, status: "active", members: [memberId] };
    const rooms = new Set();
    const socket = {
        join: async (room) => rooms.add(room),
        leave: async (room) => rooms.delete(room)
    };

    await joinEmergencyChat(
        { poolId, userId: memberId, socket },
        { PoolModel: createPoolModel(pool) }
    );

    assert.equal(rooms.has(poolId), true);
});

test("ended emergencies and non-members cannot join the live chat", async () => {
    const socket = { join: async () => assert.fail("must not join") };
    const activePool = { _id: poolId, status: "active", members: [] };
    const endedPool = { _id: poolId, status: "resolved", members: [memberId] };

    await assert.rejects(
        joinEmergencyChat(
            { poolId, userId: memberId, socket },
            { PoolModel: createPoolModel(activePool) }
        ),
        { code: "NOT_EMERGENCY_MEMBER", status: 403 }
    );
    await assert.rejects(
        joinEmergencyChat(
            { poolId, userId: memberId, socket },
            { PoolModel: createPoolModel(endedPool) }
        ),
        { code: "EMERGENCY_ENDED", status: 410 }
    );
});

test("a concurrent SOS resolution cannot leave a late join in the chat room", async () => {
    let lookupCount = 0;
    const PoolModel = {
        findById: () => ({
            lean: async () => {
                lookupCount += 1;
                return {
                    _id: poolId,
                    status: lookupCount === 1 ? "active" : "resolved",
                    members: [memberId]
                };
            }
        })
    };
    const rooms = new Set();
    const socket = {
        join: async (room) => rooms.add(room),
        leave: async (room) => rooms.delete(room)
    };

    await assert.rejects(
        joinEmergencyChat({ poolId, userId: memberId, socket }, { PoolModel }),
        { code: "EMERGENCY_ENDED", status: 410 }
    );
    assert.equal(rooms.has(poolId), false);
});

test("leaving chat removes only the current socket and retains team membership", async () => {
    const pool = { _id: poolId, status: "active", members: [memberId] };
    const rooms = new Set([poolId]);
    const socket = { leave: async (room) => rooms.delete(room) };

    await leaveEmergencyChat(
        { poolId, userId: memberId, socket },
        { PoolModel: createPoolModel(pool) }
    );

    assert.equal(rooms.has(poolId), false);
    assert.deepEqual(pool.members, [memberId]);
});

test("ending an emergency removes chat sockets and notifies all members and pending invitees", async () => {
    const removedRooms = [];
    const events = [];
    const io = {
        in(room) {
            return {
                async socketsLeave(roomToLeave) {
                    removedRooms.push([room, roomToLeave]);
                }
            };
        },
        to(room) {
            const rooms = new Set([room]);
            const target = {
                to(nextRoom) {
                    rooms.add(nextRoom);
                    return target;
                },
                emit(eventName, payload) {
                    for (const targetRoom of rooms) {
                        events.push({ room: targetRoom, eventName, payload });
                    }
                }
            };
            return target;
        }
    };
    const pool = {
        _id: poolId,
        members: [memberId],
        invitations: [
            { user: memberId, status: "accepted" },
            { user: invitedId, status: "pending" }
        ]
    };
    const payload = { poolId, status: "resolved" };

    await publishEmergencyEnded(io, pool, payload, "sos-resolved");

    assert.deepEqual(removedRooms, [[poolId, poolId]]);
    assert.deepEqual(
        [...new Set(events.map((event) => event.room))].sort(),
        [poolId, invitedId, memberId].sort()
    );
    assert.equal(events.length, 9);
    assert.deepEqual(
        [...new Set(events.map((event) => event.eventName))].sort(),
        ["emergency-ended", "pool-ended", "sos-resolved"].sort()
    );
    assert.ok(events.every((event) => event.payload === payload));
});
