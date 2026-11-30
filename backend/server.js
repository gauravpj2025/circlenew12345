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

const authRoutes = require("./routes/authRoutes");
const sosRoutes = require("./routes/sosRoutes");
const zoneRoutes = require("./routes/zoneRoutes");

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
    console.log("User connected:", socket.userId);

    // Private room for receiving personal notifications
    socket.join(socket.userId);

    // SEND GROUP MESSAGE
    socket.on("send-message", async (data) => {
        const { poolId, text, clientTempId } = data || {};
        try {
            // Basic validation
            if (
                typeof poolId !== "string" ||
                typeof text !== "string" ||
                !text.trim() ||
                text.length > 2000
            ) {
                socket.emit("message-error", { clientTempId, message: "Invalid message" });
                return;
            }

            // FIX: Use string comparison via idMatch instead of relying on Mongoose type coercion
            const pool = await Pool.findById(poolId).lean();

            if (!pool || pool.status !== "active") {
                socket.emit("message-error", {
                    clientTempId,
                    message: "Pool not found or no longer active"
                });
                return;
            }

            const isMember = pool.members.some((m) => idMatch(m, socket.userId));
            if (!isMember) {
                socket.emit("message-error", {
                    clientTempId,
                    message: "You are not a member of this pool"
                });
                return;
            }

            // Save message
            const newMessage = await Message.create({
                poolId,
                senderId: socket.userId,
                text: text.trim()
            });

            await newMessage.populate("senderId", "name");

            const payload = newMessage.toObject();
            if (clientTempId) payload.clientTempId = clientTempId;

            // Broadcast to entire pool room
            io.to(poolId).emit("new-message", payload);

        } catch (error) {
            console.error("Send message error:", error);
            socket.emit("message-error", { clientTempId, message: "Message could not be sent" });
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

    // JOIN EMERGENCY POOL ROOM
    // Called after the HTTP accept is done — just adds socket to the room
    socket.on("join-pool", async (poolId) => {
        try {
            if (typeof poolId !== "string") return;

            // FIX: lean + idMatch
            const pool = await Pool.findById(poolId).lean();
            if (!pool || pool.status !== "active") {
                socket.emit("pool-error", { message: "Pool not found or no longer active" });
                return;
            }

            if (!pool.members.some((m) => idMatch(m, socket.userId))) {
                socket.emit("pool-error", { message: "You are not a member of this pool" });
                return;
            }

            socket.join(poolId);
            console.log(`User ${socket.userId} joined pool room ${poolId}`);

            socket.emit("pool-joined", { poolId, message: "Successfully joined emergency pool" });

        } catch (error) {
            console.error("Join pool error:", error);
            socket.emit("pool-error", { message: "Failed to join pool" });
        }
    });

    socket.on("disconnect", () => {
        console.log("User disconnected:", socket.userId);
    });
});

// Make io available to routes
app.set("io", io);

const startServer = async () => {
    await connectDb();
    const PORT = process.env.PORT || 5000;
server.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on port ${PORT}`);
});
};

startServer();
