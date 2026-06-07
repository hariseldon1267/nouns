import { useState } from "react"
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from "react-native"
import { SafeAreaView } from "react-native-safe-area-context"

import { useAuth } from "@/auth/auth-context"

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

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.content}>
        <Text style={styles.title}>Wordy</Text>
        <Text style={styles.subtitle}>{isRegister ? "Create an account" : "Log in"}</Text>

        {isRegister ? (
          <TextInput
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
          style={styles.input}
          placeholder="Password"
          placeholderTextColor="#999"
          secureTextEntry
          value={password}
          onChangeText={setPassword}
          editable={!busy}
        />

        {error ? <Text style={styles.error}>{error}</Text> : null}

        <Pressable style={[styles.button, busy && styles.buttonDisabled]} onPress={submit} disabled={busy}>
          {busy ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Text style={styles.buttonText}>{isRegister ? "Register" : "Log in"}</Text>
          )}
        </Pressable>

        <Pressable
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

        <Pressable style={[styles.guestButton, busy && styles.buttonDisabled]} onPress={guest} disabled={busy}>
          <Text style={styles.guestButtonText}>Play as guest</Text>
        </Pressable>
      </View>
    </SafeAreaView>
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
  guestButtonText: { color: "#fff", fontWeight: "600", fontSize: 16 }
})
