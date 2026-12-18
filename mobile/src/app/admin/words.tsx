import { useRouter } from "expo-router"
import { useEffect, useState } from "react"
import { ActivityIndicator, FlatList, Modal, Pressable, StyleSheet, Text, TextInput, View } from "react-native"
import { SafeAreaView } from "react-native-safe-area-context"

import { addWord, AdminWord, deleteWord, listWords, WordsPage } from "@/admin/api"
import { useAdminGuard } from "@/admin/use-admin-guard"

// Admin → word dictionary. Ported from frontend/pages/admin/words.tsx +
// AddWordModal: server-side paginated search, add via a form modal, delete with a
// confirmation modal. The web table becomes a list of cards.
export default function AdminWords() {
  const router = useRouter()
  const status = useAdminGuard()

  const [page, setPage] = useState(1)
  const [search, setSearch] = useState("")
  // Bumped to refetch the current page after an add or delete.
  const [reloads, setReloads] = useState(0)
  const reload = () => setReloads((n) => n + 1)
  const query = JSON.stringify([page, search, reloads])
  const [data, setData] = useState<WordsPage | null>(null)
  const [loadedQuery, setLoadedQuery] = useState<string | null>(null)
  const loading = loadedQuery !== query
  const [error, setError] = useState<string | null>(null)

  const [addOpen, setAddOpen] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<AdminWord | null>(null)

  // A response for an older query (typing fast in search) is dropped, so it
  // can't overwrite a newer one.
  useEffect(() => {
    if (status !== "ok") return
    let cancelled = false
    listWords(page, search)
      .then((d) => {
        if (cancelled) return
        setData(d)
        setError(null)
      })
      .catch(() => {
        if (!cancelled) setError("Failed to load words")
      })
      .finally(() => {
        if (!cancelled) setLoadedQuery(query)
      })
    return () => {
      cancelled = true
    }
  }, [status, page, search, query])

  const onChangeSearch = (t: string) => {
    setSearch(t)
    setPage(1)
  }

  const onDeleteConfirmed = async () => {
    if (!deleteTarget) return
    const ok = await deleteWord(deleteTarget._id)
    setDeleteTarget(null)
    if (!ok) {
      setError("Failed to delete word")
      return
    }
    // If we just removed the last item on a page past the first, step back.
    if (data && data.words.length === 1 && page > 1) setPage((p) => p - 1)
    else reload()
  }

  if (status === "checking") {
    return (
      <SafeAreaView style={[styles.safe, styles.center]}>
        <ActivityIndicator color="#fff" />
      </SafeAreaView>
    )
  }

  const pagination = data?.pagination
  const showPager = pagination && pagination.totalPages > 1

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} hitSlop={8}>
          <Text style={styles.back}>‹ Back</Text>
        </Pressable>
        <Text style={styles.title}>Words</Text>
        <Text style={styles.count}>{pagination ? `${pagination.totalWords} total` : ""}</Text>
      </View>

      <View style={styles.controls}>
        <TextInput
          style={styles.search}
          value={search}
          onChangeText={onChangeSearch}
          placeholder="Search words…"
          placeholderTextColor="#9ca3af"
          autoCapitalize="none"
        />
        <Pressable style={styles.addBtn} onPress={() => setAddOpen(true)}>
          <Text style={styles.addBtnText}>+ Add</Text>
        </Pressable>
      </View>

      {loading ? (
        <ActivityIndicator style={styles.loading} color="#fff" />
      ) : error ? (
        <Text style={styles.error}>{error}</Text>
      ) : (
        <FlatList
          data={data?.words ?? []}
          keyExtractor={(w) => w._id}
          contentContainerStyle={styles.list}
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={<Text style={styles.empty}>No words found.</Text>}
          renderItem={({ item }) => (
            <View style={styles.row}>
              <View style={styles.rowMain}>
                <Text style={styles.word}>{item.word}</Text>
                <Text style={styles.desc} numberOfLines={2}>
                  {item.description}
                </Text>
              </View>
              <Pressable style={styles.deleteBtn} onPress={() => setDeleteTarget(item)} hitSlop={6}>
                <Text style={styles.deleteBtnText}>Delete</Text>
              </Pressable>
            </View>
          )}
        />
      )}

      {showPager ? (
        <View style={styles.pager}>
          <Pressable
            style={[styles.pageBtn, page <= 1 && styles.pageBtnDisabled]}
            onPress={() => setPage((p) => Math.max(1, p - 1))}
            disabled={page <= 1}
          >
            <Text style={styles.pageBtnText}>Previous</Text>
          </Pressable>
          <Text style={styles.pageInfo}>
            Page {pagination?.currentPage} / {pagination?.totalPages}
          </Text>
          <Pressable
            style={[styles.pageBtn, page >= (pagination?.totalPages ?? 1) && styles.pageBtnDisabled]}
            onPress={() => setPage((p) => p + 1)}
            disabled={page >= (pagination?.totalPages ?? 1)}
          >
            <Text style={styles.pageBtnText}>Next</Text>
          </Pressable>
        </View>
      ) : null}

      <AddWordModal
        visible={addOpen}
        onClose={() => setAddOpen(false)}
        onAdded={() => {
          setAddOpen(false)
          reload()
        }}
      />

      <Modal visible={!!deleteTarget} transparent animationType="fade" onRequestClose={() => setDeleteTarget(null)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.confirmCard}>
            <Text style={styles.confirmText}>Delete &ldquo;{deleteTarget?.word}&rdquo;?</Text>
            <View style={styles.confirmActions}>
              <Pressable style={[styles.modalBtn, styles.btnNeutral]} onPress={() => setDeleteTarget(null)}>
                <Text style={styles.modalBtnText}>Cancel</Text>
              </Pressable>
              <Pressable style={[styles.modalBtn, styles.btnDanger]} onPress={onDeleteConfirmed}>
                <Text style={styles.modalBtnText}>Delete</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  )
}

function AddWordModal({ visible, onClose, onAdded }: { visible: boolean; onClose: () => void; onAdded: () => void }) {
  const [word, setWord] = useState("")
  const [description, setDescription] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const reset = () => {
    setWord("")
    setDescription("")
    setError(null)
    setBusy(false)
  }

  const submit = async () => {
    if (!word.trim() || !description.trim()) {
      setError("Word and description are required")
      return
    }
    setBusy(true)
    setError(null)
    const { ok, error: err } = await addWord(word.trim(), description.trim())
    if (ok) {
      reset()
      onAdded()
    } else {
      setError(err ?? "Failed to add word")
      setBusy(false)
    }
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={() => {
        reset()
        onClose()
      }}
    >
      <View style={styles.modalBackdrop}>
        <View style={styles.addCard}>
          <Text style={styles.addTitle}>Add word</Text>
          {error ? <Text style={styles.error}>{error}</Text> : null}
          <TextInput
            style={styles.addInput}
            value={word}
            onChangeText={setWord}
            placeholder="Word"
            placeholderTextColor="#9ca3af"
            autoCapitalize="none"
            editable={!busy}
          />
          <TextInput
            style={[styles.addInput, styles.addTextarea]}
            value={description}
            onChangeText={setDescription}
            placeholder="Description"
            placeholderTextColor="#9ca3af"
            multiline
            editable={!busy}
          />
          <View style={styles.confirmActions}>
            <Pressable
              style={[styles.modalBtn, styles.btnNeutral]}
              onPress={() => {
                reset()
                onClose()
              }}
              disabled={busy}
            >
              <Text style={styles.modalBtnText}>Cancel</Text>
            </Pressable>
            <Pressable style={[styles.modalBtn, styles.btnPrimary]} onPress={submit} disabled={busy}>
              {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.modalBtnText}>Add</Text>}
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  )
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: "#111" },
  center: { alignItems: "center", justifyContent: "center" },
  header: { flexDirection: "row", alignItems: "center", gap: 12, padding: 16 },
  back: { color: "#9ca3af", fontSize: 16 },
  title: { color: "#fff", fontSize: 20, fontWeight: "700", flex: 1 },
  count: { color: "#9ca3af", fontSize: 13 },
  controls: { flexDirection: "row", gap: 10, paddingHorizontal: 16, marginBottom: 8 },
  search: {
    flex: 1,
    backgroundColor: "#1f2937",
    color: "#fff",
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 16
  },
  addBtn: { backgroundColor: "#16a34a", borderRadius: 10, paddingHorizontal: 16, justifyContent: "center" },
  addBtnText: { color: "#fff", fontWeight: "700" },
  loading: { marginTop: 24 },
  error: { color: "#f87171", textAlign: "center" },
  empty: { color: "#9ca3af", textAlign: "center", marginTop: 24 },
  list: { paddingHorizontal: 16, paddingBottom: 16, gap: 8 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: "#1f2937",
    borderRadius: 10,
    padding: 12
  },
  rowMain: { flex: 1 },
  word: { color: "#fff", fontSize: 16, fontWeight: "700" },
  desc: { color: "#9ca3af", fontSize: 13, marginTop: 2 },
  deleteBtn: { backgroundColor: "#dc2626", borderRadius: 8, paddingHorizontal: 12, paddingVertical: 8 },
  deleteBtnText: { color: "#fff", fontWeight: "600", fontSize: 13 },
  pager: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 12
  },
  pageBtn: { backgroundColor: "#374151", borderRadius: 8, paddingHorizontal: 16, paddingVertical: 10 },
  pageBtnDisabled: { opacity: 0.4 },
  pageBtnText: { color: "#fff", fontWeight: "600" },
  pageInfo: { color: "#9ca3af", fontSize: 13 },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.75)",
    alignItems: "center",
    justifyContent: "center",
    padding: 24
  },
  confirmCard: {
    backgroundColor: "#1f2937",
    borderRadius: 14,
    padding: 24,
    width: "100%",
    maxWidth: 340,
    gap: 16,
    alignItems: "center"
  },
  confirmText: { color: "#fff", fontSize: 16, fontWeight: "600", textAlign: "center" },
  confirmActions: { flexDirection: "row", gap: 12 },
  addCard: { backgroundColor: "#1f2937", borderRadius: 14, padding: 20, width: "100%", maxWidth: 360, gap: 12 },
  addTitle: { color: "#fff", fontSize: 18, fontWeight: "700" },
  addInput: {
    backgroundColor: "#111827",
    color: "#fff",
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 16
  },
  addTextarea: { minHeight: 90, textAlignVertical: "top" },
  modalBtn: { flex: 1, paddingVertical: 12, borderRadius: 10, alignItems: "center" },
  modalBtnText: { color: "#fff", fontWeight: "700" },
  btnPrimary: { backgroundColor: "#2563eb" },
  btnDanger: { backgroundColor: "#dc2626" },
  btnNeutral: { backgroundColor: "#4b5563" }
})
