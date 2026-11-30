
const express = require("express");
const cors = require("cors");
const http = require("http");
const { Server } = require("socket.io");

const connectDb = require("./config/db");

const authRoutes = require("./routes/authRoutes");
const sosRoutes = require("./routes/sosRoutes");

const app = express();
const server = http.createServer(app);

const io = new Server(server, {
    cors: {
        origin: "*",
        methods: ["GET", "POST"]
    }
});

app.use(cors());
app.use(express.json());

app.get("/", (req, res) => {
    res.send("Women Safety Backend is running");
});

app.use("/api/auth", authRoutes);
app.use("/api/sos", sosRoutes);

// SOCKET AUTHENTICATION
io.use((socket, next) => {
    try {
        const token = socket.handshake.auth.token;

        if (!token) {
            return next(new Error("Authentication required"));
        }

        const jwt = require("jsonwebtoken");

        const decoded = jwt.verify(
            token,
            process.env.JWT_SECRET
        );

        socket.userId = decoded.id;

        next();

    } catch (error) {
        next(new Error("Invalid token"));
    }
});

// SOCKET CONNECTION
io.on("connection", (socket) => {

    console.log("User connected:", socket.userId);

    // Automatically join the authenticated user's private room
    socket.join(socket.userId.toString());

    socket.on("disconnect", () => {
        console.log("User disconnected:", socket.userId);
    });

});
// Make io available to routes
app.set("io", io);

const startServer = async () => {
    await connectDb();

    const PORT = process.env.PORT || 5000;

    server.listen(PORT, () => {
        console.log(`Server running on port ${PORT}`);
    });
};

startServer();
