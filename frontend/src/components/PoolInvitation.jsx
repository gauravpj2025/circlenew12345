import { useState } from "react";
import API from "../api";
import { calculateDistanceMeters, formatDistance } from "../utils/geo";

function PoolInvitation({ invitation, socket, myLocation, onClose, onAccept, onNotify }) {
    const [submitting, setSubmitting] = useState(false);
    const [errorMsg, setErrorMsg] = useState("");

    if (!invitation) return null;

    const distanceMeters =
        myLocation && invitation.senderLocation
            ? calculateDistanceMeters(
                  myLocation.latitude,
                  myLocation.longitude,
                  invitation.senderLocation.latitude,
                  invitation.senderLocation.longitude
              )
            : null;

    const acceptInvitation = async () => {
        setSubmitting(true);
        setErrorMsg("");
        try {
            const token = localStorage.getItem("token");
            await API.post(
                `/pools/${invitation.poolId}/accept`,
                {},
                {
                    headers: { Authorization: `Bearer ${token}` }
                }
            );

            if (socket) {
                socket.emit("join-pool", invitation.poolId);
            }

            onNotify?.("You joined the emergency pool.", "success");
            onAccept(invitation.poolId);
            onClose();
        } catch (error) {
            setErrorMsg(
                error.response?.data?.message || "Failed to accept invitation"
            );
        } finally {
            setSubmitting(false);
        }
    };

    const rejectInvitation = async () => {
        setSubmitting(true);
        setErrorMsg("");
        try {
            const token = localStorage.getItem("token");
            await API.post(
                `/pools/${invitation.poolId}/reject`,
                {},
                {
                    headers: { Authorization: `Bearer ${token}` }
                }
            );

            onNotify?.("Invitation declined.", "info");
            onClose();
        } catch (error) {
            setErrorMsg(
                error.response?.data?.message || "Failed to reject invitation"
            );
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <div className="modal-backdrop">
            <div className="modal-card">
                <div className="modal-badge">EMERGENCY SOS</div>
                <h2 className="modal-title">Someone Nearby Needs Help</h2>
                <p className="modal-body">
                    <strong>{invitation.senderName || "A nearby user"}</strong> triggered an
                    SOS alert
                    {distanceMeters !== null
                        ? ` approximately ${formatDistance(distanceMeters)} away`
                        : ""}
                    . Join their emergency pool to share live locations and coordinate help.
                </p>

                {errorMsg && <p className="form-error">{errorMsg}</p>}

                <div className="modal-actions">
                    <button
                        onClick={acceptInvitation}
                        disabled={submitting}
                        className="btn btn-success"
                    >
                        {submitting ? "Joining..." : "Accept & Join Pool"}
                    </button>
                    <button
                        onClick={rejectInvitation}
                        disabled={submitting}
                        className="btn btn-danger-outline"
                    >
                        Decline
                    </button>
                </div>
            </div>
        </div>
    );
}

export default PoolInvitation;
