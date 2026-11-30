const User = require("../models/User");

const requireModerator = async (req, res, next) => {
    try {
        const user = await User.findById(req.user.id).select("role");
        if (!user || user.role !== "moderator") {
            return res.status(403).json({ message: "Moderator access required" });
        }
        return next();
    } catch (error) {
        console.error("Moderator authorization error:", error);
        return res.status(500).json({ message: "Could not verify moderator access" });
    }
};

module.exports = requireModerator;
