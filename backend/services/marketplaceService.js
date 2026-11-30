const DEFAULT_PRODUCT_QUERY = "gadgets alarm keychain wearable SOS device";
const CACHE_TTL_MS = 15 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 3500;
const PROVIDER_BASE_URL = "https://api.scrapingdog.com";
const MARKETPLACE_CATEGORIES = [
    { id: "all", label: "All", query: "" },
    { id: "personal-alarms", label: "Personal alarms", query: "personal safety alarm keychain" },
    { id: "wearable-sos", label: "Wearable SOS", query: "wearable SOS panic button" },
    { id: "gps-trackers", label: "GPS trackers", query: "personal GPS tracker emergency alert" },
    { id: "travel-safety", label: "Travel safety", query: "portable door alarm travel safety device" }
];
const AMAZON_DOMAIN_BY_COUNTRY = {
    au: "com.au",
    br: "com.br",
    gb: "co.uk",
    in: "in",
    jp: "co.jp",
    mx: "com.mx",
    us: "com"
};

const cache = new Map();
const inFlightRequests = new Map();

class MarketplaceError extends Error {
    constructor(message, code, status, providerErrors = []) {
        super(message);
        this.name = "MarketplaceError";
        this.code = code;
        this.status = status;
        this.providerErrors = providerErrors;
    }
}

function normalizeMarketplaceFilters({ search = "", category = "all" } = {}) {
    if (typeof search !== "string") {
        throw new MarketplaceError(
            "Search must be a text value",
            "INVALID_MARKETPLACE_SEARCH",
            400
        );
    }

    const normalizedSearch = search.trim().replace(/\s+/g, " ");
    if (normalizedSearch.length > 80) {
        throw new MarketplaceError(
            "Search must be 80 characters or fewer",
            "INVALID_MARKETPLACE_SEARCH",
            400
        );
    }

    if (typeof category !== "string") {
        throw new MarketplaceError(
            "Choose a valid marketplace category",
            "INVALID_MARKETPLACE_CATEGORY",
            400
        );
    }

    const normalizedCategory = MARKETPLACE_CATEGORIES.find(
        (option) => option.id === category
    );
    if (!normalizedCategory) {
        throw new MarketplaceError(
            "Choose a valid marketplace category",
            "INVALID_MARKETPLACE_CATEGORY",
            400
        );
    }

    return {
        search: normalizedSearch,
        category: normalizedCategory.id
    };
}

function getMarketplaceCategories() {
    return MARKETPLACE_CATEGORIES.map(({ id, label }) => ({ id, label }));
}

function buildProductQuery(search, categoryId) {
    const category = MARKETPLACE_CATEGORIES.find((option) => option.id === categoryId);
    const terms = ["women personal safety"];
    if (category.query) terms.push(category.query);
    if (search) terms.push(search);
    if (!category.query && !search) terms.push(DEFAULT_PRODUCT_QUERY);
    return terms.join(" ");
}

function safeHttpsUrl(value) {
    if (typeof value !== "string") return null;
    try {
        const url = new URL(value);
        return url.protocol === "https:" ? url.toString() : null;
    } catch {
        return null;
    }
}

function toProduct(item, index, provider, {
    productUrl,
    imageUrl,
    id,
    source,
    price,
    rating,
    reviewCount
}) {
    const title = typeof item?.title === "string" ? item.title.trim() : "";
    const normalizedUrl = safeHttpsUrl(productUrl);
    if (!normalizedUrl || !title) return null;

    const parsedRating = rating == null || rating === "" ? null : Number(rating);
    return {
        id: `${provider}-${String(id || index + 1)}`,
        title,
        source: typeof source === "string" && source.trim() ? source.trim() : provider,
        price: typeof price === "string" ? price : "",
        rating: Number.isFinite(parsedRating) ? parsedRating : null,
        reviewCount: reviewCount == null ? "" : String(reviewCount),
        imageUrl: safeHttpsUrl(imageUrl),
        productUrl: normalizedUrl
    };
}

function normalizeGoogleProducts(response) {
    const candidates = [
        ...(Array.isArray(response.shopping_results) ? response.shopping_results : []),
        ...(Array.isArray(response.ads) ? response.ads : [])
    ];
    const seenLinks = new Set();
    return candidates
        .map((item, index) => toProduct(item, index, "Google Shopping", {
            productUrl: item?.product_link || item?.link,
            imageUrl: item?.thumbnail,
            id: item?.product_id || item?.position,
            source: item?.source || "Google Shopping",
            price: item?.price,
            rating: item?.rating,
            reviewCount: item?.reviews
        }))
        .filter((product) => {
            if (!product || seenLinks.has(product.productUrl)) return false;
            seenLinks.add(product.productUrl);
            return true;
        });
}

function normalizeAmazonProducts(response) {
    const candidates = Array.isArray(response)
        ? (Array.isArray(response[0]) ? response[0] : response)
        : response.results;
    if (!Array.isArray(candidates)) return null;

    return candidates
        .map((item, index) => toProduct(item, index, "Amazon", {
            productUrl: item?.optimized_url || item?.url,
            imageUrl: item?.image,
            id: item?.asin || item?.absolute_position || item?.position,
            source: "Amazon",
            price: item?.price_string || item?.price,
            rating: item?.stars || item?.rating,
            reviewCount: item?.total_reviews || item?.reviews
        }))
        .filter(Boolean);
}

function normalizeFlipkartProducts(response) {
    if (!Array.isArray(response.search_results)) return null;
    return response.search_results
        .map((item, index) => toProduct(item, index, "Flipkart", {
            productUrl: item?.url,
            imageUrl: item?.image,
            id: item?.product_id,
            source: "Flipkart",
            price: item?.price,
            rating: item?.rating,
            reviewCount: item?.ratings_count || item?.reviews_count
        }))
        .filter(Boolean);
}

function providerRequestOptions(provider, apiKey, country, productQuery) {
    const url = new URL(provider.path, PROVIDER_BASE_URL);
    url.searchParams.set("api_key", apiKey);

    if (provider.id === "google") {
        url.searchParams.set("query", productQuery);
        url.searchParams.set("country", country);
        url.searchParams.set("language", "en");
        url.searchParams.set("safe", "active");
    } else if (provider.id === "amazon") {
        url.searchParams.set("query", productQuery);
        url.searchParams.set("domain", AMAZON_DOMAIN_BY_COUNTRY[country] || country);
        url.searchParams.set("page", "1");
        url.searchParams.set("country", country);
    } else {
        const searchUrl = new URL("https://www.flipkart.com/search");
        searchUrl.searchParams.set("q", productQuery);
        url.searchParams.set("url", searchUrl.toString());
    }

    return url;
}

async function requestProviderProducts({
    provider,
    apiKey,
    country,
    productQuery,
    fetchImpl
}) {
    const url = providerRequestOptions(provider, apiKey, country, productQuery);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
        let response;
        try {
            response = await fetchImpl(url, { signal: controller.signal });
        } catch (error) {
            const timedOut = error?.name === "AbortError";
            throw new MarketplaceError(
                timedOut ? "Product search timed out" : "Could not reach product search provider",
                `${provider.id.toUpperCase()}_${timedOut ? "TIMEOUT" : "UNAVAILABLE"}`,
                502
            );
        }

        if (!response.ok) {
            throw new MarketplaceError(
                "Product search provider returned an error",
                `${provider.id.toUpperCase()}_ERROR`,
                502
            );
        }

        let body;
        try {
            body = await response.json();
        } catch (error) {
            if (!(error instanceof SyntaxError)) throw error;
            throw new MarketplaceError(
                "Product search provider returned invalid data",
                `${provider.id.toUpperCase()}_INVALID_RESPONSE`,
                502
            );
        }

        if (!body || typeof body !== "object") {
            throw new MarketplaceError(
                "Product search provider returned invalid data",
                `${provider.id.toUpperCase()}_INVALID_RESPONSE`,
                502
            );
        }

        const products = provider.normalize(body);
        if (!Array.isArray(products)) {
            throw new MarketplaceError(
                "Product search provider returned invalid data",
                `${provider.id.toUpperCase()}_INVALID_RESPONSE`,
                502
            );
        }
        if (products.length === 0) {
            throw new MarketplaceError(
                "Product search provider returned no usable listings",
                `${provider.id.toUpperCase()}_NO_RESULTS`,
                502
            );
        }

        return products;
    } finally {
        clearTimeout(timeout);
    }
}

const PROVIDERS = [
    { id: "google", path: "/google_shopping", normalize: normalizeGoogleProducts },
    { id: "amazon", path: "/amazon/search", normalize: normalizeAmazonProducts },
    { id: "flipkart", path: "/flipkart/search", normalize: normalizeFlipkartProducts }
];

async function getMarketplaceProducts({
    apiKey = process.env.SCRAPINGDOG_API_KEY,
    country = process.env.SCRAPINGDOG_COUNTRY || "in",
    search = "",
    category = "all",
    fetchImpl = globalThis.fetch
} = {}) {
    if (typeof apiKey !== "string" || !apiKey.trim()) {
        throw new MarketplaceError(
            "Marketplace is not configured. Set SCRAPINGDOG_API_KEY on the backend.",
            "MARKETPLACE_NOT_CONFIGURED",
            503
        );
    }
    if (typeof country !== "string" || !/^[a-z]{2}$/i.test(country)) {
        throw new MarketplaceError(
            "SCRAPINGDOG_COUNTRY must be a two-letter country code",
            "INVALID_MARKETPLACE_COUNTRY",
            500
        );
    }
    if (typeof fetchImpl !== "function") {
        throw new MarketplaceError("Backend fetch is unavailable", "FETCH_UNAVAILABLE", 500);
    }

    const normalizedCountry = country.toLowerCase();
    const filters = normalizeMarketplaceFilters({ search, category });
    const cacheKey = JSON.stringify([
        normalizedCountry,
        filters.category,
        filters.search.toLowerCase()
    ]);
    const productQuery = buildProductQuery(filters.search, filters.category);
    const cached = cache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) return cached.products;

    if (inFlightRequests.has(cacheKey)) {
        return inFlightRequests.get(cacheKey);
    }

    const request = (async () => {
        const providerErrors = [];
        for (const provider of PROVIDERS) {
            try {
                const products = await requestProviderProducts({
                    provider,
                    apiKey: apiKey.trim(),
                    country: normalizedCountry,
                    productQuery,
                    fetchImpl
                });
                cache.set(cacheKey, {
                    products,
                    expiresAt: Date.now() + CACHE_TTL_MS
                });
                return products;
            } catch (error) {
                providerErrors.push(error.code || `${provider.id.toUpperCase()}_ERROR`);
            }
        }
        throw new MarketplaceError(
            "Product providers are temporarily unavailable. Please try again later.",
            "MARKETPLACE_PROVIDERS_UNAVAILABLE",
            502,
            providerErrors
        );
    })().finally(() => inFlightRequests.delete(cacheKey));

    inFlightRequests.set(cacheKey, request);
    return request;
}

function clearMarketplaceCache() {
    cache.clear();
    inFlightRequests.clear();
}

module.exports = {
    MarketplaceError,
    clearMarketplaceCache,
    getMarketplaceCategories,
    getMarketplaceProducts,
    normalizeMarketplaceFilters,
    normalizeAmazonProducts,
    normalizeFlipkartProducts,
    normalizeGoogleProducts
};
