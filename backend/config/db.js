const dotenv = require("dotenv");
const mongoose = require("mongoose");
const dns = require("node:dns");

// Use Google + Cloudflare DNS resolvers to avoid ISP SRV lookup failures
dns.setServers(["8.8.8.8", "1.1.1.1", "8.8.4.4"]);

dotenv.config({ path: "./.env" });

const connectDb = async () => {
    try {
        console.log("Connecting to MongoDB Atlas...");

        await mongoose.connect(process.env.MONGODB_URI, {
            serverSelectionTimeoutMS: 15000,
            connectTimeoutMS: 15000,
            socketTimeoutMS: 30000
        });

        console.log("✅ MongoDB connected successfully");

    } catch (error) {
        console.error("❌ MongoDB connection failed!");
        console.error("   Error type :", error.name);
        console.error("   Error code :", error.code ?? "n/a");
        console.error("   Message    :", error.message);

        // Common fixes guide printed to terminal
        if (error.message?.includes("ETIMEOUT") || error.message?.includes("ENOTFOUND")) {
            console.error("\n🔧 FIX: Atlas cluster may be PAUSED or your IP is not whitelisted.");
            console.error("   1. Go to https://cloud.mongodb.com → Clusters → Resume if paused");
            console.error("   2. Network Access → Add IP Address → Allow from Anywhere (0.0.0.0/0)");
        }

        process.exit(1);
    }
};

module.exports = connectDb;
