const dotenv = require("dotenv");
const mongoose = require("mongoose");
const dns = require("node:dns");

dns.setServers(["8.8.8.8", "1.1.1.1"]);

dotenv.config({ path: "./.env" });

const connectDb = async () => {
    try {
        console.log("Inside connectDb()");

        await mongoose.connect(process.env.MONGODB_URI);

        console.log("DB connected");

    } catch (error) {
        console.error("Database connection failed!");
        console.error("Error name:", error.name);
        console.error("Error message:", error.message);
        console.error("Error code:", error.code ?? "Not available");

        process.exit(1);
    }
};

module.exports = connectDb;