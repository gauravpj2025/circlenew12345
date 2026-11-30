import { useState } from "react";
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { router } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { useAuth } from "../context/AuthContext";
import { getErrorMessage } from "../services/api";
import { colors } from "../theme";
import { ErrorBanner, PrimaryButton, TextField } from "../components/Ui";

export default function RegisterScreen() {
  const { register } = useAuth();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const submit = async () => {
    setError("");
    if (password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }
    setSubmitting(true);
    try {
      const response = await register(name.trim(), email.trim(), password);
      Alert.alert("Account created", response.data.message || "Registration successful. Please sign in.");
      router.replace("/(auth)/login");
    } catch (requestError) {
      setError(getErrorMessage(requestError, "Registration failed."));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Pressable onPress={() => router.back()} accessibilityRole="button">
            <Text style={styles.back}>‹  Back to sign in</Text>
          </Pressable>
          <View style={styles.brandMark}><Text style={styles.brandLetters}>SC</Text></View>
          <Text style={styles.heading}>Create your account</Text>
          <Text style={styles.subheading}>Join the SafeCircle community.</Text>
          <ErrorBanner message={error} />
          <TextField
            label="Full name"
            value={name}
            onChangeText={setName}
            placeholder="Your name"
            autoCapitalize="words"
            autoComplete="name"
            textContentType="name"
          />
          <TextField
            label="Email address"
            value={email}
            onChangeText={setEmail}
            placeholder="you@example.com"
            keyboardType="email-address"
            autoCapitalize="none"
            autoComplete="email"
            textContentType="emailAddress"
          />
          <TextField
            label="Password (at least 8 characters)"
            value={password}
            onChangeText={setPassword}
            placeholder="Create a password"
            secureTextEntry
            autoComplete="new-password"
            textContentType="newPassword"
          />
          <PrimaryButton title="Create account" onPress={submit} loading={submitting} />
          <View style={styles.footer}>
            <Text style={styles.footerText}>Already have an account? </Text>
            <Pressable onPress={() => router.replace("/(auth)/login")}>
              <Text style={styles.link}>Sign in</Text>
            </Pressable>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  flex: { flex: 1 },
  content: { flexGrow: 1, justifyContent: "center", padding: 24 },
  back: { color: colors.primary, fontSize: 14, fontWeight: "700", marginBottom: 24 },
  brandMark: { width: 52, height: 52, borderRadius: 16, alignItems: "center", justifyContent: "center", backgroundColor: colors.primary, marginBottom: 20 },
  brandLetters: { color: "#fff", fontSize: 17, fontWeight: "800" },
  heading: { color: colors.ink, fontSize: 29, lineHeight: 35, fontWeight: "800" },
  subheading: { color: colors.muted, fontSize: 15, lineHeight: 21, marginTop: 7, marginBottom: 24 },
  footer: { flexDirection: "row", alignItems: "center", justifyContent: "center", marginTop: 24 },
  footerText: { color: colors.muted, fontSize: 14 },
  link: { color: colors.primary, fontWeight: "700", fontSize: 14 },
});
