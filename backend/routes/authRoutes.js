
const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const User = require("../models/User");
const auth = require("../middleware/auth");

const router = express.Router();

// ── DETAILED ERROR LOGGER ────────────────────────────────────────────────────

const logError = (context, error, req) => {
    console.error("\n");
    console.error("==================================================");
    console.error("              APPLICATION ERROR");
    console.error("==================================================");

    console.error("Context       :", context);
    console.error("Method        :", req.method);
    console.error("URL           :", req.originalUrl);
    console.error("Timestamp     :", new Date().toISOString());

    console.error("\n--- ERROR INFORMATION ---");
    console.error("Error Name    :", error.name);
    console.error("Error Message :", error.message);
    console.error("Error Code    :", error.code || "N/A");
    console.error("Error Status  :", error.status || "N/A");

    if (error.keyValue) {
        console.error("\n--- DUPLICATE KEY DETAILS ---");
        console.error(error.keyValue);
    }

    if (error.errors) {
        console.error("\n--- VALIDATION ERRORS ---");

        Object.keys(error.errors).forEach((field) => {
            console.error(`Field: ${field}`);
            console.error(`Message: ${error.errors[field].message}`);
            console.error(`Value: ${error.errors[field].value}`);
        });
    }

    if (error.cause) {
        console.error("\n--- ERROR CAUSE ---");
        console.error(error.cause);
    }

    console.error("\n--- FULL ERROR OBJECT ---");
    console.error(error);

    console.error("\n--- STACK TRACE ---");
    console.error(error.stack);

    console.error("==================================================");
    console.error("\n");
};


// ── REGISTER ─────────────────────────────────────────────────────────────────

router.post("/register", async (req, res) => {
    try {
        const { name, email, password } = req.body || {};

        // Required fields
        if (!name || !email || !password) {
            return res.status(400).json({
                message: "All fields are required"
            });
        }

        const trimmedName = name.trim();
        const trimmedEmail = email.trim().toLowerCase();

        if (!trimmedName) {
            return res.status(400).json({
                message: "Name cannot be empty"
            });
        }

        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
            return res.status(400).json({
                message: "Invalid email address"
            });
        }

        if (password.length < 8) {
            return res.status(400).json({
                message: "Password must be at least 8 characters"
            });
        }

        // Check existing user
        const existingUser = await User.findOne({
            email: trimmedEmail
        });

        if (existingUser) {
            return res.status(409).json({
                message: "Email already registered"
            });
        }

        // Hash password
        const hashedPassword = await bcrypt.hash(password, 10);

        // Create user
        const user = await User.create({
            name: trimmedName,
            email: trimmedEmail,
            password: hashedPassword
        });

        console.log("✅ User registered successfully:", trimmedEmail);

        return res.status(201).json({
            message: "Registration successful! Please log in.",
            userId: user._id
        });

    } catch (error) {

        logError("USER REGISTRATION", error, req);

        // Duplicate key error
        if (error.code === 11000) {
            return res.status(409).json({
                message: "Email already registered"
            });
        }

        // MongoDB validation error
        if (error.name === "ValidationError") {
            return res.status(400).json({
                message: "Database validation failed"
            });
        }

        // MongoDB connection error
        if (
            error.name === "MongoServerSelectionError" ||
            error.name === "MongoNetworkError"
        ) {
            return res.status(503).json({
                message: "Database unavailable. Please try again later."
            });
        }

        return res.status(500).json({
            message: "Registration failed due to a server error"
        });
    }
});


// ── LOGIN ────────────────────────────────────────────────────────────────────

router.post("/login", async (req, res) => {
    try {
        const { email, password } = req.body || {};

        if (!email || !password) {
            return res.status(400).json({
                message: "Email and password are required"
            });
        }

        const normalizedEmail = email.trim().toLowerCase();

        const user = await User.findOne({
            email: normalizedEmail
        });

        if (!user) {
            return res.status(401).json({
                message: "Invalid email or password"
            });
        }

        // Compare password
        const isMatch = await bcrypt.compare(password, user.password);

        if (!isMatch) {
            return res.status(401).json({
                message: "Invalid email or password"
            });
        }

        // Verify JWT secret
        if (!process.env.JWT_SECRET) {
            throw new Error("JWT_SECRET is missing from environment variables");
        }

        // Generate JWT
        const token = jwt.sign(
            { id: user._id },
            process.env.JWT_SECRET,
            { expiresIn: "7d" }
        );

        console.log("✅ User logged in successfully:", normalizedEmail);

        return res.status(200).json({
            message: "Login successful",
            token,
            user: {
                id: user._id,
                name: user.name,
                email: user.email
            }
        });

    } catch (error) {

        logError("USER LOGIN", error, req);

        return res.status(500).json({
            message: "Login failed due to a server error"
        });
    }
});


// ── ME ───────────────────────────────────────────────────────────────────────

router.get("/me", auth, async (req, res) => {
    try {

        const user = await User.findById(req.user.id)
            .select("-password");

        if (!user) {
            return res.status(404).json({
                message: "User not found"
            });
        }

        return res.status(200).json({
            user
        });

    } catch (error) {

        logError("FETCH USER PROFILE", error, req);

        return res.status(500).json({
            message: "Failed to fetch user profile"
        });
    }
});


// ── EXPORT ROUTER ────────────────────────────────────────────────────────────

module.exports = router;
