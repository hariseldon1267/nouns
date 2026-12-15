import { useRouter } from "expo-router"
import { useEffect, useState } from "react"
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native"
import { SafeAreaView } from "react-native-safe-area-context"

import { checkAdmin } from "@/admin/api"
import { useAuth } from "@/auth/auth-context"
import { countryCodeToFlag } from "@/lib/country"
import { CountrySelectModal } from "@/profile/country-select-modal"
import { PassportsModal } from "@/profile/passports-modal"

// Profile / stats screen — pushed from the lobby. Shows the player's flag, name
// and W-L-D, with "Change country" + "Passports" actions. Country and passports
// are registered-user only (guests have no Bearer token), so for guests we hide
// those actions and show a sign-up hint instead. Ports the registered-user bits
// of frontend/components/Lobby.tsx + CountrySelect/PassportsModal.
export default function ProfileScreen() {
  const router = useRouter()
  const { email, userName, country, stats, isGuest } = useAuth()
  const [countryOpen, setCountryOpen] = useState(false)
  const [passportsOpen, setPassportsOpen] = useState(false)
  const [isAdmin, setIsAdmin] = useState(false)

  // Surface the admin entry point only for admins (guests never qualify).
  useEffect(() => {
    if (isGuest) return
    let cancelled = false
    checkAdmin().then((ok) => {
      if (!cancelled) setIsAdmin(ok)
    })
    return () => {
      cancelled = true
    }
  }, [isGuest])

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.content}>
        <Pressable testID="profile-back" onPress={() => router.back()} hitSlop={8}>
          <Text style={styles.back}>‹ Back</Text>
        </Pressable>

        <View style={styles.statsCard}>
          <View style={styles.nameRow}>
            {country ? <Text style={styles.flag}>{countryCodeToFlag(country)}</Text> : null}
            <Text style={styles.name}>{userName || email}</Text>
          </View>
          <View style={styles.statsRow}>
            <Stat label="Rating" value={stats.rating} color="#d4a017" />
            <Stat label="W" value={stats.wins} color="#2e7d32" />
            <Stat label="L" value={stats.losses} color="#c62828" />
            <Stat label="D" value={stats.draws} color="#555" />
          </View>
        </View>

        {isGuest ? (
          <Text style={styles.guestHint}>Sign up to set your country and collect passports.</Text>
        ) : (
          <>
            <Pressable
              testID="change-country"
              style={[styles.btn, styles.btnPrimary]}
              onPress={() => setCountryOpen(true)}
            >
              <Text style={styles.btnText}>Change country</Text>
            </Pressable>
            <Pressable
              testID="passports"
              style={[styles.btn, styles.btnNeutral]}
              onPress={() => setPassportsOpen(true)}
            >
              <Text style={styles.btnText}>Passports</Text>
            </Pressable>
            {isAdmin ? (
              <Pressable
                testID="profile-admin"
                style={[styles.btn, styles.btnAdmin]}
                onPress={() => router.push("/admin")}
              >
                <Text style={styles.btnText}>Admin Panel</Text>
              </Pressable>
            ) : null}
          </>
        )}
      </ScrollView>

      <CountrySelectModal visible={countryOpen} currentCountry={country} onClose={() => setCountryOpen(false)} />
      <PassportsModal visible={passportsOpen} onClose={() => setPassportsOpen(false)} />
    </SafeAreaView>
  )
}

function Stat({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={[styles.statValue, { color }]}>{value}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: "#111" },
  content: { padding: 20, gap: 16 },
  back: { color: "#9ca3af", fontSize: 16 },
  statsCard: { backgroundColor: "#1f2937", borderRadius: 12, padding: 16, gap: 10, alignItems: "center" },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  flag: { fontSize: 22 },
  name: { color: "#fff", fontSize: 18, fontWeight: "600" },
  statsRow: { flexDirection: "row", gap: 20 },
  stat: { alignItems: "center" },
  statLabel: { color: "#9ca3af", fontSize: 12 },
  statValue: { fontWeight: "700", fontSize: 16 },
  guestHint: { color: "#9ca3af", textAlign: "center" },
  btn: { paddingVertical: 12, paddingHorizontal: 16, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  btnText: { color: "#fff", fontWeight: "600" },
  btnPrimary: { backgroundColor: "#2563eb" },
  btnNeutral: { backgroundColor: "#4b5563" },
  btnAdmin: { backgroundColor: "#6d28d9" }
})
