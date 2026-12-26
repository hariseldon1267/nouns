import { useEffect, useRef, useState } from "react"
import { Pressable, ScrollView, type ScrollViewInstance, StyleSheet, Text, TextInput, View } from "react-native"

import { useAuth } from "@/auth/auth-context"
import { useGame } from "@/game/game-context"

// In-game chat: message list + composer. Rendered inside a bottom-sheet modal on
// phones and inline in the sidebar on wide screens (game.tsx decides). `onClose`
// shows the ✕ header button — omitted when the panel is always visible. Once the
// game is over the messages stay readable but the composer is gone: the server
// has no game left to send them to.
export default function ChatPanel({ onClose }: { onClose?: () => void }) {
  const { currentUserId } = useAuth()
  const { messages, sendChat, result } = useGame()
  const closed = result !== null
  const [input, setInput] = useState("")
  const scrollRef = useRef<ScrollViewInstance>(null)

  // Keep the newest message in view.
  useEffect(() => {
    scrollRef.current?.scrollToEnd({ animated: true })
  }, [messages.length])

  const onSend = () => {
    sendChat(input)
    setInput("")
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
                  <Text style={styles.bubbleText}>{msg.message}</Text>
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
        <View style={styles.inputRow}>
          <TextInput
            testID="chat-input"
            style={styles.input}
            value={input}
            onChangeText={setInput}
            placeholder="Type a message…"
            placeholderTextColor="#9ca3af"
            returnKeyType="send"
            onSubmitEditing={onSend}
          />
          <Pressable testID="chat-send" style={styles.sendBtn} onPress={onSend}>
            <Text style={styles.sendText}>Send</Text>
          </Pressable>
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
