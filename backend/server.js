const Message = require("./models/Message");
const Pool = require("./models/Pool");
const User = require("./models/User");
const express = require("express");
const cors = require("cors");
const http = require("http");
const mongoose = require("mongoose");
const { Server } = require("socket.io");
const poolRoutes = require("./routes/poolRoutes");
const connectDb = require("./config/db");
const { savePoolMessage } = require("./services/poolMessageService");
const {
    joinEmergencyChat,
    leaveEmergencyChat
} = require("./services/poolChatService");

const authRoutes = require("./routes/authRoutes");
const sosRoutes = require("./routes/sosRoutes");
const zoneRoutes = require("./routes/zoneRoutes");
const marketplaceRoutes = require("./routes/marketplaceRoutes");
const emergencyServicesRoutes = require("./routes/emergencyServicesRoutes");

const app = express();
const server = http.createServer(app);

const allowedOrigins = (
    process.env.FRONTEND_ORIGINS ||
    "http://localhost:5173,http://172.16.112.112:5173"
)
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);

const corsOptions = {
    origin(origin, callback) {
        if (!origin || allowedOrigins.includes(origin)) {
            return callback(null, true);
        }

        return callback(new Error(`Origin ${origin} is not allowed by CORS`));
    },
    methods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]
};

const io = new Server(server, {
    cors: corsOptions
});

app.use(cors(corsOptions));
app.use(express.json());

app.get("/", (req, res) => {
    res.send("Women Safety Backend is running");
});

app.use("/api/auth", authRoutes);
app.use("/api/sos", sosRoutes);
app.use("/api/pools", poolRoutes);
app.use("/api/zones", zoneRoutes);
app.use("/api/marketplace", marketplaceRoutes);
app.use("/api/emergency-services", emergencyServicesRoutes);

// SOCKET AUTHENTICATION
io.use((socket, next) => {
    try {
        const token = socket.handshake.auth.token;
        if (!token) return next(new Error("Authentication required"));

        const jwt = require("jsonwebtoken");
        const decoded = jwt.verify(token, process.env.JWT_SECRET);

        // Store as string — we'll always compare as strings
        socket.userId = decoded.id.toString();
        next();
    } catch (error) {
        next(new Error("Invalid token"));
    }
});

// Helper: compare MongoDB ObjectId with string safely
function idMatch(a, b) {
    return a?.toString() === b?.toString();
}

// SOCKET CONNECTION
io.on("connection", (socket) => {
    console.info(JSON.stringify({
        event: "socket_connected",
        userId: socket.userId,
        socketId: socket.id,
        at: new Date().toISOString()
    }));

    // Private room for receiving personal notifications
    socket.join(socket.userId);

    // SEND GROUP MESSAGE
    socket.on("send-message", async (data, acknowledge) => {
        const { poolId, clientTempId } = data || {};
        const startedAt = Date.now();
        try {
            if (typeof poolId === "string" && !socket.rooms.has(poolId)) {
                const error = new Error("Join the emergency chat before sending messages");
                error.code = "CHAT_NOT_JOINED";
                error.status = 403;
                throw error;
            }

            const result = await savePoolMessage({
                poolId,
                text: data?.text,
                clientTempId,
                userId: socket.userId
            });

            if (result.created) {
                io.to(poolId).emit("new-message", result.message);
            }
            if (typeof acknowledge === "function") {
                acknowledge({ ok: true, message: result.message });
            }
            console.info(JSON.stringify({
                event: "message_persisted",
                poolId,
                userId: socket.userId,
                clientTempId,
                duplicateRetry: !result.created,
                durationMs: Date.now() - startedAt,
                at: new Date().toISOString()
            }));

        } catch (error) {
            const failure = {
                clientTempId,
                code: error.code || "MESSAGE_SAVE_FAILED",
                message: error.status ? error.message : "Message could not be sent"
            };
            if (typeof acknowledge === "function") {
                acknowledge({ ok: false, error: failure });
            }
            socket.emit("message-error", failure);
            console.error(JSON.stringify({
                event: "message_failed",
                poolId,
                userId: socket.userId,
                clientTempId,
                code: failure.code,
                durationMs: Date.now() - startedAt,
                at: new Date().toISOString()
            }));
        }
    });

    // LIVE LOCATION UPDATE FOR ACTIVE POOL
    socket.on("update-pool-location", async (data) => {
        try {
            const { poolId, latitude, longitude, accuracy } = data || {};

            if (
                typeof poolId !== "string" ||
                typeof latitude !== "number" ||
                typeof longitude !== "number" ||
                latitude < -90 || latitude > 90 ||
                longitude < -180 || longitude > 180
            ) return;

            // FIX: Use lean + idMatch
            const pool = await Pool.findById(poolId).lean();
            if (!pool || pool.status !== "active") return;
            if (!pool.members.some((m) => idMatch(m, socket.userId))) return;

            const updatedAt = new Date();
            await User.findByIdAndUpdate(socket.userId, {
                location: { type: "Point", coordinates: [longitude, latitude] },
                lastLocationUpdate: updatedAt
            });

            io.to(poolId).emit("member-location-updated", {
                poolId,
                userId: socket.userId,
                latitude,
                longitude,
                accuracy: typeof accuracy === "number" ? accuracy : null,
                updatedAt
            });
        } catch (error) {
            console.error("Live location socket error:", error);
        }
    });

    const joinChat = async (data, acknowledge, responseEvent, errorEvent) => {
        const poolId = typeof data === "string" ? data : data?.poolId;
        try {
            await joinEmergencyChat({ poolId, userId: socket.userId, socket });
            const joined = {
                poolId,
                message: "Joined emergency chat"
            };
            console.info(JSON.stringify({
                event: "emergency_chat_joined",
                poolId,
                userId: socket.userId,
                socketId: socket.id,
                at: new Date().toISOString()
            }));
            socket.emit(responseEvent, joined);
            if (typeof acknowledge === "function") {
                acknowledge({ ok: true, poolId });
            }
        } catch (error) {
            const failure = {
                poolId,
                code: error.code || "CHAT_JOIN_FAILED",
                message: error.status ? error.message : "Could not join emergency chat"
            };
            socket.emit(errorEvent, failure);
            if (typeof acknowledge === "function") {
                acknowledge({ ok: false, error: failure });
            }
        }
    };

    socket.on("join-emergency-chat", (data, acknowledge) =>
        joinChat(data, acknowledge, "emergency-chat-joined", "emergency-chat-error")
    );
    socket.on("join-pool", (data, acknowledge) =>
        joinChat(data, acknowledge, "pool-joined", "pool-error")
    );

    const leaveChat = async (data, acknowledge) => {
        const poolId = typeof data === "string" ? data : data?.poolId;
        try {
            await leaveEmergencyChat({ poolId, userId: socket.userId, socket });
            const left = {
                poolId,
                message: "You left emergency chat. You can rejoin while the SOS is active."
            };
            console.info(JSON.stringify({
                event: "emergency_chat_left",
                poolId,
                userId: socket.userId,
                socketId: socket.id,
                at: new Date().toISOString()
            }));
            socket.emit("emergency-chat-left", left);
            if (typeof acknowledge === "function") {
                acknowledge({ ok: true, poolId });
            }
        } catch (error) {
            const failure = {
                poolId,
                code: error.code || "CHAT_LEAVE_FAILED",
                message: error.status ? error.message : "Could not leave emergency chat"
            };
            socket.emit("emergency-chat-error", failure);
            if (typeof acknowledge === "function") {
                acknowledge({ ok: false, error: failure });
            }
        }
    };

    socket.on("leave-emergency-chat", leaveChat);

    socket.on("disconnect", (reason) => {
        console.info(JSON.stringify({
            event: "socket_disconnected",
            userId: socket.userId,
            socketId: socket.id,
            reason,
            at: new Date().toISOString()
        }));
    });
});

// Make io available to routes
app.set("io", io);

const startServer = async () => {
    await connectDb();
    await Message.createIndexes();
    const PORT = process.env.PORT || 5000;
server.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on port ${PORT}`);
});
};

startServer();
