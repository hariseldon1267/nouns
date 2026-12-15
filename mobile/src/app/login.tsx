import { useState } from "react"
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from "react-native"
import { SafeAreaView } from "react-native-safe-area-context"

import { useAuth } from "@/auth/auth-context"
import { useLayout } from "@/hooks/use-layout"

type Mode = "login" | "register"

// Auth gate. Combines the web app's login + register + "play as guest" flows
// into one screen. On success the auth context flips to authenticated and the
// root layout redirects to the home screen.
export default function LoginScreen() {
  const { login, register, playAsGuest } = useAuth()

  const [mode, setMode] = useState<Mode>("login")
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [userName, setUserName] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const isRegister = mode === "register"
  const { isWide } = useLayout()

  const submit = async () => {
    setError(null)
    setBusy(true)
    try {
      if (isRegister) {
        const { ok, error: err } = await register(email.trim(), password, userName.trim())
        if (!ok) setError(err ?? "Registration failed")
      } else {
        const ok = await login(email.trim(), password)
        if (!ok) setError("Login failed. Check your email and password.")
      }
    } catch {
      setError("Network error. Is the backend running?")
    } finally {
      setBusy(false)
    }
  }

  const guest = async () => {
    setBusy(true)
    try {
      await playAsGuest()
    } finally {
      setBusy(false)
    }
  }

  const form = (
    <>
      {/* Wide layout shows the brand in the hero panel, so the form gets a heading instead. */}
      {isWide ? (
        <Text style={styles.formHeading}>{isRegister ? "Create an account" : "Welcome back"}</Text>
      ) : (
        <>
          <Text style={styles.title}>Wordy</Text>
          <Text style={styles.subtitle}>{isRegister ? "Create an account" : "Log in"}</Text>
        </>
      )}

      {isRegister ? (
        <TextInput
          testID="auth-username"
          style={styles.input}
          placeholder="Username"
          placeholderTextColor="#999"
          autoCapitalize="none"
          value={userName}
          onChangeText={setUserName}
          editable={!busy}
        />
      ) : null}

      <TextInput
        testID="auth-email"
        style={styles.input}
        placeholder="Email"
        placeholderTextColor="#999"
        autoCapitalize="none"
        keyboardType="email-address"
        value={email}
        onChangeText={setEmail}
        editable={!busy}
      />
      <TextInput
        testID="auth-password"
        style={styles.input}
        placeholder="Password"
        placeholderTextColor="#999"
        secureTextEntry
        value={password}
        onChangeText={setPassword}
        editable={!busy}
      />

      {error ? (
        <Text testID="auth-error" style={styles.error}>
          {error}
        </Text>
      ) : null}

      <Pressable
        testID="auth-submit"
        style={[styles.button, busy && styles.buttonDisabled]}
        onPress={submit}
        disabled={busy}
      >
        {busy ? (
          <ActivityIndicator color="#fff" />
        ) : (
          <Text style={styles.buttonText}>{isRegister ? "Register" : "Log in"}</Text>
        )}
      </Pressable>

      <Pressable
        testID="auth-mode-toggle"
        onPress={() => {
          setError(null)
          setMode(isRegister ? "login" : "register")
        }}
        disabled={busy}
      >
        <Text style={styles.link}>
          {isRegister ? "Already have an account? Log in" : "Don't have an account? Register"}
        </Text>
      </Pressable>

      <View style={styles.divider} />

      <Pressable
        testID="play-as-guest"
        style={[styles.guestButton, busy && styles.buttonDisabled]}
        onPress={guest}
        disabled={busy}
      >
        <Text style={styles.guestButtonText}>Play as guest</Text>
      </Pressable>
    </>
  )

  if (isWide) {
    // Laptop/desktop: full-window split — a branded panel that explains the game
    // on the left, the form on the right.
    return (
      <View style={styles.wideRoot}>
        <View style={styles.hero}>
          <View style={styles.heroInner}>
            <Text style={styles.heroTitle}>Wordy</Text>
            <Text style={styles.heroTagline}>A real-time word duel on a 5×5 grid.</Text>
            <DemoBoard />
            <View style={styles.heroPoints}>
              <HeroPoint n="1" text="Add one letter to the board each turn." />
              <HeroPoint n="2" text="Trace a word through adjacent letters that uses it." />
              <HeroPoint n="3" text="Score a point per letter — 90 seconds a turn." />
            </View>
          </View>
        </View>
        <View style={styles.formPane}>
          <View style={styles.formCard}>{form}</View>
        </View>
      </View>
    )
  }

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.content}>{form}</View>
    </SafeAreaView>
  )
}

// Static illustration for the wide hero: the starting word in the middle row, a
// newly placed letter (yellow) and the word traced through it (green) — styled
// like the real board in GameBoard.tsx.
const DEMO_GRID = [
  ["", "", "", "", ""],
  ["S", "", "", "", ""],
  ["W", "O", "R", "D", "Y"],
  ["", "", "E", "", ""],
  ["", "", "", "", ""]
]
const DEMO_PATH = new Set(["1-0", "2-0", "2-1", "2-2", "2-3"]) // S-W-O-R-D

function DemoBoard() {
  return (
    <View style={styles.demoBoard}>
      {DEMO_GRID.map((row, r) => (
        <View key={r} style={styles.demoRow}>
          {row.map((letter, c) => {
            const inPath = DEMO_PATH.has(`${r}-${c}`)
            return (
              <View
                key={c}
                style={[styles.demoCell, letter ? styles.demoFilled : styles.demoEmpty, inPath && styles.demoPath]}
              >
                <Text style={[styles.demoLetter, r === 1 && c === 0 && styles.demoNew]}>{letter}</Text>
              </View>
            )
          })}
        </View>
      ))}
    </View>
  )
}

function HeroPoint({ n, text }: { n: string; text: string }) {
  return (
    <View style={styles.heroPoint}>
      <View style={styles.heroBullet}>
        <Text style={styles.heroBulletText}>{n}</Text>
      </View>
      <Text style={styles.heroPointText}>{text}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: "#fff" },
  content: { flex: 1, justifyContent: "center", padding: 24, gap: 12 },
  title: { fontSize: 40, fontWeight: "700", textAlign: "center", color: "#111" },
  subtitle: { fontSize: 16, textAlign: "center", color: "#666", marginBottom: 12 },
  input: { borderWidth: 1, borderColor: "#ccc", borderRadius: 10, padding: 14, fontSize: 16, color: "#111" },
  error: { color: "#d00", textAlign: "center" },
  button: { backgroundColor: "#208AEF", padding: 14, borderRadius: 10, alignItems: "center", marginTop: 4 },
  buttonDisabled: { opacity: 0.6 },
  buttonText: { color: "#fff", fontWeight: "600", fontSize: 16 },
  link: { color: "#208AEF", textAlign: "center", marginTop: 4 },
  divider: { height: 1, backgroundColor: "#eee", marginVertical: 8 },
  guestButton: { backgroundColor: "#555", padding: 14, borderRadius: 10, alignItems: "center" },
  guestButtonText: { color: "#fff", fontWeight: "600", fontSize: 16 },

  // Wide (laptop/desktop) split layout
  wideRoot: { flex: 1, flexDirection: "row", backgroundColor: "#fff" },
  hero: { flex: 1, backgroundColor: "#0f172a", alignItems: "center", justifyContent: "center", padding: 48 },
  heroInner: { maxWidth: 440, width: "100%", gap: 28 },
  heroTitle: { color: "#fff", fontSize: 56, fontWeight: "800", letterSpacing: -1 },
  heroTagline: { color: "#cbd5e1", fontSize: 20, marginTop: -16 },
  heroPoints: { gap: 14 },
  heroPoint: { flexDirection: "row", alignItems: "center", gap: 12 },
  heroBullet: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: "#1e3a8a",
    alignItems: "center",
    justifyContent: "center"
  },
  heroBulletText: { color: "#bfdbfe", fontWeight: "700", fontSize: 13 },
  heroPointText: { color: "#e2e8f0", fontSize: 16, flexShrink: 1 },
  demoBoard: { alignSelf: "flex-start", borderRadius: 8, overflow: "hidden" },
  demoRow: { flexDirection: "row" },
  demoCell: {
    width: 52,
    height: 52,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "#fff",
    alignItems: "center",
    justifyContent: "center"
  },
  demoFilled: { backgroundColor: "#374151" },
  demoEmpty: { backgroundColor: "#d1d5db" },
  demoPath: { backgroundColor: "#16a34a" },
  demoLetter: { color: "#fff", fontWeight: "700", fontSize: 20 },
  demoNew: { color: "#fde047" },
  formPane: { flex: 1, alignItems: "center", justifyContent: "center", padding: 48 },
  formCard: { width: "100%", maxWidth: 380, gap: 12 },
  formHeading: { fontSize: 28, fontWeight: "700", color: "#111", marginBottom: 12 }
})
