const test = require("node:test");
const assert = require("node:assert/strict");
const { savePoolMessage } = require("../services/poolMessageService");

const poolId = "64b000000000000000000001";
const userId = "64b000000000000000000002";

function createModels() {
    const stored = new Map();
    let createCount = 0;
    const PoolModel = {
        findById(id) {
            return {
                lean: async () => ({
                    _id: id,
                    status: "active",
                    members: [userId]
                })
            };
        }
    };
    const MessageModel = {
        async findOne(identity) {
            return stored.get(identity.clientTempId) || null;
        },
        async create(document) {
            createCount += 1;
            const message = {
                ...document,
                _id: `message-${createCount}`,
                async populate() {},
                toObject() {
                    return { ...this, populate: undefined, toObject: undefined };
                }
            };
            stored.set(document.clientTempId, message);
            return message;
        }
    };
    return { MessageModel, PoolModel, getCreateCount: () => createCount };
}

test("retries with the same client ID return the saved message without inserting a duplicate", async () => {
    const models = createModels();
    const input = {
        poolId,
        userId,
        clientTempId: "chat-device-1-123",
        text: "  I am here  "
    };

    const first = await savePoolMessage(input, models);
    const retry = await savePoolMessage(input, models);

    assert.equal(first.created, true);
    assert.equal(retry.created, false);
    assert.equal(first.message._id, retry.message._id);
    assert.equal(retry.message.text, "I am here");
    assert.equal(models.getCreateCount(), 1);
});

test("reusing a client ID with different content is rejected", async () => {
    const models = createModels();
    const input = { poolId, userId, clientTempId: "same-id", text: "First" };
    await savePoolMessage(input, models);

    await assert.rejects(
        savePoolMessage({ ...input, text: "Different" }, models),
        { code: "MESSAGE_ID_CONFLICT", status: 409 }
    );
    assert.equal(models.getCreateCount(), 1);
});

test("a duplicate-key race resolves to the already-saved message", async () => {
    const models = createModels();
    const create = models.MessageModel.create;
    models.MessageModel.create = async (document) => {
        await create(document);
        const duplicateError = new Error("Duplicate key");
        duplicateError.code = 11000;
        throw duplicateError;
    };

    const result = await savePoolMessage({
        poolId,
        userId,
        clientTempId: "race-id",
        text: "Saved once"
    }, models);

    assert.equal(result.created, false);
    assert.equal(result.message.text, "Saved once");
    assert.equal(models.getCreateCount(), 1);
});

test("non-members cannot save pool messages", async () => {
    const models = createModels();
    models.PoolModel.findById = () => ({
        lean: async () => ({ status: "active", members: [] })
    });

    await assert.rejects(
        savePoolMessage({
            poolId,
            userId,
            clientTempId: "not-a-member",
            text: "Hello"
        }, models),
        { code: "NOT_POOL_MEMBER", status: 403 }
    );
});
