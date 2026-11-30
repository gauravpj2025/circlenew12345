const express = require("express");
const auth = require("../middleware/auth");
const {
    getMarketplaceProducts
} = require("../services/marketplaceService");

const router = express.Router();

router.get("/products", auth, async (_req, res) => {
    try {
        const products = await getMarketplaceProducts();
        return res.json({
            category: "womens-safety",
            country: (process.env.SCRAPINGDOG_COUNTRY || "in").toLowerCase(),
            products
        });
    } catch (error) {
        const status = Number.isInteger(error.status) ? error.status : 502;
        const code = error.code || "MARKETPLACE_UNAVAILABLE";
        console.error("Marketplace products request failed:", {
            code,
            providerErrors: error.providerErrors || []
        });
        return res.status(status).json({
            code,
            message: error.status ? error.message : "Could not load marketplace products"
        });
    }
});

module.exports = router;
