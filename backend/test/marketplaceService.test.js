const test = require("node:test");
const assert = require("node:assert/strict");
const {
    clearMarketplaceCache,
    getMarketplaceProducts
} = require("../services/marketplaceService");

test("Google Shopping products are normalized and provider results are cached", async () => {
    clearMarketplaceCache();
    let requestCount = 0;
    const fetchImpl = async (url) => {
        requestCount += 1;
        assert.equal(url.origin, "https://api.scrapingdog.com");
        assert.equal(url.pathname, "/google_shopping");
        assert.equal(url.searchParams.get("api_key"), "test-secret-key");
        assert.equal(url.searchParams.get("country"), "gb");
        assert.equal(url.searchParams.get("safe"), "active");
        return {
            ok: true,
            json: async () => ({
                shopping_results: [
                    {
                        product_id: "product-1",
                        title: "Personal safety alarm",
                        product_link: "https://www.google.com/shopping/product/1",
                        source: "Safety Store",
                        price: "£12.99",
                        rating: "4.7",
                        reviews: "120",
                        thumbnail: "https://images.example.test/alarm.jpg"
                    },
                    {
                        title: "Insecure result",
                        product_link: "http://unsafe.example.test/item"
                    }
                ],
                ads: [
                    {
                        title: "Wearable SOS device",
                        product_link: "https://store.example.test/sos"
                    }
                ]
            })
        };
    };

    const first = await getMarketplaceProducts({
        apiKey: "test-secret-key",
        country: "gb",
        fetchImpl
    });
    const cached = await getMarketplaceProducts({
        apiKey: "test-secret-key",
        country: "gb",
        fetchImpl: async () => {
            throw new Error("cached request should not fetch");
        }
    });

    assert.equal(requestCount, 1);
    assert.equal(first.length, 2);
    assert.equal(first[0].title, "Personal safety alarm");
    assert.equal(first[0].productUrl, "https://www.google.com/shopping/product/1");
    assert.equal(first[0].rating, 4.7);
    assert.equal(first[0].reviewCount, "120");
    assert.equal(first[0].imageUrl, "https://images.example.test/alarm.jpg");
    assert.equal(first[1].source, "Google Shopping");
    assert.equal(JSON.stringify(first).includes("test-secret-key"), false);
    assert.deepEqual(cached, first);
    clearMarketplaceCache();
});

test("search text and selected category are passed to provider queries and cached separately", async () => {
    clearMarketplaceCache();
    const queries = [];
    const fetchImpl = async (url) => {
        queries.push(url.searchParams.get("query"));
        return {
            ok: true,
            json: async () => ({
                shopping_results: [{
                    product_id: "search-result",
                    title: "Wearable panic button",
                    product_link: "https://shop.example.test/panic-button"
                }]
            })
        };
    };

    await getMarketplaceProducts({
        apiKey: "test-secret-key",
        search: "  panic   button ",
        category: "wearable-sos",
        fetchImpl
    });
    await getMarketplaceProducts({
        apiKey: "test-secret-key",
        search: "panic button",
        category: "personal-alarms",
        fetchImpl
    });

    assert.deepEqual(queries, [
        "women personal safety wearable SOS panic button panic button",
        "women personal safety personal safety alarm keychain panic button"
    ]);
    clearMarketplaceCache();
});

test("Amazon is used when Google Shopping fails", async () => {
    clearMarketplaceCache();
    const requestedPaths = [];
    const products = await getMarketplaceProducts({
        apiKey: "test-secret-key",
        country: "in",
        category: "personal-alarms",
        search: "panic",
        fetchImpl: async (url) => {
            requestedPaths.push(url.pathname);
            if (url.pathname === "/google_shopping") {
                return { ok: false, status: 503 };
            }
            assert.equal(url.pathname, "/amazon/search");
            assert.equal(url.searchParams.get("domain"), "in");
            assert.equal(url.searchParams.get("page"), "1");
            assert.equal(
                url.searchParams.get("query"),
                "women personal safety personal safety alarm keychain panic"
            );
            return {
                ok: true,
                json: async () => ({
                    results: [{
                        asin: "B000000001",
                        title: "Personal safety alarm",
                        optimized_url: "https://www.amazon.in/dp/B000000001",
                        image: "https://images.example.test/amazon.jpg",
                        price_string: "₹499",
                        stars: "4.5",
                        total_reviews: "83"
                    }]
                })
            };
        }
    });

    assert.deepEqual(requestedPaths, ["/google_shopping", "/amazon/search"]);
    assert.equal(products[0].source, "Amazon");
    assert.equal(products[0].price, "₹499");
    assert.equal(products[0].reviewCount, "83");
    clearMarketplaceCache();
});

test("Flipkart is used when Google and Amazon return no usable listings", async () => {
    clearMarketplaceCache();
    const requestedPaths = [];
    const products = await getMarketplaceProducts({
        apiKey: "test-secret-key",
        country: "in",
        category: "wearable-sos",
        search: "wrist",
        fetchImpl: async (url) => {
            requestedPaths.push(url.pathname);
            if (url.pathname === "/google_shopping") {
                return { ok: true, json: async () => ({ shopping_results: [] }) };
            }
            if (url.pathname === "/amazon/search") {
                return { ok: true, json: async () => ({ results: [] }) };
            }
            assert.equal(url.pathname, "/flipkart/search");
            assert.equal(
                new URL(url.searchParams.get("url")).hostname,
                "www.flipkart.com"
            );
            assert.equal(
                new URL(url.searchParams.get("url")).searchParams.get("q"),
                "women personal safety wearable SOS panic button wrist"
            );
            return {
                ok: true,
                json: async () => ({
                    search_results: [{
                        product_id: "FK-1",
                        title: "Wearable SOS device",
                        url: "https://www.flipkart.com/item/p/FK-1",
                        price: "₹899",
                        rating: "4.3",
                        ratings_count: "27",
                        image: "https://images.example.test/flipkart.jpg"
                    }]
                })
            };
        }
    });

    assert.deepEqual(requestedPaths, [
        "/google_shopping",
        "/amazon/search",
        "/flipkart/search"
    ]);
    assert.equal(products[0].source, "Flipkart");
    assert.equal(products[0].productUrl, "https://www.flipkart.com/item/p/FK-1");
    clearMarketplaceCache();
});

test("marketplace returns a clear configuration error when no ScrapingDog key is set", async () => {
    await assert.rejects(
        getMarketplaceProducts({
            apiKey: "",
            country: "in",
            fetchImpl: async () => assert.fail("provider must not be called")
        }),
        { code: "MARKETPLACE_NOT_CONFIGURED", status: 503 }
    );
});

test("marketplace rejects unknown categories and overly long search text", async () => {
    const fetchImpl = async () => assert.fail("invalid filters must not call a provider");
    await assert.rejects(
        getMarketplaceProducts({
            apiKey: "test-secret-key",
            category: "unknown-category",
            fetchImpl
        }),
        { code: "INVALID_MARKETPLACE_CATEGORY", status: 400 }
    );
    await assert.rejects(
        getMarketplaceProducts({
            apiKey: "test-secret-key",
            search: "x".repeat(81),
            fetchImpl
        }),
        { code: "INVALID_MARKETPLACE_SEARCH", status: 400 }
    );
});

test("marketplace reports provider failures after exhausting the fallback chain", async () => {
    clearMarketplaceCache();
    let requestCount = 0;
    await assert.rejects(
        getMarketplaceProducts({
            apiKey: "test-secret-key",
            country: "ca",
            fetchImpl: async () => {
                requestCount += 1;
                return { ok: false, status: 429 };
            }
        }),
        (error) => {
            assert.equal(error.code, "MARKETPLACE_PROVIDERS_UNAVAILABLE");
            assert.equal(error.status, 502);
            assert.deepEqual(error.providerErrors, [
                "GOOGLE_ERROR",
                "AMAZON_ERROR",
                "FLIPKART_ERROR"
            ]);
            return true;
        }
    );
    assert.equal(requestCount, 3);
    clearMarketplaceCache();
});
