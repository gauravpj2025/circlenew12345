import { Ionicons } from "@expo/vector-icons";
import {
  Alert,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { colors } from "../theme";

const developers = [
  {
    name: "Kaushal Pratap Singh",
    role: "Open Source Contributor in curl",
    initials: "KS",
    github: {
      label: "kaushal-pratap",
      url: "https://github.com/kaushal-pratap",
    },
    linkedin: {
      label: "kaushalpratap",
      url: "https://www.linkedin.com/in/kaushalpratap",
    },
  },
  {
    name: "Gaurav Agarwal",
    role: "Full stack developer",
    initials: "GA",
    github: {
      label: "gauravpj2025",
      url: "https://github.com/gauravpj2025",
    },
    linkedin: {
      label: "LinkedIn profile",
      url: "https://www.linkedin.com/in/gaurav-agarwal-a53404320/",
    },
  },
];

const pillars = [
  {
    icon: "radio-outline",
    title: "Help, closer to home",
    text: "A nearby community can be the first to notice an emergency. SafeCircle is designed to help people reach one another when every moment matters.",
  },
  {
    icon: "navigate-outline",
    title: "Make the next step clearer",
    text: "Share an SOS, understand where help is gathering, and find nearby emergency services from one place.",
  },
  {
    icon: "people-outline",
    title: "Safer through connection",
    text: "A thoughtful, community-powered approach can turn a call for help into coordinated support.",
  },
];

const features = [
  "SOS alerts and nearby responder coordination",
  "Live incident maps with ringing and responding devices",
  "Issue-linked chat that closes when the emergency is resolved",
  "Community safety reports with map-based zones",
  "Nearby emergency-service listings and helplines",
];

const architecture = [
  ["Mobile app", "Expo and React Native"],
  ["Backend", "Node.js and Express REST API"],
  ["Live updates", "Socket.IO event connections"],
  ["Data", "MongoDB"],
  ["Maps and places", "React Native Maps and server-side ScrapingDog integration"],
  ["Hosting", "Render"],
];

async function openProfile(url) {
  try {
    await Linking.openURL(url);
  } catch {
    Alert.alert("Could not open link", "Please check that a browser is available and try again.");
  }
}

function SocialLink({ icon, label, url }) {
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={`Open ${label}`}
      onPress={() => openProfile(url)}
      style={({ pressed }) => [styles.socialLink, pressed && styles.pressed]}
    >
      <Ionicons name={icon} size={15} color={colors.primary} />
      <Text style={styles.socialLabel} numberOfLines={1}>{label}</Text>
      <Ionicons name="arrow-up-outline" size={13} color={colors.muted} />
    </Pressable>
  );
}

function SectionHeading({ eyebrow, title, subtitle }) {
  return (
    <View style={styles.sectionHeading}>
      <Text style={styles.eyebrow}>{eyebrow}</Text>
      <Text style={styles.sectionTitle}>{title}</Text>
      {subtitle ? <Text style={styles.sectionSubtitle}>{subtitle}</Text> : null}
    </View>
  );
}

export default function DonateScreen() {
  return (
    <SafeAreaView style={styles.safeArea} edges={["top"]}>
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.topline}>
          <View style={styles.brandIcon}>
            <Ionicons name="heart" size={17} color="#FFFFFF" />
          </View>
          <Text style={styles.brandName}>SAFECIRCLE</Text>
        </View>

        <View style={styles.hero}>
          <View style={styles.heroDecoration} />
          <View style={styles.coffeeMark}>
            <Ionicons name="cafe" size={24} color={colors.primaryDark} />
          </View>
          <Text style={styles.heroEyebrow}>A LITTLE SUPPORT GOES A LONG WAY</Text>
          <Text style={styles.heroTitle}>Buy us a coffee</Text>
          <Text style={styles.heroCopy}>
            We’re building a more connected way to find help. Thanks for being
            here, believing in the mission, and helping SafeCircle grow.
          </Text>
        </View>

        <SectionHeading
          eyebrow="THE PEOPLE BEHIND IT"
          title="Meet the developers"
          subtitle="Built with care by people who believe technology can bring help closer."
        />
        <View style={styles.developerList}>
          {developers.map((developer, index) => (
            <View key={developer.name} style={styles.developerCard}>
              <View style={[styles.avatar, index === 1 && styles.avatarAlternate]}>
                <Text style={styles.avatarText}>{developer.initials}</Text>
              </View>
              <View style={styles.developerInfo}>
                <Text style={styles.developerName}>{developer.name}</Text>
                <Text style={styles.developerRole}>{developer.role}</Text>
                <View style={styles.socialRow}>
                  <SocialLink icon="logo-github" {...developer.github} />
                  <SocialLink icon="logo-linkedin" {...developer.linkedin} />
                </View>
              </View>
            </View>
          ))}
        </View>

        <View style={styles.missionCard}>
          <View style={styles.missionIcon}>
            <Ionicons name="sparkles-outline" size={19} color={colors.primary} />
          </View>
          <Text style={styles.missionEyebrow}>WHY SAFECIRCLE EXISTS</Text>
          <Text style={styles.missionTitle}>Help shouldn’t feel far away.</Text>
          <Text style={styles.missionCopy}>
            In a difficult moment, knowing who is nearby and how to reach them
            can make a real difference. SafeCircle brings emergency awareness,
            location, and community coordination together—so people can act
            with more clarity and care.
          </Text>
        </View>

        <SectionHeading
          eyebrow="OUR NORTH STAR"
          title="A safer circle, together"
          subtitle="A mission shaped around people, not just technology."
        />
        <View style={styles.pillarList}>
          {pillars.map((pillar, index) => (
            <View key={pillar.title} style={styles.pillar}>
              <View style={styles.pillarIcon}>
                <Ionicons name={pillar.icon} size={19} color={colors.primary} />
              </View>
              <View style={styles.pillarCopy}>
                <Text style={styles.pillarTitle}>{pillar.title}</Text>
                <Text style={styles.pillarText}>{pillar.text}</Text>
              </View>
              {index < pillars.length - 1 ? <View style={styles.pillarDivider} /> : null}
            </View>
          ))}
        </View>

        <SectionHeading
          eyebrow="MADE FOR REAL MOMENTS"
          title="What SafeCircle brings together"
          subtitle="A growing set of tools for awareness, connection, and action."
        />
        <View style={styles.featureCard}>
          {features.map((feature, index) => (
            <View key={feature} style={[styles.featureRow, index > 0 && styles.featureRowBorder]}>
              <View style={styles.checkIcon}>
                <Ionicons name="checkmark" size={13} color={colors.primary} />
              </View>
              <Text style={styles.featureText}>{feature}</Text>
            </View>
          ))}
        </View>

        <View style={styles.closingCard}>
          <Ionicons name="heart-outline" size={21} color={colors.primary} />
          <Text style={styles.closingTitle}>Thanks for being part of the circle.</Text>
          <Text style={styles.closingCopy}>
            Your encouragement, feedback, and kindness help us keep building.
          </Text>
        </View>

        <View style={styles.technicalSection}>
          <View style={styles.technicalRule} />
          <SectionHeading
            eyebrow="FOR THE CURIOUS"
            title="Under the hood"
            subtitle="The technology and architecture supporting the experience."
          />
          <View style={styles.architectureCard}>
            {architecture.map(([label, value], index) => (
              <View
                key={label}
                style={[styles.architectureRow, index > 0 && styles.architectureRowBorder]}
              >
                <Text style={styles.architectureLabel}>{label}</Text>
                <Text style={styles.architectureValue}>{value}</Text>
              </View>
            ))}
          </View>
          <View style={styles.architectureNote}>
            <Ionicons name="git-network-outline" size={17} color={colors.primary} />
            <Text style={styles.architectureNoteText}>
              The app communicates with the backend over authenticated APIs;
              Socket.IO carries real-time incident and coordination updates.
              The backend connects to the database and external place-search
              services.
            </Text>
          </View>
        </View>

        <Text style={styles.footer}>Made with care · SafeCircle</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.background },
  content: { paddingHorizontal: 20, paddingTop: 9, paddingBottom: 36 },
  topline: { flexDirection: "row", alignItems: "center", marginBottom: 17 },
  brandIcon: { width: 30, height: 30, borderRadius: 10, backgroundColor: colors.primary, alignItems: "center", justifyContent: "center", marginRight: 9 },
  brandName: { color: colors.primaryDark, fontSize: 11, fontWeight: "900", letterSpacing: 1.6 },
  hero: { overflow: "hidden", backgroundColor: "#E8F2EE", borderRadius: 25, padding: 22, marginBottom: 31, borderWidth: 1, borderColor: "#DCEBE5" },
  heroDecoration: { position: "absolute", width: 190, height: 190, borderRadius: 95, backgroundColor: "#D9EAE2", right: -78, top: -76 },
  coffeeMark: { width: 47, height: 47, borderRadius: 16, backgroundColor: "#FFFFFF", alignItems: "center", justifyContent: "center", marginBottom: 20 },
  heroEyebrow: { color: colors.primary, fontSize: 9, fontWeight: "900", letterSpacing: 1.5, marginBottom: 8 },
  heroTitle: { color: colors.ink, fontSize: 31, lineHeight: 37, fontWeight: "800", letterSpacing: -0.8 },
  heroCopy: { color: "#526964", fontSize: 14, lineHeight: 21, marginTop: 10, maxWidth: 320 },
  sectionHeading: { marginBottom: 14 },
  eyebrow: { color: colors.primary, fontSize: 9, fontWeight: "900", letterSpacing: 1.5, marginBottom: 6 },
  sectionTitle: { color: colors.ink, fontSize: 22, lineHeight: 28, fontWeight: "800", letterSpacing: -0.35 },
  sectionSubtitle: { color: colors.muted, fontSize: 13, lineHeight: 19, marginTop: 5 },
  developerList: { gap: 11, marginBottom: 30 },
  developerCard: { flexDirection: "row", backgroundColor: colors.surface, borderRadius: 19, borderWidth: 1, borderColor: colors.border, padding: 15 },
  avatar: { width: 46, height: 46, borderRadius: 16, backgroundColor: "#DDF0E9", alignItems: "center", justifyContent: "center", marginRight: 12 },
  avatarAlternate: { backgroundColor: "#EAE8F6" },
  avatarText: { color: colors.primaryDark, fontSize: 14, fontWeight: "900" },
  developerInfo: { flex: 1, minWidth: 0 },
  developerName: { color: colors.ink, fontSize: 15, fontWeight: "800" },
  developerRole: { color: colors.muted, fontSize: 12, marginTop: 3 },
  socialRow: { flexDirection: "row", flexWrap: "wrap", gap: 7, marginTop: 11 },
  socialLink: { maxWidth: "100%", flexDirection: "row", alignItems: "center", gap: 5, backgroundColor: "#F3F8F6", borderWidth: 1, borderColor: colors.border, borderRadius: 9, paddingVertical: 6, paddingHorizontal: 8 },
  socialLabel: { color: colors.primaryDark, fontSize: 10, fontWeight: "700", flexShrink: 1 },
  pressed: { opacity: 0.65 },
  missionCard: { backgroundColor: colors.primaryDark, borderRadius: 22, padding: 21, marginBottom: 30 },
  missionIcon: { width: 38, height: 38, borderRadius: 13, backgroundColor: "#E5F3EE", alignItems: "center", justifyContent: "center", marginBottom: 16 },
  missionEyebrow: { color: "#A9D9C9", fontSize: 9, fontWeight: "900", letterSpacing: 1.4 },
  missionTitle: { color: "#FFFFFF", fontSize: 23, lineHeight: 29, fontWeight: "800", marginTop: 7 },
  missionCopy: { color: "#D7E9E3", fontSize: 13, lineHeight: 20, marginTop: 9 },
  pillarList: { backgroundColor: colors.surface, borderRadius: 19, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 15, paddingVertical: 4, marginBottom: 30 },
  pillar: { flexDirection: "row", alignItems: "flex-start", paddingVertical: 14 },
  pillarIcon: { width: 38, height: 38, borderRadius: 13, backgroundColor: "#EFF7F3", alignItems: "center", justifyContent: "center", marginRight: 11 },
  pillarCopy: { flex: 1 },
  pillarTitle: { color: colors.ink, fontSize: 13, fontWeight: "800" },
  pillarText: { color: colors.muted, fontSize: 11, lineHeight: 16, marginTop: 4 },
  pillarDivider: { position: "absolute", left: 49, right: 0, bottom: 0, height: 1, backgroundColor: colors.border },
  featureCard: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: 19, paddingHorizontal: 15, marginBottom: 27 },
  featureRow: { flexDirection: "row", alignItems: "center", paddingVertical: 13 },
  featureRowBorder: { borderTopWidth: 1, borderTopColor: colors.border },
  checkIcon: { width: 22, height: 22, borderRadius: 8, backgroundColor: "#E8F4EF", alignItems: "center", justifyContent: "center", marginRight: 10 },
  featureText: { flex: 1, color: colors.ink, fontSize: 12, lineHeight: 18, fontWeight: "600" },
  closingCard: { alignItems: "center", backgroundColor: "#F0F6F3", borderRadius: 19, padding: 19, marginBottom: 33 },
  closingTitle: { color: colors.ink, fontSize: 15, fontWeight: "800", textAlign: "center", marginTop: 9 },
  closingCopy: { color: colors.muted, fontSize: 12, lineHeight: 18, textAlign: "center", marginTop: 5 },
  technicalSection: { marginTop: 1 },
  technicalRule: { height: 1, backgroundColor: colors.border, marginBottom: 25 },
  architectureCard: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: 18, paddingHorizontal: 14 },
  architectureRow: { paddingVertical: 12 },
  architectureRowBorder: { borderTopWidth: 1, borderTopColor: colors.border },
  architectureLabel: { color: colors.muted, fontSize: 10, fontWeight: "700", marginBottom: 4 },
  architectureValue: { color: colors.ink, fontSize: 12, lineHeight: 17, fontWeight: "700" },
  architectureNote: { flexDirection: "row", alignItems: "flex-start", gap: 9, backgroundColor: "#EDF5F1", borderRadius: 14, padding: 13, marginTop: 11 },
  architectureNoteText: { flex: 1, color: "#526964", fontSize: 11, lineHeight: 17 },
  footer: { color: colors.muted, fontSize: 10, textAlign: "center", marginTop: 27 },
});
