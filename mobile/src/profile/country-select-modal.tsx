import { useState } from "react"
import { FlatList, Modal, Pressable, StyleSheet, Text, TextInput, View } from "react-native"

import { apiFetch } from "@/api/client"
import { useAuth } from "@/auth/auth-context"
import { COUNTRIES, countryCodeToFlag } from "@/lib/country"

// RN port of frontend/components/CountrySelect.tsx. A searchable country list;
// tapping a country PUTs it to /api/settings/country and then re-pulls user data
// (the web does a full window.location.reload — on RN we just refreshUserData so
// the flag updates everywhere the auth context is read).
export function CountrySelectModal({
  visible,
  currentCountry,
  onClose
}: {
  visible: boolean
  currentCountry: string | null
  onClose: () => void
}) {
  const { refreshUserData } = useAuth()
  const [search, setSearch] = useState("")
  const [saving, setSaving] = useState(false)

  const query = search.trim().toLowerCase()
  const filtered = query
    ? COUNTRIES.filter((c) => c.name.toLowerCase().includes(query) || c.code.toLowerCase().includes(query))
    : COUNTRIES

  const handleSelect = async (code: string) => {
    setSaving(true)
    try {
      const res = await apiFetch("/api/settings/country", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ country: code })
      })
      if (res.ok) {
        await refreshUserData()
        setSearch("")
        onClose()
      }
    } catch {
      // network error — leave the modal open so the user can retry
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <View style={styles.header}>
            <Text style={styles.title}>Select Country</Text>
            <Pressable onPress={onClose}>
              <Text style={styles.close}>✕</Text>
            </Pressable>
          </View>
          <TextInput
            testID="country-search"
            style={styles.search}
            value={search}
            onChangeText={setSearch}
            placeholder="Search countries…"
            placeholderTextColor="#9ca3af"
            autoCapitalize="none"
            editable={!saving}
          />
          <FlatList
            data={filtered}
            keyExtractor={(c) => c.code}
            keyboardShouldPersistTaps="handled"
            renderItem={({ item }) => {
              const isSelected = currentCountry === item.code
              return (
                <Pressable
                  testID={`country-${item.code}`}
                  style={[styles.row, isSelected && styles.rowSelected, saving && styles.rowDisabled]}
                  onPress={() => handleSelect(item.code)}
                  disabled={saving}
                >
                  <Text style={styles.flag}>{countryCodeToFlag(item.code)}</Text>
                  <Text style={styles.countryName}>{item.name}</Text>
                  {isSelected ? <Text style={styles.current}>Current</Text> : null}
                </Pressable>
              )
            }}
          />
        </View>
      </View>
    </Modal>
  )
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.75)", justifyContent: "center", padding: 16 },
  card: {
    backgroundColor: "#1f2937",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#374151",
    maxHeight: "80%",
    overflow: "hidden"
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: "#374151"
  },
  title: { color: "#fff", fontSize: 18, fontWeight: "700" },
  close: { color: "#9ca3af", fontSize: 18 },
  search: {
    margin: 16,
    backgroundColor: "#111827",
    color: "#fff",
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 16
  },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
  rowSelected: { backgroundColor: "#374151", borderLeftWidth: 2, borderLeftColor: "#2563eb" },
  rowDisabled: { opacity: 0.5 },
  flag: { fontSize: 24 },
  countryName: { color: "#fff", fontSize: 16, flexShrink: 1 },
  current: { color: "#60a5fa", fontSize: 13, marginLeft: "auto" }
})
