import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import API from "./config/api";
import "./Admin.css";

const SECTIONS = [
    { id: "overview", label: "Overview", icon: "◫" },
    { id: "moderation", label: "Report moderation", icon: "⚑" },
    { id: "coverage", label: "Platform coverage", icon: "▦" },
];

const SYSTEM_CAPABILITIES = [
    {
        group: "Accounts & access",
        items: [
            { name: "Register and sign in", status: "available", detail: "Existing authentication API supports account registration, login and current-user lookup." },
            { name: "Moderator authorization", status: "available", detail: "Moderator role is checked by protected moderation endpoints. This dashboard verifies the signed-in role." },
            { name: "Browse, disable or promote users", status: "not-exposed", detail: "There is no admin user-list, account-disable or role-management API. Roles are managed outside this dashboard." },
        ],
    },
    {
        group: "Safety operations",
        items: [
            { name: "SOS creation and invitations", status: "available", detail: "Available to authenticated user flows; there is no global moderator SOS inbox or dispatch control." },
            { name: "Pool membership and resolution", status: "available", detail: "Pool actions are scoped to a user's pool permissions. No global pool search or admin intervention endpoint is exposed." },
            { name: "Live locations", status: "limited", detail: "Location is shared through the emergency-pool contract. No administrator-wide location feed is exposed." },
            { name: "Chat history", status: "limited", detail: "Pool messages are accessible to pool participants. There is no global moderator chat browser." },
        ],
    },
    {
        group: "Community reports",
        items: [
            { name: "Review reports queue", status: "available", detail: "Moderators can inspect published zone reviews that have received user reports." },
            { name: "Publish or hide a review", status: "available", detail: "Moderators can update publication status and save a moderation note." },
            { name: "All reviews / audit history", status: "limited", detail: "The moderator API exposes reported published reviews only. It does not expose a complete review archive or moderation audit feed." },
        ],
    },
    {
        group: "Infrastructure",
        items: [
            { name: "HTTP service health", status: "available", detail: "The public root response is a reachability check only." },
            { name: "Database, queue and socket health", status: "not-exposed", detail: "No operational health endpoint or server metrics API is exposed to this frontend." },
            { name: "Push, ringing and voice rooms", status: "not-exposed", detail: "These capabilities are not present in the current client/server contract." },
        ],
    },
];

const statusLabels = {
    available: "Available",
    limited: "Limited",
    "not-exposed": "Not exposed",
};

function formatDate(value) {
    if (!value) return "Not recorded";
    const date = new Date(value);
    return Number.isNaN(date.getTime())
        ? "Unknown date"
        : date.toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
}

function getName(value, fallback = "Unknown") {
    if (typeof value === "string") return value || fallback;
    return value?.name || fallback;
}

function getId(value) {
    if (typeof value === "string") return value;
    return value?._id || "";
}

function Admin() {
    const navigate = useNavigate();
    const [section, setSection] = useState("overview");
    const [moderator, setModerator] = useState(null);
    const [authStatus, setAuthStatus] = useState("checking");
    const [queue, setQueue] = useState([]);
    const [apiStatus, setApiStatus] = useState("checking");
    const [queueStatus, setQueueStatus] = useState("checking");
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");
    const [search, setSearch] = useState("");
    const [classification, setClassification] = useState("all");
    const [notes, setNotes] = useState({});
    const [savingId, setSavingId] = useState("");
    const [lastUpdated, setLastUpdated] = useState(null);

    const loadDashboard = useCallback(async () => {
        const token = localStorage.getItem("token");
        if (!token) {
            setAuthStatus("signed-out");
            return;
        }
        setLoading(true);
        setError("");
        setNotice("");
        setAuthStatus("checking");
        setQueueStatus("checking");
        const apiRoot = (API.defaults.baseURL || "").replace(/\/api\/?$/, "").replace(/\/$/, "");
        const healthRequest = fetch(apiRoot, { method: "GET", cache: "no-store" })
            .then((response) => {
                setApiStatus(response.ok ? "online" : "error");
            })
            .catch(() => setApiStatus("error"));

        try {
            const profileResponse = await API.get("/auth/me");
            const currentUser = profileResponse.data.user;
            setModerator(currentUser);
            if (currentUser?.role !== "moderator") {
                setAuthStatus("forbidden");
                setQueue([]);
                setQueueStatus("blocked");
                await healthRequest;
                return;
            }
            setAuthStatus("authorized");
            const queueResponse = await API.get("/zones/moderation/reports");
            setQueue(Array.isArray(queueResponse.data.reviews) ? queueResponse.data.reviews : []);
            setQueueStatus("online");
            setLastUpdated(new Date().toISOString());
        } catch (requestError) {
            const status = requestError.response?.status;
            if (status === 401) {
                localStorage.removeItem("token");
                setModerator(null);
                setAuthStatus("signed-out");
            } else if (status === 403) {
                setAuthStatus("forbidden");
                setQueueStatus("blocked");
            } else {
                setError(requestError.response?.data?.message || requestError.message || "Could not load moderator data.");
                setAuthStatus(moderator?.role === "moderator" ? "authorized" : "error");
                setQueueStatus("error");
            }
        } finally {
            await healthRequest;
            setLoading(false);
        }
    }, [moderator?.role]);

    useEffect(() => {
        let cancelled = false;
        Promise.resolve().then(() => {
            if (!cancelled) loadDashboard();
        });
        return () => {
            cancelled = true;
        };
    }, [loadDashboard]);

    const filteredQueue = useMemo(() => {
        const query = search.trim().toLowerCase();
        return queue.filter((review) => {
            if (classification !== "all" && review.classification !== classification) return false;
            if (!query) return true;
            const reportText = (review.reports || []).map((report) => report.reason).join(" ");
            return [
                review.areaLabel,
                review.description,
                review.classification,
                getName(review.contributor),
                reportText,
            ].join(" ").toLowerCase().includes(query);
        });
    }, [classification, queue, search]);

    const metrics = useMemo(() => ({
        reviews: queue.length,
        reports: queue.reduce((total, review) => total + (review.reports?.length || 0), 0),
        red: queue.filter((review) => review.classification === "RED").length,
        newest: queue.reduce((latest, review) => {
            const createdAt = new Date(review.createdAt || 0).getTime();
            return createdAt > latest ? createdAt : latest;
        }, 0),
    }), [queue]);

    const moderateReview = async (reviewId, status) => {
        const note = notes[reviewId] || "";
        setSavingId(reviewId);
        setError("");
        setNotice("");
        try {
            await API.patch(`/zones/reviews/${reviewId}/moderation`, { status, note });
            await loadDashboard();
            setNotice(`Review ${status === "hidden" ? "hidden" : "published"} successfully.`);
        } catch (requestError) {
            setError(requestError.response?.data?.message || requestError.message || "Could not update this review.");
        } finally {
            setSavingId("");
        }
    };

    const logout = () => {
        localStorage.removeItem("token");
        navigate("/");
    };

    const statusClass = (status) => `admin-state admin-state-${status}`;
    const apiStatusLabel = apiStatus === "online" ? "Reachable" : apiStatus === "error" ? "Unavailable" : "Checking";

    if (authStatus === "checking" && !moderator) {
        return <div className="admin-loading"><span className="admin-spinner" /> Verifying moderator access…</div>;
    }

    if (authStatus === "signed-out") {
        return (
            <main className="admin-gate">
                <div className="admin-gate-card">
                    <div className="admin-mark">SC</div>
                    <p className="admin-eyebrow">SAFECIRCLE / CONTROL ROOM</p>
                    <h1>Moderator sign-in required</h1>
                    <p>Sign in with an existing moderator account to access the reports queue and service overview.</p>
                    <Link className="admin-primary-link" to="/">Go to sign in</Link>
                </div>
            </main>
        );
    }

    if (authStatus === "forbidden") {
        return (
            <main className="admin-gate">
                <div className="admin-gate-card">
                    <div className="admin-mark admin-mark-muted">SC</div>
                    <p className="admin-eyebrow">ACCESS CONTROL</p>
                    <h1>Moderator role required</h1>
                    <p>{moderator?.name ? `Signed in as ${moderator.name}. ` : ""}This account does not have moderator access. The dashboard does not grant or change roles.</p>
                    <div className="admin-gate-actions">
                        <Link className="admin-primary-link" to="/home">Return to SafeCircle</Link>
                        <button className="admin-text-button" type="button" onClick={logout}>Sign out</button>
                    </div>
                </div>
            </main>
        );
    }

    return (
        <div className="admin-layout">
            <aside className="admin-sidebar">
                <Link to="/home" className="admin-brand">
                    <span className="admin-mark">SC</span>
                    <span><strong>SafeCircle</strong><small>Moderator console</small></span>
                </Link>
                <div className="admin-sidebar-label">WORKSPACE</div>
                <nav className="admin-nav" aria-label="Admin sections">
                    {SECTIONS.map((item) => (
                        <button
                            key={item.id}
                            type="button"
                            className={`admin-nav-item ${section === item.id ? "is-active" : ""}`}
                            onClick={() => setSection(item.id)}
                        >
                            <span className="admin-nav-icon">{item.icon}</span>
                            {item.label}
                            {item.id === "moderation" && queue.length > 0 && <span className="admin-nav-count">{queue.length}</span>}
                        </button>
                    ))}
                </nav>
                <div className="admin-sidebar-foot">
                    <div className="admin-user-avatar">{(moderator?.name || "M").slice(0, 1).toUpperCase()}</div>
                    <div className="admin-user-meta">
                        <strong>{moderator?.name || "Moderator"}</strong>
                        <span>Verified moderator</span>
                    </div>
                    <button className="admin-logout" type="button" onClick={logout} aria-label="Sign out">↗</button>
                </div>
            </aside>

            <main className="admin-main">
                <header className="admin-topbar">
                    <div className="admin-breadcrumb"><span>SafeCircle</span><b>/</b><strong>{SECTIONS.find((item) => item.id === section)?.label}</strong></div>
                    <div className="admin-top-actions">
                        <span className={statusClass(apiStatus)}><i /> API {apiStatusLabel}</span>
                        <button className="admin-refresh" type="button" onClick={loadDashboard} disabled={loading}>
                            <span className={loading ? "refresh-spin" : ""}>↻</span> {loading ? "Refreshing" : "Refresh"}
                        </button>
                        <Link className="admin-home-link" to="/home">Open app ↗</Link>
                    </div>
                </header>

                <div className="admin-content">
                    {error && <div className="admin-alert admin-alert-error" role="alert"><span>!</span><div><strong>Couldn’t complete that request</strong><p>{error}</p></div><button type="button" onClick={() => setError("")}>×</button></div>}
                    {notice && <div className="admin-alert admin-alert-success" role="status"><span>✓</span><div><strong>Moderation updated</strong><p>{notice}</p></div><button type="button" onClick={() => setNotice("")}>×</button></div>}

                    {section === "overview" && (
                        <>
                            <div className="admin-page-heading">
                                <div><p className="admin-eyebrow">OPERATIONS / OVERVIEW</p><h1>Operations overview</h1><p>Review community safety reports and inspect what the current server exposes to moderators.</p></div>
                                <button className="admin-primary-button" type="button" onClick={() => setSection("moderation")}>Review queue <span>→</span></button>
                            </div>

                            <div className="admin-metric-grid">
                                <Metric icon="⚑" label="Reported reviews" value={metrics.reviews} detail="Published reviews awaiting moderator review" tone="blue" />
                                <Metric icon="▤" label="Community flags" value={metrics.reports} detail="Individual reports on queued reviews" tone="amber" />
                                <Metric icon="!" label="High concern" value={metrics.red} detail="RED-classified reviews in this queue" tone="red" />
                                <Metric icon="◷" label="Latest review" value={metrics.newest ? formatDate(metrics.newest) : "—"} detail="Newest review represented in this queue" tone="green" compact />
                            </div>

                            <div className="admin-overview-grid">
                                <section className="admin-card admin-service-card">
                                    <div className="admin-card-heading"><div><p className="admin-eyebrow">SERVICE CHECK</p><h2>Connection status</h2></div><span className={statusClass(apiStatus)}><i />{apiStatusLabel}</span></div>
                                    <div className="admin-service-row"><span className="admin-service-icon">⌂</span><div><strong>Backend HTTP service</strong><small>Public root reachability check</small></div><b className={apiStatus === "online" ? "text-good" : "text-bad"}>{apiStatusLabel}</b></div>
                                    <div className="admin-service-row"><span className="admin-service-icon">◈</span><div><strong>Moderator identity</strong><small>{moderator?.email || "Signed-in moderator"}</small></div><b className="text-good">Verified</b></div>
                                    <div className="admin-service-row"><span className="admin-service-icon">⚑</span><div><strong>Moderation API</strong><small>Protected reports queue</small></div><b className={queueStatus === "online" ? "text-good" : queueStatus === "error" ? "text-bad" : "text-muted"}>{queueStatus === "online" ? "Available" : queueStatus === "error" ? "Error" : queueStatus === "blocked" ? "Role required" : "Checking"}</b></div>
                                    <p className="admin-footnote">Last checked {lastUpdated ? formatDate(lastUpdated) : "during this session"}. The root check confirms HTTP reachability only; it does not verify database health.</p>
                                </section>

                                <section className="admin-card admin-queue-preview">
                                    <div className="admin-card-heading"><div><p className="admin-eyebrow">NEEDS ATTENTION</p><h2>Reported safety reviews</h2></div><button type="button" className="admin-inline-link" onClick={() => setSection("moderation")}>View queue →</button></div>
                                    {queue.length === 0 ? (
                                        <div className="admin-empty-small"><span>✓</span><div><strong>Queue is clear</strong><p>No published reviews with user reports were returned by the moderator API.</p></div></div>
                                    ) : queue.slice(0, 4).map((review) => (
                                        <button className="admin-preview-row" key={review._id} type="button" onClick={() => setSection("moderation")}>
                                            <span className={`classification-dot classification-${(review.classification || "").toLowerCase()}`} />
                                            <span className="admin-preview-copy"><strong>{review.areaLabel || "Unlabeled area"}</strong><small>{review.description}</small></span>
                                            <span className="admin-report-count">{review.reports?.length || 0} flags</span>
                                        </button>
                                    ))}
                                </section>
                            </div>

                            <section className="admin-card admin-scope-callout">
                                <span className="scope-icon">i</span>
                                <div><strong>This console reflects the available moderator API—not the full database.</strong><p>Global user management, all active SOS pools, complete location feeds, database metrics and socket metrics are not exposed by the current server contract. See Platform coverage for the exact limits.</p></div>
                                <button type="button" onClick={() => setSection("coverage")}>See coverage →</button>
                            </section>
                        </>
                    )}

                    {section === "moderation" && (
                        <>
                            <div className="admin-page-heading">
                                <div><p className="admin-eyebrow">COMMUNITY SAFETY / MODERATION</p><h1>Report moderation</h1><p>Review public safety reports flagged by the community. Publishing or hiding a review updates its map visibility.</p></div>
                                <div className="admin-heading-count"><strong>{filteredQueue.length}</strong><span>in queue</span></div>
                            </div>
                            <section className="admin-card admin-queue-card">
                                <div className="admin-queue-toolbar">
                                    <label className="admin-search"><span>⌕</span><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search reports, area, contributor…" /></label>
                                    <label className="admin-select-label"><span>Classification</span><select value={classification} onChange={(event) => setClassification(event.target.value)}><option value="all">All classifications</option><option value="RED">RED — high concern</option><option value="YELLOW">YELLOW — caution</option><option value="GREEN">GREEN — positive</option></select></label>
                                    <span className="admin-queue-total">{queue.length} total</span>
                                </div>
                                {loading && queue.length === 0 ? <div className="admin-empty-state"><span className="admin-spinner" /><p>Loading moderation queue…</p></div> : filteredQueue.length === 0 ? (
                                    <div className="admin-empty-state"><span className="admin-empty-icon">⌕</span><strong>{queue.length ? "No matching reports" : "No reports to review"}</strong><p>{queue.length ? "Try a different search or classification filter." : "The moderator API returned no published reviews with reports."}</p></div>
                                ) : (
                                    <div className="admin-review-list">
                                        {filteredQueue.map((review) => <ReviewCard key={review._id} review={review} note={notes[review._id] || ""} saving={savingId === review._id} onNote={(value) => setNotes((previous) => ({ ...previous, [review._id]: value }))} onModerate={moderateReview} />)}
                                    </div>
                                )}
                            </section>
                            <p className="admin-data-footnote">Queue source: <code>GET /api/zones/moderation/reports</code>. This endpoint returns reported reviews that are currently published; hidden reviews do not appear in this queue.</p>
                        </>
                    )}

                    {section === "coverage" && (
                        <>
                            <div className="admin-page-heading">
                                <div><p className="admin-eyebrow">SERVER CONTRACT / INVENTORY</p><h1>Platform coverage</h1><p>What this local admin console can inspect or change using the currently deployed API.</p></div>
                            </div>
                            <section className="admin-coverage-summary">
                                <div><span className="coverage-mark coverage-mark-good">✓</span><p><strong>Available</strong><small>Implemented and accessible here</small></p></div>
                                <div><span className="coverage-mark coverage-mark-limited">◐</span><p><strong>Limited</strong><small>Some capabilities exist, but no global admin view</small></p></div>
                                <div><span className="coverage-mark coverage-mark-off">—</span><p><strong>Not exposed</strong><small>No corresponding API for this console</small></p></div>
                            </section>
                            <div className="admin-capability-groups">
                                {SYSTEM_CAPABILITIES.map((group) => (
                                    <section className="admin-card admin-capability-group" key={group.group}>
                                        <div className="admin-capability-heading"><h2>{group.group}</h2><span>{group.items.length} capabilities</span></div>
                                        {group.items.map((item) => (
                                            <div className="admin-capability-row" key={item.name}>
                                                <div><strong>{item.name}</strong><p>{item.detail}</p></div>
                                                <span className={`coverage-status coverage-${item.status}`}>{statusLabels[item.status]}</span>
                                            </div>
                                        ))}
                                    </section>
                                ))}
                            </div>
                            <div className="admin-scope-callout admin-scope-callout-warning"><span className="scope-icon">!</span><div><strong>Operational visibility is intentionally limited</strong><p>This UI does not query MongoDB directly and does not invent global totals from per-user endpoints. To add full user, SOS, pool, database and socket operations, the server must provide authorized admin endpoints and audit logging.</p></div></div>
                        </>
                    )}

                    <footer className="admin-footer"><span>SafeCircle Control Room</span><span>Local frontend · Data fetched from deployed API · {lastUpdated ? `Updated ${formatDate(lastUpdated)}` : "No refresh yet"}</span></footer>
                </div>
            </main>
        </div>
    );
}

function Metric({ icon, label, value, detail, tone, compact = false }) {
    return (
        <article className={`admin-metric admin-metric-${tone}`}>
            <div className="admin-metric-top"><span className="admin-metric-icon">{icon}</span><span className="admin-metric-label">{label}</span></div>
            <strong className={compact ? "admin-metric-date" : ""}>{value}</strong>
            <small>{detail}</small>
        </article>
    );
}

function ReviewCard({ review, note, saving, onNote, onModerate }) {
    const coords = review.location?.coordinates;
    const hasLocation = Array.isArray(coords) && coords.length === 2;
    const mapUrl = hasLocation ? `https://www.google.com/maps?q=${coords[1]},${coords[0]}` : "";
    return (
        <article className="admin-review">
            <div className="admin-review-main">
                <div className="admin-review-topline">
                    <div className="admin-review-place"><span className={`classification-dot classification-${(review.classification || "").toLowerCase()}`} /><div><h3>{review.areaLabel || "Unlabeled area"}</h3><span>{review.classification || "Unclassified"} report</span></div></div>
                    <span className="admin-report-count">{review.reports?.length || 0} {(review.reports?.length || 0) === 1 ? "flag" : "flags"}</span>
                </div>
                <p className="admin-review-description">{review.description}</p>
                <div className="admin-review-meta">
                    <span>Submitted by <strong>{getName(review.contributor)}</strong></span>
                    <span>{formatDate(review.createdAt)}</span>
                    {hasLocation && <a href={mapUrl} target="_blank" rel="noreferrer">View coordinates ↗</a>}
                </div>
                <div className="admin-report-reasons">
                    <h4>Community flags</h4>
                    {(review.reports || []).map((report, index) => (
                        <div className="admin-reason" key={report._id || `${getId(report.reporter)}-${index}`}>
                            <span className="reason-avatar">{getName(report.reporter, "U").slice(0, 1).toUpperCase()}</span>
                            <div><p>{report.reason}</p><small>{getName(report.reporter, "Community member")} · {formatDate(report.createdAt)}</small></div>
                        </div>
                    ))}
                    {(review.reports || []).length === 0 && <p className="admin-no-reasons">No reason details returned.</p>}
                </div>
                {review.moderationNote && <div className="admin-existing-note"><strong>Previous moderation note</strong><p>{review.moderationNote}</p><small>{review.moderatedBy?.name ? `By ${review.moderatedBy.name} · ` : ""}{formatDate(review.moderatedAt)}</small></div>}
            </div>
            <div className="admin-review-actions">
                <label htmlFor={`moderation-note-${review._id}`}>Moderator note <span>optional · max 500 characters</span></label>
                <textarea id={`moderation-note-${review._id}`} maxLength={500} value={note} onChange={(event) => onNote(event.target.value)} placeholder="Record the reason for your decision…" />
                <div className="admin-note-count">{note.length}/500</div>
                <div className="admin-action-buttons">
                    <button type="button" className="admin-hide-button" disabled={saving} onClick={() => onModerate(review._id, "hidden")}>{saving ? "Saving…" : "Hide review"}</button>
                    <button type="button" className="admin-publish-button" disabled={saving} onClick={() => onModerate(review._id, "published")}>{saving ? "Saving…" : "Keep published"}</button>
                </div>
                <p>Hidden reports are removed from the public map.</p>
            </div>
        </article>
    );
}

export default Admin;
