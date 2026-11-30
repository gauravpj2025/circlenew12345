import { useState } from "react";
import {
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

export default function LoginScreen() {
  const { login } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const submit = async () => {
    setError("");
    setSubmitting(true);
    try {
      await login(email.trim(), password);
    } catch (requestError) {
      setError(getErrorMessage(requestError, "Login failed."));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.brandMark}><Text style={styles.brandLetters}>SC</Text></View>
          <Text style={styles.brandName}>SafeCircle</Text>
          <Text style={styles.heading}>Welcome back</Text>
          <Text style={styles.subheading}>Sign in to your community safety network.</Text>
          <ErrorBanner message={error} />
          <TextField
            label="Email address"
            value={email}
            onChangeText={setEmail}
            placeholder="you@example.com"
            keyboardType="email-address"
            autoCapitalize="none"
            autoComplete="email"
            textContentType="emailAddress"
            returnKeyType="next"
          />
          <TextField
            label="Password"
            value={password}
            onChangeText={setPassword}
            placeholder="Your password"
            secureTextEntry
            autoComplete="password"
            textContentType="password"
            onSubmitEditing={submit}
            returnKeyType="done"
          />
          <PrimaryButton title="Sign in" onPress={submit} loading={submitting} />
          <View style={styles.footer}>
                  <Text style={styles.footerText}>New to SafeCircle? </Text>
                  <Pressable onPress={() => router.push("/(auth)/register")}>
              <Text style={styles.link}>Create an account</Text>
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
  brandMark: { width: 52, height: 52, borderRadius: 16, alignItems: "center", justifyContent: "center", backgroundColor: colors.primary, marginBottom: 10 },
  brandLetters: { color: "#fff", fontSize: 17, fontWeight: "800" },
  brandName: { color: colors.primary, fontSize: 14, fontWeight: "800", letterSpacing: 0.3, marginBottom: 32 },
  heading: { color: colors.ink, fontSize: 30, lineHeight: 36, fontWeight: "800" },
  subheading: { color: colors.muted, fontSize: 15, lineHeight: 21, marginTop: 7, marginBottom: 26 },
  footer: { flexDirection: "row", alignItems: "center", justifyContent: "center", marginTop: 24 },
  footerText: { color: colors.muted, fontSize: 14 },
  link: { color: colors.primary, fontWeight: "700", fontSize: 14 },
});
