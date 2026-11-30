import { Ionicons } from "@expo/vector-icons";
import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  Linking,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { EmptyState, ErrorBanner, Panel, ScreenTitle } from "../components/Ui";
import api, { getErrorMessage } from "../services/api";
import { colors } from "../theme";

export default function MarketplaceScreen() {
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const requestProducts = useCallback(async () => {
    const response = await api.get("/marketplace/products", {
      timeout: 14000,
      skipSafeRetries: true,
    });
    return Array.isArray(response.data?.products) ? response.data.products : [];
  }, []);

  const loadProducts = useCallback(async (refresh = false) => {
    if (refresh) setRefreshing(true);
    else setLoading(true);
    setError("");

    try {
      setProducts(await requestProducts());
    } catch (requestError) {
      setError(getErrorMessage(requestError, "Could not load marketplace products."));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [requestProducts]);

  useEffect(() => {
    let active = true;
    requestProducts()
      .then((items) => {
        if (active) setProducts(items);
      })
      .catch((requestError) => {
        if (active) {
          setError(getErrorMessage(requestError, "Could not load marketplace products."));
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [requestProducts]);

  const openProduct = async (url) => {
    try {
      if (typeof url !== "string" || !url.startsWith("https://")) {
        throw new Error("This product link is unavailable.");
      }
      await Linking.openURL(url);
    } catch {
      Alert.alert("Unable to open product", "Please try opening this listing again.");
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => loadProducts(true)}
            tintColor={colors.primary}
          />
        }
      >
        <ScreenTitle
          eyebrow="Safety essentials"
          title="Marketplace"
          subtitle="Browse women’s personal safety gadgets from external retailers."
        />
        <Panel style={styles.intro}>
          <View style={styles.iconCircle}>
            <Ionicons name="shield-checkmark-outline" size={27} color={colors.primary} />
          </View>
          <View style={styles.introCopy}>
            <Text style={styles.introTitle}>Explore safety products</Text>
            <Text style={styles.introBody}>
              Listings are provided by third-party retailers. Check product details,
              availability, and suitability on the seller’s site.
            </Text>
          </View>
        </Panel>

        <View style={styles.sectionHeading}>
          <Text style={styles.sectionTitle}>Product listings</Text>
          {products.length > 0 ? (
            <Text style={styles.resultCount}>{products.length} found</Text>
          ) : null}
        </View>

        <ErrorBanner message={error} />

        {loading ? (
          <View style={styles.loading}>
            <ActivityIndicator size="large" color={colors.primary} />
            <Text style={styles.loadingText}>Loading product listings…</Text>
          </View>
        ) : products.length > 0 ? (
          products.map((product) => (
            <Pressable
              key={product.id || product.productUrl}
              accessibilityRole="link"
              accessibilityLabel={`View ${product.title} at ${product.source || "retailer"}`}
              onPress={() => openProduct(product.productUrl)}
              style={({ pressed }) => [styles.productCard, pressed && styles.pressed]}
            >
              {product.imageUrl ? (
                <Image source={{ uri: product.imageUrl }} style={styles.productImage} />
              ) : (
                <View style={[styles.productImage, styles.imagePlaceholder]}>
                  <Ionicons name="shield-outline" size={30} color={colors.primary} />
                </View>
              )}
              <View style={styles.productDetails}>
                <Text style={styles.productSource} numberOfLines={1}>
                  {product.source || "Retailer"}
                </Text>
                <Text style={styles.productTitle} numberOfLines={3}>
                  {product.title}
                </Text>
                <View style={styles.productMeta}>
                  {product.price ? (
                    <Text style={styles.productPrice}>{product.price}</Text>
                  ) : null}
                  {product.rating != null ? (
                    <View style={styles.rating}>
                      <Ionicons name="star" size={13} color={colors.warning} />
                      <Text style={styles.ratingText}>{product.rating}</Text>
                    </View>
                  ) : null}
                </View>
                <View style={styles.openLink}>
                  <Text style={styles.openLinkText}>View at retailer</Text>
                  <Ionicons name="open-outline" size={15} color={colors.primary} />
                </View>
              </View>
            </Pressable>
          ))
        ) : (
          <Panel style={styles.emptyPanel}>
            <EmptyState
              title={error ? "Listings unavailable" : "No listings found"}
              message={
                error
                  ? "Check your connection and try again."
                  : "There are no product listings to show right now."
              }
            />
            <Pressable
              accessibilityRole="button"
              onPress={() => loadProducts()}
              style={styles.retryButton}
            >
              <Text style={styles.retryText}>Try again</Text>
            </Pressable>
          </Panel>
        )}

        <Text style={styles.disclaimer}>
          Selecting a listing opens an external retailer. Purchases, payments, and
          seller services are not handled in this app.
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  content: { padding: 20, paddingBottom: 32 },
  intro: { flexDirection: "row", alignItems: "center", marginTop: 2 },
  iconCircle: {
    width: 54,
    height: 54,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#EAF4F1",
    marginRight: 14,
  },
  introCopy: { flex: 1 },
  introTitle: { color: colors.ink, fontSize: 15, fontWeight: "800" },
  introBody: { color: colors.muted, fontSize: 12, lineHeight: 18, marginTop: 4 },
  sectionHeading: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 10,
    marginBottom: 12,
  },
  sectionTitle: { color: colors.ink, fontSize: 17, fontWeight: "800" },
  resultCount: { color: colors.muted, fontSize: 12, fontWeight: "600" },
  loading: { alignItems: "center", paddingVertical: 36 },
  loadingText: { color: colors.muted, fontSize: 13, marginTop: 10 },
  productCard: {
    flexDirection: "row",
    padding: 12,
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 12,
  },
  pressed: { opacity: 0.82 },
  productImage: {
    width: 94,
    height: 110,
    borderRadius: 12,
    backgroundColor: "#F1F6F4",
  },
  imagePlaceholder: { alignItems: "center", justifyContent: "center" },
  productDetails: { flex: 1, marginLeft: 12, justifyContent: "center" },
  productSource: {
    color: colors.primary,
    fontSize: 11,
    fontWeight: "800",
    marginBottom: 4,
  },
  productTitle: { color: colors.ink, fontSize: 13, lineHeight: 18, fontWeight: "700" },
  productMeta: { flexDirection: "row", alignItems: "center", marginTop: 7 },
  productPrice: { color: colors.ink, fontSize: 14, fontWeight: "800", marginRight: 10 },
  rating: { flexDirection: "row", alignItems: "center" },
  ratingText: { color: colors.muted, fontSize: 12, marginLeft: 3 },
  openLink: { flexDirection: "row", alignItems: "center", marginTop: 9 },
  openLinkText: { color: colors.primary, fontSize: 12, fontWeight: "800", marginRight: 5 },
  emptyPanel: { paddingHorizontal: 20 },
  retryButton: {
    alignSelf: "center",
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: "#EAF4F1",
  },
  retryText: { color: colors.primaryDark, fontSize: 13, fontWeight: "800" },
  disclaimer: {
    color: colors.muted,
    textAlign: "center",
    fontSize: 11,
    lineHeight: 16,
    marginTop: 8,
  },
});
