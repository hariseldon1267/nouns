import { useEffect, useRef, useState } from "react"
import { Pressable, ScrollView, type ScrollViewInstance, StyleSheet, Text, TextInput, View } from "react-native"

import { useAuth } from "@/auth/auth-context"
import { CHAT_EMOJIS, insertAtSelection, isEmojiOnly, type Selection } from "@/game/chat"
import { useGame } from "@/game/game-context"

// In-game chat: message list + composer. Rendered inside a bottom-sheet modal on
// phones and inline in the sidebar on wide screens (game.tsx decides). `onClose`
// shows the ✕ header button — omitted when the panel is always visible. Once the
// game is over the messages stay readable but the composer is gone: the server
// has no game left to send them to. The 😊 button opens an emoji picker that
// inserts at the cursor; a message of only one to three emoji is shown big.
export default function ChatPanel({ onClose }: { onClose?: () => void }) {
  const { currentUserId } = useAuth()
  const { messages, sendChat, result } = useGame()
  const closed = result !== null
  const [input, setInput] = useState("")
  const [pickerOpen, setPickerOpen] = useState(false)
  // Where the next emoji goes. Kept from onSelectionChange, since the input
  // loses focus (and on web its selection) when an emoji button is pressed.
  const selection = useRef<Selection | undefined>(undefined)
  const scrollRef = useRef<ScrollViewInstance>(null)

  // Keep the newest message in view.
  useEffect(() => {
    scrollRef.current?.scrollToEnd({ animated: true })
  }, [messages.length])

  const onSend = () => {
    sendChat(input)
    setInput("")
    selection.current = undefined
    setPickerOpen(false)
  }

  const onPickEmoji = (emoji: string) => {
    const next = insertAtSelection(input, emoji, selection.current)
    setInput(next.text)
    selection.current = { start: next.cursor, end: next.cursor }
  }

  return (
    <View testID="chat-panel" style={styles.panel}>
      <View style={styles.header}>
        <Text style={styles.title}>Chat</Text>
        {onClose ? (
          <Pressable testID="close-chat" accessibilityRole="button" accessibilityLabel="Close chat" onPress={onClose}>
            <Text style={styles.close}>✕</Text>
          </Pressable>
        ) : null}
      </View>
      <ScrollView ref={scrollRef} style={styles.messages} contentContainerStyle={styles.messagesContent}>
        {messages.length === 0 ? (
          <Text style={styles.empty}>No messages yet</Text>
        ) : (
          messages.map((msg, i) => {
            const mine = msg.senderId === currentUserId
            return (
              <View
                key={i}
                testID="chat-message"
                style={[styles.bubbleRow, mine ? styles.bubbleRowMine : styles.bubbleRowTheirs]}
              >
                <View style={[styles.bubble, mine ? styles.bubbleMine : styles.bubbleTheirs]}>
                  <Text style={styles.bubbleSender}>{msg.senderName}</Text>
                  <Text style={[styles.bubbleText, isEmojiOnly(msg.message) && styles.bubbleTextEmoji]}>
                    {msg.message}
                  </Text>
                </View>
              </View>
            )
          })
        )}
      </ScrollView>
      {closed ? (
        <Text testID="chat-closed" style={styles.closedNote}>
          Game over: chat is closed
        </Text>
      ) : (
        <View>
          {pickerOpen ? (
            <View testID="chat-emoji-picker" style={styles.picker}>
              {CHAT_EMOJIS.map((emoji) => (
                <Pressable
                  key={emoji}
                  testID="chat-emoji"
                  accessibilityRole="button"
                  accessibilityLabel={`Insert ${emoji}`}
                  style={({ pressed }) => [styles.emojiBtn, pressed && styles.emojiBtnPressed]}
                  onPress={() => onPickEmoji(emoji)}
                >
                  <Text style={styles.emoji}>{emoji}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}
          <View style={styles.inputRow}>
            <Pressable
              testID="chat-emoji-toggle"
              accessibilityRole="button"
              accessibilityLabel={pickerOpen ? "Hide emoji" : "Show emoji"}
              accessibilityState={{ expanded: pickerOpen }}
              style={[styles.emojiToggle, pickerOpen && styles.emojiToggleOpen]}
              onPress={() => setPickerOpen((open) => !open)}
            >
              <Text style={styles.emoji}>😊</Text>
            </Pressable>
            <TextInput
              testID="chat-input"
              style={styles.input}
              value={input}
              onChangeText={setInput}
              onSelectionChange={(e) => {
                selection.current = e.nativeEvent.selection
              }}
              placeholder="Type a message…"
              placeholderTextColor="#9ca3af"
              returnKeyType="send"
              onSubmitEditing={onSend}
            />
            <Pressable testID="chat-send" style={styles.sendBtn} onPress={onSend}>
              <Text style={styles.sendText}>Send</Text>
            </Pressable>
          </View>
        </View>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  panel: { flex: 1 },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "#374151",
    paddingBottom: 10,
    marginBottom: 10
  },
  title: { color: "#fff", fontSize: 18, fontWeight: "700" },
  close: { color: "#9ca3af", fontSize: 18, fontWeight: "700" },
  messages: { flex: 1 },
  messagesContent: { gap: 8, paddingVertical: 4 },
  empty: { color: "#9ca3af", textAlign: "center", marginTop: 16 },
  bubbleRow: { flexDirection: "row" },
  bubbleRowMine: { justifyContent: "flex-end" },
  bubbleRowTheirs: { justifyContent: "flex-start" },
  bubble: { maxWidth: "80%", borderRadius: 10, paddingHorizontal: 12, paddingVertical: 6 },
  bubbleMine: { backgroundColor: "#2563eb" },
  bubbleTheirs: { backgroundColor: "#374151" },
  bubbleSender: { color: "#d1d5db", fontSize: 11, marginBottom: 2 },
  bubbleText: { color: "#fff", fontSize: 14 },
  bubbleTextEmoji: { fontSize: 32, lineHeight: 40 },
  picker: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 2,
    marginTop: 10,
    padding: 6,
    borderRadius: 8,
    backgroundColor: "#1f2937"
  },
  emojiBtn: { width: 36, height: 36, alignItems: "center", justifyContent: "center", borderRadius: 6 },
  emojiBtnPressed: { backgroundColor: "#374151" },
  emoji: { fontSize: 20 },
  emojiToggle: { width: 40, height: 40, alignItems: "center", justifyContent: "center", borderRadius: 8 },
  emojiToggleOpen: { backgroundColor: "#1f2937" },
  inputRow: { flexDirection: "row", gap: 8, alignItems: "center", paddingTop: 10 },
  input: {
    flex: 1,
    minWidth: 0,
    backgroundColor: "#1f2937",
    color: "#fff",
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10
  },
  sendBtn: { paddingVertical: 10, paddingHorizontal: 18, borderRadius: 8, backgroundColor: "#2563eb" },
  sendText: { color: "#fff", fontWeight: "700" },
  closedNote: { color: "#9ca3af", textAlign: "center", paddingTop: 12, fontSize: 13 }
})
