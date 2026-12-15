import { useRouter } from "expo-router"
import { useEffect, useState } from "react"
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native"
import { SafeAreaView } from "react-native-safe-area-context"

import { useAuth } from "@/auth/auth-context"

// Guest → registered conversion screen, pushed from the lobby "playing as a guest"
// banner. Ported from frontend/pages/register.tsx (the isGuest branch): shows the
// current guest stats with a keep-vs-fresh choice, validates the same way, and
// posts to /register-guest. On success the auth context flips to a registered user
// (isGuest false) and the effect below drops back to the lobby.
export default function RegisterScreen() {
  const router = useRouter()
  const { isGuest, stats, registerGuest } = useAuth()

  const [email, setEmail] = useState("")
  const [userName, setUserName] = useState("")
  const [password, setPassword] = useState("")
  const [confirmPassword, setConfirmPassword] = useState("")
  const [keepStats, setKeepStats] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  // Once we're no longer a guest (fresh conversion, or arrived here by mistake as
  // a registered user) there's nothing to do here — return to the lobby. Pop back
  // to the lobby that pushed us rather than replace(): replace() would leave that
  // lobby underneath and mount a second one (two lobby screens at once).
  useEffect(() => {
    if (isGuest) return
    if (router.canGoBack()) router.back()
    else router.replace("/")
  }, [isGuest, router])

  const submit = async () => {
    setError(null)

    const trimmedUserName = userName.trim()
    if (trimmedUserName.length < 3 || trimmedUserName.length > 20) {
      setError("Username must be between 3 and 20 characters")
      return
    }
    if (!/^[a-zA-Z0-9_]+$/.test(trimmedUserName)) {
      setError("Username can only contain letters, numbers, and underscores")
      return
    }
    if (password !== confirmPassword) {
      setError("Passwords do not match")
      return
    }
    if (password.length < 6) {
      setError("Password must be at least 6 characters")
      return
    }

    setBusy(true)
    try {
      const { ok, error: err } = await registerGuest(email.trim(), password, trimmedUserName, keepStats)
      if (!ok) {
        setError(err ?? "Registration failed")
        setBusy(false)
      }
      // On success the auth state flips to registered and the effect above
      // navigates back to the lobby — leave busy on to avoid a flash.
    } catch {
      setError("Network error. Is the backend running?")
      setBusy(false)
    }
  }

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.content}>
        <Pressable onPress={() => router.back()} hitSlop={8}>
          <Text style={styles.back}>‹ Back</Text>
        </Pressable>

        <Text style={styles.title}>Save your progress</Text>

        <View style={styles.statsCard}>
          <Text style={styles.statsTitle}>Your guest stats</Text>
          <View style={styles.statsGrid}>
            <Text style={styles.statText}>
              Rating: <Text style={styles.statValue}>{stats.rating}</Text>
            </Text>
            <Text style={styles.statText}>
              Wins: <Text style={styles.statValue}>{stats.wins}</Text>
            </Text>
            <Text style={styles.statText}>
              Losses: <Text style={styles.statValue}>{stats.losses}</Text>
            </Text>
            <Text style={styles.statText}>
              Draws: <Text style={styles.statValue}>{stats.draws}</Text>
            </Text>
          </View>

          <Pressable testID="signup-keep-stats" style={styles.radioRow} onPress={() => setKeepStats(true)}>
            <View style={[styles.radio, keepStats && styles.radioOn]} />
            <Text style={styles.radioLabel}>Keep my current stats</Text>
          </Pressable>
          <Pressable testID="signup-fresh-stats" style={styles.radioRow} onPress={() => setKeepStats(false)}>
            <View style={[styles.radio, !keepStats && styles.radioOn]} />
            <Text style={styles.radioLabel}>Start fresh with default stats (1000 rating)</Text>
          </Pressable>
        </View>

        {error ? (
          <Text testID="signup-error" style={styles.error}>
            {error}
          </Text>
        ) : null}

        <TextInput
          testID="signup-email"
          style={styles.input}
          placeholder="Email"
          placeholderTextColor="#9ca3af"
          autoCapitalize="none"
          keyboardType="email-address"
          value={email}
          onChangeText={setEmail}
          editable={!busy}
        />
        <TextInput
          testID="signup-username"
          style={styles.input}
          placeholder="Username (3–20 chars)"
          placeholderTextColor="#9ca3af"
          autoCapitalize="none"
          value={userName}
          onChangeText={setUserName}
          editable={!busy}
        />
        <TextInput
          testID="signup-password"
          style={styles.input}
          placeholder="Password (min 6)"
          placeholderTextColor="#9ca3af"
          secureTextEntry
          value={password}
          onChangeText={setPassword}
          editable={!busy}
        />
        <TextInput
          testID="signup-confirm"
          style={styles.input}
          placeholder="Confirm password"
          placeholderTextColor="#9ca3af"
          secureTextEntry
          value={confirmPassword}
          onChangeText={setConfirmPassword}
          editable={!busy}
        />

        <Pressable
          testID="signup-submit"
          style={[styles.btn, styles.btnPrimary, busy && styles.btnDisabled]}
          onPress={submit}
          disabled={busy}
        >
          {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.btnText}>Save progress &amp; register</Text>}
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: "#111" },
  content: { padding: 20, gap: 12 },
  back: { color: "#9ca3af", fontSize: 16 },
  title: { color: "#fff", fontSize: 24, fontWeight: "700", marginBottom: 4 },
  statsCard: { backgroundColor: "#1f2937", borderRadius: 12, padding: 16, gap: 10 },
  statsTitle: { color: "#93c5fd", fontWeight: "700", fontSize: 13 },
  statsGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  statText: { color: "#cbd5e1", fontSize: 14, width: "45%" },
  statValue: { color: "#fff", fontWeight: "700" },
  radioRow: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: 2 },
  radio: { width: 18, height: 18, borderRadius: 9, borderWidth: 2, borderColor: "#9ca3af" },
  radioOn: { borderColor: "#2563eb", backgroundColor: "#2563eb" },
  radioLabel: { color: "#cbd5e1", fontSize: 14, flexShrink: 1 },
  error: { color: "#f87171", textAlign: "center" },
  input: {
    borderWidth: 1,
    borderColor: "#374151",
    backgroundColor: "#1f2937",
    borderRadius: 10,
    padding: 14,
    fontSize: 16,
    color: "#fff"
  },
  btn: { paddingVertical: 14, borderRadius: 10, alignItems: "center", marginTop: 4 },
  btnPrimary: { backgroundColor: "#2563eb" },
  btnDisabled: { opacity: 0.6 },
  btnText: { color: "#fff", fontWeight: "700", fontSize: 16 }
})
