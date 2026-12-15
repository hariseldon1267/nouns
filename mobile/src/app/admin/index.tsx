import { useRouter } from "expo-router"
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native"
import { SafeAreaView } from "react-native-safe-area-context"

import { useAdminGuard } from "@/admin/use-admin-guard"

// Admin dashboard — entry point with cards into the users and words screens.
// Ported from frontend/pages/admin/index.tsx. Non-admins are redirected out by
// the guard before any of this renders.
export default function AdminHome() {
  const router = useRouter()
  const status = useAdminGuard()

  if (status === "checking") {
    return (
      <SafeAreaView style={[styles.safe, styles.center]}>
        <ActivityIndicator color="#fff" />
      </SafeAreaView>
    )
  }

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.content}>
        <Pressable onPress={() => router.back()} hitSlop={8}>
          <Text style={styles.back}>‹ Back</Text>
        </Pressable>
        <Text testID="admin-title" style={styles.title}>
          Admin Panel
        </Text>

        <Pressable style={styles.card} onPress={() => router.push("/admin/users")}>
          <Text style={styles.cardTitle}>User Management</Text>
          <Text style={styles.cardSub}>Browse players, ratings and stats</Text>
        </Pressable>

        <Pressable style={styles.card} onPress={() => router.push("/admin/words")}>
          <Text style={styles.cardTitle}>Word Dictionary</Text>
          <Text style={styles.cardSub}>Search, add and remove words</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: "#111" },
  center: { alignItems: "center", justifyContent: "center" },
  content: { padding: 20, gap: 16 },
  back: { color: "#9ca3af", fontSize: 16 },
  title: { color: "#fff", fontSize: 24, fontWeight: "700" },
  card: { backgroundColor: "#1f2937", borderRadius: 12, padding: 20, gap: 6 },
  cardTitle: { color: "#fff", fontSize: 18, fontWeight: "700" },
  cardSub: { color: "#9ca3af", fontSize: 13 }
})
