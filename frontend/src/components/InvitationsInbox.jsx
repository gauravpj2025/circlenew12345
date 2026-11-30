import { useState } from "react";
import API from "../api";
import { formatDistance, calculateDistanceMeters } from "../utils/geo";

/**
 * InvitationsInbox
 * Shows ALL pending SOS pool invitations for the current user.
 * Each card has an Accept and Decline button.
 * onAccepted(poolId) → Home will fetch pool details and switch to emergency view.
 * onDismissed(poolId) → removes the card from state.
 */
function InvitationsInbox({ invitations, myLocation, socket, onAccepted, onDismissed }) {
    const [busy, setBusy] = useState({}); // poolId → "accepting"|"rejecting"
    const [errors, setErrors] = useState({});

    if (!invitations || invitations.length === 0) return null;

    const handleAccept = async (inv) => {
        setBusy((b) => ({ ...b, [inv.poolId]: "accepting" }));
        setErrors((e) => ({ ...e, [inv.poolId]: "" }));
        try {
            const token = localStorage.getItem("token");
            await API.post(
                `/pools/${inv.poolId}/accept`,
                {},
                { headers: { Authorization: `Bearer ${token}` } }
            );
            // Join the socket room
            if (socket?.connected) {
                socket.emit("join-pool", inv.poolId);
            }
            onAccepted(inv.poolId);
        } catch (err) {
            setErrors((e) => ({
                ...e,
                [inv.poolId]: err.response?.data?.message || "Failed to accept"
            }));
        } finally {
            setBusy((b) => ({ ...b, [inv.poolId]: null }));
        }
    };

    const handleReject = async (inv) => {
        setBusy((b) => ({ ...b, [inv.poolId]: "rejecting" }));
        setErrors((e) => ({ ...e, [inv.poolId]: "" }));
        try {
            const token = localStorage.getItem("token");
            await API.post(
                `/pools/${inv.poolId}/reject`,
                {},
                { headers: { Authorization: `Bearer ${token}` } }
            );
            onDismissed(inv.poolId);
        } catch (err) {
            setErrors((e) => ({
                ...e,
                [inv.poolId]: err.response?.data?.message || "Failed to decline"
            }));
        } finally {
            setBusy((b) => ({ ...b, [inv.poolId]: null }));
        }
    };

    return (
        <div className="inbox-wrapper">
            <div className="inbox-header">
                <span className="inbox-badge">🚨</span>
                <div>
                    <h3 className="inbox-title">Emergency SOS Nearby</h3>
                    <p className="inbox-sub">
                        {invitations.length} person{invitations.length === 1 ? "" : "s"} near
                        you need help. Decide whether to join their emergency pool.
                    </p>
                </div>
            </div>

            <div className="inbox-list">
                {invitations.map((inv) => {
                    const dist =
                        myLocation && inv.senderLocation
                            ? calculateDistanceMeters(
                                  myLocation.latitude,
                                  myLocation.longitude,
                                  inv.senderLocation.latitude,
                                  inv.senderLocation.longitude
                              )
                            : null;

                    const isBusy = !!busy[inv.poolId];
                    const err = errors[inv.poolId];

                    return (
                        <div key={inv.poolId} className="invite-card">
                            <div className="invite-card-top">
                                <div className="invite-avatar">
                                    {(inv.senderName || "?")[0].toUpperCase()}
                                </div>
                                <div className="invite-info">
                                    <div className="invite-name">{inv.senderName || "Nearby User"}</div>
                                    <div className="invite-meta">
                                        {dist !== null
                                            ? `${formatDistance(dist)} away`
                                            : "Location unknown"}
                                        {" · "}
                                        {inv.createdAt
                                            ? new Date(inv.createdAt).toLocaleTimeString([], {
                                                  hour: "2-digit",
                                                  minute: "2-digit"
                                              })
                                            : ""}
                                    </div>
                                    <div className="invite-desc">
                                        Sent an emergency SOS. Join their private pool to share live
                                        locations and coordinate help.
                                    </div>
                                </div>
                            </div>

                            {err && <p className="form-error" style={{ marginTop: 6 }}>{err}</p>}

                            <div className="invite-actions">
                                <button
                                    className="btn btn-success"
                                    disabled={isBusy}
                                    onClick={() => handleAccept(inv)}
                                >
                                    {busy[inv.poolId] === "accepting" ? "Joining..." : "✓ Join Pool"}
                                </button>
                                <button
                                    className="btn btn-danger-outline"
                                    disabled={isBusy}
                                    onClick={() => handleReject(inv)}
                                >
                                    {busy[inv.poolId] === "rejecting" ? "Declining..." : "✗ Decline"}
                                </button>
                            </div>
                        </div>
                    );
                })}
            </div>
        </div>
    );
}

export default InvitationsInbox;
