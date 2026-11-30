import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";

import API from "./config/api";
import { connectSocket } from "./socket";
import MapView from "./MapView";
import InvitationsInbox from "./components/InvitationsInbox";
import PoolInvitation from "./components/PoolInvitation";
import PoolMembersPanel from "./components/PoolMembersPanel";
import GroupChat from "./components/GroupChat";
import { formatTime } from "./utils/geo";

function Home() {
    const navigate = useNavigate();

    // ── auth / user ──────────────────────────────────────────────────────────
    const [currentUser, setCurrentUser] = useState(null);

    // ── socket ───────────────────────────────────────────────────────────────
    const [socket, setSocket] = useState(null);
    const [socketConnected, setSocketConnected] = useState(false);
    const [socketError, setSocketError] = useState("");
    const socketRef = useRef(null);

    // ── location ─────────────────────────────────────────────────────────────
    const [permissionState, setPermissionState] = useState("prompt");
    const [locationStatus, setLocationStatus] = useState("Waiting for GPS...");
    const [locationError, setLocationError] = useState("");
    const [myLocation, setMyLocation] = useState(null);
    const [nearbyCount, setNearbyCount] = useState(0);

    // ── pool / invitations ───────────────────────────────────────────────────
    const [activePool, setActivePool] = useState(null);
    const [pendingInvitations, setPendingInvitations] = useState([]); // array — ALL invites
    const [activeInvitation, setActiveInvitation] = useState(null);
    const [memberLocations, setMemberLocations] = useState({});
    const [actionLoading, setActionLoading] = useState(false);
    const [fitTrigger, setFitTrigger] = useState(0);

    // ── SOS sending ──────────────────────────────────────────────────────────
    const [sosConfirmOpen, setSosConfirmOpen] = useState(false);
    const [sosLoading, setSosLoading] = useState(false);
    const [sosFeedback, setSosFeedback] = useState("");
    const [nearbyDots, setNearbyDots] = useState([]); // nearby users visible on map (creator only)

    // ── UI ───────────────────────────────────────────────────────────────────
    const [toasts, setToasts] = useState([]);
    const [mobileTab, setMobileTab] = useState("map");

    const activePoolRef = useRef(null);
    useEffect(() => { activePoolRef.current = activePool; }, [activePool]);

    // ── Toast helper ─────────────────────────────────────────────────────────
    const toast = useCallback((text, type = "info", title = "SafeCircle") => {
        const id = `${Date.now()}_${Math.random().toString(36).slice(2)}`;
        setToasts((prev) => [...prev.slice(-4), { id, text, type, title }]);
        setTimeout(() => setToasts((prev) => prev.filter((n) => n.id !== id)), 6000);
    }, []);

    // ── Fetch pool details and set as active ─────────────────────────────────
    const loadPool = useCallback(async (poolId) => {
        try {
            const res = await API.get(`/pools/${poolId}`);
            setActivePool(res.data.pool);
            // Remove that invite from pending list (we're now a member)
            setPendingInvitations((prev) =>
                prev.filter((i) => i.poolId !== poolId && i.poolId !== res.data.pool?._id?.toString())
            );
        } catch (err) {
            console.error("loadPool failed:", err);
            toast(err.response?.data?.message || "Could not load the emergency pool.", "danger");
        }
    }, [toast]);

    // ── Initial boot ─────────────────────────────────────────────────────────
    useEffect(() => {
        const token = localStorage.getItem("token");
        if (!token) { navigate("/"); return; }

        const boot = async () => {
            try {
                const [meRes, activeRes] = await Promise.all([
                    API.get("/auth/me"),
                    API.get("/pools/active")
                ]);
                setCurrentUser(meRes.data.user);

                if (activeRes.data.activePool) {
                    setActivePool(activeRes.data.activePool);
                }
                const invitations = activeRes.data.pendingInvitations || [];
                setPendingInvitations((prev) => [
                    ...prev,
                    ...invitations.filter(
                        (invitation) => !prev.some((item) => item.poolId === invitation.poolId)
                    )
                ]);
                setActiveInvitation((prev) => prev || invitations[0] || null);
            } catch (err) {
                if (err.response?.status === 401) {
                    localStorage.removeItem("token");
                    navigate("/");
                } else {
                    toast(err.response?.data?.message || "Could not load your account and pool.", "danger");
                }
            }
        };
        boot();
    }, [navigate, toast]);

    // Keep pool state and incoming invitations fresh even if live events are missed.
    useEffect(() => {
        if (!currentUser || !localStorage.getItem("token")) return;

        let cancelled = false;
        const activePoolId = activePool?._id?.toString();

        const refreshPoolState = async () => {
            try {
                const activeRes = await API.get("/pools/active");
                const invitations = activeRes.data.pendingInvitations || [];
                let pool = activeRes.data.activePool;

                if (activePoolId) {
                    const poolRes = await API.get(`/pools/${activePoolId}`);
                    pool = poolRes.data.pool;
                }

                if (cancelled) return;
                setPendingInvitations(invitations);
                setActiveInvitation((prev) =>
                    invitations.some((item) => item.poolId === prev?.poolId)
                        ? prev
                        : invitations[0] || null
                );
                if (pool) {
                    setActivePool(pool);
                } else if (activePoolId) {
                    setActivePool(null);
                }
            } catch (error) {
                if (!cancelled) {
                    console.error(
                        "Pool and invitation refresh failed:",
                        error.response?.data || error.message
                    );
                }
            }
        };

        const handleReconnect = () => refreshPoolState();
        const handleFocus = () => refreshPoolState();
        refreshPoolState();
        const intervalId = setInterval(refreshPoolState, 10000);
        socket?.on("connect", handleReconnect);
        window.addEventListener("focus", handleFocus);
        return () => {
            cancelled = true;
            clearInterval(intervalId);
            socket?.off("connect", handleReconnect);
            window.removeEventListener("focus", handleFocus);
        };
    }, [currentUser, activePool?._id, socket]);

    // ── Socket setup ─────────────────────────────────────────────────────────
    useEffect(() => {
        const token = localStorage.getItem("token");
        if (!token) return;

        const sock = connectSocket(token);
        socketRef.current = sock;
        setSocket(sock);

        sock.on("connect", () => {
            setSocketConnected(true);
            setSocketError("");
        });

        sock.on("disconnect", () => setSocketConnected(false));

        sock.on("connect_error", (error) => {
            console.error("Socket connection failed:", error);
            setSocketConnected(false);
            setSocketError(error.message || "Live connection unavailable");
        });

        const showInvitation = (data) => {
            if (!data?.poolId) return;
            const invitation = {
                poolId: data.poolId.toString(),
                senderId: data.senderId?.toString(),
                senderName: data.senderName || "Someone",
                senderLocation: data.senderLocation || null,
                createdAt: data.time || new Date().toISOString()
            };

            setPendingInvitations((prev) => (
                prev.some((item) => item.poolId === invitation.poolId)
                    ? prev
                    : [invitation, ...prev]
            ));
            setActiveInvitation((current) => current || invitation);
        };

        // SOS alert for the nearby helper (shows invitation card)
        sock.on("receive-sos", (data) => {
            showInvitation(data);
            toast(
                `🚨 ${data.senderName || "Someone"} nearby sent an SOS!`,
                "danger",
                "Emergency SOS"
            );
        });

        // Pool invitation — add to inbox
        sock.on("pool-invitation", (data) => {
            showInvitation(data);
            toast(
                `${data.senderName || "Someone"} needs help nearby! Check your invitations.`,
                "warning",
                "Pool Invitation"
            );
        });

        // Confirmation that our socket joined the pool room
        sock.on("pool-joined", (data) => {
            if (data?.poolId) loadPool(data.poolId);
        });

        // Another helper accepted and joined
        sock.on("pool-member-joined", (data) => {
            if (!data?.user) return;
            toast(`${data.user.name || "A helper"} joined the pool.`, "success", "Member Joined");
            setActivePool((prev) => {
                if (!prev) return prev;
                if (prev._id?.toString() !== data.poolId) return prev;
                const exists = prev.members?.some((m) => m._id === data.user._id);
                return {
                    ...prev,
                    members: exists ? prev.members : [...(prev.members || []), data.user],
                    invitations: (prev.invitations || []).map((inv) => {
                        const uid = typeof inv.user === "object" ? inv.user?._id : inv.user;
                        return uid === data.user._id ? { ...inv, status: "accepted" } : inv;
                    })
                };
            });
        });

        // A helper left
        sock.on("pool-member-left", (data) => {
            toast(`${data.name || "A member"} left the pool.`, "info", "Member Left");
            setActivePool((prev) => {
                if (!prev || prev._id?.toString() !== data.poolId) return prev;
                return { ...prev, members: (prev.members || []).filter((m) => m._id !== data.userId) };
            });
        });

        // Live location update from another member
        sock.on("member-location-updated", (data) => {
            if (!data?.userId) return;
            setMemberLocations((prev) => ({
                ...prev,
                [data.userId]: {
                    latitude: data.latitude,
                    longitude: data.longitude,
                    accuracy: data.accuracy,
                    updatedAt: data.updatedAt
                }
            }));
        });

        // Pool ended (resolved / cancelled / closed)
        const onPoolEnded = (data, label, type) => {
            toast(data?.message || `Pool ${label}.`, type, "Emergency Update");
            // Remove matching pending invitations
            setPendingInvitations((prev) =>
                prev.filter((i) => i.poolId !== data?.poolId)
            );
            setActiveInvitation((prev) => prev?.poolId === data?.poolId ? null : prev);
            setActivePool((prev) => {
                if (!prev || prev._id?.toString() !== data?.poolId) return prev;
                return { ...prev, status: data.status || label };
            });
            // Clear nearby dots when pool ends
            setNearbyDots([]);
        };

        sock.on("sos-resolved", (d) => onPoolEnded(d, "resolved", "success"));
        sock.on("sos-cancelled", (d) => onPoolEnded(d, "cancelled", "warning"));
        sock.on("pool-closed", (d) => onPoolEnded(d, "closed", "info"));
        sock.on("pool-ended", (d) => {
            setPendingInvitations((prev) => prev.filter((i) => i.poolId !== d?.poolId));
            setActiveInvitation((prev) => prev?.poolId === d?.poolId ? null : prev);
        });

        sock.on("pool-error", (data) => {
            toast(data?.message || "Pool error.", "danger");
        });

        return () => { sock.disconnect(); };
    }, [toast, loadPool]); // eslint-disable-line react-hooks/exhaustive-deps

    // ── Location polling ─────────────────────────────────────────────────────
    const updateLocation = useCallback(async () => {
        const token = localStorage.getItem("token");
        if (!token || !navigator.geolocation) return;

        navigator.geolocation.getCurrentPosition(
            async ({ coords: { latitude, longitude, accuracy } }) => {
                setPermissionState("granted");
                setLocationError("");
                setLocationStatus(`Active (±${Math.round(accuracy)} m)`);
                const now = new Date().toISOString();
                setMyLocation({ latitude, longitude, accuracy, updatedAt: now });

                try {
                    const res = await API.put(
                        "/sos/location",
                        { latitude, longitude }
                    );
                    if (typeof res.data.nearbyUsersCount === "number") {
                        setNearbyCount(res.data.nearbyUsersCount);
                    }
                    // Broadcast live location to pool room if active
                    const pool = activePoolRef.current;
                    const sock = socketRef.current;
                    if (sock?.connected && pool?.status === "active") {
                        sock.emit("update-pool-location", {
                            poolId: pool._id.toString(),
                            latitude, longitude, accuracy
                        });
                    }
                } catch (error) {
                    console.error("Location sync failed:", error);
                }
            },
            (err) => {
                if (err.code === 1 /* PERMISSION_DENIED */) {
                    setPermissionState("denied");
                    setLocationStatus("Permission denied");
                    setLocationError(
                        "Location access denied. Enable GPS in browser settings so helpers can find you."
                    );
                } else {
                    setLocationStatus("GPS unavailable");
                    setLocationError("Cannot get GPS fix. Check device settings.");
                }
            },
            { enableHighAccuracy: true, timeout: 10000, maximumAge: 5000 }
        );
    }, []);

    const isPoolActive = activePool?.status === "active";

    useEffect(() => {
        updateLocation();
        const ms = isPoolActive ? 8000 : 30000;
        const id = setInterval(updateLocation, ms);
        return () => clearInterval(id);
    }, [updateLocation, isPoolActive]);

    // ── Send SOS ─────────────────────────────────────────────────────────────
    const handleConfirmSOS = () => {
        if (sosLoading || !navigator.geolocation) return;
        setSosLoading(true);
        setSosFeedback("Getting your GPS location...");

        navigator.geolocation.getCurrentPosition(
            async ({ coords: { latitude, longitude, accuracy } }) => {
                try {
                    setMyLocation({ latitude, longitude, accuracy, updatedAt: new Date().toISOString() });
                    const res = await API.post(
                        "/sos/send",
                        { latitude, longitude }
                    );
                    setSosConfirmOpen(false);
                    setSosFeedback("");
                    toast(
                        `SOS sent! ${res.data.nearbyUsersCount} nearby helper(s) notified.`,
                        "danger", "SOS Active"
                    );
                    // Store nearby user locations so they appear as dots on the creator's map
                    if (Array.isArray(res.data.nearbyUsers)) {
                        setNearbyDots(
                            res.data.nearbyUsers.filter(
                                (u) => typeof u.latitude === "number" && typeof u.longitude === "number"
                            )
                        );
                    }
                    await loadPool(res.data.poolId);
                } catch (err) {
                    const msg = err.response?.data?.message || "SOS request failed";
                    setSosFeedback(msg);
                    // Already have a pool — just load it
                    if (err.response?.status === 409 && err.response?.data?.poolId) {
                        await loadPool(err.response.data.poolId);
                        setSosConfirmOpen(false);
                    }
                } finally {
                    setSosLoading(false);
                }
            },
            () => {
                setSosFeedback("Please allow location access to send an SOS.");
                setSosLoading(false);
            },
            { enableHighAccuracy: true, timeout: 10000 }
        );
    };

    // ── Pool action buttons ───────────────────────────────────────────────────
    const runPoolAction = async (endpoint, successText) => {
        if (!activePool?._id || actionLoading) return;
        setActionLoading(true);
        try {
            const res = await API.post(
                `/pools/${activePool._id}/${endpoint}`,
                {}
            );
            if (endpoint === "leave") {
                setActivePool(null);
                setMemberLocations({});
                setNearbyDots([]);
                toast("You left the emergency pool.", "info");
            } else {
                setActivePool((prev) => prev ? { ...prev, status: res.data.status } : prev);
                toast(successText, "success");
            }
        } catch (err) {
            toast(err.response?.data?.message || `Failed: ${endpoint}`, "danger");
        } finally {
            setActionLoading(false);
        }
    };

    // ── Map markers ───────────────────────────────────────────────────────────
    const mapMembers = useMemo(() => {
        if (!activePool?.members) return [];
        const creatorId = (typeof activePool.creator === "object"
            ? activePool.creator?._id
            : activePool.creator
        )?.toString();

        return activePool.members.map((member) => {
            const memberId = member._id?.toString();
            const isSelf = memberId === currentUser?._id?.toString();
            const live = memberLocations[memberId];
            const dbCoords = member.location?.coordinates;

            let latitude = null, longitude = null, accuracy = null, lastUpdated = member.lastLocationUpdate;

            if (isSelf && myLocation) {
                ({ latitude, longitude, accuracy } = myLocation);
                lastUpdated = myLocation.updatedAt;
            } else if (live) {
                ({ latitude, longitude, accuracy } = live);
                lastUpdated = live.updatedAt;
            } else if (Array.isArray(dbCoords) && dbCoords.length === 2) {
                [longitude, latitude] = dbCoords;
            } else if (memberId === creatorId && activePool.sosLocation) {
                ({ latitude, longitude } = activePool.sosLocation);
            }

            return {
                id: memberId, name: member.name,
                latitude, longitude, accuracy, lastUpdated,
                isCreator: memberId === creatorId, isSelf
            };
        });
    }, [activePool, currentUser, memberLocations, myLocation]);

    // ── Logout ────────────────────────────────────────────────────────────────
    const handleLogout = () => {
        socketRef.current?.disconnect();
        localStorage.removeItem("token");
        navigate("/");
    };

    // ── Invitation handlers (from InvitationsInbox) ───────────────────────────
    const handleInviteAccepted = (poolId) => {
        loadPool(poolId);
        setPendingInvitations((prev) => prev.filter((i) => i.poolId !== poolId));
        setActiveInvitation((prev) => prev?.poolId === poolId ? null : prev);
    };

    const handleInviteDismissed = (poolId) => {
        setPendingInvitations((prev) => prev.filter((i) => i.poolId !== poolId));
        setActiveInvitation((prev) => prev?.poolId === poolId ? null : prev);
    };

    // ── Derived UI labels ─────────────────────────────────────────────────────
    const isCreator = activePool &&
        (activePool.creator?._id?.toString() === currentUser?._id?.toString() ||
         activePool.creator?.toString() === currentUser?._id?.toString());

    const statusLabel = activePool
        ? isPoolActive
            ? isCreator ? "🆘 Your SOS is Active" : "🤝 Helping in Pool"
            : `Pool ${activePool.status.toUpperCase()}`
        : "✅ Safe / Standby";

    // ════════════════════════════════════════════════════════════════════════
    return (
        <div className="app-shell">

            {/* ── Toast stack ── */}
            <div className="toast-stack" aria-live="polite">
                {toasts.map((n) => (
                    <div key={n.id} className={`toast toast-${n.type}`}>
                        <div className="toast-content">
                            <strong>{n.title}</strong>
                            <p>{n.text}</p>
                        </div>
                        <button
                            className="toast-close"
                            onClick={() => setToasts((prev) => prev.filter((t) => t.id !== n.id))}
                        >×</button>
                    </div>
                ))}
            </div>

            {/* ── Header ── */}
            <header className="topbar">
                <div className="brand-group">
                    <div className="brand-logo">SC</div>
                    <div>
                        <h1 className="brand-title">SafeCircle</h1>
                        <p className="brand-subtitle">
                            {currentUser ? `Signed in as ${currentUser.name}` : "Women Safety Network"}
                        </p>
                    </div>
                </div>
                <div className="topbar-actions">
                    {currentUser?.role === "moderator" && (
                        <button type="button" className="btn btn-ghost" onClick={() => navigate("/admin")}>
                            Moderator console
                        </button>
                    )}
                    <span className={`conn-pill ${socketConnected ? "conn-online" : "conn-offline"}`}>
                        {socketConnected
                            ? "● Live"
                            : socketError ? "○ Live unavailable" : "○ Reconnecting"}
                    </span>
                    <button type="button" className="btn btn-ghost" onClick={handleLogout}>
                        Logout
                    </button>
                </div>
            </header>

            {/* ── Status strip ── */}
            <section className="status-strip">
                <div className="status-card">
                    <span className="status-card-label">Status</span>
                    <span className={`status-card-value ${isPoolActive ? "text-danger" : "text-safe"}`}>
                        {statusLabel}
                    </span>
                </div>
                <div className="status-card">
                    <span className="status-card-label">GPS</span>
                    <span className={`status-card-value ${permissionState === "denied" ? "text-danger" : ""}`}>
                        {locationStatus}
                    </span>
                </div>
                <div className="status-card">
                    <span className="status-card-label">Nearby Helpers (3 km)</span>
                    <span className="status-card-value">{nearbyCount}</span>
                </div>
                {pendingInvitations.length > 0 && (
                    <div className="status-card status-card-alert">
                        <span className="status-card-label">Pending SOS Invites</span>
                        <span className="status-card-value text-danger">{pendingInvitations.length}</span>
                    </div>
                )}
            </section>

            {/* ── Location denied warning ── */}
            {locationError && (
                <div className="alert-banner alert-warning">
                    <span>⚠️ {locationError}</span>
                    <button type="button" className="btn btn-secondary" onClick={updateLocation}>
                        Retry GPS
                    </button>
                </div>
            )}

            {/* ── Invitations Inbox (always visible if there are pending invites) ── */}
            {pendingInvitations.length > 0 && (
                <InvitationsInbox
                    invitations={pendingInvitations}
                    myLocation={myLocation}
                    onAccepted={handleInviteAccepted}
                    onDismissed={handleInviteDismissed}
                />
            )}

            {/* ════════ STANDBY VIEW ════════ */}
            {!activePool && (
                <main className="standby-main">
                    <div className="sos-hero-card">
                        <div className="sos-hero-badge">24 / 7 Community Safety</div>
                        <h2>Need Immediate Help?</h2>
                        <p className="sos-hero-desc">
                            Tap <strong>SEND SOS</strong> to instantly alert verified users
                            within 3 km. A private emergency pool is created automatically — everyone
                            shares live GPS and a group chat until you&apos;re safe.
                        </p>

                        <button
                            type="button"
                            className="sos-trigger-btn"
                            disabled={sosLoading || permissionState === "denied"}
                            onClick={() => { setSosFeedback(""); setSosConfirmOpen(true); }}
                        >
                            <span className="sos-btn-title">SOS</span>
                            <span className="sos-btn-sub">Tap to send</span>
                        </button>

                        {sosFeedback && <p className="form-error" style={{ marginTop: 14 }}>{sosFeedback}</p>}

                        <div className="standby-meta">
                            <span>{nearbyCount} active helper{nearbyCount === 1 ? "" : "s"} within 3 km</span>
                            {myLocation?.updatedAt && (
                                <span>GPS: {formatTime(myLocation.updatedAt)}</span>
                            )}
                        </div>

                        {pendingInvitations.length === 0 && (
                            <p className="standby-hint">
                                If someone nearby sends an SOS, an invitation card will appear here and above.
                            </p>
                        )}
                    </div>
                </main>
            )}

            {/* ════════ ACTIVE POOL WORKSPACE ════════ */}
            {activePool && (
                <main className="emergency-workspace">

                    {/* Ended pool banner */}
                    {!isPoolActive && (
                        <div className="alert-banner alert-resolved">
                            <div>
                                <strong>Emergency {activePool.status.toUpperCase()}.</strong>{" "}
                                This pool is no longer active.
                            </div>
                            <button
                                type="button"
                                className="btn btn-primary"
                                onClick={() => { setActivePool(null); setMemberLocations({}); setNearbyDots([]); }}
                            >
                                Return to Standby
                            </button>
                        </div>
                    )}

                    {/* Mobile tab switcher */}
                    <div className="mobile-tabs">
                        {["map", "members", "chat"].map((tab) => (
                            <button
                                key={tab}
                                type="button"
                                className={`tab-btn ${mobileTab === tab ? "active" : ""}`}
                                onClick={() => setMobileTab(tab)}
                            >
                                {tab === "map" ? "Live Map"
                                    : tab === "members" ? `Pool (${activePool.members?.length || 0})`
                                    : "Group Chat"}
                            </button>
                        ))}
                    </div>

                    <div className="workspace-grid">
                        {/* Left: Map */}
                        <div className={`workspace-col ${mobileTab !== "map" ? "mobile-hidden" : ""}`}>
                            <div className="panel-card map-panel">
                                <div className="panel-header">
                                    <div>
                                        <h3 className="panel-title">Live Member Locations</h3>
                                        <p className="panel-subtitle">
                                            🔴 SOS Sender &nbsp;•&nbsp; 🔵 You &nbsp;•&nbsp; 🟢 Helpers
                                        </p>
                                    </div>
                                    <div className="map-header-actions">
                                        <button type="button" className="btn btn-ghost"
                                            onClick={() => setFitTrigger((c) => c + 1)}>
                                            Fit All
                                        </button>
                                        {activePool.sosLocation && (
                                            <button type="button" className="btn btn-ghost"
                                                onClick={() => {
                                                    const { latitude, longitude } = activePool.sosLocation;
                                                    window.open(`https://www.google.com/maps?q=${latitude},${longitude}`, "_blank");
                                                }}>
                                                Google Maps ↗
                                            </button>
                                        )}
                                    </div>
                                </div>
                                <MapView
                                    members={mapMembers}
                                    sosLocation={activePool.sosLocation}
                                    fitTrigger={fitTrigger}
                                    nearbyDots={isCreator ? nearbyDots : []}
                                />
                            </div>
                        </div>

                        {/* Right: Members + Chat */}
                        <div className="workspace-col workspace-side">
                            <div className={mobileTab !== "members" ? "mobile-hidden" : ""}>
                                <PoolMembersPanel
                                    pool={activePool}
                                    currentUserId={currentUser?._id}
                                    sosLocation={activePool.sosLocation}
                                    memberLocations={memberLocations}
                                    actionLoading={actionLoading}
                                    onResolve={() => runPoolAction("resolve", "Emergency resolved.")}
                                    onCancel={() => runPoolAction("cancel", "SOS cancelled.")}
                                    onClosePool={() => runPoolAction("close", "Pool closed.")}
                                    onLeavePool={() => runPoolAction("leave", "You left the pool.")}
                                />
                            </div>
                            <div className={mobileTab !== "chat" ? "mobile-hidden" : ""}>
                                <GroupChat
                                    poolId={activePool._id}
                                    socket={socket}
                                    currentUserId={currentUser?._id}
                                    currentUserName={currentUser?.name}
                                    poolStatus={activePool.status}
                                />
                            </div>
                        </div>
                    </div>

                    {/* SOS button still visible even inside workspace (for helpers / escalation) */}
                    {!isCreator && isPoolActive && (
                        <div className="workspace-sos-row">
                            <span className="workspace-sos-hint">
                                Need to send your own SOS?
                            </span>
                            <button
                                type="button"
                                className="btn btn-danger"
                                disabled={sosLoading}
                                onClick={() => { setSosFeedback(""); setSosConfirmOpen(true); }}
                            >
                                Send My Own SOS
                            </button>
                        </div>
                    )}
                </main>
            )}

            {activeInvitation && (
                <PoolInvitation
                    invitation={activeInvitation}
                    myLocation={myLocation}
                    onClose={() => handleInviteDismissed(activeInvitation.poolId)}
                    onAccept={handleInviteAccepted}
                    onNotify={toast}
                />
            )}

            {/* ════════ SOS CONFIRM MODAL ════════ */}
            {sosConfirmOpen && (
                <div className="modal-backdrop">
                    <div className="modal-card">
                        <div className="modal-badge">CONFIRM SOS</div>
                        <h2 className="modal-title">Send Emergency Alert?</h2>
                        <p className="modal-body">
                            This will immediately notify <strong>{nearbyCount}</strong> nearby
                            user{nearbyCount === 1 ? "" : "s"} within 3 km and share your live
                            GPS location with them in a private emergency pool.
                        </p>
                        {sosFeedback && <p className="form-error">{sosFeedback}</p>}
                        <div className="modal-actions">
                            <button
                                type="button"
                                className="btn btn-danger"
                                disabled={sosLoading}
                                onClick={handleConfirmSOS}
                            >
                                {sosLoading ? "Sending..." : "Yes, Send SOS Now"}
                            </button>
                            <button
                                type="button"
                                className="btn btn-ghost"
                                disabled={sosLoading}
                                onClick={() => setSosConfirmOpen(false)}
                            >
                                Cancel
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}

export default Home;
