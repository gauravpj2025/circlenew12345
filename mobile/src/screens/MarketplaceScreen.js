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
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { EmptyState, ErrorBanner, Panel, ScreenTitle } from "../components/Ui";
import api, { getErrorMessage } from "../services/api";
import { colors } from "../theme";

const DEFAULT_CATEGORIES = [
  { id: "all", label: "All" },
  { id: "personal-alarms", label: "Personal alarms" },
  { id: "wearable-sos", label: "Wearable SOS" },
  { id: "gps-trackers", label: "GPS trackers" },
  { id: "travel-safety", label: "Travel safety" },
];

export default function MarketplaceScreen() {
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState(DEFAULT_CATEGORIES);
  const [searchText, setSearchText] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("all");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  const requestProducts = useCallback(async (search, category, signal) => {
    const response = await api.get("/marketplace/products", {
      params: { search, category },
      signal,
      timeout: 14000,
      skipSafeRetries: true,
    });
    return response.data;
  }, []);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const delay = searchText.trim() ? 500 : 0;
    const timer = setTimeout(() => {
      setLoading(true);
      setError("");
      requestProducts(searchText.trim(), selectedCategory, controller.signal)
        .then((data) => {
          if (!active) return;
          setProducts(Array.isArray(data?.products) ? data.products : []);
          if (Array.isArray(data?.categories) && data.categories.length > 0) {
            setCategories(data.categories);
          }
        })
        .catch((requestError) => {
          if (active) {
            setError(getErrorMessage(requestError, "Could not load marketplace products."));
          }
        })
        .finally(() => {
          if (active) {
            setLoading(false);
            setRefreshing(false);
          }
        });
    }, delay);
    return () => {
      active = false;
      clearTimeout(timer);
      controller.abort();
    };
  }, [requestProducts, searchText, selectedCategory, reloadKey]);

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

  const refreshProducts = () => {
    setRefreshing(true);
    setReloadKey((key) => key + 1);
  };

  const retryProducts = () => {
    setReloadKey((key) => key + 1);
  };

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={refreshProducts}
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

        <View style={styles.searchBox}>
          <Ionicons name="search-outline" size={19} color={colors.muted} />
          <TextInput
            accessibilityLabel="Search safety products"
            value={searchText}
            onChangeText={setSearchText}
            placeholder="Search safety products"
            placeholderTextColor="#91A09C"
            returnKeyType="search"
            style={styles.searchInput}
          />
          {searchText.length > 0 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Clear search"
              onPress={() => setSearchText("")}
              hitSlop={8}
            >
              <Ionicons name="close-circle" size={20} color={colors.muted} />
            </Pressable>
          ) : null}
        </View>

        <Text style={styles.categoryLabel}>Categories</Text>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.categoryList}
        >
          {categories.map((option) => {
            const selected = option.id === selectedCategory;
            return (
              <Pressable
                key={option.id}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                onPress={() => setSelectedCategory(option.id)}
                style={[styles.categoryChip, selected && styles.categoryChipSelected]}
              >
                <Text style={[styles.categoryText, selected && styles.categoryTextSelected]}>
                  {option.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        <View style={styles.sectionHeading}>
          <Text style={styles.sectionTitle}>
            {searchText.trim() ? "Search results" : "Product listings"}
          </Text>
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
              title={error ? "Listings unavailable" : "No products found"}
              message={
                error
                  ? "Check your connection and try again."
                  : searchText.trim()
                    ? `No products match “${searchText.trim()}”. Try another search.`
                    : "Try another category or check back later."
              }
            />
            <Pressable
              accessibilityRole="button"
              onPress={retryProducts}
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
  searchBox: {
    minHeight: 50,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    backgroundColor: colors.surface,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 16,
  },
  searchInput: { flex: 1, color: colors.ink, fontSize: 14, paddingVertical: 11, marginLeft: 9 },
  categoryLabel: { color: colors.ink, fontSize: 14, fontWeight: "800", marginBottom: 9 },
  categoryList: { paddingBottom: 8, paddingRight: 20 },
  categoryChip: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 20,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    marginRight: 8,
  },
  categoryChipSelected: { backgroundColor: colors.primary, borderColor: colors.primary },
  categoryText: { color: colors.muted, fontSize: 12, fontWeight: "700" },
  categoryTextSelected: { color: "#FFFFFF" },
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
