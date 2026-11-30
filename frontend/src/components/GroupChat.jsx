import { useCallback, useEffect, useRef, useState } from "react";
import API from "../config/api";
import { formatTime } from "../utils/geo";

function upsertMessage(messages, incoming) {
    const index = messages.findIndex((message) =>
        (incoming.clientTempId && message.clientTempId === incoming.clientTempId) ||
        (incoming._id && message._id === incoming._id)
    );
    if (index === -1) return [...messages, incoming];
    const next = [...messages];
    next[index] = { ...next[index], ...incoming };
    return next;
}

function GroupChat({ poolId, socket, currentUserId, currentUserName, poolStatus }) {
    const [messages, setMessages] = useState([]);
    const [newMessage, setNewMessage] = useState("");
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState("");
    const messagesEndRef = useRef(null);
    const pendingMessagesRef = useRef(new Map());
    const messageTimersRef = useRef(new Map());
    const joinedPoolRef = useRef(false);

    const isPoolActive = poolStatus === "active";

    const clearMessageTimer = useCallback((clientTempId) => {
        const timer = messageTimersRef.current.get(clientTempId);
        if (timer) clearTimeout(timer);
        messageTimersRef.current.delete(clientTempId);
    }, []);

    const confirmMessage = useCallback((message) => {
        if (message.clientTempId) {
            pendingMessagesRef.current.delete(message.clientTempId);
            clearMessageTimer(message.clientTempId);
        }
        setMessages((prev) => upsertMessage(prev, { ...message, status: "sent", errorText: null }));
    }, [clearMessageTimer]);

    const flushQueuedMessages = useCallback(() => {
        if (!socket?.connected || !joinedPoolRef.current || !isPoolActive) return;

        pendingMessagesRef.current.forEach((pending, clientTempId) => {
            if (pending.sent) return;
            pending.sent = true;
            setMessages((prev) =>
                prev.map((message) =>
                    message.clientTempId === clientTempId
                        ? { ...message, status: "sending", errorText: null }
                        : message
                )
            );
            socket.emit(
                "send-message",
                { poolId, text: pending.text, clientTempId },
                (result) => {
                    if (result?.ok && result.message) {
                        confirmMessage(result.message);
                        return;
                    }
                    clearMessageTimer(clientTempId);
                    pending.sent = false;
                    setMessages((prev) =>
                        prev.map((message) =>
                            message.clientTempId === clientTempId
                                ? {
                                      ...message,
                                      status: "failed",
                                      errorText: result?.error?.message || "Message was rejected"
                                  }
                                : message
                        )
                    );
                }
            );

            const timer = setTimeout(() => {
                pending.sent = false;
                setMessages((prev) =>
                    prev.map((message) =>
                        message.clientTempId === clientTempId && message.status === "sending"
                            ? {
                                  ...message,
                                  status: "failed",
                                  errorText: "Delivery not confirmed. Retry safely."
                              }
                            : message
                    )
                );
                messageTimersRef.current.delete(clientTempId);
            }, 12000);
            messageTimersRef.current.set(clientTempId, timer);
        });
    }, [clearMessageTimer, confirmMessage, isPoolActive, poolId, socket]);

    // Auto-scroll to latest message
    useEffect(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }, [messages]);

    // Load history independently so it remains available when live chat is offline.
    useEffect(() => {
        if (!poolId) return;

        let cancelled = false;
        setLoading(true);
        setLoadError("");

        const fetchMessages = async () => {
            try {
                const response = await API.get(`/pools/${poolId}/messages`);
                if (!cancelled) {
                    const serverMessages = response.data.messages || [];
                    setLoadError("");
                    serverMessages.forEach((message) => {
                        if (message.clientTempId) {
                            pendingMessagesRef.current.delete(message.clientTempId);
                            clearMessageTimer(message.clientTempId);
                        }
                    });
                    setMessages((prev) => {
                        const localMessages = prev.filter((message) =>
                            !message._id &&
                            message.clientTempId &&
                            !serverMessages.some((serverMessage) =>
                                serverMessage.clientTempId === message.clientTempId
                            )
                        );
                        return [...serverMessages, ...localMessages];
                    });
                }
            } catch (error) {
                console.error("Failed to load messages:", error);
                if (!cancelled) {
                    setLoadError((current) =>
                        current || "Could not load chat history."
                    );
                }
            } finally {
                if (!cancelled) setLoading(false);
            }
        };

        fetchMessages();
        const refreshId = isPoolActive ? setInterval(fetchMessages, 5000) : null;

        return () => {
            cancelled = true;
            if (refreshId) clearInterval(refreshId);
        };
    }, [clearMessageTimer, poolId, isPoolActive]);

    // Join after connection and pool data are both ready, including reconnects.
    useEffect(() => {
        if (!poolId || !socket) return;
        const messageTimers = messageTimersRef.current;

        const joinPool = () => {
            joinedPoolRef.current = false;
            if (isPoolActive) socket.emit("join-pool", poolId.toString());
        };

        const handlePoolJoined = (data) => {
            if (data?.poolId?.toString() !== poolId.toString()) return;
            joinedPoolRef.current = true;
            flushQueuedMessages();
        };

        const handleNewMessage = (message) => {
            confirmMessage(message);
        };

        const handleMessageError = (error) => {
            if (!error?.clientTempId) {
                console.error("Chat message failed:", error?.message || "Unknown error");
                return;
            }
            pendingMessagesRef.current.delete(error.clientTempId);
            clearMessageTimer(error.clientTempId);
            setMessages((prev) =>
                prev.map((message) =>
                    message.clientTempId === error.clientTempId
                        ? {
                              ...message,
                              status: "failed",
                              errorText: error.message || "Delivery failed"
                          }
                        : message
                )
            );
        };

        const handleDisconnect = () => {
            joinedPoolRef.current = false;
            const queuedIds = new Set(pendingMessagesRef.current.keys());
            pendingMessagesRef.current.forEach((pending, clientTempId) => {
                pending.sent = false;
                clearMessageTimer(clientTempId);
            });
            setMessages((prev) =>
                prev.map((message) =>
                    queuedIds.has(message.clientTempId) &&
                    (message.status === "sending" || message.status === "failed")
                        ? {
                              ...message,
                              status: "queued",
                              errorText: "Connection lost. Will safely retry after reconnecting."
                          }
                        : message
                )
            );
        };

        socket.on("connect", joinPool);
        socket.on("disconnect", handleDisconnect);
        socket.on("pool-joined", handlePoolJoined);
        socket.on("new-message", handleNewMessage);
        socket.on("message-error", handleMessageError);
        if (socket.connected) joinPool();

        return () => {
            socket.off("connect", joinPool);
            socket.off("disconnect", handleDisconnect);
            socket.off("pool-joined", handlePoolJoined);
            socket.off("new-message", handleNewMessage);
            socket.off("message-error", handleMessageError);
            joinedPoolRef.current = false;
            messageTimers.forEach((timer) => clearTimeout(timer));
            messageTimers.clear();
        };
    }, [poolId, socket, isPoolActive, clearMessageTimer, confirmMessage, flushQueuedMessages]);

    const dispatchMessage = (text, existingTempId = null) => {
        const clientTempId =
            existingTempId || `tmp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        pendingMessagesRef.current.set(clientTempId, { text, sent: false });

        const optimisticMsg = {
            clientTempId,
            poolId,
            senderId: { _id: currentUserId, name: currentUserName || "You" },
            text,
            createdAt: new Date().toISOString(),
            status: "queued",
            errorText: null
        };

        setMessages((prev) => {
            if (existingTempId) {
                return prev.map((m) =>
                    m.clientTempId === existingTempId ? optimisticMsg : m
                );
            }
            return [...prev, optimisticMsg];
        });
        flushQueuedMessages();
    };

    const sendMessage = (e) => {
        e.preventDefault();
        const trimmed = newMessage.trim();
        if (!trimmed || !isPoolActive) return;
        dispatchMessage(trimmed);
        setNewMessage("");
    };

    return (
        <div className="panel-card chat-panel">
            <div className="panel-header">
                <div>
                    <h3 className="panel-title">Emergency Group Chat</h3>
                    <p className="panel-subtitle">
                        Real-time coordination with pool members
                    </p>
                </div>
            </div>

            <div className="chat-messages-box">
                {loading && <p className="chat-empty">Loading messages...</p>}
                {loadError && <p className="form-error">{loadError}</p>}

                {!loading && !loadError && messages.length === 0 && (
                    <p className="chat-empty">
                        No messages yet. Share updates or coordinate help here.
                    </p>
                )}

                {messages.map((msg, index) => {
                    const senderId =
                        typeof msg.senderId === "object"
                            ? msg.senderId?._id
                            : msg.senderId;
                    const isMine = senderId === currentUserId;
                    const senderName =
                        typeof msg.senderId === "object"
                            ? msg.senderId?.name
                            : "Member";

                    return (
                        <div
                            key={msg._id || msg.clientTempId || index}
                            className={`chat-bubble-row ${isMine ? "mine" : "theirs"}`}
                        >
                            <div
                                className={`chat-bubble ${isMine ? "bubble-mine" : "bubble-theirs"} ${
                                    msg.status === "failed" ? "bubble-failed" : ""
                                }`}
                            >
                                {!isMine && (
                                    <div className="chat-sender">{senderName || "Member"}</div>
                                )}
                                <div className="chat-text">{msg.text}</div>
                                <div className="chat-meta">
                                    <span>{formatTime(msg.createdAt)}</span>
                                    {msg.status === "sending" && <span> • Sending...</span>}
                                    {msg.status === "queued" && <span> • Waiting for live connection...</span>}
                                    {msg.status === "failed" && (
                                        <button
                                            type="button"
                                            className="chat-retry-btn"
                                            onClick={() =>
                                                dispatchMessage(msg.text, msg.clientTempId)
                                            }
                                        >
                                            Failed • Retry
                                        </button>
                                    )}
                                </div>
                            </div>
                        </div>
                    );
                })}
                <div ref={messagesEndRef} />
            </div>

            {isPoolActive ? (
                <form onSubmit={sendMessage} className="chat-form">
                    <input
                        type="text"
                        value={newMessage}
                        onChange={(e) => setNewMessage(e.target.value)}
                        placeholder="Type a message to the pool..."
                        maxLength={2000}
                        className="chat-input"
                    />
                    <button type="submit" className="btn btn-primary">
                        Send
                    </button>
                </form>
            ) : (
                <div className="chat-closed-banner">
                    This emergency pool is {poolStatus}. Messaging is closed.
                </div>
            )}
        </div>
    );
}

export default GroupChat;
