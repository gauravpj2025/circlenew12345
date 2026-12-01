const test = require("node:test");
const assert = require("node:assert/strict");
const { invitedPoolMap } = require("../routes/poolRoutes");

const creatorId = "creator-id";
const selfId = "self-id";
const otherInviteeId = "other-id";
const helperId = "helper-id";

function user(_id, name, latitude, longitude) {
    return {
        _id,
        name,
        location: { type: "Point", coordinates: [longitude, latitude] }
    };
}

test("pending invitee map returns SOS sender, accepted helper, self, and other ringing phones", () => {
    const map = invitedPoolMap({
        creator: user(creatorId, "SOS sender", 26.77, 75.87),
        members: [
            user(creatorId, "SOS sender", 26.77, 75.87),
            user(helperId, "Accepted helper", 26.78, 75.88)
        ],
        invitations: [
            { user: user(selfId, "Current invitee", 26.79, 75.89), status: "pending" },
            { user: user(otherInviteeId, "Other invitee", 26.80, 75.90), status: "pending" },
            { user: user("rejected-id", "Rejected invitee", 26.81, 75.91), status: "rejected" }
        ],
        sosLocation: { latitude: 26.77, longitude: 75.87 }
    }, selfId);

    assert.deepEqual(
        map.members.map(({ id, isCreator, isSelf, isRinging }) => ({ id, isCreator, isSelf, isRinging })),
        [
            { id: creatorId, isCreator: true, isSelf: false, isRinging: false },
            { id: helperId, isCreator: false, isSelf: false, isRinging: false },
            { id: selfId, isCreator: false, isSelf: true, isRinging: true }
        ]
    );
    assert.deepEqual(map.ringingPhones.map(({ id, isRinging }) => ({ id, isRinging })), [
        { id: otherInviteeId, isRinging: true }
    ]);
    assert.equal(map.ringingPhones[0].latitude, 26.8);
    assert.equal(map.ringingPhones[0].longitude, 75.9);
});

test("pending invitee map falls back to the SOS coordinate and omits unavailable phone locations", () => {
    const map = invitedPoolMap({
        creator: { _id: creatorId, name: "SOS sender" },
        members: [],
        invitations: [
            { user: { _id: selfId, name: "Current invitee" }, status: "pending" },
            { user: { _id: otherInviteeId, name: "Other invitee" }, status: "pending" }
        ],
        sosLocation: { latitude: 26.77, longitude: 75.87 }
    }, selfId);

    assert.equal(map.members[0].latitude, 26.77);
    assert.equal(map.members[0].longitude, 75.87);
    assert.equal(map.ringingPhones.length, 1);
    assert.equal(map.ringingPhones[0].latitude, null);
});
