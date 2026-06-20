import { useRouter } from "expo-router"
import { useEffect, useMemo, useState } from "react"
import { ActivityIndicator, FlatList, Modal, Pressable, StyleSheet, Text, TextInput, View } from "react-native"
import { SafeAreaView } from "react-native-safe-area-context"

import { AdminUser, listUsers } from "@/admin/api"
import { useAdminGuard } from "@/admin/use-admin-guard"
import { countryCodeToFlag } from "@/lib/country"

// Admin → user management. Ported from frontend/pages/admin/users.tsx + the
// AdminUserCard detail modal. The web 6-column table becomes a searchable list of
// cards (tables don't fit a phone); tapping a card opens the detail modal.
export default function AdminUsers() {
  const router = useRouter()
  const status = useAdminGuard()

  const [users, setUsers] = useState<AdminUser[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [search, setSearch] = useState("")
  const [selected, setSelected] = useState<AdminUser | null>(null)

  useEffect(() => {
    if (status !== "ok") return
    let cancelled = false
    listUsers()
      .then((u) => {
        if (!cancelled) {
          setUsers(u)
          setLoading(false)
        }
      })
      .catch(() => {
        if (!cancelled) {
          setError("Failed to load users")
          setLoading(false)
        }
      })
    return () => {
      cancelled = true
    }
  }, [status])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return users
    return users.filter((u) => u.email.toLowerCase().includes(q))
  }, [users, search])

  if (status === "checking") {
    return (
      <SafeAreaView style={[styles.safe, styles.center]}>
        <ActivityIndicator color="#fff" />
      </SafeAreaView>
    )
  }

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} hitSlop={8}>
          <Text style={styles.back}>‹ Back</Text>
        </Pressable>
        <Text style={styles.title}>Users</Text>
        <Text style={styles.count}>{search ? `${filtered.length} match` : `${users.length} total`}</Text>
      </View>

      <TextInput
        style={styles.search}
        value={search}
        onChangeText={setSearch}
        placeholder="Search by email…"
        placeholderTextColor="#9ca3af"
        autoCapitalize="none"
      />

      {loading ? (
        <ActivityIndicator style={styles.loading} color="#fff" />
      ) : error ? (
        <Text style={styles.error}>{error}</Text>
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={(u) => u._id}
          contentContainerStyle={styles.list}
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={<Text style={styles.empty}>No users found.</Text>}
          renderItem={({ item }) => (
            <Pressable style={styles.row} onPress={() => setSelected(item)}>
              <View style={styles.rowMain}>
                <Text style={styles.email} numberOfLines={1}>
                  {item.country ? countryCodeToFlag(item.country) + " " : ""}
                  {item.email}
                </Text>
                <Text style={styles.sub}>
                  Rating {item.rating} · {item.wins}W {item.losses}L {item.draws}D
                </Text>
              </View>
              <View style={[styles.badge, item.role === "admin" ? styles.badgeAdmin : styles.badgeUser]}>
                <Text style={styles.badgeText}>{item.role}</Text>
              </View>
            </Pressable>
          )}
        />
      )}

      <UserDetailModal user={selected} onClose={() => setSelected(null)} />
    </SafeAreaView>
  )
}

function UserDetailModal({ user, onClose }: { user: AdminUser | null; onClose: () => void }) {
  const totalGames = user ? user.wins + user.losses + user.draws : 0
  const winRate = totalGames > 0 ? Math.round(((user?.wins ?? 0) / totalGames) * 100) : 0
  return (
    <Modal visible={!!user} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.modalBackdrop} onPress={onClose}>
        <View style={styles.modalCard}>
          <Text style={styles.modalEmail}>{user?.email}</Text>
          {user?.userName ? <Text style={styles.modalUserName}>@{user.userName}</Text> : null}
          {user?.role === "admin" ? (
            <View style={[styles.badge, styles.badgeAdmin, styles.badgeStandalone]}>
              <Text style={styles.badgeText}>admin</Text>
            </View>
          ) : null}
          <View style={styles.modalStatsRow}>
            <ModalStat label="Rating" value={`${user?.rating ?? 0}`} color="#60a5fa" />
            <ModalStat label="Games" value={`${totalGames}`} color="#fff" />
            <ModalStat label="Win rate" value={`${winRate}%`} color="#d4a017" />
          </View>
          <View style={styles.modalStatsRow}>
            <ModalStat label="Wins" value={`${user?.wins ?? 0}`} color="#2e7d32" />
            <ModalStat label="Losses" value={`${user?.losses ?? 0}`} color="#c62828" />
            <ModalStat label="Draws" value={`${user?.draws ?? 0}`} color="#9ca3af" />
          </View>
        </View>
      </Pressable>
    </Modal>
  )
}

function ModalStat({ label, value, color }: { label: string; value: string; color: string }) {
  return (
    <View style={styles.modalStat}>
      <Text style={styles.modalStatLabel}>{label}</Text>
      <Text style={[styles.modalStatValue, { color }]}>{value}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: "#111" },
  center: { alignItems: "center", justifyContent: "center" },
  header: { flexDirection: "row", alignItems: "center", gap: 12, padding: 16 },
  back: { color: "#9ca3af", fontSize: 16 },
  title: { color: "#fff", fontSize: 20, fontWeight: "700", flex: 1 },
  count: { color: "#9ca3af", fontSize: 13 },
  search: {
    marginHorizontal: 16,
    marginBottom: 8,
    backgroundColor: "#1f2937",
    color: "#fff",
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 16
  },
  loading: { marginTop: 24 },
  error: { color: "#f87171", textAlign: "center", marginTop: 24 },
  empty: { color: "#9ca3af", textAlign: "center", marginTop: 24 },
  list: { paddingHorizontal: 16, paddingBottom: 24, gap: 8 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: "#1f2937",
    borderRadius: 10,
    padding: 12
  },
  rowMain: { flex: 1 },
  email: { color: "#fff", fontSize: 15, fontWeight: "600" },
  sub: { color: "#9ca3af", fontSize: 13, marginTop: 2 },
  badge: { borderRadius: 6, paddingHorizontal: 8, paddingVertical: 3 },
  badgeStandalone: { alignSelf: "center", marginTop: 8 },
  badgeAdmin: { backgroundColor: "#6d28d9" },
  badgeUser: { backgroundColor: "#374151" },
  badgeText: { color: "#fff", fontSize: 11, fontWeight: "700", textTransform: "capitalize" },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.75)",
    alignItems: "center",
    justifyContent: "center",
    padding: 24
  },
  modalCard: {
    backgroundColor: "#1f2937",
    borderColor: "#374151",
    borderWidth: 1,
    borderRadius: 14,
    padding: 24,
    width: "100%",
    maxWidth: 360,
    gap: 12
  },
  modalEmail: { color: "#fff", fontSize: 18, fontWeight: "700", textAlign: "center" },
  modalUserName: { color: "#9ca3af", fontSize: 14, textAlign: "center", marginTop: -8 },
  modalStatsRow: { flexDirection: "row", justifyContent: "space-around" },
  modalStat: { alignItems: "center" },
  modalStatLabel: { color: "#9ca3af", fontSize: 12 },
  modalStatValue: { fontSize: 18, fontWeight: "700", marginTop: 2 }
})
