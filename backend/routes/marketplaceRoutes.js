const express = require("express");
const auth = require("../middleware/auth");
const {
    getMarketplaceCategories,
    getMarketplaceProducts,
    normalizeMarketplaceFilters
} = require("../services/marketplaceService");

const router = express.Router();

router.get("/products", auth, async (req, res) => {
    try {
        const filters = normalizeMarketplaceFilters(req.query);
        const products = await getMarketplaceProducts(filters);
        return res.json({
            category: "womens-safety",
            country: (process.env.SCRAPINGDOG_COUNTRY || "in").toLowerCase(),
            search: filters.search,
            selectedCategory: filters.category,
            categories: getMarketplaceCategories(),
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
