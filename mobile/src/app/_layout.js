import { useEffect } from "react";
import { Stack, useRouter, useSegments } from "expo-router";
import { AuthProvider, useAuth } from "../context/AuthContext";

function NavigationRoot() {
  const { user, loading, sessionError } = useAuth();
  const segments = useSegments();
  const router = useRouter();

  useEffect(() => {
    if (loading || sessionError) return;
    const inAuth = segments[0] === "(auth)";
    const inTabs = segments[0] === "(tabs)";
    if (user && inAuth) router.replace("/(tabs)/alerts");
    else if (!user && inTabs) router.replace("/(auth)/login");
    else if (!user && segments.length === 0) router.replace("/(auth)/login");
  }, [loading, sessionError, user, segments, router]);

  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="index" />
      <Stack.Screen name="(auth)" />
      <Stack.Screen name="(tabs)" />
    </Stack>
  );
}

export default function RootLayout() {
  return (
    <AuthProvider>
      <NavigationRoot />
    </AuthProvider>
  );
}
