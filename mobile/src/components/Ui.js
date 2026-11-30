import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { colors } from "../theme";

export function ScreenTitle({ eyebrow, title, subtitle, right }) {
  return (
    <View style={styles.titleRow}>
      <View style={styles.titleCopy}>
        {eyebrow ? <Text style={styles.eyebrow}>{eyebrow.toUpperCase()}</Text> : null}
        <Text style={styles.title}>{title}</Text>
        {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
      </View>
      {right}
    </View>
  );
}

export function Panel({ children, style }) {
  return <View style={[styles.panel, style]}>{children}</View>;
}

export function PrimaryButton({ title, onPress, loading = false, disabled = false, tone = "primary" }) {
  const colorStyle = tone === "danger" ? styles.dangerButton : styles.primaryButton;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        styles.button,
        colorStyle,
        (disabled || loading) && styles.disabled,
        pressed && !disabled && !loading && styles.pressed,
      ]}
    >
      {loading ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>{title}</Text>}
    </Pressable>
  );
}

export function TextField({ label, style, multiline = false, ...props }) {
  return (
    <View style={styles.fieldWrap}>
      {label ? <Text style={styles.fieldLabel}>{label}</Text> : null}
      <TextInput
        {...props}
        multiline={multiline}
        placeholderTextColor="#91A09C"
        style={[styles.input, multiline && styles.multiline, style]}
      />
    </View>
  );
}

export function ErrorBanner({ message }) {
  if (!message) return null;
  return (
    <View accessibilityRole="alert" style={styles.errorBanner}>
      <Text style={styles.errorText}>{message}</Text>
    </View>
  );
}

export function EmptyState({ title, message }) {
  return (
    <View style={styles.empty}>
      <Text style={styles.emptyTitle}>{title}</Text>
      <Text style={styles.emptyText}>{message}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  titleRow: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", marginBottom: 20 },
  titleCopy: { flex: 1 },
  eyebrow: { color: colors.primary, fontSize: 11, fontWeight: "800", letterSpacing: 1.1, marginBottom: 5 },
  title: { color: colors.ink, fontSize: 27, lineHeight: 33, fontWeight: "800" },
  subtitle: { color: colors.muted, fontSize: 14, lineHeight: 20, marginTop: 5 },
  panel: { padding: 17, backgroundColor: colors.surface, borderRadius: 18, borderWidth: 1, borderColor: colors.border, marginBottom: 14 },
  button: { minHeight: 48, borderRadius: 12, alignItems: "center", justifyContent: "center", paddingHorizontal: 18 },
  primaryButton: { backgroundColor: colors.primary },
  dangerButton: { backgroundColor: colors.danger },
  buttonText: { color: "#fff", fontSize: 15, fontWeight: "700" },
  disabled: { opacity: 0.58 },
  pressed: { opacity: 0.86 },
  fieldWrap: { marginBottom: 14 },
  fieldLabel: { fontSize: 13, fontWeight: "700", color: colors.ink, marginBottom: 7 },
  input: { minHeight: 50, borderColor: colors.border, borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, color: colors.ink, backgroundColor: colors.surface, fontSize: 15 },
  multiline: { minHeight: 92, textAlignVertical: "top", paddingTop: 12 },
  errorBanner: { backgroundColor: colors.dangerSoft, borderColor: "#F5CDD1", borderWidth: 1, padding: 12, borderRadius: 12, marginBottom: 12 },
  errorText: { color: colors.danger, fontSize: 13, lineHeight: 18 },
  empty: { alignItems: "center", paddingHorizontal: 12, paddingVertical: 20 },
  emptyTitle: { color: colors.ink, fontWeight: "700", fontSize: 15 },
  emptyText: { color: colors.muted, fontSize: 13, lineHeight: 19, textAlign: "center", marginTop: 5 },
});
