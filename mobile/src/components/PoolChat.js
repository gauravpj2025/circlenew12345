import { useCallback, useEffect, useId, useRef, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import api, { getErrorMessage } from "../services/api";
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
  const clientIdPrefix = useId();
  const messageCounterRef = useRef(0);
  const joinedRef = useRef(false);
  const pendingRef = useRef(new Map());
  const timersRef = useRef(new Map());
  const active = poolStatus === "active";
  const currentUserId = idString(user?._id || user?.id);

  const clearTimer = useCallback((clientTempId) => {
    const timer = timersRef.current.get(clientTempId);
    if (timer) clearTimeout(timer);
    timersRef.current.delete(clientTempId);
  }, []);

  const confirmMessage = useCallback((message) => {
    if (message.clientTempId) {
      pendingRef.current.delete(message.clientTempId);
      clearTimer(message.clientTempId);
    }
    setMessages((previous) =>
      upsertMessage(previous, { ...message, status: "sent", errorText: null }),
    );
  }, [clearTimer]);

  const flushQueue = useCallback(() => {
    if (!active || !socket?.connected || !joinedRef.current) return;

    pendingRef.current.forEach((pending, clientTempId) => {
      if (pending.sent) return;
      pending.sent = true;
      setMessages((previous) => previous.map((message) =>
        message.clientTempId === clientTempId
          ? { ...message, status: "sending", errorText: null }
          : message,
      ));

      socket.emit(
        "send-message",
        { poolId, text: pending.text, clientTempId },
        (result) => {
          if (result?.ok && result.message) {
            confirmMessage(result.message);
            return;
          }
          clearTimer(clientTempId);
          pending.sent = false;
          setMessages((previous) => previous.map((message) =>
            message.clientTempId === clientTempId
              ? {
                  ...message,
                  status: "failed",
                  errorText: result?.error?.message || "Message was rejected",
                }
              : message,
          ));
        },
      );

      const timer = setTimeout(() => {
        pending.sent = false;
        setMessages((previous) => previous.map((message) =>
          message.clientTempId === clientTempId && message.status === "sending"
            ? {
                ...message,
                status: "failed",
                errorText: "Delivery not confirmed. Retry safely.",
              }
            : message,
        ));
        timersRef.current.delete(clientTempId);
      }, 12000);
      timersRef.current.set(clientTempId, timer);
    });
  }, [active, clearTimer, confirmMessage, poolId, socket]);

  useEffect(() => {
    if (!poolId) return undefined;
    let cancelled = false;
    const loadHistory = async () => {
      try {
        const response = await api.get(`/pools/${poolId}/messages`);
        if (cancelled) return;
        const serverMessages = response.data.messages || [];
        const serverTempIds = new Set(
          serverMessages.map((message) => message.clientTempId).filter(Boolean),
        );
        serverTempIds.forEach((clientTempId) => {
          pendingRef.current.delete(clientTempId);
          clearTimer(clientTempId);
        });
        setMessages((previous) => {
          const unsaved = previous.filter((message) =>
            !message._id &&
            message.clientTempId &&
            !serverTempIds.has(message.clientTempId),
          );
          return [...serverMessages.map((message) => ({ ...message, status: "sent" })), ...unsaved];
        });
        setError("");
      } catch (requestError) {
        if (!cancelled) setError(getErrorMessage(requestError, "Could not load chat history."));
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    loadHistory();
    const refreshTimer = active ? setInterval(loadHistory, 5000) : null;
    return () => {
      cancelled = true;
      if (refreshTimer) clearInterval(refreshTimer);
    };
  }, [active, clearTimer, poolId]);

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
      if (idString(message.poolId) !== idString(poolId)) return;
      confirmMessage(message);
    };
    const onMessageError = (deliveryError) => {
      const clientTempId = deliveryError?.clientTempId;
      if (!clientTempId) return;
      const pending = pendingRef.current.get(clientTempId);
      if (pending) pending.sent = false;
      clearTimer(clientTempId);
      setMessages((previous) => previous.map((message) =>
        message.clientTempId === clientTempId
          ? {
              ...message,
              status: "failed",
              errorText: deliveryError.message || "Delivery failed",
            }
          : message,
      ));
    };
    const onDisconnect = () => {
      joinedRef.current = false;
      setJoined(false);
      pendingRef.current.forEach((pending, clientTempId) => {
        pending.sent = false;
        clearTimer(clientTempId);
      });
      setMessages((previous) => previous.map((message) =>
        pendingRef.current.has(message.clientTempId)
          ? { ...message, status: "queued", errorText: "Connection lost. Waiting to retry safely." }
          : message,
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
    if (!trimmed || !active) return;
    dispatch(trimmed);
    setText("");
  };

  const retry = (message) => dispatch(message.text, message.clientTempId);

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
                  {message.status === "queued" ? <Text style={[styles.meta, styles.pending]}> · Queued</Text> : null}
                  {message.status === "sending" ? <Text style={[styles.meta, styles.pending]}> · Saving</Text> : null}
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
