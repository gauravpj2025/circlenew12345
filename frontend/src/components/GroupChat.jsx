import { useEffect, useRef, useState } from "react";
import API from "../api";
import { formatTime } from "../utils/geo";

function GroupChat({ poolId, socket, currentUserId, currentUserName, poolStatus }) {
    const [messages, setMessages] = useState([]);
    const [newMessage, setNewMessage] = useState("");
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState("");
    const messagesEndRef = useRef(null);

    const isPoolActive = poolStatus === "active";

    // Auto-scroll to latest message
    useEffect(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }, [messages]);

    // Load previous messages and listen for real-time messages
    useEffect(() => {
        if (!poolId || !socket) return;

        let cancelled = false;
        setLoading(true);
        setLoadError("");

        const fetchMessages = async () => {
            try {
                const token = localStorage.getItem("token");
                const response = await API.get(`/pools/${poolId}/messages`, {
                    headers: { Authorization: `Bearer ${token}` }
                });
                if (!cancelled) {
                    setMessages(response.data.messages || []);
                }
            } catch (error) {
                console.error("Failed to load messages:", error);
                if (!cancelled) {
                    setLoadError("Could not load chat history.");
                }
            } finally {
                if (!cancelled) setLoading(false);
            }
        };

        const handleNewMessage = (message) => {
            setMessages((prev) => {
                if (message.clientTempId) {
                    const idx = prev.findIndex(
                        (m) => m.clientTempId === message.clientTempId
                    );
                    if (idx !== -1) {
                        const updated = [...prev];
                        updated[idx] = { ...message, status: "sent" };
                        return updated;
                    }
                }
                if (message._id && prev.some((m) => m._id === message._id)) {
                    return prev;
                }
                return [...prev, { ...message, status: "sent" }];
            });
        };

        const handleMessageError = (error) => {
            if (error?.clientTempId) {
                setMessages((prev) =>
                    prev.map((m) =>
                        m.clientTempId === error.clientTempId
                            ? {
                                  ...m,
                                  status: "failed",
                                  errorText: error.message || "Delivery failed"
                              }
                            : m
                    )
                );
            }
        };

        socket.on("new-message", handleNewMessage);
        socket.on("message-error", handleMessageError);

        fetchMessages();

        return () => {
            cancelled = true;
            socket.off("new-message", handleNewMessage);
            socket.off("message-error", handleMessageError);
        };
    }, [poolId, socket]);

    const dispatchMessage = (text, existingTempId = null) => {
        const clientTempId =
            existingTempId || `tmp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

        const optimisticMsg = {
            clientTempId,
            poolId,
            senderId: { _id: currentUserId, name: currentUserName || "You" },
            text,
            createdAt: new Date().toISOString(),
            status: socket?.connected ? "sending" : "failed",
            errorText: socket?.connected ? null : "Disconnected from server"
        };

        setMessages((prev) => {
            if (existingTempId) {
                return prev.map((m) =>
                    m.clientTempId === existingTempId ? optimisticMsg : m
                );
            }
            return [...prev, optimisticMsg];
        });

        if (socket?.connected) {
            socket.emit("send-message", {
                poolId,
                text,
                clientTempId
            });

            // Timeout fallback if server never acks
            setTimeout(() => {
                setMessages((prev) =>
                    prev.map((m) =>
                        m.clientTempId === clientTempId && m.status === "sending"
                            ? {
                                  ...m,
                                  status: "failed",
                                  errorText: "Message timed out"
                              }
                            : m
                    )
                );
            }, 6000);
        }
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
