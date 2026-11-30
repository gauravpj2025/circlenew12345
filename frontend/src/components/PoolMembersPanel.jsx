import { calculateDistanceMeters, formatDistance, formatTime } from "../utils/geo";

function PoolMembersPanel({
    pool,
    currentUserId,
    sosLocation,
    memberLocations,
    onResolve,
    onCancel,
    onClosePool,
    onLeavePool,
    actionLoading
}) {
    if (!pool) return null;

    const creatorId =
        typeof pool.creator === "object" ? pool.creator?._id : pool.creator;
    const isCreator = creatorId === currentUserId;
    const isActive = pool.status === "active";

    const getCoords = (userObj) => {
        if (!userObj) return null;
        const uid = userObj._id;
        const live = memberLocations[uid];
        if (live && typeof live.latitude === "number" && typeof live.longitude === "number") {
            return live;
        }
        const coords = userObj.location?.coordinates;
        if (Array.isArray(coords) && coords.length === 2) {
            return {
                latitude: coords[1],
                longitude: coords[0],
                updatedAt: userObj.lastLocationUpdate
            };
        }
        return null;
    };

    const creatorObj = pool.members?.find((m) => m._id === creatorId) || pool.creator;
    const creatorCoords = getCoords(creatorObj) || sosLocation;

    const invitations = pool.invitations || [];
    const pendingInvitations = invitations.filter((i) => i.status === "pending");
    const rejectedInvitations = invitations.filter((i) => i.status === "rejected");

    return (
        <div className="panel-card">
            <div className="panel-header">
                <div>
                    <h3 className="panel-title">Emergency Pool</h3>
                    <p className="panel-subtitle">
                        {pool.members?.length || 0} active member
                        {pool.members?.length === 1 ? "" : "s"}
                    </p>
                </div>
                <span className={`status-pill status-${pool.status}`}>
                    {pool.status.toUpperCase()}
                </span>
            </div>

            {isActive && (
                <div className="controls-bar">
                    {isCreator ? (
                        <>
                            <button
                                className="btn btn-success"
                                disabled={actionLoading}
                                onClick={onResolve}
                            >
                                Resolve Emergency
                            </button>
                            <button
                                className="btn btn-warning"
                                disabled={actionLoading}
                                onClick={onCancel}
                            >
                                Cancel SOS
                            </button>
                            <button
                                className="btn btn-secondary"
                                disabled={actionLoading}
                                onClick={onClosePool}
                            >
                                Close Pool
                            </button>
                        </>
                    ) : (
                        <button
                            className="btn btn-danger-outline"
                            disabled={actionLoading}
                            onClick={onLeavePool}
                        >
                            Leave Pool
                        </button>
                    )}
                </div>
            )}

            <div className="panel-section">
                <h4 className="section-label">Accepted Members</h4>
                <ul className="member-list">
                    {(pool.members || []).map((member) => {
                        const isMemberCreator = member._id === creatorId;
                        const isSelf = member._id === currentUserId;
                        const coords = getCoords(member);
                        const dist =
                            !isMemberCreator && coords && creatorCoords
                                ? calculateDistanceMeters(
                                      coords.latitude,
                                      coords.longitude,
                                      creatorCoords.latitude,
                                      creatorCoords.longitude
                                  )
                                : null;

                        return (
                            <li key={member._id} className="member-item">
                                <div className="member-info">
                                    <span
                                        className={`member-dot ${
                                            isMemberCreator ? "dot-sos" : "dot-helper"
                                        }`}
                                    />
                                    <div>
                                        <div className="member-name">
                                            {member.name}
                                            {isSelf && <span className="tag-self"> (You)</span>}
                                        </div>
                                        <div className="member-meta">
                                            {isMemberCreator
                                                ? "SOS Sender"
                                                : dist !== null
                                                ? `${formatDistance(dist)} from SOS`
                                                : "Location pending"}
                                            {coords?.updatedAt
                                                ? ` • ${formatTime(coords.updatedAt)}`
                                                : ""}
                                        </div>
                                    </div>
                                </div>
                                <span
                                    className={`badge ${
                                        isMemberCreator ? "badge-danger" : "badge-success"
                                    }`}
                                >
                                    {isMemberCreator ? "SOS" : "Joined"}
                                </span>
                            </li>
                        );
                    })}
                </ul>
            </div>

            {invitations.length > 0 && (
                <div className="panel-section">
                    <h4 className="section-label">
                        Invitations ({pendingInvitations.length} pending
                        {rejectedInvitations.length > 0
                            ? `, ${rejectedInvitations.length} declined`
                            : ""}
                        )
                    </h4>
                    <ul className="member-list">
                        {invitations.map((inv, idx) => {
                            const invUser = inv.user;
                            const name =
                                typeof invUser === "object" ? invUser?.name : "Nearby User";
                            return (
                                <li
                                    key={invUser?._id || idx}
                                    className="member-item member-item-compact"
                                >
                                    <span className="member-name">{name}</span>
                                    <span className={`badge badge-inv-${inv.status}`}>
                                        {inv.status}
                                    </span>
                                </li>
                            );
                        })}
                    </ul>
                </div>
            )}
        </div>
    );
}

export default PoolMembersPanel;
