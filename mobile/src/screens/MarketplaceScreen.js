import { Ionicons } from "@expo/vector-icons";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Panel, ScreenTitle } from "../components/Ui";
import { colors } from "../theme";

export default function MarketplaceScreen() {
  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <ScrollView contentContainerStyle={styles.content}>
        <ScreenTitle
          eyebrow="Coming soon"
          title="Marketplace"
          subtitle="A community space for useful local resources."
        />
        <Panel style={styles.hero}>
          <View style={styles.iconCircle}>
            <Ionicons name="storefront-outline" size={30} color={colors.primary} />
          </View>
          <Text style={styles.heroTitle}>A safer way to support one another</Text>
          <Text style={styles.body}>
            We’re preparing a place for community resources. Marketplace features
            are not available yet.
          </Text>
          <View style={styles.status}>
            <View style={styles.statusDot} />
            <Text style={styles.statusText}>Marketplace is in development</Text>
          </View>
        </Panel>
        <Text style={styles.note}>
          No listings, payments, orders, or seller tools are enabled.
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  content: { padding: 20, paddingBottom: 32 },
  hero: { alignItems: "center", paddingVertical: 34, paddingHorizontal: 24, marginTop: 8 },
  iconCircle: { width: 66, height: 66, borderRadius: 22, alignItems: "center", justifyContent: "center", backgroundColor: "#EAF4F1", marginBottom: 18 },
  heroTitle: { color: colors.ink, fontSize: 20, lineHeight: 26, fontWeight: "800", textAlign: "center" },
  body: { color: colors.muted, fontSize: 14, lineHeight: 21, textAlign: "center", marginTop: 10 },
  status: { flexDirection: "row", alignItems: "center", marginTop: 25, paddingHorizontal: 13, paddingVertical: 9, borderRadius: 20, backgroundColor: "#F1F6F4" },
  statusDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.primary, marginRight: 8 },
  statusText: { color: colors.primaryDark, fontSize: 12, fontWeight: "700" },
  note: { color: colors.muted, fontSize: 12, textAlign: "center", lineHeight: 18, marginTop: 2 },
});
