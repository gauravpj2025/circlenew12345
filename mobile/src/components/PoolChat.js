import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import api, { getErrorMessage } from "../services/api";
import { colors } from "../theme";
import { ErrorBanner, Panel } from "./Ui";

const timeLabel = (value) =>
  value ? new Date(value).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";

export default function PoolChat({ poolId, poolStatus, socket, user }) {
  const [messages, setMessages] = useState([]);
  const [text, setText] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const scrollRef = useRef(null);
  const active = poolStatus === "active";

  useEffect(() => {
    let cancelled = false;
    api.get(`/pools/${poolId}/messages`)
      .then((response) => {
        if (!cancelled) {
          setMessages(response.data.messages || []);
          setError("");
        }
      })
      .catch((requestError) => {
        if (!cancelled) setError(getErrorMessage(requestError, "Could not load chat history."));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [poolId]);

  useEffect(() => {
    if (!socket) return undefined;
    const onMessage = (message) => {
      if (message.poolId !== poolId) return;
      setMessages((previous) => {
        if (message.clientTempId) {
          const index = previous.findIndex((entry) => entry.clientTempId === message.clientTempId);
          if (index >= 0) {
            const next = [...previous];
            next[index] = { ...message, status: "sent" };
            return next;
          }
        }
        if (message._id && previous.some((entry) => entry._id === message._id)) return previous;
        return [...previous, { ...message, status: "sent" }];
      });
    };
    const onError = (deliveryError) => {
      if (!deliveryError?.clientTempId) return;
      setMessages((previous) => previous.map((entry) =>
        entry.clientTempId === deliveryError.clientTempId
          ? { ...entry, status: "failed", errorText: deliveryError.message || "Delivery failed" }
          : entry,
      ));
    };
    socket.on("new-message", onMessage);
    socket.on("message-error", onError);
    return () => {
      socket.off("new-message", onMessage);
      socket.off("message-error", onError);
    };
  }, [poolId, socket]);

  useEffect(() => {
    scrollRef.current?.scrollToEnd({ animated: true });
  }, [messages]);

  const send = () => {
    const trimmed = text.trim();
    if (!trimmed || !active || !socket?.connected) return;
    const clientTempId = `mobile_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    setMessages((previous) => [
      ...previous,
      {
        clientTempId,
        poolId,
        senderId: { _id: user?._id || user?.id, name: user?.name || "You" },
        text: trimmed,
        createdAt: new Date().toISOString(),
        status: "sending",
      },
    ]);
    setText("");
    socket.emit("send-message", { poolId, text: trimmed, clientTempId });
    setTimeout(() => {
      setMessages((previous) => previous.map((entry) =>
        entry.clientTempId === clientTempId && entry.status === "sending"
          ? { ...entry, status: "failed", errorText: "Message timed out" }
          : entry,
      ));
    }, 6000);
  };

  const retry = (message) => {
    setMessages((previous) => previous.filter((entry) => entry.clientTempId !== message.clientTempId));
    setText(message.text);
  };

  return (
    <Panel style={styles.panel}>
      <Text style={styles.heading}>Group chat</Text>
      <Text style={styles.subheading}>Coordinate with members in this private pool.</Text>
      {error ? <ErrorBanner message={error} /> : null}
      <ScrollView ref={scrollRef} style={styles.messages} contentContainerStyle={styles.messageContent} keyboardShouldPersistTaps="handled">
        {loading ? (
          <ActivityIndicator color={colors.primary} />
        ) : messages.length === 0 ? (
          <Text style={styles.empty}>No messages yet. Share an update with the group.</Text>
        ) : messages.map((message, index) => {
          const sender = typeof message.senderId === "object" ? message.senderId : null;
          const senderId = sender?._id || message.senderId;
          const isMine = String(senderId) === String(user?._id || user?.id);
          return (
            <View key={message._id || message.clientTempId || index} style={[styles.row, isMine && styles.rowMine]}>
              <View style={[styles.bubble, isMine ? styles.bubbleMine : styles.bubbleOther, message.status === "failed" && styles.bubbleFailed]}>
                {!isMine ? <Text style={styles.sender}>{sender?.name || "Member"}</Text> : null}
                <Text style={[styles.messageText, isMine && styles.messageTextMine]}>{message.text}</Text>
                <View style={styles.metaRow}>
                  <Text style={[styles.meta, isMine && styles.metaMine]}>{timeLabel(message.createdAt)}</Text>
                  {message.status === "sending" ? <Text style={[styles.meta, styles.pending]}> · Sending</Text> : null}
                  {message.status === "failed" ? (
                    <Pressable onPress={() => retry(message)}>
                      <Text style={styles.retry}> · Failed—retry</Text>
                    </Pressable>
                  ) : null}
                </View>
                {message.errorText ? <Text style={styles.messageError}>{message.errorText}</Text> : null}
              </View>
            </View>
          );
        })}
      </ScrollView>
      {active ? (
        <View style={styles.composer}>
          <TextInput
            style={styles.input}
            value={text}
            onChangeText={setText}
            placeholder={socket?.connected ? "Type a message…" : "Reconnecting…"}
            placeholderTextColor={colors.muted}
            editable={socket?.connected}
            maxLength={2000}
            onSubmitEditing={send}
            returnKeyType="send"
          />
          <Pressable
            onPress={send}
            disabled={!text.trim() || !socket?.connected}
            style={[styles.sendButton, (!text.trim() || !socket?.connected) && styles.sendDisabled]}
          >
            <Text style={styles.sendText}>Send</Text>
          </Pressable>
        </View>
      ) : (
        <Text style={styles.closed}>This pool is {poolStatus}. Messaging is closed.</Text>
      )}
    </Panel>
  );
}

const styles = StyleSheet.create({
  panel: { padding: 14 },
  heading: { color: colors.ink, fontSize: 17, fontWeight: "800" },
  subheading: { color: colors.muted, fontSize: 12, marginTop: 4, marginBottom: 12 },
  messages: { maxHeight: 300, minHeight: 110, backgroundColor: "#F4F7F6", borderRadius: 12 },
  messageContent: { padding: 10, flexGrow: 1, justifyContent: "flex-end" },
  empty: { textAlign: "center", color: colors.muted, fontSize: 13, lineHeight: 19, padding: 16 },
  row: { flexDirection: "row", justifyContent: "flex-start", marginVertical: 4 },
  rowMine: { justifyContent: "flex-end" },
  bubble: { maxWidth: "88%", borderRadius: 14, paddingVertical: 8, paddingHorizontal: 11 },
  bubbleMine: { backgroundColor: colors.primary },
  bubbleOther: { backgroundColor: "#fff", borderWidth: 1, borderColor: colors.border },
  bubbleFailed: { borderColor: colors.danger, borderWidth: 1 },
  sender: { color: colors.primary, fontWeight: "700", fontSize: 11, marginBottom: 3 },
  messageText: { color: colors.ink, fontSize: 14, lineHeight: 19 },
  messageTextMine: { color: "#fff" },
  metaRow: { flexDirection: "row", alignItems: "center", marginTop: 3 },
  meta: { color: colors.muted, fontSize: 10 },
  metaMine: { color: "rgba(255,255,255,0.76)" },
  pending: { color: "#DCEBE7" },
  retry: { color: colors.danger, fontSize: 10, fontWeight: "700" },
  messageError: { color: colors.danger, fontSize: 10, marginTop: 3 },
  composer: { flexDirection: "row", alignItems: "center", marginTop: 10 },
  input: { flex: 1, minHeight: 46, borderColor: colors.border, borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, color: colors.ink, backgroundColor: "#fff" },
  sendButton: { height: 44, paddingHorizontal: 14, alignItems: "center", justifyContent: "center", backgroundColor: colors.primary, borderRadius: 11, marginLeft: 8 },
  sendDisabled: { opacity: 0.5 },
  sendText: { color: "#fff", fontSize: 13, fontWeight: "700" },
  closed: { marginTop: 12, color: colors.muted, fontSize: 12, textAlign: "center" },
});
