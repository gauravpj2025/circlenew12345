import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import API from "./config/api";

function Register() {
    const navigate = useNavigate();

    const [name, setName] = useState("");
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [message, setMessage] = useState("");
    const [loading, setLoading] = useState(false);

  const handleRegister = async (e) => {
    e.preventDefault();

    console.log("========== REGISTRATION START ==========");

    setLoading(true);
    setMessage("");

    console.log("[1] Register button clicked");

    console.log("[2] Input information:", {
        name: name.trim(),
        email: email.trim().toLowerCase(),
        passwordProvided: Boolean(password)
    });

    try {

        console.log("[3] Sending request to backend...");

        const response = await API.post("/auth/register", {
            name,
            email,
            password
        });

        console.log("[4] Backend response received:", {
            status: response.status,
            data: response.data
        });

        setMessage(response.data.message);

        console.log("[5] Registration successful");

        navigate("/");

    } catch (error) {

        console.error("========== REGISTRATION ERROR ==========");

        if (error.response) {

            console.error("[ERROR] Backend responded with an error");
            console.error("Status:", error.response.status);
            console.error("Response:", error.response.data);

            setMessage(
                error.response.data.message || "Backend error"
            );

        } else if (error.request) {

            console.error("[ERROR] Request sent but no response received");
            console.error("Request URL:", error.config?.url);
            console.error("Error code:", error.code);

            setMessage(
                "Cannot reach backend. Check server, Wi-Fi and firewall."
            );

        } else {

            console.error("[ERROR] Request configuration failed");
            console.error(error.message);

            setMessage(error.message);
        }

    } finally {

        console.log("[6] Registration process finished");

        setLoading(false);

        console.log("========== REGISTRATION END ==========");
    }
};

    return (
        <div className="auth-page">
            <div className="auth-card">
                <h1>Create Account</h1>
                <p className="auth-subtitle">Join the SafeCircle safety network</p>

                <form onSubmit={handleRegister} className="auth-form">
                    <input
                        type="text"
                        placeholder="Full Name"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        className="auth-input"
                        required
                    />

                    <input
                        type="email"
                        placeholder="Email address"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        className="auth-input"
                        required
                    />

                    <input
                        type="password"
                        placeholder="Password (min 8 characters)"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        className="auth-input"
                        required
                    />

                    <button type="submit" className="btn btn-primary" disabled={loading}>
                        {loading ? "Creating account..." : "Register"}
                    </button>
                </form>

                {message && <p className="form-error">{message}</p>}

                <p className="auth-footer">
                    Already have an account? <Link to="/">Login</Link>
                </p>
            </div>
        </div>
    );
}

export default Register;
