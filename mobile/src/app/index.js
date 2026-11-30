import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from "react-native";
import { Redirect } from "expo-router";
import { useAuth } from "../context/AuthContext";
import { colors } from "../theme";

export default function IndexRoute() {
  const { user, loading, sessionError, retrySession, signOut } = useAuth();

  const handleSignOut = async () => {
    try {
      await signOut();
    } catch (error) {
      Alert.alert("Sign out failed", error?.message || "Could not securely sign out.");
    }
  };

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={styles.muted}>Preparing your safety space…</Text>
      </View>
    );
  }
  if (sessionError) {
    return (
      <View style={styles.center}>
        <Text style={styles.title}>Can’t reconnect to SafeCircle</Text>
        <Text style={styles.muted}>Check your connection and try again.</Text>
        <Pressable onPress={retrySession} style={styles.button}>
          <Text style={styles.buttonText}>Try again</Text>
        </Pressable>
        <Pressable onPress={handleSignOut}><Text style={styles.signOut}>Sign out</Text></Pressable>
      </View>
    );
  }
  return <Redirect href={user ? "/(tabs)/alerts" : "/(auth)/login"} />;
}

const styles = StyleSheet.create({
  center: { flex: 1, justifyContent: "center", alignItems: "center", padding: 28, backgroundColor: colors.background },
  title: { color: colors.ink, fontSize: 21, fontWeight: "700" },
  muted: { color: colors.muted, fontSize: 14, marginTop: 10, textAlign: "center" },
  button: { backgroundColor: colors.primary, paddingHorizontal: 24, paddingVertical: 13, borderRadius: 12, marginTop: 22 },
  buttonText: { color: "#fff", fontWeight: "700" },
  signOut: { color: colors.primary, fontWeight: "600", marginTop: 18 },
});
