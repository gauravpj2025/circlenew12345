import { useCallback, useEffect, useId, useRef, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import api, { getErrorMessage } from "../services/api";
import { recordDiagnostic } from "../services/diagnostics";
import { emitSocketEvent } from "../services/socket";
import { colors } from "../theme";
import { ErrorBanner, Panel } from "./Ui";

const idString = (value) => (value == null ? "" : String(value));
const timeLabel = (value) =>
  value ? new Date(value).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";

function upsertMessage(messages, incoming) {
  const index = messages.findIndex((message) =>
    (incoming.clientTempId && message.clientTempId === incoming.clientTempId) ||
    (incoming._id && message._id === incoming._id),
  );
  if (index < 0) return [...messages, incoming];
  const next = [...messages];
  next[index] = { ...next[index], ...incoming };
  return next;
}

export default function PoolChat({ poolId, poolStatus, socket, user }) {
  const [messages, setMessages] = useState([]);
  const [text, setText] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [joined, setJoined] = useState(false);
  const scrollRef = useRef(null);
  const pendingTimers = useRef(new Map());
  const active = poolStatus === "active";

  const verifyPendingMessage = async (pendingMessage) => {
    setMessages((previous) => previous.map((entry) =>
      entry.clientTempId === pendingMessage.clientTempId
        ? { ...entry, status: "checking", errorText: "" }
        : entry,
    ));
    try {
      const response = await api.get(`/pools/${poolId}/messages`);
      const senderId = String(user?._id || user?.id);
      const sentAt = Date.parse(pendingMessage.createdAt);
      const knownIds = new Set(
        messages.filter((entry) => entry._id).map((entry) => String(entry._id)),
      );
      const match = (response.data.messages || [])
        .filter((entry) => {
          const entrySenderId = typeof entry.senderId === "object"
            ? entry.senderId?._id
            : entry.senderId;
          const createdAt = Date.parse(entry.createdAt);
          return String(entrySenderId) === senderId &&
            entry.text === pendingMessage.text &&
            createdAt >= sentAt - 5000 &&
            createdAt <= Date.now() + 5000 &&
            !knownIds.has(String(entry._id));
        })
        .sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt))[0];

      if (match) {
        recordDiagnostic("success", "Chat", "Message confirmed in server history", { poolId });
        setMessages((previous) => previous.map((entry) =>
          entry.clientTempId === pendingMessage.clientTempId
            ? { ...match, clientTempId: pendingMessage.clientTempId, status: "sent" }
            : entry,
        ));
      } else {
        recordDiagnostic("warn", "Chat", "Message was not found in server history; delivery is uncertain", { poolId });
        setMessages((previous) => previous.map((entry) =>
          entry.clientTempId === pendingMessage.clientTempId
            ? { ...entry, status: "unknown", errorText: "No confirmation yet. Check history again before retrying." }
            : entry,
        ));
      }
    } catch (error) {
      recordDiagnostic("error", "Chat", "Could not verify message delivery", {
        poolId,
        status: error?.response?.status || "no response",
      });
      setMessages((previous) => previous.map((entry) =>
        entry.clientTempId === pendingMessage.clientTempId
          ? { ...entry, status: "unknown", errorText: "Could not verify delivery. Avoid resending until history loads." }
          : entry,
      ));
    }
  };

  useEffect(() => {
    if (!poolId) return undefined;
    let cancelled = false;
    const timers = pendingTimers.current;
    api.get(`/pools/${poolId}/messages`)
      .then((response) => {
        if (!cancelled) {
          setMessages(response.data.messages || []);
          setError("");
          recordDiagnostic("success", "Chat", "Chat history loaded", {
            poolId,
            count: response.data.messages?.length || 0,
          });
        }
      })
      .catch((requestError) => {
        if (!cancelled) {
          recordDiagnostic("error", "Chat", "Could not load chat history", {
            poolId,
            status: requestError?.response?.status || "no response",
          });
          setError(getErrorMessage(requestError, "Could not load chat history."));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
      timers.forEach(clearTimeout);
      timers.clear();
    };
  }, [poolId]);

  useEffect(() => {
    if (!socket || !poolId) return undefined;
    const messageTimers = timersRef.current;

    const joinPool = () => {
      joinedRef.current = false;
      setJoined(false);
      if (active) socket.emit("join-pool", idString(poolId));
    };
    const onPoolJoined = (data) => {
      if (idString(data?.poolId) !== idString(poolId)) return;
      joinedRef.current = true;
      setJoined(true);
      flushQueue();
    };
    const onMessage = (message) => {
      if (message.poolId !== poolId) return;
      recordDiagnostic("success", "Chat", "Message received", { poolId });
      if (message.clientTempId && pendingTimers.current.has(message.clientTempId)) {
        clearTimeout(pendingTimers.current.get(message.clientTempId));
        pendingTimers.current.delete(message.clientTempId);
      }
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
      recordDiagnostic("error", "Chat", "Server rejected a message", { poolId });
      if (pendingTimers.current.has(deliveryError.clientTempId)) {
        clearTimeout(pendingTimers.current.get(deliveryError.clientTempId));
        pendingTimers.current.delete(deliveryError.clientTempId);
      }
      setMessages((previous) => previous.map((entry) =>
        entry.clientTempId === deliveryError.clientTempId
          ? { ...entry, status: "failed", errorText: deliveryError.message || "Delivery failed" }
          : entry,
      ));
    };

    socket.on("connect", joinPool);
    socket.on("disconnect", onDisconnect);
    socket.on("pool-joined", onPoolJoined);
    socket.on("new-message", onMessage);
    socket.on("message-error", onMessageError);
    if (socket.connected) joinPool();

    return () => {
      socket.off("connect", joinPool);
      socket.off("disconnect", onDisconnect);
      socket.off("pool-joined", onPoolJoined);
      socket.off("new-message", onMessage);
      socket.off("message-error", onMessageError);
      joinedRef.current = false;
      messageTimers.forEach((timer) => clearTimeout(timer));
      messageTimers.clear();
    };
  }, [active, clearTimer, confirmMessage, flushQueue, poolId, socket]);

  useEffect(() => {
    scrollRef.current?.scrollToEnd({ animated: true });
  }, [messages]);

  const dispatch = (messageText, clientTempId = null) => {
    messageCounterRef.current += 1;
    const id = clientTempId || `mobile_${clientIdPrefix}_${messageCounterRef.current}`;
    pendingRef.current.set(id, { text: messageText, sent: false });
    const optimisticMessage = {
      clientTempId: id,
      poolId,
      senderId: { _id: currentUserId, name: user?.name || "You" },
      text: messageText,
      createdAt: new Date().toISOString(),
      status: "queued",
      errorText: null,
    };
    setMessages((previous) => upsertMessage(previous, optimisticMessage));
    flushQueue();
  };

  const send = () => {
    const trimmed = text.trim();
    if (!trimmed || !active || !socket?.connected) return;
    const clientTempId = `mobile_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const sentAt = new Date().toISOString();
    recordDiagnostic("info", "Chat", "Sending message", { poolId, characterCount: trimmed.length });
    setMessages((previous) => [
      ...previous,
      {
        clientTempId,
        poolId,
        senderId: { _id: user?._id || user?.id, name: user?.name || "You" },
        text: trimmed,
        createdAt: sentAt,
        status: "sending",
      },
    ]);
    setText("");
    emitSocketEvent(socket, "send-message", { poolId, text: trimmed, clientTempId }, {
      poolId,
      characterCount: trimmed.length,
    });
    const timer = setTimeout(() => {
      pendingTimers.current.delete(clientTempId);
      const pendingMessage = {
        clientTempId,
        poolId,
        senderId: { _id: user?._id || user?.id },
        text: trimmed,
        createdAt: sentAt,
      };
      setMessages((previous) => previous.map((entry) =>
        entry.clientTempId === clientTempId && entry.status === "sending"
          ? { ...entry, status: "checking", errorText: "" }
          : entry,
      ));
      recordDiagnostic("warn", "Chat", "No message confirmation received; checking server history", { poolId });
      verifyPendingMessage(pendingMessage);
    }, 6000);
    pendingTimers.current.set(clientTempId, timer);
  };

  return (
    <Panel style={styles.panel}>
      <Text style={styles.heading}>Group chat</Text>
      <Text style={styles.subheading}>Coordinate with members in this private pool.</Text>
      {error ? <ErrorBanner message={error} /> : null}
      <ScrollView
        ref={scrollRef}
        style={styles.messages}
        contentContainerStyle={styles.messageContent}
        keyboardShouldPersistTaps="handled"
      >
        {loading ? (
          <ActivityIndicator color={colors.primary} />
        ) : messages.length === 0 ? (
          <Text style={styles.empty}>No messages yet. Share an update with the group.</Text>
        ) : messages.map((message, index) => {
          const sender = typeof message.senderId === "object" ? message.senderId : null;
          const senderId = idString(sender?._id || message.senderId);
          const isMine = senderId === currentUserId;
          return (
            <View key={message._id || message.clientTempId || index} style={[styles.row, isMine && styles.rowMine]}>
              <View style={[styles.bubble, isMine ? styles.bubbleMine : styles.bubbleOther, message.status === "failed" && styles.bubbleFailed]}>
                {!isMine ? <Text style={styles.sender}>{sender?.name || "Member"}</Text> : null}
                <Text style={[styles.messageText, isMine && styles.messageTextMine]}>{message.text}</Text>
                <View style={styles.metaRow}>
                  <Text style={[styles.meta, isMine && styles.metaMine]}>{timeLabel(message.createdAt)}</Text>
                  {message.status === "sending" ? <Text style={[styles.meta, styles.pending]}> · Sending</Text> : null}
                  {message.status === "checking" ? <Text style={[styles.meta, styles.pending]}> · Checking history</Text> : null}
                  {message.status === "unknown" ? (
                    <Pressable onPress={() => verifyPendingMessage(message)}>
                      <Text style={styles.retry}> · Check history</Text>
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
            placeholder={socket?.connected ? (joined ? "Type a message…" : "Joining pool…") : "Reconnecting…"}
            placeholderTextColor={colors.muted}
            maxLength={2000}
            onSubmitEditing={send}
            returnKeyType="send"
          />
          <Pressable onPress={send} disabled={!text.trim()} style={[styles.sendButton, !text.trim() && styles.sendDisabled]}>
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
