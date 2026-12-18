import { useEffect, useState } from "react"
import { ActivityIndicator, FlatList, Modal, Pressable, StyleSheet, Text, View } from "react-native"

import { apiFetch } from "@/api/client"
import { COUNTRIES, countryCodeToFlag } from "@/lib/country"

// RN port of frontend/components/PassportsModal.tsx. Fetches the ISO codes of
// countries the player has beaten and renders the full country grid: collected
// ones first (full-colour), the rest greyed out.
export function PassportsModal({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const [passports, setPassports] = useState<string[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (!visible) return
    // The spinner shows only until the first load; on a reopen the last list
    // stays up while it refreshes.
    let cancelled = false
    apiFetch("/api/passports", { method: "GET" })
      .then((res) => res.json())
      .then((data) => {
        if (cancelled) return
        setPassports(data.passports || [])
        setLoading(false)
      })
      .catch(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [visible])

  const passportSet = new Set(passports)

  // Beaten countries first, then alphabetical — matches the web sort.
  const sortedCountries = [...COUNTRIES].sort((a, b) => {
    const aCollected = passportSet.has(a.code)
    const bCollected = passportSet.has(b.code)
    if (aCollected && !bCollected) return -1
    if (!aCollected && bCollected) return 1
    return a.name.localeCompare(b.name)
  })

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <View style={styles.header}>
            <Text style={styles.title}>
              Passports ({passports.length}/{COUNTRIES.length})
            </Text>
            <Pressable testID="passports-close" onPress={onClose}>
              <Text style={styles.close}>✕</Text>
            </Pressable>
          </View>
          {loading ? (
            <ActivityIndicator style={styles.loading} color="#fff" />
          ) : (
            <FlatList
              data={sortedCountries}
              keyExtractor={(c) => c.code}
              numColumns={3}
              contentContainerStyle={styles.grid}
              columnWrapperStyle={styles.gridRow}
              renderItem={({ item }) => {
                const collected = passportSet.has(item.code)
                return (
                  <View
                    testID={`passport-${item.code}${collected ? "-collected" : ""}`}
                    style={[styles.cell, collected ? styles.cellCollected : styles.cellEmpty]}
                  >
                    <Text style={[styles.cellFlag, !collected && styles.cellFlagFaded]}>
                      {countryCodeToFlag(item.code)}
                    </Text>
                    <Text style={[styles.cellName, collected ? styles.cellNameCollected : styles.cellNameEmpty]}>
                      {item.name}
                    </Text>
                  </View>
                )
              }}
            />
          )}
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
  loading: { padding: 24 },
  grid: { padding: 12, gap: 12 },
  gridRow: { gap: 12 },
  cell: { flex: 1, alignItems: "center", paddingVertical: 10, borderRadius: 8 },
  cellCollected: { backgroundColor: "#374151" },
  cellEmpty: { backgroundColor: "#1f2937" },
  cellFlag: { fontSize: 26 },
  cellFlagFaded: { opacity: 0.3 },
  cellName: { fontSize: 11, marginTop: 4, textAlign: "center" },
  cellNameCollected: { color: "#fff" },
  cellNameEmpty: { color: "#4b5563" }
})
